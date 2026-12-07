interface ChromeLanguageModelStatic {
  availability?: () => Promise<string>;
  create: (opts?: { systemPrompt?: string }) => Promise<{
    prompt: (text: string) => Promise<string>;
    destroy?: () => void;
  }>;
}

declare global {
  interface Window {
    LanguageModel?: ChromeLanguageModelStatic;
  }
}

export async function isChromeAiAvailable(): Promise<boolean> {
  if (typeof window === "undefined" || !window.LanguageModel) return false;
  try {
    if (typeof window.LanguageModel.availability === "function") {
      const status = await window.LanguageModel.availability();
      return status === "available" || status === "readily" || status === "downloadable";
    }
    return true;
  } catch {
    return false;
  }
}

export async function promptChromeAi(
  systemPrompt: string,
  userPrompt: string
): Promise<string> {
  if (!window.LanguageModel) {
    throw new Error("Chrome Built-in AI (window.LanguageModel) is not available in this browser.");
  }
  const session = await window.LanguageModel.create({ systemPrompt });
  try {
    return await session.prompt(userPrompt);
  } finally {
    session.destroy?.();
  }
}
