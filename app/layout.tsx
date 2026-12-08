import type { Metadata } from "next";
import "@fontsource-variable/hubot-sans/wdth.css";
import "@fontsource-variable/commissioner";
import "@fontsource-variable/reddit-mono";
import { PadProvider } from "../components/pad-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Bata · Biblioteca", template: "%s · Bata" },
  description: "Biblioteca de ritmos y práctica de batería.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es"><body><PadProvider>{children}</PadProvider></body></html>;
}
