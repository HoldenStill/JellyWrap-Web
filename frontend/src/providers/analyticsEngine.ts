import type {
  ArtistDetail,
  DeviceStat,
  OverviewStats,
  TopAlbum,
  TopArtist,
  TopTrack,
  VibeData,
  WrappedPayload,
} from "../api";
import { inferDeterministicVibe, DEFAULT_WRAPPED_COPY } from "./ai/deterministicVibes";
import { UserLibraryDataset } from "./localDb";
import { ArtistVibe, StoredArtist, StoredPlayEvent, StoredTrack } from "./types";

interface DateWindow {
  startMs: number | null;
  endMs: number | null;
}

export function parseQueryParams(q: string): {
  range: string;
  start?: string;
  end?: string;
} {
  const params = new URLSearchParams(q);
  return {
    range: params.get("range") || "30d",
    start: params.get("start") || undefined,
    end: params.get("end") || undefined,
  };
}

export function resolveDateWindow(
  range: string,
  start?: string,
  end?: string,
  now = new Date()
): DateWindow {
  if (range === "all") return { startMs: null, endMs: null };
  if (range === "custom" && start && end) {
    return {
      startMs: new Date(`${start}T00:00:00`).getTime(),
      endMs: new Date(`${end}T23:59:59.999`).getTime(),
    };
  }
  if (/^\d{4}$/.test(range)) {
    const y = Number(range);
    return {
      startMs: new Date(Date.UTC(y, 0, 1, 0, 0, 0)).getTime(),
      endMs: new Date(Date.UTC(y, 11, 31, 23, 59, 59, 999)).getTime(),
    };
  }
  const endMs = now.getTime();
  if (range === "7d") return { startMs: endMs - 7 * 86400_000, endMs };
  if (range === "30d") return { startMs: endMs - 30 * 86400_000, endMs };
  if (range === "6m") return { startMs: endMs - 183 * 86400_000, endMs };
  if (range === "ytd") {
    return {
      startMs: new Date(now.getFullYear(), 0, 1, 0, 0, 0).getTime(),
      endMs,
    };
  }
  return { startMs: endMs - 30 * 86400_000, endMs };
}

function getLocalParts(isoUtc: string, timezone: string): {
  dateKey: string;
  monthKey: string;
  dayOfWeekMon0: number;
  hour: number;
} {
  const d = new Date(isoUtc);
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hour12: false,
      weekday: "short",
    }).formatToParts(d);
    const map: Record<string, string> = {};
    for (const p of parts) map[p.type] = p.value;
    const dateKey = `${map.year}-${map.month}-${map.day}`;
    const monthKey = `${map.year}-${map.month}`;
    const hour = Number(map.hour) % 24;
    const wkMap: Record<string, number> = {
      Mon: 0,
      Tue: 1,
      Wed: 2,
      Thu: 3,
      Fri: 4,
      Sat: 5,
      Sun: 6,
    };
    const dayOfWeekMon0 = wkMap[map.weekday] ?? 0;
    return { dateKey, monthKey, dayOfWeekMon0, hour };
  } catch {
    const dateKey = d.toISOString().slice(0, 10);
    const monthKey = dateKey.slice(0, 7);
    const jsDay = d.getUTCDay();
    const dayOfWeekMon0 = jsDay === 0 ? 6 : jsDay - 1;
    return { dateKey, monthKey, dayOfWeekMon0, hour: d.getUTCHours() };
  }
}

function computeStreaks(dateKeys: string[]): { longest: number; current: number } {
  if (!dateKeys.length) return { longest: 0, current: 0 };
  const sorted = Array.from(new Set(dateKeys)).sort();
  let longest = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i++) {
    const prev = new Date(`${sorted[i - 1]}T00:00:00Z`).getTime();
    const curr = new Date(`${sorted[i]}T00:00:00Z`).getTime();
    if (curr - prev === 86400_000) {
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 1;
    }
  }
  return { longest, current: run };
}

function getQualifiedEvents(
  dataset: UserLibraryDataset,
  minPlaySec: number,
  win: DateWindow
): StoredPlayEvent[] {
  return dataset.playEvents.filter((e) => {
    if (e.playDurationSec < minPlaySec) return false;
    const ms = new Date(e.playedAtUtc).getTime();
    if (win.startMs !== null && ms < win.startMs) return false;
    if (win.endMs !== null && ms > win.endMs) return false;
    return true;
  });
}

