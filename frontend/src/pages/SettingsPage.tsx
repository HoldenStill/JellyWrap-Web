import { FormEvent, useEffect, useState } from "react";
import {
  ChevronDown,
  Cpu,
  Download,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { api, UserProfile } from "../api";
import { isChromeAiAvailable } from "../providers/ai/chromeAi";
import {
  clearOpenRouterKey,
  getCustomAiKey,
  getOpenRouterKey,
  setCustomAiKey,
  setOpenRouterKey,
  startOpenRouterPkce,
} from "../providers/ai/openrouterPkce";
import { isWebGpuSupported, WEBLLM_MODELS } from "../providers/ai/webLlm";
import { DEFAULT_AI_SETTINGS } from "../providers/localDb";
import type { AiProviderMode, AiSettings, SyncMetadata } from "../providers/types";

interface Props {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
}

export function SettingsPage({ user, onUserUpdated }: Props) {
  const [timezone, setTimezone] = useState(user.timezone);
  const [minPlaySec, setMinPlaySec] = useState(user.min_play_sec);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [syncMeta, setSyncMeta] = useState<SyncMetadata | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [dataMsg, setDataMsg] = useState<string | null>(null);

  const [aiOpen, setAiOpen] = useState(false);
  const [aiSettings, setAiSettings] = useState<AiSettings>(DEFAULT_AI_SETTINGS);
  const [openrouterConnected, setOpenrouterConnected] = useState(Boolean(getOpenRouterKey()));
  const [manualOrKey, setManualOrKey] = useState(getOpenRouterKey() ?? "");
  const [customKey, setCustomKey] = useState(getCustomAiKey());
  const [chromeAiReady, setChromeAiReady] = useState(false);
  const [webGpuReady] = useState(isWebGpuSupported());
  const [aiRunning, setAiRunning] = useState(false);
  const [aiProgress, setAiProgress] = useState<string | null>(null);

  useEffect(() => {
    api.getSyncMeta().then(setSyncMeta).catch(() => {});
    api.getAiSettings().then(setAiSettings).catch(() => {});
    isChromeAiAvailable().then(setChromeAiReady).catch(() => {});
  }, []);

  async function savePrefs(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      await api.updatePreferences({
        timezone,
        min_play_sec: Number(minPlaySec),
      });
      onUserUpdated({
        ...user,
        timezone,
        min_play_sec: Number(minPlaySec),
      });
      setStatusMsg("Preferences saved locally.");
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  async function handleSync(full = false) {
    setSyncing(true);
    setDataMsg(null);
    try {
      const meta = await api.syncNow(full);
      setSyncMeta(meta);
      setDataMsg(
        meta.tier === "playback_reporting"
          ? "Synced from Playback Reporting."
          : "Synced using native Jellyfin play counts."
      );
    } catch (err) {
      setDataMsg(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  }

  async function handleExportJson() {
    const json = await api.exportSnapshot();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `jellywrap-backup-${user.username}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setDataMsg("Exported local backup JSON.");
  }

  async function handleImportJson(file: File | null) {
    if (!file) return;
    try {
      const text = await file.text();
      await api.importSnapshot(text);
      setSyncMeta(await api.getSyncMeta());
      setDataMsg("Imported snapshot JSON into local browser storage.");
    } catch (err) {
      setDataMsg(err instanceof Error ? err.message : "Import failed");
    }
  }

  async function handleClearCache() {
    await api.clearLocalData();
    setSyncMeta(await api.getSyncMeta());
    setDataMsg("Cleared local IndexedDB cache for this account.");
  }

  async function updateAiMode(mode: AiProviderMode) {
    const next = { ...aiSettings, mode };
    setAiSettings(next);
    await api.saveAiSettings(next);
  }

  async function saveAiConfig() {
    if (aiSettings.mode === "openrouter" && manualOrKey) {
      setOpenRouterKey(manualOrKey);
      setOpenrouterConnected(true);
    }
    if (aiSettings.mode === "custom_openai") {
      setCustomAiKey(customKey);
    }
    await api.saveAiSettings(aiSettings);
    setAiProgress("AI settings saved.");
  }

  async function runTagging() {
    setAiRunning(true);
    setAiProgress("Preparing artist batch...");
    try {
      await saveAiConfig();
      const res = await api.runAiTagging((msg) => setAiProgress(msg));
      setAiProgress(
        res.taggedCount > 0
          ? `Tagged ${res.taggedCount} artists using ${res.modelUsed}.`
          : "All artists are already tagged."
      );
    } catch (err) {
      setAiProgress(err instanceof Error ? err.message : "AI tagging failed");
    } finally {
      setAiRunning(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      {/* Listening Preferences */}
      <form
        onSubmit={savePrefs}
        className="rounded-2xl bg-surface-900 border border-white/[0.07] p-5 sm:p-6 space-y-4"
      >
        <h2 className="font-display text-lg font-bold text-white">Listening Preferences</h2>

        <div>
          <label className="block text-xs font-medium text-zinc-300 mb-1.5">
            Display Timezone (IANA)
          </label>
          <input
            type="text"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="w-full rounded-xl bg-surface-850 border border-white/10 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-violet-500"
            placeholder="America/Chicago"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-300 mb-1.5">
            Minimum Qualified Play (seconds)
          </label>
          <input
            type="number"
            min={0}
            max={3600}
            value={minPlaySec}
            onChange={(e) => setMinPlaySec(Number(e.target.value))}
            className="w-full rounded-xl bg-surface-850 border border-white/10 px-3.5 py-2.5 text-sm font-mono text-white focus:outline-none focus:border-violet-500"
          />
        </div>

        {statusMsg && <p className="text-sm text-violet-300">{statusMsg}</p>}

        <button
          type="submit"
          disabled={saving}
          className="pressable px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-sm font-semibold text-white disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save Preferences"}
        </button>
      </form>

      {/* Data Sync & Local Snapshots */}
      <div className="rounded-2xl bg-surface-900 border border-white/[0.07] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-white">Local Data &amp; Backups</h2>
          {syncMeta && (
            <span
              className={`text-xs font-medium px-2.5 py-1 rounded-full border ${
                syncMeta.tier === "playback_reporting"
                  ? "bg-emerald-950/50 border-emerald-500/30 text-emerald-300"
                  : "bg-amber-950/50 border-amber-500/30 text-amber-300"
              }`}
            >
              {syncMeta.tier === "playback_reporting" ? "Playback Reporting" : "Native Fallback"}
            </span>
          )}
        </div>

        <p className="text-xs text-zinc-400 leading-relaxed">
          All synced play history is cached locally in your browser&apos;s IndexedDB. Export a JSON
          backup periodically so your history stays safe even if Playback Reporting prunes older
          events.
        </p>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={syncing}
            onClick={() => handleSync(false)}
            className="pressable inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-800 hover:bg-zinc-700 text-xs font-semibold text-white disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing..." : "Sync Now"}
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="pressable inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-800 hover:bg-zinc-700 text-xs font-semibold text-white"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON Backup
          </button>

          <label className="pressable inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-800 hover:bg-zinc-700 text-xs font-semibold text-white cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            Import JSON
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => handleImportJson(e.target.files?.[0] ?? null)}
            />
          </label>

          <button
            type="button"
            onClick={handleClearCache}
            className="pressable inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-950/50 hover:bg-rose-900/50 border border-rose-500/25 text-xs font-semibold text-rose-200"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Cache
          </button>
        </div>

        {dataMsg && <p className="text-xs text-violet-300">{dataMsg}</p>}
      </div>

      {/* Collapsible AI Options for Tagging */}
      <div className="rounded-2xl bg-surface-900 border border-white/[0.07] overflow-hidden">
        <button
          type="button"
          onClick={() => setAiOpen((o) => !o)}
          className="w-full px-5 sm:px-6 py-4 flex items-center justify-between gap-3 text-left hover:bg-surface-850/60"
        >
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-violet-400" />
            <div>
              <div className="font-display text-base font-bold text-white">
                AI options for tagging
              </div>
              <div className="text-xs text-zinc-400">
                Optional vibe &amp; mood tagging (currently:{" "}
                <span className="text-zinc-200 font-medium">{aiSettings.mode}</span>)
              </div>
            </div>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-zinc-400 transition-transform ${aiOpen ? "rotate-180" : ""}`}
          />
        </button>

        {aiOpen && (
          <div className="px-5 sm:px-6 pb-6 pt-2 border-t border-white/[0.06] space-y-4">
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                Tagging Provider
              </label>
              <select
                value={aiSettings.mode}
                onChange={(e) => updateAiMode(e.target.value as AiProviderMode)}
                className="w-full rounded-xl bg-surface-850 border border-white/10 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-violet-500"
              >
                <option value="deterministic">
                  Built-in Genre &amp; Metadata Mapping (Zero setup, offline)
                </option>
                <option value="openrouter">OpenRouter (OAuth PKCE / Free or BYOK models)</option>
                <option value="custom_openai">
                  Custom OpenAI-Compatible Endpoint (Local Ollama, LM Studio, etc.)
                </option>
                <option value="chrome_ai">
                  Chrome Built-in AI (Gemini Nano — local, zero download)
                </option>
                <option value="webllm">
                  WebLLM In-Browser Model (WebGPU — downloads model weights locally)
                </option>
              </select>
            </div>

            {aiSettings.mode === "openrouter" && (
              <div className="space-y-3 rounded-xl bg-surface-850/70 border border-white/[0.06] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-zinc-300">
                    {openrouterConnected
                      ? "OpenRouter account connected."
                      : "Connect via OpenRouter OAuth PKCE (supports :free models) or paste a key."}
                  </span>
                  {!openrouterConnected ? (
                    <button
                      type="button"
                      onClick={() => startOpenRouterPkce()}
                      className="pressable px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white"
                    >
                      Connect OpenRouter
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        clearOpenRouterKey();
                        setManualOrKey("");
                        setOpenrouterConnected(false);
                      }}
                      className="pressable px-3 py-1.5 rounded-lg bg-surface-800 text-xs text-zinc-300 hover:text-white"
                    >
                      Disconnect
                    </button>
                  )}
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    OpenRouter API Key (optional manual override)
                  </label>
                  <input
                    type="password"
                    value={manualOrKey}
                    onChange={(e) => setManualOrKey(e.target.value)}
                    placeholder="sk-or-v1-..."
                    className="w-full rounded-lg bg-surface-900 border border-white/10 px-3 py-2 text-xs font-mono text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Model ID</label>
                  <input
                    type="text"
                    value={aiSettings.openrouterModel}
                    onChange={(e) =>
                      setAiSettings({ ...aiSettings, openrouterModel: e.target.value })
                    }
                    placeholder="google/gemini-2.5-flash"
                    className="w-full rounded-lg bg-surface-900 border border-white/10 px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
              </div>
            )}

            {aiSettings.mode === "custom_openai" && (
              <div className="space-y-3 rounded-xl bg-surface-850/70 border border-white/[0.06] p-4">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Base URL</label>
                  <input
                    type="url"
                    value={aiSettings.customBaseUrl}
                    onChange={(e) =>
                      setAiSettings({ ...aiSettings, customBaseUrl: e.target.value })
                    }
                    placeholder="http://localhost:11434/v1"
                    className="w-full rounded-lg bg-surface-900 border border-white/10 px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Model</label>
                  <input
                    type="text"
                    value={aiSettings.customModel}
                    onChange={(e) =>
                      setAiSettings({ ...aiSettings, customModel: e.target.value })
                    }
                    placeholder="llama3.2"
                    className="w-full rounded-lg bg-surface-900 border border-white/10 px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    API Key (optional for local Ollama)
                  </label>
                  <input
                    type="password"
                    value={customKey}
                    onChange={(e) => setCustomKey(e.target.value)}
                    className="w-full rounded-lg bg-surface-900 border border-white/10 px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
              </div>
            )}

            {aiSettings.mode === "chrome_ai" && (
              <div className="rounded-xl bg-surface-850/70 border border-white/[0.06] p-4 text-xs text-zinc-300 space-y-1">
                <div className="font-semibold text-white flex items-center gap-1.5">
                  <Cpu className="w-4 h-4 text-cyan-400" />
                  Chrome Built-in AI (Prompt API)
                </div>
                <p>
                  Status:{" "}
                  {chromeAiReady ? (
                    <span className="text-emerald-400 font-semibold">Available in this browser</span>
                  ) : (
                    <span className="text-amber-300 font-semibold">
                      Not detected (requires supported Chrome desktop with Built-in AI enabled)
                    </span>
                  )}
                </p>
              </div>
            )}

            {aiSettings.mode === "webllm" && (
              <div className="space-y-3 rounded-xl bg-surface-850/70 border border-white/[0.06] p-4">
                <div className="text-xs text-amber-200 font-semibold">
                  WebLLM runs locally in your browser via WebGPU.{" "}
                  <strong className="text-amber-100">
                    Selecting a model downloads large weights into browser cache and requires
                    substantial GPU/RAM memory.
                  </strong>
                </div>
                {!webGpuReady && (
                  <p className="text-xs text-rose-300">
                    WebGPU is not supported in this browser. Choose another provider.
                  </p>
                )}
                <div className="space-y-2">
                  {WEBLLM_MODELS.map((m) => (
                    <label
                      key={m.id}
                      className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer ${
                        aiSettings.webllmModel === m.id
                          ? "bg-violet-950/40 border-violet-500/50"
                          : "bg-surface-900/70 border-white/[0.06]"
                      }`}
                    >
                      <input
                        type="radio"
                        name="webllmModel"
                        checked={aiSettings.webllmModel === m.id}
                        onChange={() => setAiSettings({ ...aiSettings, webllmModel: m.id })}
                        className="mt-0.5 accent-violet-500"
                      />
                      <div className="text-xs space-y-0.5">
                        <div className="font-semibold text-white">{m.label}</div>
                        <div className="font-bold text-amber-300">
                          {m.downloadSize} · {m.memoryRequirement}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={saveAiConfig}
                className="pressable px-3.5 py-2 rounded-xl bg-surface-800 hover:bg-zinc-700 text-xs font-semibold text-white"
              >
                Save AI Settings
              </button>
              <button
                type="button"
                disabled={aiRunning}
                onClick={runTagging}
                className="pressable px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-rose-500 text-xs font-semibold text-white disabled:opacity-50"
              >
                {aiRunning ? "Tagging artists..." : "Tag Untagged Artists Now"}
              </button>
            </div>

            {aiProgress && <p className="text-xs text-violet-300">{aiProgress}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
