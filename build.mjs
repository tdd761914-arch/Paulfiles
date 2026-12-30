import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";

const root = new URL("./", import.meta.url);
const dist = new URL("dist/", root);
const source = (name) => new URL(name, root);
const output = (name) => new URL(name, dist);

await rm(dist, { recursive: true, force: true });
await mkdir(dist);
for (const file of ["app.js", "style.css", "catalog.tsv", "analysis.json", "supplement.json", "forgejo.json"]) {
  await cp(source(file), output(file));
}

const html = await readFile(source("index.html"), "utf8");
await writeFile(output("index.html"), html.replace('<html lang="ru">', '<html lang="ru" data-public>')
  .replace('  <meta name="robots" content="noindex,nofollow">\n', ""));

const manifest = JSON.parse(await readFile(source("manifest.json"), "utf8"));
const publicManifest = Object.fromEntries(Object.entries(manifest).map(([id, file]) => [
  id, { archive: file.archive.match(/_2026_(.+)\.tar$/)[1], pages: file.pages },
]));
await writeFile(output("manifest.json"), JSON.stringify(publicManifest));
