import { describe, expect, it } from "vitest";
import { lastCall } from "./plan";
import { decodePoll, decodeVotes, encodePoll, encodeVotes, mergeVotes, standings, type Option, type Poll, type Votes } from "./poll";
import { emptyPerson } from "./share-state";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const T = NOW / 1000;
const option = (name: string, seconds: number[]): Option => ({ name, category: "cafe", point: { lat: 52.5, lon: 13.4 }, address: "Mock Street 1, Berlin", seconds, estimated: seconds.map((_, i) => i === 0) });
const poll = (votes: Votes = [null, null, null]): Poll => ({
  id: "abcd1234", timeZone: "Europe/Berlin", at: new Date("2026-12-24T18:00:00Z"), votes,
  options: [option("A, | %", [1200, 600, 1200]), option("B", [900, 900, 900]), option("", [1500, 300, 60])],
  people: ["Ada", "Bob", "Cem"].map((name) => ({ ...emptyPerson(), name, point: { lat: 52.51, lon: 13.4 } })),
});

describe("poll links", () => {
  it("round-trip, with and without a time and votes", () => {
    const full = poll([{ likes: 5, at: T }, null, { likes: 0, at: T - 5 }]);
    // Votes are only believed up to a day ahead of the clock, so compare with votes of the past.
    expect(decodePoll(encodePoll(full), NOW)).toEqual(full);
    expect(decodePoll(encodePoll(full))?.votes).toEqual([null, null, null]); // no clock, no votes
    expect(decodePoll(encodePoll({ ...poll(), at: null }))).toEqual({ ...poll(), at: null });
  });

  it("refuse damage instead of showing half a ballot", () => {
    for (const [k, v] of [["g", "x"], ["o", "52,13,cafe,A,,20/10/20"], ["o", "52,13,cafe,A,,20|52,13,cafe,B,,20"], ["z", "Mars/Base"], ["t", "soon"], ["p", ""]]) {
      const sp = new URLSearchParams(encodePoll(poll()));
      sp.set(k, v);
      expect(decodePoll(sp), `${k}=${v}`).toBeNull();
    }
  });
});

describe("votes", () => {
  const v = (likes: number, at: number) => ({ likes, at });

  it("end up the same whatever the order, and however often, they are merged", () => {
    const seen: Votes[] = [
      [v(1, T), null, null],
      [v(3, T + 9), null, null], // Ada changed her mind
      [v(1, T), v(2, T + 3), null], // Bob had not seen that yet
      [null, null, v(4, T + 1)],
      [v(3, T + 9), v(6, T + 3), null], // same second, different choice
    ];
    const orders = [[0, 1, 2, 3, 4], [4, 3, 2, 1, 0], [2, 0, 4, 1, 3, 2, 2], [3, 1, 4, 0, 2]];
    const results = orders.map((o) => encodeVotes(o.reduce<Votes>((a, i) => mergeVotes(a, seen[i]), [null, null, null])));
    expect(new Set(results).size).toBe(1);
    expect(decodeVotes(results[0], 3, 3, NOW)).toEqual([v(3, T + 9), v(6, T + 3), v(4, T + 1)]);
  });

  it("ignore nonsense: unknown seats, unknown places, clocks years ahead", () => {
    expect(decodeVotes("7-1-abc,0-zz-abc,1-1-zzzzzzz,x,,2-1-1", 3, 3, NOW)).toEqual([null, null, v(1, 1)]);
  });

  it("count approval, then fairness", () => {
    // A and B two votes each: B wins, because its longest trip is shorter.
    const order = standings(poll([v(0b011, T), v(0b011, T), null]));
    expect(order.map((s) => [s.index, s.voters])).toEqual([[1, [0, 1]], [0, [0, 1]], [2, []]]);
    expect(standings(poll([v(0b001, T), v(0b011, T), null]))[0].index).toBe(0);
  });
});

describe("last connection home", () => {
  const call = (wall: string) => lastCall(new Date(`${wall}:00+01:00`), "Europe/Berlin")?.toISOString() ?? null;
  it("is asked for evenings and nights only, always the coming night", () => {
    expect(call("2026-12-24T19:00")).toBe("2026-12-25T02:30:00.000Z");
    expect(call("2026-12-25T01:00")).toBe("2026-12-25T02:30:00.000Z");
    expect(call("2026-12-24T12:00")).toBeNull();
    expect(call("2026-12-24T08:00")).toBeNull();
  });
});
