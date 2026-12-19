import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import InstallTabs, { COPY_TEXT, createCopyGuard } from "./install-tabs";

describe("COPY_TEXT (copy payload generation)", () => {
  test("covers every tab exactly once", () => {
    expect(Object.keys(COPY_TEXT).sort()).toEqual(["ci", "cli", "docker", "instance", "windows"]);
  });

  test("each payload is the tab's lines joined with newlines", () => {
    expect(COPY_TEXT.cli).toContain("curl -fsSL https://install.envisecrets.com | sh");
    expect(COPY_TEXT.instance).toContain("curl -fsSL https://install.envisecrets.com | sh -s instance");
    expect(COPY_TEXT.windows).toContain("irm https://install.envisecrets.com/install.ps1 | iex");
    expect(COPY_TEXT.docker).toContain("FROM node:22-slim");
    expect(COPY_TEXT.ci).toContain("uses: actions/checkout@v4");
    expect(COPY_TEXT.cli.includes("\n")).toBe(true);
  });
});

describe("InstallTabs (server render)", () => {
  test("renders the tablist with the server tab selected first", () => {
    const html = renderToStaticMarkup(<InstallTabs />);
    expect(html).toContain('role="tablist"');
    expect(html).toContain("Your server");
    expect(html).toContain('id="install-panel-instance"');
    expect(html).toContain("ssh root@your-server");
    expect(html).toContain("Copy Your server install commands");
  });
});

// The repo has no DOM test harness, so the click-level race is covered at the
// guard the component's copy handler actually uses: begin() is the
// single-flight claim, invalidate() is the tab-switch/unmount bump, and
// isCurrent() is the late-settle check before any Copied/error feedback.
describe("createCopyGuard (single-flight copy race)", () => {
  test("a double-click starts only one clipboard write", () => {
    const guard = createCopyGuard();
    const first = guard.begin();
    expect(first).not.toBeNull();
    expect(guard.begin()).toBeNull();
    expect(guard.begin()).toBeNull();
  });

  test("settle releases the flight so the next copy can begin", () => {
    const guard = createCopyGuard();
    const first = guard.begin();
    guard.settle();
    const second = guard.begin();
    expect(second).not.toBeNull();
    expect(guard.isCurrent(second ?? -1)).toBe(true);
    expect(second ?? 0).toBeGreaterThan(first ?? 0);
  });

  test("a write settling after a tab switch is no longer current", async () => {
    const guard = createCopyGuard();
    let release: () => void = () => {};
    const write = new Promise<void>((resolve) => { release = resolve; });
    const generation = guard.begin();
    expect(generation).not.toBeNull();
    guard.invalidate();
    release();
    await write;
    expect(guard.isCurrent(generation ?? -1)).toBe(false);
    guard.settle();
    const next = guard.begin();
    expect(next).not.toBeNull();
    expect(guard.isCurrent(next ?? -1)).toBe(true);
  });

  test("invalidate before any copy does not block the first copy", () => {
    const guard = createCopyGuard();
    guard.invalidate();
    expect(guard.begin()).not.toBeNull();
  });
});
