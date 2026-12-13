import { expect, it } from "vitest";
import { advance, examplePolicy as policy, ist, queue } from "@/lib/simulation/schedule";

const arrival = Date.parse("2027-01-04T09:00:00+05:30");
it("waits ten seconds, then 20 and 120 minutes with no premature or duplicate attempts", () => {
  let state = queue(arrival, policy);
  for (const delay of [10, 1210, 8410]) {
    const at = arrival + delay * 1000;
    expect(state.next).toBe(at);
    expect(advance(state, policy, at - 1, true, "no answer")).toBe(state);
    state = advance(state, policy, at, true, "no answer");
    expect(advance(state, policy, at, true, "no answer")).toBe(state);
  }
  expect(state.events).toHaveLength(3);
  expect(state.next).toBeNull();
});

it("reschedules weekends and holidays, and checks the window again at execution", () => {
  const p = { ...policy, holidays: ["2027-01-11"] };
  const state = queue(Date.parse("2027-01-08T17:59:55+05:30"), p);
  expect(ist(state.next!)).toBe("2027-01-12 09:00:00");
  const late = advance(state, p, Date.parse("2027-01-12T18:00:00+05:30"), true, "no answer");
  expect(late.events).toEqual([]);
  expect(ist(late.next!)).toBe("2027-01-13 09:00:00");
});

it.each(["daily", "hourly", "ladder"] as const)("stops %s retries on withdrawal and enforces a ten-attempt cap", (strategy) => {
  const p = { ...policy, strategy, attempts: 10 };
  let state = queue(arrival, p);
  const cancelled = advance(state, p, arrival + 1000, false, "no answer");
  expect(cancelled.events[0]?.outcome).toContain("opt-out");
  expect(advance(cancelled, p, arrival + 10000, true, "no answer")).toBe(cancelled);
  for (let i = 0; i < 10; i++) state = advance(state, p, state.next!, true, "no answer");
  expect(state.events).toHaveLength(10);
  expect(state.next).toBeNull();
  expect(() => queue(arrival, { ...p, attempts: 11 })).toThrow();
});

it.each(["answered", "unknown", "carrier rejected"] as const)("does not automatically retry %s", (result) => {
  const state = queue(arrival, policy);
  expect(advance(state, policy, state.next!, true, result).next).toBeNull();
});
