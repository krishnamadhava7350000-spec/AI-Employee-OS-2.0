import { expect, it } from "vitest";
import { createInterruptionDetector } from "@/components/chat/speech-interruption";

it("requires sustained sound after calibrating and ignores short spikes", () => {
  const detect = createInterruptionDetector();

  expect(detect(0.01, 0)).toBe(false);
  expect(detect(0.01, 250)).toBe(false);
  expect(detect(0.06, 300)).toBe(false);
  expect(detect(0.01, 350)).toBe(false);
  expect(detect(0.06, 400)).toBe(false);
  expect(detect(0.06, 539)).toBe(false);
  expect(detect(0.06, 540)).toBe(true);
});
