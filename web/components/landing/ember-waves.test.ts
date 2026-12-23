import { expect, test } from "bun:test";
import { canvasScale, shouldAnimateStrands, strandsTooSlow } from "./ember-waves";

test("strands stay static for reduced motion, data saver and very low-end hardware", () => {
  expect(shouldAnimateStrands({ reducedMotion: true })).toBe(false);
  expect(shouldAnimateStrands({ saveData: true })).toBe(false);
  expect(shouldAnimateStrands({ hardwareConcurrency: 2 })).toBe(false);
  expect(shouldAnimateStrands({ deviceMemory: 1 })).toBe(false);
  expect(shouldAnimateStrands({ hardwareConcurrency: 8, deviceMemory: 8 })).toBe(true);
  expect(shouldAnimateStrands({})).toBe(true);
});

test("canvas resolution is capped harder on small screens", () => {
  expect(canvasScale(3, 390)).toBe(1.25);
  expect(canvasScale(2, 1440)).toBe(1.5);
  expect(canvasScale(1, 1440)).toBe(1);
});

test("sustained slow frames switch the hero to its static strands", () => {
  expect(strandsTooSlow(Array(30).fill(66))).toBe(true);
  expect(strandsTooSlow(Array(30).fill(33))).toBe(false);
  expect(strandsTooSlow(Array(5).fill(100))).toBe(false);
});
