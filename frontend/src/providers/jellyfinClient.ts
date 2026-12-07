import { buildJellyfinHeaders } from "./jellyfinAuth";
import { SessionCredentials } from "./types";

export interface PlaybackReportingRow {
  row_id: number;
  DateCreated: string;
  UserId: string;
  ItemId: string;
  ItemName: string;
  PlayDuration: number;
  ClientName: string;
  DeviceName: string;
}

export interface JellyfinAudioItem {
  Id: string;
  Name: string;
  Album?: string;
  AlbumId?: string;
  RunTimeTicks?: number;
  ProductionYear?: number;
  Genres?: string[];
  ArtistItems?: { Id: string; Name: string }[];
  Artists?: string[];
  ImageTags?: { Primary?: string };
  UserData?: {
    PlayCount?: number;
    LastPlayedDate?: string;
  };
}

const artBlobCache = new Map<string, string>();
const artInFlight = new Map<string, Promise<string | null>>();

export function normalizePlaybackReportingPayload(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) {
    return data as Record<string, unknown>[];
  }
  if (!data || typeof data !== "object") return [];
  const obj = data as { colums?: string[]; columns?: string[]; results?: unknown[] };
  const columns = obj.colums ?? obj.columns ?? [];
  const results = obj.results ?? [];
  const rows: Record<string, unknown>[] = [];
  for (const row of results) {
    if (Array.isArray(row) && columns.length) {
      const mapped: Record<string, unknown> = {};
      columns.forEach((col, i) => {
        mapped[col] = row[i];
      });
      rows.push(mapped);
    } else if (row && typeof row === "object") {
      rows.push(row as Record<string, unknown>);
    }
  }
  return rows;
}

export async function probePlaybackReporting(
  creds: SessionCredentials
): Promise<{ available: boolean; reason?: string }> {
  try {
    const resp = await fetch(`${creds.serverUrl}/user_usage_stats/submit_custom_query`, {
      method: "POST",
      headers: buildJellyfinHeaders(creds.token),
      body: JSON.stringify({
        CustomQueryString: "SELECT ROWID FROM PlaybackActivity WHERE ItemType = 'Audio' LIMIT 1",
      }),
    });
    if (resp.ok) {
      return { available: true };
    }
    if (resp.status === 401 || resp.status === 403) {
      return {
        available: false,
        reason:
          "Playback Reporting requires Administrator privileges (or an Admin API key). Using native Jellyfin play counts instead.",
      };
    }
    if (resp.status === 404) {
      return {
        available: false,
        reason:
          "Playback Reporting plugin was not detected on this Jellyfin server. Install it and set retention to 1+ year or Forever for full timestamped stats.",
      };
    }
    return {
      available: false,
      reason: `Playback Reporting returned HTTP ${resp.status}. Falling back to native Jellyfin stats.`,
    };
  } catch {
    return {
      available: false,
      reason: "Could not query Playback Reporting plugin. Falling back to native Jellyfin stats.",
    };
  }
}

export async function fetchPlaybackReportingBatch(
  creds: SessionCredentials,
  lastRowId: number,
  batchSize = 500
): Promise<PlaybackReportingRow[]> {
  // Scope strictly to the authenticated userId
  const safeUserId = creds.userId.replace(/[^a-zA-Z0-9-]/g, "");
  const sql = `
SELECT
  ROWID AS row_id,
  DateCreated,
  UserId,
  ItemId,
  ItemName,
  PlayDuration,
  ClientName,
  DeviceName
FROM PlaybackActivity
WHERE ItemType = 'Audio'
  AND (UserId = '${safeUserId}' OR REPLACE(UserId, '-', '') = '${safeUserId.replace(/-/g, "")}')
  AND ROWID > ${Math.floor(lastRowId)}
ORDER BY ROWID ASC
LIMIT ${Math.floor(batchSize)}
`.trim();

  const resp = await fetch(`${creds.serverUrl}/user_usage_stats/submit_custom_query`, {
    method: "POST",
    headers: buildJellyfinHeaders(creds.token),
    body: JSON.stringify({ CustomQueryString: sql }),
  });

  if (!resp.ok) {
    throw new Error(`Playback Reporting query failed (${resp.status})`);
  }
  const raw = await resp.json();
  const rows = normalizePlaybackReportingPayload(raw);
  return rows.map((r) => ({
    row_id: Number(r.row_id ?? r.ROWID ?? 0),
    DateCreated: String(r.DateCreated ?? ""),
    UserId: String(r.UserId ?? ""),
    ItemId: String(r.ItemId ?? ""),
    ItemName: String(r.ItemName ?? "Unknown Track"),
    PlayDuration: Number(r.PlayDuration ?? 0),
    ClientName: String(r.ClientName ?? "Unknown"),
    DeviceName: String(r.DeviceName ?? "Unknown"),
  }));
}

