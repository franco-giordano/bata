"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { Calibration, CalibrationAudio } from "../lib/calibration";
import { controlFromKey, midiControlParts, type Control, type InputStatus } from "../lib/input";
import { maxCorrectionMs } from "../lib/pad-session";
import { instrumentNames, instruments, type Instrument } from "../lib/song";
import { Icon } from "./icon";
import { usePadSession } from "./pad-provider";

const statusText: Record<InputStatus, string> = {
  unavailable: "Web MIDI no está disponible. Abrí la app por HTTPS en un navegador compatible.",
  disconnected: "Sin conexión",
  connecting: "Conectando MIDI…",
  waiting: "Esperando una entrada MIDI…",
  connected: "MIDI conectado",
  disconnecting: "Desconectando…",
  lost: "Se perdió la conexión MIDI. Esperando que se reconecte…",
  denied: "El navegador no permitió el acceso a MIDI.",
  error: "No se pudo abrir la entrada MIDI.",
};

type CalibrationRun = { audio: CalibrationAudio; model: Calibration; frame?: number };

export function PadControls({ recording = false, busy = false, onCalibrate }: {
  recording?: boolean;
  busy?: boolean;
  onCalibrate?: () => void;
}) {
  const session = usePadSession();
  const input = session?.input;
  const status = input?.status ?? "disconnected";
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Instrument>("snare");
  const [result, setResult] = useState<Calibration["result"]>();
  const [message, setMessage] = useState("");
  const [, refresh] = useReducer(count => count + 1, 0);
  const controls = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const calibration = useRef<CalibrationRun>(null);

  const stopCalibration = useCallback(() => {
    const run = calibration.current;
    if (!run) return;
    calibration.current = null;
    if (run.frame !== undefined) cancelAnimationFrame(run.frame);
    run.audio.dispose();
    session?.setCalibration();
  }, [session]);

  useEffect(() => {
    if (!session) return;
    const unsubscribe = session.subscribe({ change: refresh, activity: () => { if (panel.current) refresh(); } });
    return () => {
      unsubscribe();
      session.setLearning();
      stopCalibration();
    };
  }, [session, stopCalibration]);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !controls.current?.contains(event.target)) {
        session?.setLearning();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open, session]);

  function closePanel() {
    session?.setLearning();
    setOpen(false);
    button.current?.focus();
  }

  async function startCalibration() {
    if (!session || !input || input.status !== "connected" || calibration.current || busy || recording) return;
    onCalibrate?.();
    session.setLearning();
    setResult(undefined);
    setMessage("");
    let run: CalibrationRun | undefined;
    try {
      const active: CalibrationRun = { audio: new CalibrationAudio(), model: new Calibration() };
      run = active;
      calibration.current = active;
      const { audio, model } = run;
      let start: number | undefined;
      session.setCalibration(hit => {
        if (start !== undefined) model.strike((audio.time(hit.onset) - start) * 1000);
      });
      const draw = (now: number) => {
        const connected = input.status === "connected";
        if (!connected || (start !== undefined && model.complete((audio.time(now) - start) * 1000, input.deliveryAllowanceMs))) {
          const estimate = connected ? model.result : undefined;
          stopCalibration();
          setResult(estimate);
          setMessage(estimate ? "" : "Calibración incompleta.");
        } else {
          active.frame = requestAnimationFrame(draw);
        }
      };
      active.frame = requestAnimationFrame(draw);
      start = await audio.play();
    } catch {
      if (run && calibration.current !== run) return;
      stopCalibration();
      setMessage("No se pudo iniciar la calibración.");
    }
  }

  const devices = open ? input?.devices ?? [] : [];
  function controlLabel(control: Control) {
    const parts = midiControlParts(control);
    const device = parts && devices.find(({ id }) => id === parts.deviceId);
    if (parts && device) return `${device.name} · Canal ${parts.channel + 1} · Nota ${parts.note}`;
  }

  const assignments = open ? Object.entries(session?.assignments ?? {}).flatMap(([key, instrument]) => {
    const control = controlFromKey(key);
    const label = control && controlLabel(control);
    return label ? [{ key, label, instrument }] : [];
  }) : [];
  const lastHit = session?.lastHit;
  const lastHitLabel = lastHit && controlLabel(lastHit.control);
  const calibrating = session?.calibrating;
  const learning = session?.learning;

  return <div className="pad-settings" ref={controls}
    onKeyDown={event => { if (open && event.key === "Escape") { event.stopPropagation(); closePanel(); } }}>
    <button ref={button} className="small-button pad-button" aria-expanded={open} aria-controls={open ? "pad-panel" : undefined}
      onClick={() => open ? closePanel() : setOpen(true)}>
      <Icon name="pad" size={17} />Pad
      <span className="status-dot" data-connected={status === "connected"} aria-hidden="true" />
    </button>
    {open && <section ref={panel} id="pad-panel" className="pad-panel" aria-labelledby="pad-heading">
      <div className="panel-heading">
        <h2 id="pad-heading">Pad</h2>
        <button className="icon-button" onClick={closePanel} aria-label="Cerrar ajustes de pad"><Icon name="close" size={18} /></button>
      </div>
      <div className="panel-section">
        <div className="connection">
          <p role="status"><span className="status-dot" data-connected={status === "connected"} />{statusText[status]}</p>
          {status !== "unavailable" && <button className="small-button"
            disabled={!input || (status === "connecting" && !input.enabled) || status === "disconnecting"}
            onClick={() => { if (input?.enabled) void input.disconnect(); else void input?.connect(); }}>
            {input?.enabled ? "Desconectar" : "Conectar MIDI"}
          </button>}
        </div>
        {devices.length > 0 && <p className="detected">{devices.map(({ name }) => name).join(" · ")}</p>}
      </div>
      <div className="panel-section">
        <h3>Asignación</h3>
        <div className="panel-fields">
          <select aria-label="Instrumento para asignar" value={selected} disabled={!!learning}
            onChange={event => setSelected(event.target.value as Instrument)}>
            {instruments.map(instrument => <option key={instrument} value={instrument}>{instrumentNames[instrument]}</option>)}
          </select>
          <button className="small-button" disabled={status !== "connected" || calibrating || recording}
            onClick={() => session?.setLearning(learning ? undefined : selected)}>
            {learning ? "Cancelar asignación" : "Asignar pad"}
          </button>
        </div>
        {learning && <p role="status">Golpeá el pad que quieras asignar a {instrumentNames[learning].toLowerCase()}.</p>}
        {assignments.length > 0 && <ul className="assignments">
          {assignments.map(({ key, label, instrument }) => <li key={key}>{label} <span>{instrumentNames[instrument]}</span></li>)}
        </ul>}
        {lastHit && lastHitLabel && <p className="detected mono">{lastHitLabel} · Velocidad {lastHit.velocity}</p>}
      </div>
      <div className="panel-section">
        <h3>Calibración</h3>
        <div className="panel-fields">
          <label className="correction">Corrección <input type="number" min={-maxCorrectionMs} max={maxCorrectionMs}
            value={session?.correction ?? 0} disabled={!session || calibrating || busy}
            onChange={event => session?.setCorrection(Number(event.target.value))} /> ms</label>
          <button className="small-button" disabled={!calibrating && (status !== "connected" || busy || recording)}
            onClick={() => calibrating ? stopCalibration() : void startCalibration()}>
            {calibrating ? "Cancelar prueba" : "Probar con clics"}
          </button>
        </div>
        {calibrating && <p role="status">Seguí al menos 8 clics. Dejá de tocar para terminar. Golpes: {calibration.current?.model.count ?? 0}.</p>}
        {message && <p role="status">{message}</p>}
        {result && <div className="panel-fields">
          <p>{result.correction} ms · Variación {result.variation} ms</p>
          <button className="small-button" onClick={() => {
            session?.setCorrection(result.correction);
            setResult(undefined);
          }}>Aplicar</button>
        </div>}
      </div>
    </section>}
  </div>;
}