function getVibeOrFallback(
  dataset: UserLibraryDataset,
  artist: StoredArtist
): ArtistVibe {
  return dataset.artistVibes[artist.id] ?? inferDeterministicVibe(artist, dataset.tracks);
}

function buildMaps(dataset: UserLibraryDataset) {
  const trackMap = new Map<number, StoredTrack>();
  const artistMap = new Map<number, StoredArtist>();
  for (const t of dataset.tracks) trackMap.set(t.id, t);
  for (const a of dataset.artists) artistMap.set(a.id, a);
  return { trackMap, artistMap };
}

export function computeOverview(
  dataset: UserLibraryDataset,
  timezone: string,
  minPlaySec: number,
  q: string
): OverviewStats {
  const { range, start, end } = parseQueryParams(q);
  const win = resolveDateWindow(range, start, end);
  const { trackMap } = buildMaps(dataset);

  if (dataset.syncMeta.tier === "native_fallback" && dataset.playEvents.length === 0) {
    let totalPlays = 0;
    let totalSec = 0;
    const artistIds = new Set<number>();
    let uniqueTracks = 0;
    for (const t of dataset.tracks) {
      if (t.playCountFallback <= 0) continue;
      uniqueTracks += 1;
      totalPlays += t.playCountFallback;
      totalSec += t.playCountFallback * (t.durationSec || 180);
      t.artistIds.forEach((aid) => artistIds.add(aid));
    }
    return {
      total_plays: totalPlays,
      total_minutes: Math.round(totalSec / 60),
      unique_tracks: uniqueTracks,
      unique_artists: artistIds.size,
      active_days: 0,
      longest_streak: 0,
      current_streak: 0,
      discovery_rate: 0,
      new_artists: artistIds.size,
    };
  }

  const events = getQualifiedEvents(dataset, minPlaySec, win);
  let totalSec = 0;
  const uniqueTracks = new Set<number>();
  const uniqueArtists = new Set<number>();
  const dateKeys: string[] = [];

  for (const e of events) {
    totalSec += e.playDurationSec;
    uniqueTracks.add(e.trackId);
    const t = trackMap.get(e.trackId);
    t?.artistIds.forEach((aid) => uniqueArtists.add(aid));
    dateKeys.push(getLocalParts(e.playedAtUtc, timezone).dateKey);
  }

  const priorArtists = new Set<number>();
  if (win.startMs !== null) {
    for (const e of dataset.playEvents) {
      if (e.playDurationSec < minPlaySec) continue;
      if (new Date(e.playedAtUtc).getTime() < win.startMs) {
        const t = trackMap.get(e.trackId);
        t?.artistIds.forEach((aid) => priorArtists.add(aid));
      }
    }
  }
  let newArtists = 0;
  uniqueArtists.forEach((aid) => {
    if (!priorArtists.has(aid)) newArtists += 1;
  });

  const streaks = computeStreaks(dateKeys);
  const activeDays = new Set(dateKeys).size;

  return {
    total_plays: events.length,
    total_minutes: Math.round(totalSec / 60),
    unique_tracks: uniqueTracks.size,
    unique_artists: uniqueArtists.size,
    active_days: activeDays,
    longest_streak: streaks.longest,
    current_streak: streaks.current,
    discovery_rate:
      uniqueArtists.size > 0
        ? Math.round((newArtists / uniqueArtists.size) * 100) / 100
        : 0,
    new_artists: newArtists,
  };
}

