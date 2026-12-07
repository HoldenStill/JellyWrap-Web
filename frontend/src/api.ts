import { tagArtistsWithAi } from "./providers/ai";
import {
  buildWrappedPayload,
  computeArtistDetail,
  computeDevices,
  computeHeatmap,
  computeOverview,
  computeTopItems,
  computeVibes,
} from "./providers/analyticsEngine";
import {
  authenticateByName,
  authenticateWithApiKey,
  getStoredSession,
  JellyfinUserSummary,
  logoutSession,
} from "./providers/jellyfinAuth";
import {
  clearArtworkCache,
  fetchArtworkBlobUrl,
  getAudioStreamUrl as buildAudioUrl,
} from "./providers/jellyfinClient";
import {
  clearDataset,
  exportDatasetJson,
  loadAiSettings,
  loadDataset,
  loadPreferences,
  makeScopeKey,
  parseImportedDatasetJson,
  saveAiSettings,
  saveDataset,
  savePreferences,
  UserLibraryDataset,
} from "./providers/localDb";
import { syncFromJellyfin } from "./providers/syncService";
import type { AiSettings, SessionCredentials, SyncMetadata } from "./providers/types";

export interface UserProfile {
  user_id: string;
  username: string;
  display_name: string;
  is_admin: boolean;
  timezone: string;
  min_play_sec: number;
  allow_shared_blend: boolean;
  last_login_at: string | null;
}

export interface OverviewStats {
  total_plays: number;
  total_minutes: number;
  unique_tracks: number;
  unique_artists: number;
  active_days: number;
  longest_streak: number;
  current_streak: number;
  discovery_rate: number;
  new_artists: number;
}

export interface TopArtist {
  id: number;
  name: string;
  art_cache_key: string | null;
  plays: number;
  minutes: number;
  moods: string[];
  energy: number | null;
  valence: number | null;
  vibe_summary: string | null;
}

export interface TopAlbum {
  album_name: string;
  artist_name: string;
  artist_id: number | null;
  art_cache_key: string | null;
  plays: number;
  minutes: number;
}

export interface TopTrack {
  id: number;
  title: string;
  album_name: string;
  artist_name: string;
  artist_id: number | null;
  art_cache_key: string | null;
  is_orphaned: boolean;
  plays: number;
  minutes: number;
}

export interface ArtistDetail {
  id: number;
  name: string;
  art_cache_key: string | null;
  moods: string[];
  subgenres: string[];
  energy: number | null;
  valence: number | null;
  vibe_summary: string | null;
  first_played_utc: string | null;
  total_plays: number;
  total_minutes: number;
  top_tracks: { id: number; title: string; album_name: string; plays: number; minutes: number }[];
  timeline: { date: string; plays: number; minutes: number }[];
}

export interface VibeData {
  moods: { mood: string; count: number }[];
  trajectory: { month: string; energy: number; valence: number }[];
}

export interface DeviceStat {
  client_name: string;
  device_name: string;
  plays: number;
  minutes: number;
}

export interface WrappedPayload {
  period_key: string;
  username: string;
  overview: OverviewStats;
  top_artists: TopArtist[];
  top_artist_first_played_utc: string | null;
  top_artist_share_pct: number;
  top_tracks: TopTrack[];
  top_track_lyric?: { track_title: string; artist_name: string; lines: string[] } | null;
  top_albums: TopAlbum[];
  persona: string;
  heatmap: number[][];
  vibes: VibeData;
  top_subgenres: { name: string; count: number }[];
  biggest_day: { date: string; minutes: number; plays: number } | null;
  longest_binge: { start_utc: string; end_utc: string; plays: number; minutes: number } | null;
  monthly_timeline: { month: string; minutes: number; plays: number; top_artist: string | null }[];
  personalized_copy: { headline: string; tagline: string; narrative: string };
  copy: Record<string, { headline: string; subtext: string }>;
}

async function requireContext(): Promise<{
  creds: SessionCredentials;
  scopeKey: string;
  dataset: UserLibraryDataset;
  prefs: { timezone: string; min_play_sec: number };
}> {
  const creds = getStoredSession();
  if (!creds) throw new Error("Not authenticated");
  const scopeKey = makeScopeKey(creds.serverUrl, creds.userId);
  const [dataset, prefs] = await Promise.all([
    loadDataset(scopeKey),
    loadPreferences(scopeKey),
  ]);
  return { creds, scopeKey, dataset, prefs };
}

function toUserProfile(
  creds: SessionCredentials,
  prefs: { timezone: string; min_play_sec: number }
): UserProfile {
  return {
    user_id: creds.userId,
    username: creds.username,
    display_name: creds.displayName,
    is_admin: creds.isAdmin,
    timezone: prefs.timezone,
    min_play_sec: prefs.min_play_sec,
    allow_shared_blend: false,
    last_login_at: creds.lastLoginAt,
  };
}

