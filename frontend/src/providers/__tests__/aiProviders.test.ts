import { describe, expect, it } from "vitest";
import { inferDeterministicVibe } from "../ai/deterministicVibes";
import { createPkcePair } from "../ai/openrouterPkce";

describe("deterministicVibes", () => {
  it("maps genres and years to controlled moods", () => {
    const vibe = inferDeterministicVibe(
      { id: 1, name: "Burial", normalizedName: "burial", jellyfinId: null, artCacheKey: null },
      [
        {
          id: 1,
          jellyfinItemId: "t1",
          title: "Archangel",
          albumName: "Untrue",
          durationSec: 238,
          releaseYear: 2007,
          genres: ["Electronic", "Ambient"],
          artistIds: [1],
          artCacheKey: null,
          playCountFallback: 1,
          lastPlayedUtcFallback: null,
          isOrphaned: false,
        },
      ]
    );
    expect(vibe.moods.length).toBeGreaterThan(0);
    expect(vibe.energy).toBeGreaterThanOrEqual(1);
    expect(vibe.energy).toBeLessThanOrEqual(5);
    expect(vibe.modelUsed).toBe("deterministic-metadata");
  });
});

describe("openrouterPkce", () => {
  it("generates valid base64url PKCE verifier and S256 challenge", async () => {
    const { verifier, challenge } = await createPkcePair();
    expect(verifier.length).toBeGreaterThan(30);
    expect(challenge.length).toBeGreaterThan(30);
    expect(verifier).not.toMatch(/[+/=]/);
    expect(challenge).not.toMatch(/[+/=]/);
    expect(verifier).not.toBe(challenge);
  });
});
