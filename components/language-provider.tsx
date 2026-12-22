"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { IntlProvider, useTranslations } from "use-intl";
import { browserLocale, languageStorageKey, messages, type Locale } from "../messages/index";
import { Icon } from "./icon";

type LanguageChoice = Locale | "browser";
const LanguageContext = createContext<{
  choice: LanguageChoice;
  setChoice: (choice: LanguageChoice) => void;
} | null>(null);

const preferredLocale = () => browserLocale(navigator.languages?.length ? navigator.languages : [navigator.language]);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [choice, setChoiceState] = useState<LanguageChoice>("browser");
  const [preferred, setPreferred] = useState<Locale>("es");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(languageStorageKey);
      if (saved === "en" || saved === "es") setChoiceState(saved);
    } catch {
      // The choice can still be used for this visit.
    }
    const updatePreference = () => setPreferred(preferredLocale());
    updatePreference();
    window.addEventListener("languagechange", updatePreference);
    return () => window.removeEventListener("languagechange", updatePreference);
  }, []);

  const locale = choice === "browser" ? preferred : choice;
  const tag = locale === "es" ? "es-AR" : "en";
  useEffect(() => {
    document.documentElement.lang = tag;
  }, [tag]);

  function setChoice(next: LanguageChoice) {
    setChoiceState(next);
    try {
      if (next === "browser") localStorage.removeItem(languageStorageKey);
      else localStorage.setItem(languageStorageKey, next);
    } catch {
      // Keep the in-memory choice when storage is unavailable.
    }
  }

  return <LanguageContext.Provider value={{ choice, setChoice }}>
    <IntlProvider locale={tag} messages={messages[locale]} timeZone="UTC">{children}</IntlProvider>
  </LanguageContext.Provider>;
}

export function LanguageSelect() {
  const t = useTranslations("language");
  const language = useContext(LanguageContext);
  if (!language) throw new Error("LanguageProvider is missing");

  return <div className="language-control icon-select icon-button" title={t("label")}>
    <Icon name="globe" size={20} />
    <select className="language-select" aria-label={t("label")} value={language.choice}
      onChange={event => {
        const choice = event.target.value;
        if (choice === "browser" || choice === "es" || choice === "en") language.setChoice(choice);
      }}>
      <option value="browser">{t("browser")}</option>
      <option value="es" lang="es">Español</option>
      <option value="en" lang="en">English</option>
    </select>
  </div>;
}
