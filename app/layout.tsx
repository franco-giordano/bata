import "@fontsource-variable/hubot-sans/wdth.css";
import "@fontsource-variable/commissioner";
import "@fontsource-variable/reddit-mono";
import type { Metadata } from "next";
import { PadProvider } from "../components/pad-provider";
import { LanguageProvider } from "../components/language-provider";
import { RegisterServiceWorker } from "../components/register-service-worker";
import { ThemeProvider } from "../components/theme-provider";
import "./globals.css";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export const metadata: Metadata = {
  manifest: `${basePath}/manifest.webmanifest`,
  icons: {
    icon: `${basePath}/favicon.ico`,
    apple: `${basePath}/assets/icons/bata-mark-180.png`,
  },
};

const themeStorageKey = "bata2.theme";
// Apply a saved override before the static page paints, including on direct practice links.
const initialTheme = `try {
  const theme = localStorage.getItem("${themeStorageKey}");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch {}`;

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-AR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: initialTheme }} />
      </head>
      <body>
        <RegisterServiceWorker />
        <ThemeProvider storageKey={themeStorageKey}>
          <LanguageProvider><PadProvider>{children}</PadProvider></LanguageProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
