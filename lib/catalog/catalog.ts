import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type { Song } from "../music/song";
import { parseSong } from "./parse-song";

export const legacyFillId = "always-on-the-run";
const reservedIds = new Set(["free", legacyFillId]);

export function loadCatalog(directory = resolve("songs")): Song[] {
  const files = readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith(".json"))
    .map(entry => entry.name)
    .sort();
  const sources = new Map<string, string>();

  return files.map(name => {
    const file = join(directory, name);
    try {
      const data: unknown = JSON.parse(readFileSync(file, "utf8"));
      const song = parseSong(data);
      if (reservedIds.has(song.id)) throw new Error(`ID "${song.id}" is reserved for an existing practice route`);
      const previous = sources.get(song.id);
      if (previous) throw new Error(`Duplicate song ID "${song.id}" (also in ${previous})`);
      sources.set(song.id, name);
      return song;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      throw new Error(`${relative(process.cwd(), file)}: ${message}`, { cause });
    }
  });
}

let productionCatalog: readonly Song[] | undefined;

export function getCatalog(): readonly Song[] {
  // Production callers run during static export. In dev, let a reload see edits and new files.
  if (process.env.NODE_ENV !== "production") return loadCatalog();
  return productionCatalog ??= loadCatalog();
}