export function computeTopItems(
  dataset: UserLibraryDataset,
  minPlaySec: number,
  kind: "artists" | "albums" | "tracks",
  sort: "minutes" | "plays",
  q: string,
  limit = 20
): (TopArtist | TopAlbum | TopTrack)[] {
  const { range, start, end } = parseQueryParams(q);
  const win = resolveDateWindow(range, start, end);
  const { trackMap, artistMap } = buildMaps(dataset);

  const trackCounts = new Map<number, { plays: number; sec: number }>();
  if (dataset.syncMeta.tier === "native_fallback" && dataset.playEvents.length === 0) {
    for (const t of dataset.tracks) {
      if (t.playCountFallback <= 0) continue;
      trackCounts.set(t.id, {
        plays: t.playCountFallback,
        sec: t.playCountFallback * (t.durationSec || 180),
      });
    }
  } else {
    for (const e of getQualifiedEvents(dataset, minPlaySec, win)) {
      const cur = trackCounts.get(e.trackId) ?? { plays: 0, sec: 0 };
      cur.plays += 1;
      cur.sec += e.playDurationSec;
      trackCounts.set(e.trackId, cur);
    }
  }

  const sortFn = (a: { plays: number; minutes: number }, b: { plays: number; minutes: number }) =>
    sort === "plays" ? b.plays - a.plays || b.minutes - a.minutes : b.minutes - a.minutes || b.plays - a.plays;

  if (kind === "tracks") {
    const rows: TopTrack[] = [];
    for (const [tid, c] of trackCounts.entries()) {
      const t = trackMap.get(tid);
      if (!t) continue;
      const primaryArtist = t.artistIds.length ? artistMap.get(t.artistIds[0]) : undefined;
      rows.push({
        id: t.id,
        title: t.title,
        album_name: t.albumName,
        artist_name: primaryArtist?.name ?? "Unknown Artist",
        artist_id: primaryArtist?.id ?? null,
        art_cache_key: t.artCacheKey,
        is_orphaned: t.isOrphaned,
        plays: c.plays,
        minutes: Math.round(c.sec / 60),
      });
    }
    return rows.sort(sortFn).slice(0, limit);
  }

  if (kind === "albums") {
    const albumAgg = new Map<
      string,
      {
        album_name: string;
        artist_name: string;
        artist_id: number | null;
        art_cache_key: string | null;
        plays: number;
        sec: number;
      }
    >();
    for (const [tid, c] of trackCounts.entries()) {
      const t = trackMap.get(tid);
      if (!t) continue;
      const primaryArtist = t.artistIds.length ? artistMap.get(t.artistIds[0]) : undefined;
      const key = `${t.albumName}::${primaryArtist?.name ?? "Unknown"}`;
      const cur = albumAgg.get(key) ?? {
        album_name: t.albumName,
        artist_name: primaryArtist?.name ?? "Unknown Artist",
        artist_id: primaryArtist?.id ?? null,
        art_cache_key: t.artCacheKey,
        plays: 0,
        sec: 0,
      };
      cur.plays += c.plays;
      cur.sec += c.sec;
      if (!cur.art_cache_key && t.artCacheKey) cur.art_cache_key = t.artCacheKey;
      albumAgg.set(key, cur);
    }
    return Array.from(albumAgg.values())
      .map((a) => ({
        album_name: a.album_name,
        artist_name: a.artist_name,
        artist_id: a.artist_id,
        art_cache_key: a.art_cache_key,
        plays: a.plays,
        minutes: Math.round(a.sec / 60),
      }))
      .sort(sortFn)
      .slice(0, limit);
  }

  const artistAgg = new Map<number, { plays: number; sec: number; fallbackArt: string | null }>();
  for (const [tid, c] of trackCounts.entries()) {
    const t = trackMap.get(tid);
    if (!t) continue;
    for (const aid of t.artistIds) {
      const cur = artistAgg.get(aid) ?? { plays: 0, sec: 0, fallbackArt: t.artCacheKey };
      cur.plays += c.plays;
      cur.sec += c.sec;
      if (!cur.fallbackArt && t.artCacheKey) cur.fallbackArt = t.artCacheKey;
      artistAgg.set(aid, cur);
    }
  }
  const rows: TopArtist[] = [];
  for (const [aid, agg] of artistAgg.entries()) {
    const a = artistMap.get(aid);
    if (!a) continue;
    const vibe = getVibeOrFallback(dataset, a);
    rows.push({
      id: a.id,
      name: a.name,
      art_cache_key: a.artCacheKey ?? agg.fallbackArt,
      plays: agg.plays,
      minutes: Math.round(agg.sec / 60),
      moods: vibe.moods,
      energy: vibe.energy,
      valence: vibe.valence,
      vibe_summary: vibe.vibeSummary,
    });
  }
  return rows.sort(sortFn).slice(0, limit);
}