export async function fetchItemsByIds(
  creds: SessionCredentials,
  itemIds: string[]
): Promise<JellyfinAudioItem[]> {
  if (!itemIds.length) return [];
  const results: JellyfinAudioItem[] = [];
  const chunkSize = 50;
  for (let i = 0; i < itemIds.length; i += chunkSize) {
    const chunk = itemIds.slice(i, i + chunkSize);
    const params = new URLSearchParams({
      Ids: chunk.join(","),
      Fields: "Genres,ArtistItems,ProductionYear,RunTimeTicks,UserData",
    });
    const resp = await fetch(
      `${creds.serverUrl}/Users/${encodeURIComponent(creds.userId)}/Items?${params.toString()}`,
      { headers: buildJellyfinHeaders(creds.token) }
    );
    if (!resp.ok) continue;
    const data = await resp.json();
    if (Array.isArray(data?.Items)) {
      results.push(...(data.Items as JellyfinAudioItem[]));
    }
  }
  return results;
}

export async function fetchNativePlayedAudioItems(
  creds: SessionCredentials,
  maxItems = 2000
): Promise<JellyfinAudioItem[]> {
  const items: JellyfinAudioItem[] = [];
  const pageSize = 200;
  let startIndex = 0;

  while (items.length < maxItems) {
    const params = new URLSearchParams({
      IncludeItemTypes: "Audio",
      Recursive: "true",
      Fields: "Genres,ArtistItems,ProductionYear,RunTimeTicks,UserData",
      SortBy: "PlayCount,DatePlayed",
      SortOrder: "Descending",
      Filters: "IsPlayed",
      StartIndex: String(startIndex),
      Limit: String(pageSize),
    });

    const resp = await fetch(
      `${creds.serverUrl}/Users/${encodeURIComponent(creds.userId)}/Items?${params.toString()}`,
      { headers: buildJellyfinHeaders(creds.token) }
    );
    if (!resp.ok) {
      throw new Error(`Failed to fetch Jellyfin library items (${resp.status})`);
    }
    const data = await resp.json();
    const batch = (data?.Items ?? []) as JellyfinAudioItem[];
    items.push(...batch);
    if (batch.length < pageSize) break;
    startIndex += pageSize;
  }

  return items;
}

export async function fetchArtworkBlobUrl(
  creds: SessionCredentials,
  itemId: string
): Promise<string | null> {
  const cacheKey = `${creds.serverUrl}::${itemId}`;
  const cached = artBlobCache.get(cacheKey);
  if (cached) return cached;

  const existing = artInFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      const resp = await fetch(
        `${creds.serverUrl}/Items/${encodeURIComponent(itemId)}/Images/Primary?maxWidth=400&quality=85`,
        { headers: buildJellyfinHeaders(creds.token) }
      );
      if (!resp.ok) return null;
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      artBlobCache.set(cacheKey, url);
      return url;
    } catch {
      return null;
    } finally {
      artInFlight.delete(cacheKey);
    }
  })();

  artInFlight.set(cacheKey, task);
  return task;
}

export function clearArtworkCache(): void {
  for (const url of artBlobCache.values()) {
    URL.revokeObjectURL(url);
  }
  artBlobCache.clear();
}

export function getAudioStreamUrl(creds: SessionCredentials, itemId: string): string {
  const params = new URLSearchParams({
    UserId: creds.userId,
    api_key: creds.token,
    Container: "opus,webm|opus,mp3,aac,m4a|aac,flac,wav",
    TranscodingContainer: "ts",
    TranscodingProtocol: "hls",
    AudioCodec: "aac",
  });
  return `${creds.serverUrl}/Audio/${encodeURIComponent(itemId)}/universal?${params.toString()}`;
}
