import { join, relative } from "node:path";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const hash = (content) => createHash("sha256").update(content).digest("base64");
const worker = readFileSync("public/sw.js", "utf8");
const assets = readdirSync("out", { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => "/" + relative("out", join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
  .filter((path) =>
    /^\/_next\/static\/.*\.(m?js|css|woff2?|wasm|png|ico|svg)$/.test(path) ||
    /^\/data\/.*\.json$/.test(path) ||
    /^\/places\/[a-z0-9-]+\.html$/.test(path) ||
    ["/index.html", "/archipelago.png", "/maplibre-gl-worker.mjs"].includes(path)
  )
  .filter((path) => !path.includes("-dev."))
  .sort()
  .map((path) => {
    const bytes = readFileSync("out" + path);
    const route = path === "/index.html" ? "/" : path.replace(/\.html$/, "");
    return [route, "sha256-" + hash(bytes)];
  });

// Embed the inventory so a deployment also triggers the browser's worker update.
const manifest = JSON.stringify(assets);
const version = hash(worker + manifest);
writeFileSync("out/sw.js", `self.atlasVersion = "${version}";\nself.atlasAssets = ${manifest};\n${worker}`);
