import {
  fetchItemsByIds,
  fetchNativePlayedAudioItems,
  fetchPlaybackReportingBatch,
  JellyfinAudioItem,
  probePlaybackReporting,
} from "./jellyfinClient";
import { loadDataset, makeScopeKey, saveDataset, UserLibraryDataset } from "./localDb";
import { SessionCredentials, StoredArtist, StoredPlayEvent, StoredTrack } from "./types";

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function parseJellyfinUtc(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return new Date().toISOString();
  // Playback Reporting SQLite DateCreated is often "YYYY-MM-DD HH:MM:SS.sss" UTC
  const isoLike = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
  const withTz = /Z|[+-]\d{2}:?\d{2}$/.test(isoLike) ? isoLike : `${isoLike}Z`;
  const d = new Date(withTz);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function upsertArtistsAndTrack(
  dataset: UserLibraryDataset,
  item: JellyfinAudioItem
): StoredTrack {
  const artistIndexByNorm = new Map<string, StoredArtist>();
  let maxArtistId = 0;
  for (const a of dataset.artists) {
    artistIndexByNorm.set(a.normalizedName, a);
    if (a.id > maxArtistId) maxArtistId = a.id;
  }

  const artistEntries =
    item.ArtistItems && item.ArtistItems.length > 0
      ? item.ArtistItems.map((a) => ({ id: a.Id, name: a.Name }))
      : (item.Artists ?? ["Unknown Artist"]).map((name) => ({ id: null as string | null, name }));

  const artistIds: number[] = [];
  for (const entry of artistEntries) {
    const norm = normalizeName(entry.name || "Unknown Artist");
    let existing = artistIndexByNorm.get(norm);
    if (!existing) {
      maxArtistId += 1;
      existing = {
        id: maxArtistId,
        name: entry.name || "Unknown Artist",
        normalizedName: norm,
        jellyfinId: entry.id,
        artCacheKey: entry.id ?? (item.AlbumId || item.Id),
      };
      dataset.artists.push(existing);
      artistIndexByNorm.set(norm, existing);
    } else if (!existing.artCacheKey) {
      existing.artCacheKey = entry.id ?? (item.AlbumId || item.Id);
    }
    artistIds.push(existing.id);
  }

  const durationSec = item.RunTimeTicks ? Math.round(item.RunTimeTicks / 10_000_000) : 0;
  const artCacheKey = item.ImageTags?.Primary ? item.Id : item.AlbumId ?? item.Id;

  let track = dataset.tracks.find((t) => t.jellyfinItemId === item.Id);
  if (!track) {
    const nextTrackId =
      dataset.tracks.reduce((max, t) => (t.id > max ? t.id : max), 0) + 1;
    track = {
      id: nextTrackId,
      jellyfinItemId: item.Id,
      title: item.Name || "Unknown Track",
      albumName: item.Album || "Unknown Album",
      durationSec,
      releaseYear: item.ProductionYear ?? null,
      genres: item.Genres ?? [],
      artistIds,
      artCacheKey,
      playCountFallback: item.UserData?.PlayCount ?? 0,
      lastPlayedUtcFallback: item.UserData?.LastPlayedDate ?? null,
      isOrphaned: false,
    };
    dataset.tracks.push(track);
  } else {
    track.title = item.Name || track.title;
    track.albumName = item.Album || track.albumName;
    track.durationSec = durationSec || track.durationSec;
    track.releaseYear = item.ProductionYear ?? track.releaseYear;
    track.genres = item.Genres?.length ? item.Genres : track.genres;
    track.artistIds = artistIds.length ? artistIds : track.artistIds;
    track.artCacheKey = artCacheKey || track.artCacheKey;
    track.playCountFallback = item.UserData?.PlayCount ?? track.playCountFallback;
    track.lastPlayedUtcFallback =
      item.UserData?.LastPlayedDate ?? track.lastPlayedUtcFallback;
    track.isOrphaned = false;
  }
  return track;
}

function upsertOrphanTrack(
  dataset: UserLibraryDataset,
  jellyfinItemId: string,
  rawName: string
): StoredTrack {
  let track = dataset.tracks.find((t) => t.jellyfinItemId === jellyfinItemId);
  if (track) return track;

  const parts = rawName.split(" - ");
  const artistName = parts.length > 1 ? parts[0].trim() : "Unknown Artist";
  const title = parts.length > 1 ? parts.slice(1).join(" - ").trim() : rawName;
  const norm = normalizeName(artistName);

  let artist = dataset.artists.find((a) => a.normalizedName === norm);
  if (!artist) {
    const nextArtistId =
      dataset.artists.reduce((max, a) => (a.id > max ? a.id : max), 0) + 1;
    artist = {
      id: nextArtistId,
      name: artistName,
      normalizedName: norm,
      jellyfinId: null,
      artCacheKey: null,
    };
    dataset.artists.push(artist);
  }

  const nextTrackId =
    dataset.tracks.reduce((max, t) => (t.id > max ? t.id : max), 0) + 1;
  track = {
    id: nextTrackId,
    jellyfinItemId,
    title: title || "Unknown Track",
    albumName: "Unknown Album",
    durationSec: 0,
    releaseYear: null,
    genres: [],
    artistIds: [artist.id],
    artCacheKey: null,
    playCountFallback: 0,
    lastPlayedUtcFallback: null,
    isOrphaned: true,
  };
  dataset.tracks.push(track);
  return track;
}

export async function syncFromJellyfin(
  creds: SessionCredentials,
  options: { fullRefresh?: boolean } = {}
): Promise<UserLibraryDataset> {
  const scopeKey = makeScopeKey(creds.serverUrl, creds.userId);
  const dataset = await loadDataset(scopeKey);

  const probe = await probePlaybackReporting(creds);
  if (probe.available) {
    let lastRowId = options.fullRefresh ? 0 : dataset.syncMeta.lastRowId;
    if (options.fullRefresh) {
      dataset.playEvents = dataset.playEvents.filter(
        (e) => e.source !== "playback_reporting"
      );
    }

    const existingEventIds = new Set(dataset.playEvents.map((e) => e.id));
    const newRows = [];
    for (let page = 0; page < 40; page++) {
      const batch = await fetchPlaybackReportingBatch(creds, lastRowId, 500);
      if (!batch.length) break;
      newRows.push(...batch);
      lastRowId = batch[batch.length - 1].row_id;
      if (batch.length < 500) break;
    }

    const unknownItemIds = new Set<string>();
    const knownItemIds = new Set(dataset.tracks.map((t) => t.jellyfinItemId));
    for (const r of newRows) {
      if (r.ItemId && !knownItemIds.has(r.ItemId)) {
        unknownItemIds.add(r.ItemId);
      }
    }

    if (unknownItemIds.size > 0) {
      const fetchedItems = await fetchItemsByIds(creds, Array.from(unknownItemIds));
      for (const item of fetchedItems) {
        upsertArtistsAndTrack(dataset, item);
      }
    }

    for (const r of newRows) {
      const eventId = `pr:${r.row_id}`;
      if (existingEventIds.has(eventId)) continue;
      let track = dataset.tracks.find((t) => t.jellyfinItemId === r.ItemId);
      if (!track) {
        track = upsertOrphanTrack(dataset, r.ItemId || `orphan:${r.row_id}`, r.ItemName);
      }
      const clampedDuration =
        track.durationSec > 0
          ? Math.min(Math.max(0, r.PlayDuration), track.durationSec)
          : Math.max(0, r.PlayDuration);

      const ev: StoredPlayEvent = {
        id: eventId,
        trackId: track.id,
        playedAtUtc: parseJellyfinUtc(r.DateCreated),
        playDurationSec: clampedDuration,
        clientName: r.ClientName || "Unknown",
        deviceName: r.DeviceName || "Unknown",
        source: "playback_reporting",
        rowId: r.row_id,
      };
      dataset.playEvents.push(ev);
      existingEventIds.add(eventId);
    }

    dataset.syncMeta = {
      tier: "playback_reporting",
      lastRowId,
      lastSyncedAt: new Date().toISOString(),
      playbackReportingAvailable: true,
    };
    await saveDataset(dataset);
    return dataset;
  }

  // Tier 2: Native Jellyfin /Users/{userId}/Items fallback
  const items = await fetchNativePlayedAudioItems(creds);
  for (const item of items) {
    upsertArtistsAndTrack(dataset, item);
  }
  dataset.syncMeta = {
    tier: "native_fallback",
    lastRowId: dataset.syncMeta.lastRowId,
    lastSyncedAt: new Date().toISOString(),
    playbackReportingAvailable: false,
    playbackReportingMessage: probe.reason,
  };
  await saveDataset(dataset);
  return dataset;
}
