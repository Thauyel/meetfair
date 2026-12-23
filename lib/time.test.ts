import { describe, expect, it } from "vitest";
import { arrivalTime, fromWallClock, isWallClock, shiftWallClock, toWallClock, wallMinutes } from "./time";

describe("wall clock", () => {
  it("converts both ways in any zone", () => {
    for (const tz of ["Europe/Istanbul", "America/New_York", "Asia/Kolkata", "Australia/Lord_Howe", "UTC"])
      expect(toWallClock(fromWallClock("2026-12-24T19:00", tz), tz), tz).toBe("2026-12-24T19:00");
    expect(fromWallClock("2026-12-24T19:00", "Europe/Berlin").toISOString()).toBe("2026-12-24T18:00:00.000Z");
    expect(fromWallClock("2026-07-24T19:00", "Europe/Berlin").toISOString()).toBe("2026-07-24T17:00:00.000Z");
  });
  it("survives daylight-saving changes", () => {
    // 2026-03-29 02:30 does not exist in Berlin; the answer is close to the gap.
    expect(["2026-03-29T03:30", "2026-03-29T01:30"]).toContain(toWallClock(fromWallClock("2026-03-29T02:30", "Europe/Berlin"), "Europe/Berlin"));
    expect(toWallClock(fromWallClock("2026-03-29T04:00", "Europe/Berlin"), "Europe/Berlin")).toBe("2026-03-29T04:00");
  });
  it("shifts across midnight and measures", () => {
    expect(shiftWallClock("2026-12-31T23:50", 20)).toBe("2027-01-01T00:10");
    expect(wallMinutes("2026-12-31T23:50", "2027-01-01T00:10")).toBe(20);
  });
  it("rejects dates that do not exist", () => {
    expect(isWallClock("2026-02-28T10:00")).toBe(true);
    for (const bad of ["2026-02-31T10:00", "2026-13-01T10:00", "2026-01-01T25:00", "2026-01-01", ""]) expect(isWallClock(bad), bad).toBe(false);
  });
});

describe("arrivalTime", () => {
  it("keeps a planned time, and rounds a spontaneous one up to five minutes", () => {
    expect(arrivalTime("2026-12-24T18:00:00.000Z", true, 1800).toISOString()).toBe("2026-12-24T18:00:00.000Z");
    expect(arrivalTime("2026-12-24T18:01:00.000Z", false, 1800).toISOString()).toBe("2026-12-24T18:35:00.000Z");
  });
});
