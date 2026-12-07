export type DataSourceTier = "playback_reporting" | "native_fallback";

export type AiProviderMode =
  | "deterministic"
  | "openrouter"
  | "custom_openai"
  | "chrome_ai"
  | "webllm";

export interface SessionCredentials {
  serverUrl: string;
  token: string;
  userId: string;
  username: string;
  displayName: string;
  isAdmin: boolean;
  authMode: "password" | "apikey";
  remember: boolean;
  lastLoginAt: string;
}

export interface UserPreferences {
  timezone: string;
  min_play_sec: number;
}

export interface StoredArtist {
  id: number;
  name: string;
  normalizedName: string;
  jellyfinId: string | null;
  artCacheKey: string | null;
}

export interface StoredTrack {
  id: number;
  jellyfinItemId: string;
  title: string;
  albumName: string;
  durationSec: number;
  releaseYear: number | null;
  genres: string[];
  artistIds: number[];
  artCacheKey: string | null;
  playCountFallback: number;
  lastPlayedUtcFallback: string | null;
  isOrphaned: boolean;
}

export interface StoredPlayEvent {
  id: string;
  trackId: number;
  playedAtUtc: string;
  playDurationSec: number;
  clientName: string;
  deviceName: string;
  source: "playback_reporting" | "native_fallback";
  rowId: number | null;
}

export interface ArtistVibe {
  artistId: number;
  moods: string[];
  subgenres: string[];
  energy: number;
  valence: number;
  vibeSummary: string;
  modelUsed: string;
  taggedAt: string;
}

export interface SyncMetadata {
  tier: DataSourceTier;
  lastRowId: number;
  lastSyncedAt: string | null;
  playbackReportingAvailable: boolean;
  playbackReportingMessage?: string;
}

export interface AiSettings {
  mode: AiProviderMode;
  openrouterModel: string;
  customBaseUrl: string;
  customModel: string;
  webllmModel: string;
}