export function computeArtistDetail(
  dataset: UserLibraryDataset,
  timezone: string,
  minPlaySec: number,
  artistId: number
): ArtistDetail {
  const { trackMap, artistMap } = buildMaps(dataset);
  const artist = artistMap.get(artistId);
  if (!artist) throw new Error("Artist not found");
  const vibe = getVibeOrFallback(dataset, artist);

  const trackAgg = new Map<number, { plays: number; sec: number }>();
  const dayAgg = new Map<string, { plays: number; sec: number }>();
  let totalPlays = 0;
  let totalSec = 0;
  let firstPlayedUtc: string | null = null;

  if (dataset.syncMeta.tier === "native_fallback" && dataset.playEvents.length === 0) {
    for (const t of dataset.tracks) {
      if (!t.artistIds.includes(artistId) || t.playCountFallback <= 0) continue;
      const sec = t.playCountFallback * (t.durationSec || 180);
      totalPlays += t.playCountFallback;
      totalSec += sec;
      trackAgg.set(t.id, { plays: t.playCountFallback, sec });
    }
  } else {
    for (const e of dataset.playEvents) {
      if (e.playDurationSec < minPlaySec) continue;
      const t = trackMap.get(e.trackId);
      if (!t || !t.artistIds.includes(artistId)) continue;
      totalPlays += 1;
      totalSec += e.playDurationSec;
      if (!firstPlayedUtc || e.playedAtUtc < firstPlayedUtc) {
        firstPlayedUtc = e.playedAtUtc;
      }
      const ta = trackAgg.get(t.id) ?? { plays: 0, sec: 0 };
      ta.plays += 1;
      ta.sec += e.playDurationSec;
      trackAgg.set(t.id, ta);

      const dk = getLocalParts(e.playedAtUtc, timezone).dateKey;
      const da = dayAgg.get(dk) ?? { plays: 0, sec: 0 };
      da.plays += 1;
      da.sec += e.playDurationSec;
      dayAgg.set(dk, da);
    }
  }

  return {
    id: artist.id,
    name: artist.name,
    art_cache_key: artist.artCacheKey,
    moods: vibe.moods,
    subgenres: vibe.subgenres,
    energy: vibe.energy,
    valence: vibe.valence,
    vibe_summary: vibe.vibeSummary,
    first_played_utc: firstPlayedUtc,
    total_plays: totalPlays,
    total_minutes: Math.round(totalSec / 60),
    top_tracks: Array.from(trackAgg.entries())
      .map(([tid, agg]) => {
        const t = trackMap.get(tid)!;
        return {
          id: t.id,
          title: t.title,
          album_name: t.albumName,
          plays: agg.plays,
          minutes: Math.round(agg.sec / 60),
        };
      })
      .sort((a, b) => b.plays - a.plays)
      .slice(0, 10),
    timeline: Array.from(dayAgg.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, agg]) => ({
        date,
        plays: agg.plays,
        minutes: Math.round(agg.sec / 60),
      })),
  };
}

export function computeHeatmap(
  dataset: UserLibraryDataset,
  timezone: string,
  minPlaySec: number,
  q: string
): number[][] {
  const matrix = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const { range, start, end } = parseQueryParams(q);
  const win = resolveDateWindow(range, start, end);
  for (const e of getQualifiedEvents(dataset, minPlaySec, win)) {
    const { dayOfWeekMon0, hour } = getLocalParts(e.playedAtUtc, timezone);
    matrix[dayOfWeekMon0][hour] += 1;
  }
  return matrix;
}

