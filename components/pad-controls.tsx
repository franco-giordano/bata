"use client";

import { useTranslations } from "use-intl";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { Calibration, CalibrationAudio } from "../lib/devices/calibration";
import { controlFromKey, midiControlParts, type Control } from "../lib/devices/input";
import { maxCorrectionMs } from "../lib/devices/pad-session";
import { instruments, type Instrument } from "../lib/music/song";
import { Icon } from "./icon";
import { usePadSession } from "./pad-provider";

type CalibrationRun = { audio: CalibrationAudio; model: Calibration; frame?: number };

function shortDeviceName(name: string) {
  const [client, port] = name.replace(/\s+\d+:\d+$/, "").split(/:(.+)/);
  return port?.trim().startsWith(client.trim()) ? port.trim() : name;
}

export function PadControls({ recording = false, busy = false, onCalibrate }: {
  recording?: boolean;
  busy?: boolean;
  onCalibrate?: () => void;
}) {
  const t = useTranslations();
  const session = usePadSession();
  const input = session?.input;
  const status = input?.status ?? "disconnected";
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Instrument>("snare");
  const [result, setResult] = useState<Calibration["result"]>();
  const [message, setMessage] = useState<"calibrationIncomplete" | "calibrationError">();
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
    setMessage(undefined);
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
          setMessage(estimate ? undefined : "calibrationIncomplete");
        } else {
          active.frame = requestAnimationFrame(draw);
        }
      };
      active.frame = requestAnimationFrame(draw);
      start = await audio.play();
    } catch {
      if (run && calibration.current !== run) return;
      stopCalibration();
      setMessage("calibrationError");
    }
  }

  const devices = open ? (input?.devices ?? []).map(device => ({
    ...device,
    label: shortDeviceName(device.name) || t("pad.midiInput"),
  })) : [];
  function controlDetails(control: Control) {
    const parts = midiControlParts(control);
    const device = parts && devices.find(({ id }) => id === parts.deviceId);
    if (parts && device) return { device, label: t("pad.control", { channel: parts.channel + 1, note: parts.note }) };
  }

  const assignments = open ? Object.entries(session?.assignments ?? {}).flatMap(([key, instrument]) => {
    const control = controlFromKey(key);
    const details = control && controlDetails(control);
    return details ? [{ key, ...details, instrument }] : [];
  }) : [];
  const lastHit = session?.lastHit;
  const lastHitDetails = lastHit && controlDetails(lastHit.control);
  const calibrating = session?.calibrating;
  const learning = session?.learning;

  return <div className="pad-settings" ref={controls}
    onKeyDown={event => { if (open && event.key === "Escape") { event.stopPropagation(); closePanel(); } }}>
    <button ref={button} className="small-button pad-button" aria-expanded={open} aria-controls={open ? "pad-panel" : undefined}
      onClick={() => open ? closePanel() : setOpen(true)}>
      <Icon name="pad" size={17} />{t("pad.title")}
      <span className="status-dot" data-connected={status === "connected"} aria-hidden="true" />
    </button>
    {open && <section ref={panel} id="pad-panel" className="pad-panel" aria-labelledby="pad-heading">
      <div className="panel-heading">
        <h2 id="pad-heading">{t("pad.title")}</h2>
        <button className="icon-button" onClick={closePanel} aria-label={t("pad.close")}><Icon name="close" size={18} /></button>
      </div>
      <div className="panel-section">
        <div className="connection">
          <p role="status"><span className="status-dot" data-connected={status === "connected"} />{t(`pad.${status}`)}</p>
          {status !== "unavailable" && <button className="small-button"
            disabled={!input || (status === "connecting" && !input.enabled) || status === "disconnecting"}
            onClick={() => { if (input?.enabled) void input.disconnect(); else void input?.connect(); }}>
            {input?.enabled ? t("pad.disconnect") : t("pad.connect")}
          </button>}
        </div>
        {devices.length > 0 && <ul className="detected midi-devices">
          {devices.map(device => <li key={device.id} className="midi-device" title={device.name}>{device.label}</li>)}
        </ul>}
      </div>
      <div className="panel-section">
        <h3>{t("pad.assignment")}</h3>
        <div className="panel-fields">
          <select aria-label={t("pad.instrument")} value={selected} disabled={!!learning}
            onChange={event => setSelected(event.target.value as Instrument)}>
            {instruments.map(instrument => <option key={instrument} value={instrument}>{t(`instruments.${instrument}`)}</option>)}
          </select>
          <button className="small-button" disabled={status !== "connected" || calibrating || recording}
            onClick={() => session?.setLearning(learning ? undefined : selected)}>
            {learning ? t("pad.cancelAssignment") : t("pad.assign")}
          </button>
        </div>
        {learning && <p role="status">{t("pad.hitToAssign", { instrument: t(`instruments.${learning}`) })}</p>}
        {assignments.length > 0 && <ul className="assignments">
          {assignments.map(({ key, label, device, instrument }) => <li key={key}>
            <strong>{t(`instruments.${instrument}`)}</strong>
            <span className="midi-device" title={device.name}>{device.label}</span>
            <span>{label}</span>
          </li>)}
        </ul>}
        {lastHit && lastHitDetails && <p className="detected" title={lastHitDetails.device.name}>
          {t("pad.lastHit", { control: lastHitDetails.label, velocity: lastHit.velocity })}
        </p>}
      </div>
      <div className="panel-section">
        <h3>{t("pad.calibration")}</h3>
        <div className="panel-fields">
          <label className="correction">{t("pad.correction")} <input type="number" min={-maxCorrectionMs} max={maxCorrectionMs}
            value={session?.correction ?? 0} disabled={!session || calibrating || busy}
            onChange={event => session?.setCorrection(Number(event.target.value))} /> ms</label>
          <button className="small-button" disabled={!calibrating && (status !== "connected" || busy || recording)}
            onClick={() => calibrating ? stopCalibration() : void startCalibration()}>
            {calibrating ? t("pad.cancelTest") : t("pad.testClicks")}
          </button>
        </div>
        {calibrating && <div className="calibration-feedback">
          <p>{t("pad.calibrationInstructions")}</p>
          <span className="mono" role="status">{t("pad.calibrationHits", { count: calibration.current?.model.count ?? 0 })}</span>
        </div>}
        {message && <p role="status">{t(`pad.${message}`)}</p>}
        {result && <div className="calibration-feedback">
          <p role="status">{t("pad.calibrationResult", result)}</p>
          <button className="small-button" onClick={() => {
            session?.setCorrection(result.correction);
            setResult(undefined);
          }}>{t("pad.apply")}</button>
        </div>}
      </div>
    </section>}
  </div>;
}
