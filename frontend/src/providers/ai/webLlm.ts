export interface WebLlmModelOption {
  id: string;
  label: string;
  downloadSize: string;
  memoryRequirement: string;
}

export const WEBLLM_MODELS: WebLlmModelOption[] = [
  {
    id: "SmolLM2-360M-Instruct-q4f16_1-MLC",
    label: "SmolLM2 360M (Fastest)",
    downloadSize: "~250 MB download",
    memoryRequirement: "~600 MB VRAM / RAM",
  },
  {
    id: "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    label: "Llama 3.2 1B (Balanced)",
    downloadSize: "~700 MB download",
    memoryRequirement: "~1.5 GB VRAM / RAM",
  },
  {
    id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
    label: "Qwen 2.5 1.5B (Higher Quality)",
    downloadSize: "~1.0 GB download",
    memoryRequirement: "~2.0 GB VRAM / RAM",
  },
];

export function isWebGpuSupported(): boolean {
  return typeof navigator !== "undefined" && "gpu" in navigator;
}

export async function promptWebLlm(
  modelId: string,
  systemPrompt: string,
  userPrompt: string,
  onProgress?: (text: string) => void
): Promise<string> {
  if (!isWebGpuSupported()) {
    throw new Error("WebGPU is not supported in this browser/device.");
  }
  const webllm = await import("@mlc-ai/web-llm");
  const engine = await webllm.CreateMLCEngine(modelId, {
    initProgressCallback: (report) => {
      onProgress?.(report.text);
    },
  });
  try {
    const reply = await engine.chat.completions.create({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.2,
    });
    return String(reply.choices?.[0]?.message?.content ?? "");
  } finally {
    await engine.unload();
  }
}
