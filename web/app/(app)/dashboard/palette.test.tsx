import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import Palette, { buildPaletteItems, type PaletteSource } from "./palette";

function source(extra: Partial<PaletteSource> = {}): PaletteSource {
  const noop = () => {};
  return {
    pages: [{ label: "Secrets", path: "/dashboard/secrets" }],
    projects: [{ id: "p1", name: "Site" }, { id: "p2", name: "API" }],
    envs: [{ id: "e1", name: "dev" }, { id: "e2", name: "prod" }],
    projectId: "p1",
    envId: "e1",
    keys: ["DATABASE_URL", "STRIPE_KEY"],
    onGo: noop,
    onProject: noop,
    onEnv: noop,
    onCreateSecret: noop,
    onImport: noop,
    onCopyKey: noop,
    ...extra,
  };
}

describe("palette items", () => {
  test("lists pages, other projects, other envs and secret rows", () => {
    const ids = buildPaletteItems(source()).map((i) => i.id);
    expect(ids).toContain("go:/dashboard/secrets");
    expect(ids).toContain("project:p2");
    expect(ids).toContain("env:e2");
    expect(ids).toContain("secret:new");
    expect(ids).toContain("secret:import");
    expect(ids).toContain("copy:DATABASE_URL");
    expect(ids).not.toContain("project:p1");
    expect(ids).not.toContain("env:e1");
  });

  test("no secret rows without a project", () => {
    const ids = buildPaletteItems(source({ projectId: undefined, keys: ["A"] })).map((i) => i.id);
    expect(ids.find((id) => id.startsWith("secret:") || id.startsWith("copy:"))).toBeUndefined();
  });

  test("secret rows are not capped before filtering: a key past sixty is still listed", () => {
    const keys = Array.from({ length: 80 }, (_, i) => `K${i}`);
    const copies = buildPaletteItems(source({ keys })).filter((i) => i.id.startsWith("copy:"));
    expect(copies.length).toBe(80);
    // The component filters this unfiltered list by query, so K79 — beyond
    // the old pre-filter cap — is reachable by typing it.
    const late = copies.find((i) => i.label === "K79")!;
    expect(late).toBeDefined();
    expect(`Secrets ${late.label} ${late.keywords ?? ''}`.toLowerCase()).toContain("k79");
  });

  test("unfiltered rendering still caps visible rows at sixty, with the truncation notice", () => {
    const keys = Array.from({ length: 80 }, (_, i) => `K${i}`);
    const html = renderToStaticMarkup(<Palette open={true} onClose={() => {}} source={source({ keys })} />);
    expect((html.match(/class="palette-item"/g) ?? []).length).toBe(60);
    expect(html).toContain("keep typing to narrow results");
  });

  test("key text with spaces never becomes a DOM id", () => {
    const items = buildPaletteItems(source({ keys: ["MY KEY"] }));
    const copy = items.find((i) => i.label === "MY KEY")!;
    expect(copy.id).not.toContain(" ");
    const html = renderToStaticMarkup(<Palette open={true} onClose={() => {}} source={source({ keys: ["MY KEY"] })} />);
    expect(html).not.toContain('id="copy:MY KEY"');
    expect(html).toContain('id="palette-item-');
    expect(html).toContain("MY KEY");
  });

  test("runs call through", () => {
    let ran = "";
    const items = buildPaletteItems(source({ onGo: () => { ran = "go"; }, onCopyKey: (k) => { ran = k; } }));
    items.find((i) => i.id === "go:/dashboard/secrets")!.run();
    expect(ran).toBe("go");
    items.find((i) => i.id === "copy:STRIPE_KEY")!.run();
    expect(ran).toBe("STRIPE_KEY");
  });
});

describe("palette markup", () => {
  test("groups rows under sections with the first highlighted", () => {
    const html = renderToStaticMarkup(<Palette open={true} onClose={() => {}} source={source()} />);
    expect(html).toContain("Go to");
    expect(html).toContain("Secrets");
    expect(html).toContain('role="dialog"');
    expect(html).toContain('role="option"');
    expect(html).toContain('aria-selected="true"');
  });

  test("closed renders nothing", () => {
    expect(renderToStaticMarkup(<Palette open={false} onClose={() => {}} source={source()} />)).toBe("");
  });
});
