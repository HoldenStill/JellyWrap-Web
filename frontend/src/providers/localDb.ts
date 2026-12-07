import {
  AiSettings,
  ArtistVibe,
  StoredArtist,
  StoredPlayEvent,
  StoredTrack,
  SyncMetadata,
  UserPreferences,
} from "./types";
import type { WrappedPayload } from "../api";

export interface UserLibraryDataset {
  version: 1;
  scopeKey: string;
  artists: StoredArtist[];
  tracks: StoredTrack[];
  playEvents: StoredPlayEvent[];
  artistVibes: Record<number, ArtistVibe>;
  wrappedSnapshots: Record<string, { payload: WrappedPayload; generated_at: string }>;
  syncMeta: SyncMetadata;
}

const DB_NAME = "jellywrap_web_db";
const DB_VERSION = 1;
const STORE_DATASETS = "datasets";
const STORE_PREFS = "preferences";
const STORE_AI = "ai_settings";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DATASETS)) {
        db.createObjectStore(STORE_DATASETS, { keyPath: "scopeKey" });
      }
      if (!db.objectStoreNames.contains(STORE_PREFS)) {
        db.createObjectStore(STORE_PREFS, { keyPath: "scopeKey" });
      }
      if (!db.objectStoreNames.contains(STORE_AI)) {
        db.createObjectStore(STORE_AI, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, "readonly");
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
        req.onerror = () => reject(req.error);
      })
  );
}

function idbPut<T>(storeName: string, value: T): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, "readwrite");
        const req = tx.objectStore(storeName).put(value);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      })
  );
}

function idbDelete(storeName: string, key: string): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, "readwrite");
        const req = tx.objectStore(storeName).delete(key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      })
  );
}

export function makeScopeKey(serverUrl: string, userId: string): string {
  return `${serverUrl.replace(/\/+$/, "")}::${userId}`;
}

export function createEmptyDataset(scopeKey: string): UserLibraryDataset {
  return {
    version: 1,
    scopeKey,
    artists: [],
    tracks: [],
    playEvents: [],
    artistVibes: {},
    wrappedSnapshots: {},
    syncMeta: {
      tier: "native_fallback",
      lastRowId: 0,
      lastSyncedAt: null,
      playbackReportingAvailable: false,
    },
  };
}

export async function loadDataset(scopeKey: string): Promise<UserLibraryDataset> {
  const found = await idbGet<UserLibraryDataset>(STORE_DATASETS, scopeKey);
  return found ?? createEmptyDataset(scopeKey);
}

export async function saveDataset(dataset: UserLibraryDataset): Promise<void> {
  await idbPut(STORE_DATASETS, dataset);
}

export async function clearDataset(scopeKey: string): Promise<void> {
  await idbDelete(STORE_DATASETS, scopeKey);
}

export async function loadPreferences(scopeKey: string): Promise<UserPreferences> {
  const row = await idbGet<{ scopeKey: string } & UserPreferences>(STORE_PREFS, scopeKey);
  if (row) {
    return { timezone: row.timezone, min_play_sec: row.min_play_sec };
  }
  const browserTz =
    typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
      : "UTC";
  return { timezone: browserTz, min_play_sec: 30 };
}

export async function savePreferences(
  scopeKey: string,
  prefs: UserPreferences
): Promise<void> {
  await idbPut(STORE_PREFS, { scopeKey, ...prefs });
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  mode: "deterministic",
  openrouterModel: "google/gemini-2.5-flash",
  customBaseUrl: "http://localhost:11434/v1",
  customModel: "llama3.2",
  webllmModel: "Llama-3.2-1B-Instruct-q4f16_1-MLC",
};

export async function loadAiSettings(): Promise<AiSettings> {
  const row = await idbGet<{ id: string } & AiSettings>(STORE_AI, "default");
  if (!row) return { ...DEFAULT_AI_SETTINGS };
  return {
    mode: row.mode ?? DEFAULT_AI_SETTINGS.mode,
    openrouterModel: row.openrouterModel ?? DEFAULT_AI_SETTINGS.openrouterModel,
    customBaseUrl: row.customBaseUrl ?? DEFAULT_AI_SETTINGS.customBaseUrl,
    customModel: row.customModel ?? DEFAULT_AI_SETTINGS.customModel,
    webllmModel: row.webllmModel ?? DEFAULT_AI_SETTINGS.webllmModel,
  };
}

export async function saveAiSettings(settings: AiSettings): Promise<void> {
  await idbPut(STORE_AI, { id: "default", ...settings });
}

export function exportDatasetJson(dataset: UserLibraryDataset): string {
  return JSON.stringify(dataset, null, 2);
}

export function parseImportedDatasetJson(
  rawJson: string,
  targetScopeKey: string
): UserLibraryDataset {
  const parsed = JSON.parse(rawJson) as Partial<UserLibraryDataset>;
  if (
    parsed.version !== 1 ||
    !Array.isArray(parsed.artists) ||
    !Array.isArray(parsed.tracks) ||
    !Array.isArray(parsed.playEvents)
  ) {
    throw new Error("Invalid JellyWrap snapshot JSON format.");
  }
  return {
    version: 1,
    scopeKey: targetScopeKey,
    artists: parsed.artists,
    tracks: parsed.tracks,
    playEvents: parsed.playEvents,
    artistVibes: parsed.artistVibes ?? {},
    wrappedSnapshots: parsed.wrappedSnapshots ?? {},
    syncMeta: parsed.syncMeta ?? {
      tier: "native_fallback",
      lastRowId: 0,
      lastSyncedAt: new Date().toISOString(),
      playbackReportingAvailable: false,
    },
  };
}
