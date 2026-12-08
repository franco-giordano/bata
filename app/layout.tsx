import "@fontsource-variable/hubot-sans/wdth.css";
import "@fontsource-variable/commissioner";
import "@fontsource-variable/reddit-mono";
import { PadProvider } from "../components/pad-provider";
import { LanguageProvider } from "../components/language-provider";
import "./globals.css";

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es-AR"><body><LanguageProvider><PadProvider>{children}</PadProvider></LanguageProvider></body></html>;
}
