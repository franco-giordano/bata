import en from "../messages/en.json";
import es from "../messages/es.json";

export const messages = { en, es } as const;
export type Locale = keyof typeof messages;
export const languageStorageKey = "bata2.language";

export function browserLocale(languages: readonly string[]): Locale {
  for (const language of languages) {
    try {
      const base = new Intl.Locale(language).language;
      if (base === "en" || base === "es") return base;
    } catch {
      // Ignore invalid language tags.
    }
  }
  return "es";
}
