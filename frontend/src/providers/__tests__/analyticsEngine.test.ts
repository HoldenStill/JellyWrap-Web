import { describe, expect, it } from "vitest";
import {
  buildWrappedPayload,
  computeHeatmap,
  computeOverview,
  computeTopItems,
} from "../analyticsEngine";
import { createEmptyDataset } from "../localDb";

function makeSampleDataset() {
  const ds = createEmptyDataset("https://jf.example.com::user1");
  ds.syncMeta = {
    tier: "playback_reporting",
    lastRowId: 3,
    lastSyncedAt: "2026-12-01T00:00:00Z",
    playbackReportingAvailable: true,
  };
  ds.artists = [
    {
      id: 1,
      name: "Daft Punk",
      normalizedName: "daft punk",
      jellyfinId: "a1",
      artCacheKey: "a1",
    },
  ];
  ds.tracks = [
    {
      id: 10,
      jellyfinItemId: "t1",
      title: "Around the World",
      albumName: "Homework",
      durationSec: 420,
      releaseYear: 1997,
      genres: ["Electronic", "House"],
      artistIds: [1],
      artCacheKey: "t1",
      playCountFallback: 3,
      lastPlayedUtcFallback: "2026-11-02T12:00:00Z",
      isOrphaned: false,
    },
  ];
  ds.playEvents = [
    {
      id: "pr:1",
      trackId: 10,
      playedAtUtc: "2026-11-01T18:00:00Z",
      playDurationSec: 300,
      clientName: "Jellyfin Web",
      deviceName: "Chrome",
      source: "playback_reporting",
      rowId: 1,
    },
    {
      id: "pr:2",
      trackId: 10,
      playedAtUtc: "2026-11-02T18:10:00Z",
      playDurationSec: 300,
      clientName: "Jellyfin Web",
      deviceName: "Chrome",
      source: "playback_reporting",
      rowId: 2,
    },
    {
      id: "pr:3",
      trackId: 10,
      playedAtUtc: "2026-11-02T18:20:00Z",
      playDurationSec: 10, // below 30s threshold
      clientName: "Jellyfin Web",
      deviceName: "Chrome",
      source: "playback_reporting",
      rowId: 3,
    },
  ];
  return ds;
}

describe("analyticsEngine", () => {
  it("computes overview, streaks, and filters by minPlaySec", () => {
    const ds = makeSampleDataset();
    const ov = computeOverview(ds, "UTC", 30, "range=all");
    expect(ov.total_plays).toBe(2);
    expect(ov.total_minutes).toBe(10);
    expect(ov.unique_tracks).toBe(1);
    expect(ov.unique_artists).toBe(1);
    expect(ov.active_days).toBe(2);
    expect(ov.longest_streak).toBe(2);
    expect(ov.discovery_rate).toBe(100);
  });

  it("computes top artists and heatmap", () => {
    const ds = makeSampleDataset();
    const artists = computeTopItems(ds, 30, "artists", "minutes", "range=all");
    expect(artists).toHaveLength(1);
    expect((artists[0] as { name: string }).name).toBe("Daft Punk");

    const hm = computeHeatmap(ds, "UTC", 30, "range=all");
    expect(hm).toHaveLength(7);
    expect(hm[0]).toHaveLength(24);
    const totalHeatmapPlays = hm.flat().reduce((a, b) => a + b, 0);
    expect(totalHeatmapPlays).toBe(2);
  });

  it("supports native fallback mode when no playEvents exist", () => {
    const ds = makeSampleDataset();
    ds.syncMeta.tier = "native_fallback";
    ds.playEvents = [];
    const ov = computeOverview(ds, "UTC", 30, "range=all");
    expect(ov.total_plays).toBe(3);
    expect(ov.total_minutes).toBe(21);
    expect(ov.active_days).toBe(0);
  });

  it("builds a complete WrappedPayload", () => {
    const ds = makeSampleDataset();
    const wrapped = buildWrappedPayload(ds, "holden", "UTC", 30, "2026");
    expect(wrapped.period_key).toBe("2026");
    expect(wrapped.username).toBe("holden");
    expect(wrapped.top_artists[0].name).toBe("Daft Punk");
    expect(wrapped.longest_binge?.plays).toBe(1);
  });
});