export function computeVibes(
  dataset: UserLibraryDataset,
  timezone: string,
  minPlaySec: number,
  q: string
): VibeData {
  const { range, start, end } = parseQueryParams(q);
  const win = resolveDateWindow(range, start, end);
  const { trackMap, artistMap } = buildMaps(dataset);

  const moodCounts = new Map<string, number>();
  const monthAgg = new Map<string, { energySum: number; valenceSum: number; count: number }>();

  if (dataset.syncMeta.tier === "native_fallback" && dataset.playEvents.length === 0) {
    for (const t of dataset.tracks) {
      if (t.playCountFallback <= 0) continue;
      for (const aid of t.artistIds) {
        const a = artistMap.get(aid);
        if (!a) continue;
        const v = getVibeOrFallback(dataset, a);
        for (const m of v.moods) {
          moodCounts.set(m, (moodCounts.get(m) ?? 0) + t.playCountFallback);
        }
      }
    }
  } else {
    for (const e of getQualifiedEvents(dataset, minPlaySec, win)) {
      const t = trackMap.get(e.trackId);
      if (!t) continue;
      const month = getLocalParts(e.playedAtUtc, timezone).monthKey;
      for (const aid of t.artistIds) {
        const a = artistMap.get(aid);
        if (!a) continue;
        const v = getVibeOrFallback(dataset, a);
        for (const m of v.moods) {
          moodCounts.set(m, (moodCounts.get(m) ?? 0) + 1);
        }
        const mCur = monthAgg.get(month) ?? { energySum: 0, valenceSum: 0, count: 0 };
        mCur.energySum += v.energy;
        mCur.valenceSum += v.valence;
        mCur.count += 1;
        monthAgg.set(month, mCur);
      }
    }
  }

  return {
    moods: Array.from(moodCounts.entries())
      .map(([mood, count]) => ({ mood, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    trajectory: Array.from(monthAgg.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, agg]) => ({
        month,
        energy: Math.round((agg.energySum / agg.count) * 100) / 100,
        valence: Math.round((agg.valenceSum / agg.count) * 100) / 100,
      })),
  };
}

export function computeDevices(
  dataset: UserLibraryDataset,
  minPlaySec: number,
  q: string
): DeviceStat[] {
  const { range, start, end } = parseQueryParams(q);
  const win = resolveDateWindow(range, start, end);
  const agg = new Map<string, { client_name: string; device_name: string; plays: number; sec: number }>();

  for (const e of getQualifiedEvents(dataset, minPlaySec, win)) {
    const key = `${e.clientName}::${e.deviceName}`;
    const cur = agg.get(key) ?? {
      client_name: e.clientName,
      device_name: e.deviceName,
      plays: 0,
      sec: 0,
    };
    cur.plays += 1;
    cur.sec += e.playDurationSec;
    agg.set(key, cur);
  }

  return Array.from(agg.values())
    .map((d) => ({
      client_name: d.client_name,
      device_name: d.device_name,
      plays: d.plays,
      minutes: Math.round(d.sec / 60),
    }))
    .sort((a, b) => b.minutes - a.minutes);
}

function inferPersona(heatmap: number[][], hasEvents: boolean): string {
  if (!hasEvents) return "The Dedicated Listener";
  let night = 0;
  let morning = 0;
  let afternoon = 0;
  let evening = 0;
  for (let d = 0; d < 7; d++) {
    for (let h = 0; h < 24; h++) {
      const v = heatmap[d][h];
      if (h >= 22 || h < 5) night += v;
      else if (h < 12) morning += v;
      else if (h < 17) afternoon += v;
      else evening += v;
    }
  }
  const max = Math.max(night, morning, afternoon, evening);
  if (max === 0) return "The Dedicated Listener";
  if (max === night) return "The Midnight Owl";
  if (max === morning) return "The Dawn Patrol";
  if (max === afternoon) return "The Afternoon Groover";
  return "The Golden Hour Listener";
}

export function buildWrappedPayload(
  dataset: UserLibraryDataset,
  username: string,
  timezone: string,
  minPlaySec: number,
  periodKey: string,
  start?: string,
  end?: string
): WrappedPayload {
  const q =
    start && end
      ? `range=custom&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`
      : `range=${encodeURIComponent(periodKey)}`;
  const win = resolveDateWindow(start && end ? "custom" : periodKey, start, end);
  const { trackMap, artistMap } = buildMaps(dataset);

  const overview = computeOverview(dataset, timezone, minPlaySec, q);
  const topArtists = computeTopItems(dataset, minPlaySec, "artists", "minutes", q, 10) as TopArtist[];
  const topTracks = computeTopItems(dataset, minPlaySec, "tracks", "plays", q, 10) as TopTrack[];
  const topAlbums = computeTopItems(dataset, minPlaySec, "albums", "minutes", q, 10) as TopAlbum[];
  const heatmap = computeHeatmap(dataset, timezone, minPlaySec, q);
  const vibes = computeVibes(dataset, timezone, minPlaySec, q);

  const events = getQualifiedEvents(dataset, minPlaySec, win).sort((a, b) =>
    a.playedAtUtc.localeCompare(b.playedAtUtc)
  );

  // Biggest day, longest binge, monthly timeline
  const dayMap = new Map<string, { minutes: number; plays: number }>();
  const monthMap = new Map<string, { sec: number; plays: number; artistSec: Map<string, number> }>();
  const subgenreMap = new Map<string, number>();

  for (const e of events) {
    const t = trackMap.get(e.trackId);
    const { dateKey, monthKey } = getLocalParts(e.playedAtUtc, timezone);
    const dm = dayMap.get(dateKey) ?? { minutes: 0, plays: 0 };
    dm.plays += 1;
    dm.minutes += Math.round(e.playDurationSec / 60);
    dayMap.set(dateKey, dm);

    const mm = monthMap.get(monthKey) ?? { sec: 0, plays: 0, artistSec: new Map() };
    mm.plays += 1;
    mm.sec += e.playDurationSec;
    if (t) {
      for (const aid of t.artistIds) {
        const a = artistMap.get(aid);
        if (a) {
          mm.artistSec.set(a.name, (mm.artistSec.get(a.name) ?? 0) + e.playDurationSec);
          const v = getVibeOrFallback(dataset, a);
          for (const sg of v.subgenres) {
            subgenreMap.set(sg, (subgenreMap.get(sg) ?? 0) + 1);
          }
        }
      }
    }
    monthMap.set(monthKey, mm);
  }

  if (events.length === 0) {
    for (const t of dataset.tracks) {
      if (t.playCountFallback <= 0) continue;
      for (const g of t.genres) {
        subgenreMap.set(g, (subgenreMap.get(g) ?? 0) + t.playCountFallback);
      }
    }
  }

  let biggestDay: WrappedPayload["biggest_day"] = null;
  for (const [date, d] of dayMap.entries()) {
    if (!biggestDay || d.minutes > biggestDay.minutes) {
      biggestDay = { date, minutes: d.minutes, plays: d.plays };
    }
  }

  let longestBinge: WrappedPayload["longest_binge"] = null;
  if (events.length > 0) {
    let bStart = events[0].playedAtUtc;
    let bEnd = events[0].playedAtUtc;
    let bPlays = 1;
    let bSec = events[0].playDurationSec;
    for (let i = 1; i < events.length; i++) {
      const gap =
        new Date(events[i].playedAtUtc).getTime() -
        new Date(events[i - 1].playedAtUtc).getTime();
      if (gap <= 30 * 60_000) {
        bEnd = events[i].playedAtUtc;
        bPlays += 1;
        bSec += events[i].playDurationSec;
      } else {
        if (!longestBinge || bPlays > longestBinge.plays) {
          longestBinge = {
            start_utc: bStart,
            end_utc: bEnd,
            plays: bPlays,
            minutes: Math.round(bSec / 60),
          };
        }
        bStart = events[i].playedAtUtc;
        bEnd = events[i].playedAtUtc;
        bPlays = 1;
        bSec = events[i].playDurationSec;
      }
    }
    if (!longestBinge || bPlays > longestBinge.plays) {
      longestBinge = {
        start_utc: bStart,
        end_utc: bEnd,
        plays: bPlays,
        minutes: Math.round(bSec / 60),
      };
    }
  }

  const topArtist = topArtists[0];
  let topArtistFirstPlayed: string | null = null;
  if (topArtist) {
    for (const e of events) {
      const t = trackMap.get(e.trackId);
      if (t?.artistIds.includes(topArtist.id)) {
        topArtistFirstPlayed = e.playedAtUtc;
        break;
      }
    }
  }

  const totalMin = Math.max(1, overview.total_minutes);
  const topArtistSharePct = topArtist
    ? Math.round((topArtist.minutes / totalMin) * 100)
    : 0;
  const persona = inferPersona(heatmap, events.length > 0);

  return {
    period_key: periodKey,
    username,
    overview,
    top_artists: topArtists,
    top_artist_first_played_utc: topArtistFirstPlayed,
    top_artist_share_pct: topArtistSharePct,
    top_tracks: topTracks,
    top_track_lyric: null,
    top_albums: topAlbums,
    persona,
    heatmap,
    vibes,
    top_subgenres: Array.from(subgenreMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
    biggest_day: biggestDay,
    longest_binge: longestBinge,
    monthly_timeline: Array.from(monthMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, m]) => {
        let topName: string | null = null;
        let maxS = -1;
        for (const [name, sec] of m.artistSec.entries()) {
          if (sec > maxS) {
            maxS = sec;
            topName = name;
          }
        }
        return {
          month,
          minutes: Math.round(m.sec / 60),
          plays: m.plays,
          top_artist: topName,
        };
      }),
    personalized_copy: {
      headline: `${periodKey.toUpperCase()} IN SOUND`,
      tagline: topArtist
        ? `${topArtist.name} led your rotation with ${topArtist.minutes.toLocaleString()} minutes.`
        : "Every track, late-night session, and album on repeat.",
      narrative: `You spun ${overview.unique_tracks.toLocaleString()} unique tracks across ${overview.unique_artists.toLocaleString()} artists, clocking ${overview.total_minutes.toLocaleString()} minutes as ${persona}.`,
    },
    copy: DEFAULT_WRAPPED_COPY,
  };
}
