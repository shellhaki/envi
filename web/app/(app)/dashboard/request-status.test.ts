import { expect, test } from "bun:test";
import { groupRequests } from "./request-status";

const saved = { filled: true, runtime: true, authorized: true };
const setup = { filled: true, runtime: false, authorized: false };
const runtime = { ...saved, authorized: false };
const optional = { ...setup, optional: true, filled: false };

test("bulk actions keep pending and completed requests separate", () => {
  const missing = { ...setup, filled: false };
  expect(groupRequests([saved, setup, runtime, optional, missing])).toEqual({
    pending: [runtime, optional, missing], ready: [saved, setup], required: 4, requiredReady: 2,
  });
});

test("an optional request can be outstanding with every required value ready", () => {
  expect(groupRequests([saved, optional])).toEqual({
    pending: [optional], ready: [saved], required: 1, requiredReady: 1,
  });
});

test("completed requests do not add to the badge", () => {
  expect(groupRequests([saved, setup]).pending).toEqual([]);
  expect(groupRequests([])).toEqual({ pending: [], ready: [], required: 0, requiredReady: 0 });
});
