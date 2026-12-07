import { FormEvent, useState } from "react";
import { AlertTriangle, ChevronDown, Disc3, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { api, UserProfile } from "../api";
import {
  fetchUsersWithApiKey,
  isMixedContentRisk,
  JellyfinUserSummary,
  normalizeServerUrl,
} from "../providers/jellyfinAuth";

interface Props {
  onLogin: (user: UserProfile) => void;
}

export function LoginPage({ onLogin }: Props) {
  const [serverUrl, setServerUrl] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [useApiKey, setUseApiKey] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [apiUsers, setApiUsers] = useState<JellyfinUserSummary[]>([]);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const normalizedPreview = serverUrl.trim() ? normalizeServerUrl(serverUrl) : "";
  const mixedContent = normalizedPreview ? isMixedContentRisk(normalizedPreview) : false;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (useApiKey) {
        if (apiUsers.length === 0) {
          const users = await fetchUsersWithApiKey(serverUrl, apiKey);
          if (users.length > 1 && !selectedUserId) {
            setApiUsers(users);
            setSelectedUserId((users.find((u) => u.Policy?.IsAdministrator) ?? users[0]).Id);
            setLoading(false);
            return;
          }
          const target = users.find((u) => u.Id === selectedUserId) ?? users[0];
          const profile = await api.loginWithApiKey(serverUrl, apiKey, remember, target);
          onLogin(profile);
        } else {
          const target = apiUsers.find((u) => u.Id === selectedUserId);
          const profile = await api.loginWithApiKey(serverUrl, apiKey, remember, target);
          onLogin(profile);
        }
      } else {
        const profile = await api.loginWithServer(serverUrl, username, password, remember);
        onLogin(profile);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative min-h-[100dvh] flex items-center justify-center bg-surface-950 px-4 py-10 overflow-hidden">
      <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[520px] h-[320px] rounded-full bg-violet-600/15 blur-3xl" />

      <div className="relative w-full max-w-md rounded-3xl bg-surface-900/90 backdrop-blur-xl border border-white/[0.08] p-7 sm:p-8 shadow-2xl space-y-5">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-violet-600 via-fuchsia-600 to-amber-500 flex items-center justify-center shadow-lg shadow-violet-950/60">
            <Disc3 className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-white">
              JellyWrap
            </h1>
            <p className="text-sm text-zinc-400">Connect directly to your Jellyfin server</p>
          </div>
        </div>

        {/* Privacy guarantee */}
        <div className="rounded-2xl bg-emerald-950/30 border border-emerald-500/25 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-emerald-200/90 leading-relaxed">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>
            <strong>100% client-side &amp; private:</strong> Your server URL, credentials, and
            listening data are never sent to or stored anywhere outside your own device.
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">
              Jellyfin Server URL
            </label>
            <input
              type="url"
              required
              value={serverUrl}
              onChange={(e) => {
                setServerUrl(e.target.value);
                setApiUsers([]);
              }}
              className="w-full rounded-xl bg-surface-850 border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
              placeholder="https://jellyfin.yourdomain.com"
            />
          </div>

          {mixedContent && (
            <div className="rounded-2xl bg-amber-950/40 border border-amber-500/30 p-3.5 text-xs text-amber-200 space-y-1.5 leading-relaxed">
              <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                HTTP Server on HTTPS Page (Mixed Content)
              </div>
              <p>
                Browsers block requests from HTTPS pages (like GitHub Pages) to local{" "}
                <code>http://</code> LAN addresses. Use your <code>https://</code> reverse-proxy
                URL, download the{" "}
                <a
                  href="https://github.com/HoldenStill/JellyWrap-Web/releases/latest"
                  target="_blank"
                  rel="noreferrer"
                  className="underline text-amber-100 hover:text-white"
                >
                  one-click portable launcher
                </a>
                , or self-host the full Docker stack from{" "}
                <a
                  href="https://github.com/HoldenStill/JellyWrap"
                  target="_blank"
                  rel="noreferrer"
                  className="underline text-amber-100 hover:text-white"
                >
                  HoldenStill/JellyWrap
                </a>
                .
              </p>
            </div>
          )}

          {!useApiKey ? (
            <>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">Username</label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-xl bg-surface-850 border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                  placeholder="jellyfin username"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">Password</label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl bg-surface-850 border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                  placeholder="••••••••"
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Revocable Jellyfin API Key
                </label>
                <input
                  type="password"
                  required
                  value={apiKey}
                  onChange={(e) => {
                    setApiKey(e.target.value);
                    setApiUsers([]);
                  }}
                  className="w-full rounded-xl bg-surface-850 border border-white/10 px-3.5 py-2.5 text-sm font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                  placeholder="Paste API key from Dashboard → API Keys"
                />
              </div>
              {apiUsers.length > 1 && (
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Select Profile
                  </label>
                  <select
                    value={selectedUserId}
                    onChange={(e) => setSelectedUserId(e.target.value)}
                    className="w-full rounded-xl bg-surface-850 border border-white/10 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-violet-500"
                  >
                    {apiUsers.map((u) => (
                      <option key={u.Id} value={u.Id}>
                        {u.Name} {u.Policy?.IsAdministrator ? "(Admin)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="w-3.5 h-3.5 accent-violet-600 rounded"
              />
              Remember on this device
            </label>

            <button
              type="button"
              onClick={() => {
                setUseApiKey((v) => !v);
                setError(null);
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-violet-300 hover:text-violet-200"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {useApiKey ? "Use username & password" : "Use API key instead"}
              <ChevronDown
                className={`w-3 h-3 transition-transform ${useApiKey ? "rotate-180" : ""}`}
              />
            </button>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-950/50 border border-rose-500/30 px-3.5 py-2.5 text-sm text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="pressable w-full rounded-xl bg-gradient-to-r from-violet-600 to-rose-500 hover:from-violet-500 hover:to-rose-400 py-3 text-sm font-semibold text-white shadow-lg shadow-violet-950/50 disabled:opacity-50"
          >
            {loading
              ? "Connecting & syncing..."
              : useApiKey && apiUsers.length > 1
                ? "Continue with Selected User"
                : "Sign in & Sync"}
          </button>
        </form>

        {/* Playback Reporting & Retention Recommendation */}
        <div className="rounded-2xl bg-surface-850/80 border border-white/[0.06] p-3.5 text-xs text-zinc-400 space-y-1.5 leading-relaxed">
          <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
            <Lock className="w-3.5 h-3.5 text-violet-400" />
            For the most accurate Wrapped stats
          </div>
          <p>
            An <strong>Admin account</strong> or <strong>revocable API key</strong> paired with
            Jellyfin&apos;s <strong>Playback Reporting</strong> plugin is recommended for full
            timestamps, heatmaps, and streaks. Set Playback Reporting&apos;s data retention to{" "}
            <strong>at least 1 year (or Forever)</strong> instead of the 3-month default.
          </p>
          <p className="text-zinc-500">
            <strong>App &amp; Local Options:</strong> Install as a standalone{" "}
            <strong>PWA</strong> from your browser&apos;s address bar, download the{" "}
            <a
              href="https://github.com/HoldenStill/JellyWrap-Web/releases/latest"
              target="_blank"
              rel="noreferrer"
              className="underline text-zinc-300 hover:text-white"
            >
              one-click portable binary
            </a>{" "}
            for <code>http://</code> LAN servers, or{" "}
            <a
              href="https://github.com/HoldenStill/JellyWrap"
              target="_blank"
              rel="noreferrer"
              className="underline text-zinc-300 hover:text-white"
            >
              self-host via Docker
            </a>{" "}
            for Partner Blend &amp; Last.fm import.
          </p>
        </div>
      </div>
    </div>
  );
}
