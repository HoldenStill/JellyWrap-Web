import { ArtistVibe, StoredArtist, StoredTrack } from "../types";

export const CONTROLLED_MOODS = [
  "melancholic",
  "energetic",
  "atmospheric",
  "aggressive",
  "warm",
  "nocturnal",
  "triumphant",
  "introspective",
  "groovy",
  "nostalgic",
] as const;

export const DEFAULT_WRAPPED_COPY: Record<string, { headline: string; subtext: string }> = {
  intro: {
    headline: "Your Year in Sound",
    subtext: "Every late-night rabbit hole, morning commute, and album on repeat.",
  },
  top_artist: {
    headline: "Your Unstoppable Obsession",
    subtext: "One artist defined your rotation more than anyone else.",
  },
  top_tracks: {
    headline: "The Heavy Rotation",
    subtext: "The five tracks you couldn't stop replaying.",
  },
  listening_clock: {
    headline: "Your Listening Persona",
    subtext: "When the music hits hardest in your daily rhythm.",
  },
  vibe_trajectory: {
    headline: "Your Sonic Aura",
    subtext: "How your energy and mood evolved across the period.",
  },
};

const GENRE_RULES: {
  pattern: RegExp;
  moods: string[];
  energy: number;
  valence: number;
}[] = [
  { pattern: /metal|punk|hardcore|industrial|thrash/i, moods: ["aggressive", "energetic"], energy: 5, valence: 2 },
  { pattern: /rock|alt|grunge|indie/i, moods: ["energetic", "nostalgic"], energy: 4, valence: 3 },
  { pattern: /electronic|edm|house|techno|trance|drum.*bass|synth/i, moods: ["energetic", "nocturnal"], energy: 4, valence: 4 },
  { pattern: /ambient|drone|chill|downtempo|shoegaze|dream/i, moods: ["atmospheric", "nocturnal"], energy: 2, valence: 3 },
  { pattern: /jazz|soul|r&b|funk|disco/i, moods: ["groovy", "warm"], energy: 3, valence: 4 },
  { pattern: /hip.?hop|rap|trap/i, moods: ["groovy", "energetic"], energy: 4, valence: 3 },
  { pattern: /folk|acoustic|singer|country|americana/i, moods: ["warm", "introspective"], energy: 2, valence: 3 },
  { pattern: /classical|soundtrack|score|piano|orchestral/i, moods: ["atmospheric", "triumphant"], energy: 2, valence: 3 },
  { pattern: /emo|sad|blues|dark/i, moods: ["melancholic", "introspective"], energy: 2, valence: 2 },
  { pattern: /pop|dance/i, moods: ["triumphant", "groovy"], energy: 4, valence: 4 },
];

export function inferDeterministicVibe(
  artist: StoredArtist,
  tracks: StoredTrack[]
): ArtistVibe {
  const genres: string[] = [];
  const years: number[] = [];
  for (const t of tracks) {
    if (t.artistIds.includes(artist.id)) {
      for (const g of t.genres) {
        if (g && !genres.includes(g)) genres.push(g);
      }
      if (t.releaseYear) years.push(t.releaseYear);
    }
  }

  const moodSet = new Set<string>();
  let energySum = 0;
  let valenceSum = 0;
  let matches = 0;

  for (const g of genres) {
    for (const rule of GENRE_RULES) {
      if (rule.pattern.test(g)) {
        rule.moods.forEach((m) => moodSet.add(m));
        energySum += rule.energy;
        valenceSum += rule.valence;
        matches += 1;
      }
    }
  }

  if (matches === 0) {
    moodSet.add("atmospheric");
    moodSet.add("introspective");
  }

  const energy = matches > 0 ? Math.max(1, Math.min(5, Math.round(energySum / matches))) : 3;
  const valence = matches > 0 ? Math.max(1, Math.min(5, Math.round(valenceSum / matches))) : 3;
  const moods = Array.from(moodSet).slice(0, 3);
  const subgenres = genres.slice(0, 4);
  const eraHint = years.length ? ` (${Math.min(...years)})` : "";
  const genreLabel = subgenres.length ? subgenres.slice(0, 2).join(" / ") : "eclectic sound";

  return {
    artistId: artist.id,
    moods,
    subgenres,
    energy,
    valence,
    vibeSummary: `${moods[0]} ${genreLabel}${eraHint}`,
    modelUsed: "deterministic-metadata",
    taggedAt: new Date().toISOString(),
  };
}
