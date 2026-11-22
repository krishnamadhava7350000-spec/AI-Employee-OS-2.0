import { expect, it } from "vitest";
import { createInterruptionDetector } from "@/components/chat/speech-interruption";

it("requires sustained sound after calibrating and ignores short spikes", () => {
  const detect = createInterruptionDetector();

  expect(detect(0.01, 0)).toBe(false);
  expect(detect(0.01, 250)).toBe(false);
  expect(detect(0.06, 300)).toBe(false);
  expect(detect(0.01, 350)).toBe(false);
  expect(detect(0.06, 400)).toBe(false);
  expect(detect(0.06, 524)).toBe(false);
  expect(detect(0.06, 525)).toBe(true);
});

it("can detect quiet speech after a louder startup frame", () => {
  const detect = createInterruptionDetector();

  expect(detect(0.04, 0)).toBe(false);
  for (let now = 10; now < 160; now += 10) {
    expect(detect(0.002, now)).toBe(false);
  }
  expect(detect(0.018, 180)).toBe(false);
  expect(detect(0.018, 305)).toBe(true);
});