export const api = {
  me: async (): Promise<UserProfile> => {
    const creds = getStoredSession();
    if (!creds) throw new Error("Not authenticated");
    const prefs = await loadPreferences(makeScopeKey(creds.serverUrl, creds.userId));
    return toUserProfile(creds, prefs);
  },

  loginWithServer: async (
    serverUrl: string,
    username: string,
    password: string,
    remember: boolean
  ): Promise<UserProfile> => {
    const creds = await authenticateByName(serverUrl, username, password, remember);
    const scopeKey = makeScopeKey(creds.serverUrl, creds.userId);
    await syncFromJellyfin(creds);
    const prefs = await loadPreferences(scopeKey);
    return toUserProfile(creds, prefs);
  },

  loginWithApiKey: async (
    serverUrl: string,
    apiKey: string,
    remember: boolean,
    targetUser?: JellyfinUserSummary
  ): Promise<UserProfile> => {
    const creds = await authenticateWithApiKey(serverUrl, apiKey, remember, targetUser);
    const scopeKey = makeScopeKey(creds.serverUrl, creds.userId);
    await syncFromJellyfin(creds);
    const prefs = await loadPreferences(scopeKey);
    return toUserProfile(creds, prefs);
  },

  logout: async (): Promise<{ status: string }> => {
    const creds = getStoredSession();
    clearArtworkCache();
    await logoutSession(creds);
    return { status: "ok" };
  },

  updatePreferences: async (
    prefs: Partial<Pick<UserProfile, "timezone" | "min_play_sec" | "allow_shared_blend">>
  ): Promise<void> => {
    const { scopeKey, prefs: current } = await requireContext();
    await savePreferences(scopeKey, {
      timezone: prefs.timezone ?? current.timezone,
      min_play_sec: prefs.min_play_sec ?? current.min_play_sec,
    });
  },

  syncNow: async (fullRefresh = false): Promise<SyncMetadata> => {
    const creds = getStoredSession();
    if (!creds) throw new Error("Not authenticated");
    const dataset = await syncFromJellyfin(creds, { fullRefresh });
    return dataset.syncMeta;
  },

  getSyncMeta: async (): Promise<SyncMetadata> => {
    const { dataset } = await requireContext();
    return dataset.syncMeta;
  },

  overview: async (q: string): Promise<OverviewStats> => {
    const { dataset, prefs } = await requireContext();
    return computeOverview(dataset, prefs.timezone, prefs.min_play_sec, q);
  },

  top: async <T>(
    kind: "artists" | "albums" | "tracks",
    sort: "minutes" | "plays",
    q: string
  ): Promise<{ items: T[] }> => {
    const { dataset, prefs } = await requireContext();
    const items = computeTopItems(dataset, prefs.min_play_sec, kind, sort, q, 20);
    return { items: items as unknown as T[] };
  },

  artistDetail: async (id: number): Promise<ArtistDetail> => {
    const { dataset, prefs } = await requireContext();
    return computeArtistDetail(dataset, prefs.timezone, prefs.min_play_sec, id);
  },

  heatmap: async (q: string): Promise<{ matrix: number[][] }> => {
    const { dataset, prefs } = await requireContext();
    return { matrix: computeHeatmap(dataset, prefs.timezone, prefs.min_play_sec, q) };
  },

  vibes: async (q: string): Promise<VibeData> => {
    const { dataset, prefs } = await requireContext();
    return computeVibes(dataset, prefs.timezone, prefs.min_play_sec, q);
  },

  devices: async (q: string): Promise<{ devices: DeviceStat[] }> => {
    const { dataset, prefs } = await requireContext();
    return { devices: computeDevices(dataset, prefs.min_play_sec, q) };
  },

  listWrapped: async (): Promise<{ snapshots: { period_key: string; generated_at: string }[] }> => {
    const { dataset } = await requireContext();
    const snapshots = Object.entries(dataset.wrappedSnapshots)
      .map(([period_key, v]) => ({ period_key, generated_at: v.generated_at }))
      .sort((a, b) => b.generated_at.localeCompare(a.generated_at));
    return { snapshots };
  },

  generateWrapped: async (
    period_key: string,
    start?: string,
    end?: string
  ): Promise<WrappedPayload> => {
    const { creds, dataset, prefs } = await requireContext();
    const payload = buildWrappedPayload(
      dataset,
      creds.username,
      prefs.timezone,
      prefs.min_play_sec,
      period_key,
      start,
      end
    );
    dataset.wrappedSnapshots[period_key] = {
      payload,
      generated_at: new Date().toISOString(),
    };
    await saveDataset(dataset);
    return payload;
  },

  getWrapped: async (period_key: string): Promise<WrappedPayload> => {
    const { dataset } = await requireContext();
    const snap = dataset.wrappedSnapshots[period_key];
    if (!snap) throw new Error(`Wrapped snapshot '${period_key}' not found.`);
    return snap.payload;
  },

  getArtUrl: async (cacheKey: string): Promise<string | null> => {
    const creds = getStoredSession();
    if (!creds) return null;
    return fetchArtworkBlobUrl(creds, cacheKey);
  },

  getAudioStreamUrl: (itemId: string): string | null => {
    const creds = getStoredSession();
    if (!creds) return null;
    return buildAudioUrl(creds, itemId);
  },

  getAudioStreamUrlByTrackId: async (trackId: number): Promise<string | null> => {
    const { creds, dataset } = await requireContext();
    const track = dataset.tracks.find((t) => t.id === trackId);
    if (!track || track.isOrphaned) return null;
    return buildAudioUrl(creds, track.jellyfinItemId);
  },

  exportSnapshot: async (): Promise<string> => {
    const { dataset } = await requireContext();
    return exportDatasetJson(dataset);
  },

  importSnapshot: async (rawJson: string): Promise<void> => {
    const { scopeKey } = await requireContext();
    const imported = parseImportedDatasetJson(rawJson, scopeKey);
    await saveDataset(imported);
  },

  clearLocalData: async (): Promise<void> => {
    const { scopeKey } = await requireContext();
    await clearDataset(scopeKey);
  },

  getAiSettings: (): Promise<AiSettings> => loadAiSettings(),
  saveAiSettings: (settings: AiSettings): Promise<void> => saveAiSettings(settings),
  runAiTagging: async (
    onProgress?: (msg: string) => void
  ): Promise<{ taggedCount: number; modelUsed: string }> => {
    const { dataset } = await requireContext();
    const settings = await loadAiSettings();
    return tagArtistsWithAi(dataset, settings, onProgress);
  },
};
