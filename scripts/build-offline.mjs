import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const output = resolve("out");
const worker = readFileSync(new URL("service-worker.js", import.meta.url), "utf8");
const excluded = new Set(["404.html", "sounds/LICENSE", "sw.js"]);

const files = readdirSync(output, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => relative(output, join(entry.parentPath, entry.name)).split(sep).join("/"))
  .filter(file => !excluded.has(file) && !file.startsWith("404/") && !file.startsWith("_not-found/"))
  .sort()
  .map(file => {
    const hash = createHash("sha256").update(readFileSync(join(output, file))).digest("base64");
    // Fetch the same directory URLs that the deployed site uses for navigation.
    const path = file.replace(/(^|\/)index\.html$/, "$1");
    return [path, `sha256-${hash}`];
  });

const manifest = JSON.stringify(files);
const version = createHash("sha256").update(manifest).update(worker).digest("hex").slice(0, 16);
writeFileSync(join(output, "sw.js"), `const VERSION = ${JSON.stringify(version)};\nconst FILES = ${manifest};\n\n${worker}`);
