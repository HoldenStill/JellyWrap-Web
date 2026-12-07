import { SessionCredentials } from "./types";

const SESSION_KEY = "jellywrap_web_session";
const DEVICE_ID_KEY = "jellywrap_web_device_id";

function getClientHeader(token?: string): string {
  let deviceId = localStorage.getItem(DEVICE_ID_KEY);
  if (!deviceId) {
    deviceId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `jw-${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(DEVICE_ID_KEY, deviceId);
  }
  const base = `MediaBrowser Client="JellyWrap Web", Device="Browser", DeviceId="${deviceId}", Version="0.1.0"`;
  return token ? `${base}, Token="${token}"` : base;
}

export function buildJellyfinHeaders(token?: string): Record<string, string> {
  const auth = getClientHeader(token);
  const headers: Record<string, string> = {
    Authorization: auth,
    "X-Emby-Authorization": auth,
    "Content-Type": "application/json",
  };
  if (token) {
    headers["X-Emby-Token"] = token;
  }
  return headers;
}

export function normalizeServerUrl(raw: string): string {
  let trimmed = raw.trim().replace(/\/+$/, "");
  if (trimmed && !/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  return trimmed;
}

export function isMixedContentRisk(serverUrl: string): boolean {
  if (typeof window === "undefined") return false;
  if (window.location.protocol !== "https:") return false;
  try {
    const parsed = new URL(serverUrl);
    if (parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    return host !== "localhost" && host !== "127.0.0.1" && host !== "[::1]";
  } catch {
    return false;
  }
}

export function getStoredSession(): SessionCredentials | null {
  try {
    const raw =
      sessionStorage.getItem(SESSION_KEY) ?? localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SessionCredentials;
  } catch {
    return null;
  }
}

export function saveStoredSession(creds: SessionCredentials): void {
  sessionStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(SESSION_KEY);
  const serialized = JSON.stringify(creds);
  if (creds.remember) {
    localStorage.setItem(SESSION_KEY, serialized);
  } else {
    sessionStorage.setItem(SESSION_KEY, serialized);
  }
}

export function clearStoredSession(): void {
  sessionStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(SESSION_KEY);
}

export async function authenticateByName(
  rawUrl: string,
  username: string,
  password: string,
  remember: boolean
): Promise<SessionCredentials> {
  const serverUrl = normalizeServerUrl(rawUrl);
  let resp: Response;
  try {
    resp = await fetch(`${serverUrl}/Users/AuthenticateByName`, {
      method: "POST",
      headers: buildJellyfinHeaders(),
      body: JSON.stringify({ Username: username.trim(), Pw: password }),
    });
  } catch (err) {
    if (isMixedContentRisk(serverUrl)) {
      throw new Error(
        "Browser blocked HTTP connection from HTTPS page (Mixed Content). Use your HTTPS Jellyfin URL or run JellyWrap locally."
      );
    }
    throw new Error(
      `Could not reach ${serverUrl}. Check the URL, HTTPS certificate, and CORS settings. (${err instanceof Error ? err.message : "Network error"})`
    );
  }

  if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
    throw new Error("Invalid Jellyfin username or password.");
  }
  if (!resp.ok) {
    throw new Error(`Jellyfin returned ${resp.status} ${resp.statusText}`);
  }

  const data = await resp.json();
  const token: string | undefined = data?.AccessToken;
  const user = data?.User ?? {};
  const userId: string | undefined = user?.Id;

  if (!token || !userId) {
    throw new Error("Jellyfin response missing AccessToken or User.Id.");
  }

  const creds: SessionCredentials = {
    serverUrl,
    token,
    userId,
    username: user?.Name || username.trim(),
    displayName: user?.Name || username.trim(),
    isAdmin: Boolean(user?.Policy?.IsAdministrator),
    authMode: "password",
    remember,
    lastLoginAt: new Date().toISOString(),
  };
  saveStoredSession(creds);
  return creds;
}

export interface JellyfinUserSummary {
  Id: string;
  Name: string;
  Policy?: { IsAdministrator?: boolean };
}

export async function fetchUsersWithApiKey(
  rawUrl: string,
  apiKey: string
): Promise<JellyfinUserSummary[]> {
  const serverUrl = normalizeServerUrl(rawUrl);
  let resp: Response;
  try {
    resp = await fetch(`${serverUrl}/Users`, {
      headers: buildJellyfinHeaders(apiKey.trim()),
    });
  } catch (err) {
    if (isMixedContentRisk(serverUrl)) {
      throw new Error(
        "Browser blocked HTTP connection from HTTPS page (Mixed Content). Use your HTTPS Jellyfin URL or run JellyWrap locally."
      );
    }
    throw new Error(
      `Could not reach ${serverUrl}. (${err instanceof Error ? err.message : "Network error"})`
    );
  }
  if (resp.status === 401 || resp.status === 403) {
    throw new Error("API Key was rejected by Jellyfin (401/403).");
  }
  if (!resp.ok) {
    throw new Error(`Jellyfin returned ${resp.status} ${resp.statusText}`);
  }
  return (await resp.json()) as JellyfinUserSummary[];
}

export async function authenticateWithApiKey(
  rawUrl: string,
  apiKey: string,
  remember: boolean,
  targetUser?: JellyfinUserSummary
): Promise<SessionCredentials> {
  const serverUrl = normalizeServerUrl(rawUrl);
  const cleanKey = apiKey.trim();

  let user = targetUser;
  if (!user) {
    const users = await fetchUsersWithApiKey(serverUrl, cleanKey);
    if (!users.length) {
      throw new Error("No Jellyfin users returned for this API key.");
    }
    user = users.find((u) => u.Policy?.IsAdministrator) ?? users[0];
  }

  const creds: SessionCredentials = {
    serverUrl,
    token: cleanKey,
    userId: user.Id,
    username: user.Name,
    displayName: user.Name,
    isAdmin: Boolean(user.Policy?.IsAdministrator ?? true),
    authMode: "apikey",
    remember,
    lastLoginAt: new Date().toISOString(),
  };
  saveStoredSession(creds);
  return creds;
}

export async function logoutSession(creds: SessionCredentials | null): Promise<void> {
  clearStoredSession();
  if (!creds || creds.authMode === "apikey") return;
  try {
    await fetch(`${creds.serverUrl}/Sessions/Logout`, {
      method: "POST",
      headers: buildJellyfinHeaders(creds.token),
    });
  } catch {
    // Best-effort revocation; local session is already cleared.
  }
}
