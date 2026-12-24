// Generate static cards at build time so social crawlers never need a running image renderer.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { ImageResponse } from "next/og";
import { DOCS_PRODUCTS, docsNav } from "../lib/docs-nav";
import { docPreviewPath } from "../lib/doc-preview";

const logo = "data:image/png;base64," + await readFile("public/envi-logo-with-text-dark-mode.png", "base64");
await mkdir("public/docs-preview", { recursive: true });
for (const { product, group, pages } of docsNav) {
  const area = DOCS_PRODUCTS.find((p) => p.id === product)?.name ?? group;
  for (const { slug, title, description, topics } of pages) {
    const card = new ImageResponse(
      <div style={{ display: "flex", flexDirection: "column", background: "#101011", color: "#fafafa",
        width: "100%", height: "100%", padding: "65px 76px", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", color: "#bdbdc3", fontSize: 30 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Embedded in a generated PNG. */}
          <img src={logo} width={148} height={48} alt="Envi" />
          <span style={{ margin: "0 22px", color: "#68686d" }}>/</span>Docs
          <span style={{ marginLeft: "auto", fontSize: 26 }}>{area}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: title.length > 20 ? 78 : 94, letterSpacing: "-0.045em",
            WebkitTextStroke: "2px #fafafa", lineHeight: 1.12 }}>{title}</div>
          <div style={{ fontSize: 38, letterSpacing: "-0.02em", color: "#c8c8cd",
            marginTop: 24, lineHeight: 1.28, maxWidth: 1020 }}>{description}</div>
        </div>
        <div style={{ display: "flex", borderTop: "2px solid #333336", paddingTop: 36, fontSize: 28 }}>
          {topics.map((topic, i) => (
            <div key={topic} style={{ display: "flex", alignItems: "center", flex: 1 }}>
              <span style={{ color: "#ff9b40", marginRight: 14, fontSize: 22 }}>0{i + 1}</span>{topic}
            </div>
          ))}
        </div>
      </div>,
      { width: 1200, height: 630 },
    );
    await writeFile("public" + docPreviewPath(slug), new Uint8Array(await card.arrayBuffer()));
  }
}
