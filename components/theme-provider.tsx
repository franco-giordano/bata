"use client";

import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";
import { Icon } from "./icon";

type Theme = "system" | "light" | "dark";
const ThemeContext = createContext<{
  choice: Theme;
  setChoice: (choice: Theme) => void;
} | null>(null);

function applyTheme(choice: Theme) {
  if (choice === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = choice;
}

export function ThemeProvider({ storageKey, children }: { storageKey: string; children: ReactNode }) {
  const [choice, setChoiceState] = useState<Theme>("system");

  useLayoutEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved === "light" || saved === "dark") {
        applyTheme(saved);
        setChoiceState(saved);
      }
    } catch {
      // Keep following the system when storage is unavailable.
    }
  }, [storageKey]);

  function setChoice(next: Theme) {
    applyTheme(next);
    setChoiceState(next);
    try {
      if (next === "system") localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, next);
    } catch {
      // Keep the choice for this visit.
    }
  }

  return <ThemeContext.Provider value={{ choice, setChoice }}>
    {choice !== "dark" && <meta name="theme-color" content="#faf8f5"
      media={choice === "system" ? "(prefers-color-scheme: light)" : undefined} />}
    {choice !== "light" && <meta name="theme-color" content="#232323"
      media={choice === "system" ? "(prefers-color-scheme: dark)" : undefined} />}
    {children}
  </ThemeContext.Provider>;
}

export function ThemeSelect() {
  const t = useTranslations("theme");
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error("ThemeProvider is missing");

  return <div className="icon-select icon-button" title={t("label")}>
    <Icon name={theme.choice} size={20} />
    <select aria-label={t("label")} value={theme.choice} onChange={event => {
      const choice = event.target.value;
      if (choice === "system" || choice === "light" || choice === "dark") theme.setChoice(choice);
    }}>
      <option value="system">{t("system")}</option>
      <option value="light">{t("light")}</option>
      <option value="dark">{t("dark")}</option>
    </select>
  </div>;
}
