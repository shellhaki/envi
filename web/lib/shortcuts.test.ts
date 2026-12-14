import { describe, expect, test } from "bun:test";
import { shouldOpenPalette, shouldToggleSidebar } from "./shortcuts";

function press(key: string, extra: object = {}) {
  return { key, ...extra };
}

function typing() {
  return { closest: () => ({}) };
}

function reading() {
  return { closest: () => null };
}

describe("sidebar shortcut", () => {
  test("a bare B toggles, anywhere readable", () => {
    expect(shouldToggleSidebar(press("b", { target: reading() }))).toBe(true);
    expect(shouldToggleSidebar(press("B", { target: reading() }))).toBe(true);
    expect(shouldToggleSidebar(press("b"))).toBe(true);
  });

  test("other keys and modified presses do nothing", () => {
    expect(shouldToggleSidebar(press("n", { target: reading() }))).toBe(false);
    expect(shouldToggleSidebar(press("b", { target: reading(), metaKey: true }))).toBe(false);
    expect(shouldToggleSidebar(press("b", { target: reading(), ctrlKey: true }))).toBe(false);
    expect(shouldToggleSidebar(press("b", { target: reading(), altKey: true }))).toBe(false);
  });

  test("typing stays typing", () => {
    expect(shouldToggleSidebar(press("b", { target: typing() }))).toBe(false);
    expect(shouldToggleSidebar(press("B", { target: typing() }))).toBe(false);
  });
});

describe("palette shortcut", () => {
  test("Cmd/Ctrl+K opens, anywhere readable", () => {
    expect(shouldOpenPalette({ key: "k", metaKey: true, target: reading() })).toBe(true);
    expect(shouldOpenPalette({ key: "K", ctrlKey: true, target: reading() })).toBe(true);
    expect(shouldOpenPalette({ key: "k", metaKey: true })).toBe(true);
  });

  test("other presses do nothing", () => {
    expect(shouldOpenPalette({ key: "p", metaKey: true, target: reading() })).toBe(false);
    expect(shouldOpenPalette({ key: "k", target: reading() })).toBe(false);
    expect(shouldOpenPalette({ key: "k", metaKey: true, ctrlKey: true, target: reading() })).toBe(false);
    expect(shouldOpenPalette({ key: "k", metaKey: true, shiftKey: true, target: reading() })).toBe(false);
    expect(shouldOpenPalette({ key: "k", metaKey: true, altKey: true, target: reading() })).toBe(false);
    expect(shouldOpenPalette({ key: "k", metaKey: true, repeat: true, target: reading() })).toBe(false);
    expect(shouldOpenPalette({ key: "k", metaKey: true, isComposing: true, target: reading() })).toBe(false);
  });

  test("typing stays typing", () => {
    expect(shouldOpenPalette({ key: "k", metaKey: true, target: typing() })).toBe(false);
  });
});
