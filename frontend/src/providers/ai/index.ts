import { saveDataset, UserLibraryDataset } from "../localDb";
import { AiSettings, ArtistVibe } from "../types";
import { promptChromeAi } from "./chromeAi";
import { CONTROLLED_MOODS, inferDeterministicVibe } from "./deterministicVibes";
import {
  callOpenAiCompatibleChat,
  getCustomAiKey,
  getOpenRouterKey,
} from "./openrouterPkce";
import { promptWebLlm } from "./webLlm";

const SYSTEM_PROMPT = `You are a musicologist tagging artists for a music analytics app.
Respond ONLY with valid JSON matching:
{"artists":[{"artist_id":1,"moods":["atmospheric"],"subgenres":["indie rock"],"energy":3,"valence":3,"vibe_summary":"short 4-8 word summary"}]}
Allowed moods: ${CONTROLLED_MOODS.join(", ")}.
energy and valence must be integers 1..5.`;

function extractJsonObject(raw: string): { artists?: Record<string, unknown>[] } {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("LLM did not return a JSON object.");
  }
  return JSON.parse(raw.slice(start, end + 1));
}

export async function tagArtistsWithAi(
  dataset: UserLibraryDataset,
  aiSettings: AiSettings,
  onProgress?: (msg: string) => void
): Promise<{ taggedCount: number; modelUsed: string }> {
  const untagged = dataset.artists.filter((a) => !dataset.artistVibes[a.id]);
  if (untagged.length === 0) {
    return { taggedCount: 0, modelUsed: aiSettings.mode };
  }

  if (aiSettings.mode === "deterministic") {
    for (const artist of untagged) {
      dataset.artistVibes[artist.id] = inferDeterministicVibe(artist, dataset.tracks);
    }
    await saveDataset(dataset);
    return { taggedCount: untagged.length, modelUsed: "deterministic-metadata" };
  }

  const batch = untagged.slice(0, 25);
  const payload = batch.map((a) => {
    const artistTracks = dataset.tracks.filter((t) => t.artistIds.includes(a.id)).slice(0, 5);
    const genres = Array.from(new Set(artistTracks.flatMap((t) => t.genres)));
    const albums = Array.from(new Set(artistTracks.map((t) => t.albumName).filter(Boolean)));
    const years = Array.from(
      new Set(artistTracks.map((t) => t.releaseYear).filter((y): y is number => Boolean(y)))
    );
    return { artist_id: a.id, name: a.name, genres, albums, years };
  });

  const userPrompt = `Tag these artists:\n${JSON.stringify(payload)}`;
  let rawText = "";
  let modelUsed: string = aiSettings.mode;

  if (aiSettings.mode === "openrouter") {
    const key = getOpenRouterKey();
    if (!key) throw new Error("Connect OpenRouter first in AI options.");
    modelUsed = aiSettings.openrouterModel || "google/gemini-2.5-flash";
    onProgress?.(`Tagging ${batch.length} artists via OpenRouter (${modelUsed})...`);
    rawText = await callOpenAiCompatibleChat({
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: key,
      model: modelUsed,
      systemPrompt: SYSTEM_PROMPT,
      userPrompt,
    });
  } else if (aiSettings.mode === "custom_openai") {
    modelUsed = aiSettings.customModel || "llama3.2";
    onProgress?.(`Tagging ${batch.length} artists via ${aiSettings.customBaseUrl}...`);
    rawText = await callOpenAiCompatibleChat({
      baseUrl: aiSettings.customBaseUrl,
      apiKey: getCustomAiKey() || undefined,
      model: modelUsed,
      systemPrompt: SYSTEM_PROMPT,
      userPrompt,
    });
  } else if (aiSettings.mode === "chrome_ai") {
    modelUsed = "chrome-prompt-api";
    onProgress?.(`Tagging ${batch.length} artists via Chrome Built-in AI...`);
    rawText = await promptChromeAi(SYSTEM_PROMPT, userPrompt);
  } else if (aiSettings.mode === "webllm") {
    modelUsed = aiSettings.webllmModel;
    rawText = await promptWebLlm(
      aiSettings.webllmModel,
      SYSTEM_PROMPT,
      userPrompt,
      onProgress
    );
  }

  const parsed = extractJsonObject(rawText);
  const validMoods = new Set<string>(CONTROLLED_MOODS);
  let taggedCount = 0;

  for (const item of parsed.artists ?? []) {
    const artistId = Number(item.artist_id);
    if (!artistId) continue;
    const moods = Array.isArray(item.moods)
      ? item.moods.map(String).filter((m) => validMoods.has(m))
      : ["atmospheric"];
    const subgenres = Array.isArray(item.subgenres)
      ? item.subgenres.map(String).slice(0, 4)
      : [];
    const vibe: ArtistVibe = {
      artistId,
      moods: moods.length ? moods : ["atmospheric"],
      subgenres,
      energy: Math.max(1, Math.min(5, Math.round(Number(item.energy) || 3))),
      valence: Math.max(1, Math.min(5, Math.round(Number(item.valence) || 3))),
      vibeSummary: String(item.vibe_summary || "eclectic sound"),
      modelUsed,
      taggedAt: new Date().toISOString(),
    };
    dataset.artistVibes[artistId] = vibe;
    taggedCount += 1;
  }

  await saveDataset(dataset);
  return { taggedCount, modelUsed };
}
