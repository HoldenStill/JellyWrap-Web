const PKCE_VERIFIER_KEY = "jellywrap_openrouter_pkce_verifier";
const OPENROUTER_KEY_STORAGE = "jellywrap_openrouter_api_key";
const CUSTOM_KEY_STORAGE = "jellywrap_custom_ai_api_key";

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function createPkcePair(): Promise<{
  verifier: string;
  challenge: string;
}> {
  const randomBytes = crypto.getRandomValues(new Uint8Array(32));
  const verifier = base64UrlEncode(randomBytes);
  const encoded = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  const challenge = base64UrlEncode(new Uint8Array(digest));
  return { verifier, challenge };
}

export async function startOpenRouterPkce(): Promise<void> {
  const { verifier, challenge } = await createPkcePair();
  sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);
  const callbackUrl = window.location.origin + window.location.pathname;
  const authUrl =
    `https://openrouter.ai/auth?callback_url=${encodeURIComponent(callbackUrl)}` +
    `&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256`;
  window.location.href = authUrl;
}

export async function handleOpenRouterCallback(): Promise<boolean> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  if (!code) return false;

  const verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY);
  if (!verifier) return false;

  const resp = await fetch("https://openrouter.ai/api/v1/auth/keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code,
      code_verifier: verifier,
      code_challenge_method: "S256",
    }),
  });

  if (!resp.ok) {
    throw new Error(`OpenRouter OAuth exchange failed (${resp.status})`);
  }

  const data = await resp.json();
  if (!data?.key) {
    throw new Error("OpenRouter OAuth response missing API key.");
  }

  localStorage.setItem(OPENROUTER_KEY_STORAGE, String(data.key));
  sessionStorage.removeItem(PKCE_VERIFIER_KEY);
  window.history.replaceState({}, document.title, window.location.pathname);
  return true;
}

export function getOpenRouterKey(): string | null {
  return localStorage.getItem(OPENROUTER_KEY_STORAGE);
}

export function setOpenRouterKey(key: string): void {
  if (!key.trim()) {
    localStorage.removeItem(OPENROUTER_KEY_STORAGE);
  } else {
    localStorage.setItem(OPENROUTER_KEY_STORAGE, key.trim());
  }
}

export function clearOpenRouterKey(): void {
  localStorage.removeItem(OPENROUTER_KEY_STORAGE);
}

export function getCustomAiKey(): string {
  return localStorage.getItem(CUSTOM_KEY_STORAGE) ?? "";
}

export function setCustomAiKey(key: string): void {
  if (!key.trim()) {
    localStorage.removeItem(CUSTOM_KEY_STORAGE);
  } else {
    localStorage.setItem(CUSTOM_KEY_STORAGE, key.trim());
  }
}

export async function callOpenAiCompatibleChat(options: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
}): Promise<string> {
  const cleanBase = options.baseUrl.replace(/\/+$/, "");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (options.apiKey) {
    headers["Authorization"] = `Bearer ${options.apiKey}`;
  }
  const resp = await fetch(`${cleanBase}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: options.model,
      temperature: 0.2,
      messages: [
        { role: "system", content: options.systemPrompt },
        { role: "user", content: options.userPrompt },
      ],
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => resp.statusText);
    throw new Error(`LLM API error (${resp.status}): ${errText.slice(0, 200)}`);
  }
  const data = await resp.json();
  return String(data?.choices?.[0]?.message?.content ?? "");
}
