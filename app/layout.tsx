import "@fontsource-variable/hubot-sans/wdth.css";
import "@fontsource-variable/commissioner";
import "@fontsource-variable/reddit-mono";
import type { Metadata, Viewport } from "next";
import { PadProvider } from "../components/pad-provider";
import { LanguageProvider } from "../components/language-provider";
import { RegisterServiceWorker } from "../components/register-service-worker";
import "./globals.css";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export const metadata: Metadata = {
  manifest: `${basePath}/manifest.webmanifest`,
  icons: {
    icon: `${basePath}/favicon.ico`,
    apple: `${basePath}/assets/icons/bata-mark-180.png`,
  },
};

export const viewport: Viewport = { themeColor: "#f5f4ef" };

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-AR">
      <body>
        <RegisterServiceWorker />
        <LanguageProvider><PadProvider>{children}</PadProvider></LanguageProvider>
      </body>
    </html>
  );
}
