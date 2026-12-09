"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { browserInput, type MidiInput } from "../lib/devices/midi";
import { PadSession, assignmentStorageKey, correctionStorageKey, isCorrection, isInstrument, readSettings } from "../lib/devices/pad-session";

const PadContext = createContext<PadSession<MidiInput> | undefined>(undefined);
const browserSettings = { getItem: (key: string) => localStorage.getItem(key) };

function saveSettings(key: string, value: object) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* The current settings still work if storage is unavailable. */ }
}

export function PadProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<PadSession<MidiInput>>();

  useEffect(() => {
    const input = browserInput();
    const corrections = readSettings(browserSettings, correctionStorageKey, isCorrection);
    const session = new PadSession(input, readSettings(browserSettings, assignmentStorageKey, isInstrument),
      corrections[input.profile] ?? 0,
      assignments => saveSettings(assignmentStorageKey, assignments),
      correction => saveSettings(correctionStorageKey, { ...corrections, [input.profile]: correction }),
    );
    setSession(session);
    return () => session.dispose();
  }, []);

  useEffect(() => {
    void session?.input.connect();
  }, [session]);

  return <PadContext.Provider value={session}>{children}</PadContext.Provider>;
}

export function usePadSession() {
  return useContext(PadContext);
}
