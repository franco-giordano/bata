import assert from "node:assert/strict";
import { test } from "node:test";
import { parse, TYPE } from "@formatjs/icu-messageformat-parser";
import { browserLocale, messages } from "../../messages/index";

function catalogEntries(catalog: Record<string, Record<string, string>>) {
  return Object.entries(catalog).flatMap(([group, entries]) =>
    Object.entries(entries).map(([key, message]) => [`${group}.${key}`, message] as const));
}

function argumentsOf(elements: ReturnType<typeof parse>): string[] {
  return elements.flatMap(element => {
    if (element.type === TYPE.literal || element.type === TYPE.pound) return [];
    if (element.type === TYPE.tag) return [element.value, ...argumentsOf(element.children)];
    if (element.type === TYPE.select || element.type === TYPE.plural) {
      return [element.value, ...Object.values(element.options).flatMap(option => argumentsOf(option.value))];
    }
    return [element.value];
  });
}

test("both catalogs have matching keys and ICU arguments", () => {
  const spanish = new Map(catalogEntries(messages.es));
  const english = new Map(catalogEntries(messages.en));
  assert.deepEqual([...english.keys()].sort(), [...spanish.keys()].sort());
  for (const [key, source] of spanish) {
    const translation = english.get(key);
    assert.ok(translation, key);
    assert.ok(source.trim() && translation.trim(), key);
    const args = (message: string) => [...new Set(argumentsOf(parse(message)))].sort();
    assert.deepEqual(args(translation), args(source), key);
  }
});

test("browser language matching follows browser order and recognizes regional tags", () => {
  assert.equal(browserLocale(["fr-FR", "en-GB", "es-AR"]), "en");
  assert.equal(browserLocale(["ES-MX", "en-US"]), "es");
  assert.equal(browserLocale(["en--US", "es", "en"]), "es");
  assert.equal(browserLocale(["fr", "de"]), "es");
  assert.equal(browserLocale([]), "es");
});
