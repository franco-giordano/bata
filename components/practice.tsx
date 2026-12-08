"use client";

import Link from "next/link";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { FreeTake, type EmptyBars } from "../lib/free-take";
import { Player } from "../lib/player";
import { PadPractice } from "../lib/pad-practice";
import { emptyTotals } from "../lib/scoring";
import type { Song } from "../lib/song";
import { buildTake, liveMarks, type TakePass } from "../lib/take";
import { GradeTotals, LatestFeedback } from "./feedback";
import { FreeReview } from "./free-review";
import { Icon } from "./icon";
import { PadControls } from "./pad-controls";
import { usePadSession } from "./pad-provider";
import { Score, type ScoreView } from "./score";
import { TakeReport } from "./take-report";

export function Practice({ song, free = false }: { song: Song; free?: boolean }) {
  const session = usePadSession();
  const [player] = useState(() => new Player(song, free));
  const [freeTake] = useState(() => free ? new FreeTake() : undefined);
  const [emptyBars, setEmptyBars] = useState<EmptyBars>("repeat");
  const [freeRevision, updateFreeScore] = useReducer(revision => revision + 1, 0);
  const [editingBar, setEditingBar] = useState<number>();
  const freeBarCount = useRef(1);
  const [, refresh] = useReducer(count => count + 1, 0);
  const [bpm, setBpm] = useState(song.bpm);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<readonly TakePass[]>();
  const [reportOpen, setReportOpen] = useState(false);
  const taking = useRef(false);
  const pad = useRef<PadPractice>(null);
  const scoreViewport = useRef<HTMLDivElement>(null);
  const scoreView = useRef<ScoreView>(null);
  const progress = useRef<HTMLDivElement>(null);
  const playButton = useRef<HTMLButtonElement>(null);
  const restorePlayFocus = useRef(false);

  useEffect(() => {
    if (!session) return;
    const controller = new PadPractice(session, player, refresh);
    pad.current = controller;
    player.onDiscard = predicate => controller.scorer.discard(predicate);

    if (freeTake) controller.onFreeHit = (position, instrument, hit) => {
      if (taking.current) {
        freeTake.strike(position, instrument, hit);
        updateFreeScore();
      }
    };

    let frame: number;
    let active = -1;
    let previousPass = -1;
    let previousRunning = false;
    let previousCountInBeat: number | undefined;
    let previousResult: ReturnType<typeof controller.scorer.result>;
    let previousMeasure: ReturnType<ScoreView["showPosition"]>;
    const draw = (now: number) => {
      const { tick, pass } = player.position;
      const countInBeat = player.countInBeat;
      const bar = freeTake ? freeBarCount.current - 1 : Math.min(song.bars - 1, Math.floor(tick / player.measureLength));
      const barChanged = bar !== active;
      const playhead = freeTake ? player.running ? bar * player.measureLength + tick : undefined : tick;
      const measure = scoreView.current?.showPosition(playhead);
      if ((measure !== previousMeasure || !previousRunning) && player.running && measure && scoreViewport.current) {
        const view = scoreViewport.current.getBoundingClientRect();
        const bounds = measure.element.getBoundingClientRect();
        if (bounds.top < view.top || bounds.bottom > view.bottom) {
          scoreViewport.current.scrollTop += bounds.top - view.top - 16;
        }
      }
      previousMeasure = measure;
      progress.current?.style.setProperty("--progress", String(freeTake && !player.running ? 0 : tick / player.length));
      controller.advance(now);
      const takeStarted = !freeTake && player.running && countInBeat === undefined && controller.canScore && !taking.current;
      if (takeStarted) taking.current = true;
      if (freeTake && taking.current && !player.running && !player.ended) player.finish();
      if (taking.current && player.ended && controller.readyToReview(now)) {
        taking.current = false;
        const events = controller.closeTake(!freeTake && tick === player.length);
        if (freeTake) {
          freeTake.finish(pass);
          updateFreeScore();
        } else {
          setReport(buildTake(song, events, { tick, pass }));
          setReportOpen(true);
        }
      }
      const result = controller.scorer.result(pass);
      if (takeStarted || barChanged || previousPass !== pass || previousRunning !== player.running ||
          previousCountInBeat !== countInBeat || previousResult !== result) {
        active = bar;
        previousPass = pass;
        previousRunning = player.running;
        previousCountInBeat = countInBeat;
        previousResult = result;
        refresh();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      controller.dispose();
      player.dispose();
      pad.current = null;
    };
  }, [player, song, freeTake, session]);

  useEffect(() => {
    if (reportOpen && scoreViewport.current) scoreViewport.current.scrollTop = 0;
  }, [reportOpen]);

  useEffect(() => {
    if (!loading && restorePlayFocus.current) {
      restorePlayFocus.current = false;
      playButton.current?.focus();
    }
  }, [loading]);

  const controller = pad.current;
  const calibrating = !!session?.calibrating;
  const { tick, pass } = player.position;
  const livePass = player.running || taking.current ? pass : undefined;
  const freeMeasures = useMemo(() => freeTake?.measures(emptyBars, livePass), [emptyBars, freeRevision, freeTake, livePass]);
  const freeBar = freeMeasures?.find(bar => bar.index === editingBar) ?? freeMeasures?.at(-1);
  useEffect(() => { freeBarCount.current = freeMeasures?.length ?? 1; }, [freeMeasures]);
  const bar = freeMeasures?.length ?? Math.min(song.bars, Math.floor(tick / player.measureLength) + 1);
  const score = controller?.scorer.result(pass);
  const totals = score?.totals ?? emptyTotals;
  const marks = useMemo(() => liveMarks(song, controller?.scorer.feedback(pass) ?? []), [controller, pass, score, song]);
  const finishing = taking.current && player.ended;
  const reviewingFree = !!freeBar && player.ended && !finishing && !loading;
  const selectedMeasure = reviewingFree && freeMeasures && freeBar ? freeMeasures.indexOf(freeBar) + 1 : undefined;
  useEffect(() => {
    if (selectedMeasure === undefined) return;
    scoreViewport.current?.querySelector(`[data-measure="${selectedMeasure}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedMeasure]);
  const canRecord = !!controller?.canScore;
  const canRestart = !free && player.paused;
  const countInBeat = player.countInBeat;
  const playLabel = free ? player.running ? "Detener grabación" : "Grabar" : player.running ? "Pausar" : "Reproducir";

  async function togglePlay(fromStart = false) {
    if (fromStart && (free || !player.paused)) return;
    if (player.running) {
      if (free) {
        player.finish();
      } else {
        pad.current?.advance(performance.now());
        player.pause();
      }
      refresh();
      return;
    }
    if (!controller || loading || session?.calibrating || finishing || (free && !canRecord)) return;
    if (player.ended) pad.current?.reset();
    setLoading(true);
    setError("");
    try {
      await player.play({ fromStart });
      if (!player.running) return;
      if (fromStart) {
        controller?.reset();
        taking.current = false;
        restorePlayFocus.current = true;
        if (scoreViewport.current) scoreViewport.current.scrollTop = 0;
      }
      if (freeTake) {
        freeTake.clear();
        taking.current = true;
        session?.setLearning();
        setEditingBar(undefined);
        updateFreeScore();
        if (scoreViewport.current) scoreViewport.current.scrollTop = 0;
      }
    }
    catch { setError("No se pudo iniciar el audio."); }
    finally { setLoading(false); }
  }

  function changeBpm(value: number) {
    if (!Number.isInteger(value)) return;
    const next = Math.min(240, Math.max(30, value));
    if (next === bpm) return;
    player.setBpm(next);
    setBpm(next);
  }

  return <main className={reviewingFree ? "practice reviewing-free" : "practice"}>
    <header className="practice-header">
      <div className="practice-width practice-title">
        <Link className="icon-button back" href="/" aria-label="Volver a la biblioteca"><Icon name="back" /></Link>
        <div className="practice-heading"><h1>{song.title}</h1>
          <p className="mono">{reportOpen ? "Revisión de práctica" :
            <>Compás <strong>{bar}</strong>{!free && ` de ${song.bars}`}
              {countInBeat !== undefined && <span> · Cuenta previa {countInBeat}/{song.timeSignature[0]}</span>}</>}</p>
        </div>
        <div className="practice-tools">
          <span className="signature mono">{song.timeSignature.join("/")}</span>
          <PadControls recording={free && taking.current} busy={loading || finishing} onCalibrate={() => {
            controller?.advance(performance.now());
            player.pause();
            refresh();
          }} />
        </div>
      </div>
      <div className="progress" aria-hidden="true"><div ref={progress} /></div>
    </header>
    <div className="score-viewport" ref={scoreViewport}>
      {reportOpen && report ? <TakeReport song={song} passes={report} /> :
        <Score ref={scoreView} song={song} length={player.measureLength} marks={marks}
          transcription={freeMeasures} selectedMeasure={selectedMeasure}
          showFinal={!free || (player.ended && !finishing)} />}
    </div>
    {reviewingFree && freeTake && freeMeasures && freeBar && <FreeReview
      bars={freeMeasures} bar={freeBar} canUndo={freeTake.canUndo} selectBar={setEditingBar}
      reinterpret={reading => {
        freeTake.reinterpret(freeBar.index, reading);
        updateFreeScore();
      }}
      edit={(instrument, tick, action, to) => {
        freeTake.edit(freeBar.index, instrument, tick, action, to);
        updateFreeScore();
      }}
      undo={() => {
        setEditingBar(freeTake.undo());
        updateFreeScore();
      }} />}
    <div className="practice-bottom">
      {error && <p role="alert" className="audio-error">{error}</p>}
      {reportOpen ? <footer className="transport" aria-label="Controles de revisión">
        <div className="practice-width report-footer">
          <button className="small-button" onClick={() => setReportOpen(false)}>Volver a la práctica</button>
        </div>
      </footer> : <>
      {free && <div className="feedback-strip">
        <div className="practice-width feedback-strip-inner">
          <p className="feedback-status" role="status">
            {finishing ? "Finalizando…" : player.running ? canRecord ? "Grabando" : "Grabando · Sin pads asignados disponibles" :
              player.ended ? "Grabación detenida" : canRecord ? "Listo para grabar" : "Conectá una entrada MIDI y asigná un pad."}
          </p>
          <label className="empty-bars">Compases vacíos
            <select value={emptyBars} onChange={event => setEmptyBars(event.target.value as EmptyBars)}>
              <option value="repeat">Repetir</option>
              <option value="keep">Conservar</option>
            </select>
          </label>
        </div>
      </div>}
      {!free && (taking.current || (report && !player.running)) && <div className="feedback-strip">
        <div className="practice-width feedback-strip-inner">
          <p className="feedback-status" role="status">
            {taking.current ? <>
              <span className="mono">Vuelta {pass + 1}</span>
              {score?.latest ? <LatestFeedback feedback={score.latest} /> : <span>Tocá con el pad</span>}
            </> : <span>Última toma</span>}
          </p>
          {taking.current
            ? <button className="small-button finish-button" disabled={finishing || calibrating || loading}
                onClick={() => { player.finish(); refresh(); }}>
                {finishing ? "Finalizando…" : "Finalizar toma"}
              </button>
            : <button className="small-button" onClick={() => setReportOpen(true)}>Ver resultados</button>}
        </div>
        {taking.current && <div className="practice-width live-totals"><GradeTotals totals={totals} /></div>}
      </div>}
      <footer className="transport" aria-label="Controles de reproducción">
        <div className="practice-width transport-inner">
          <button ref={playButton} className={free ? "play-button record-button" : "play-button"}
            aria-label={playLabel} onClick={() => void togglePlay()}
            disabled={!controller || loading || calibrating || finishing || (free && !player.running && !canRecord)}>
            <Icon name={free ? player.running ? "stop" : "record" : player.running ? "pause" : "play"} size={22} />
            {free && <span>{player.running ? "Detener" : "Grabar"}</span>}
          </button>
          {canRestart && <button className="transport-toggle restart-button" onClick={() => void togglePlay(true)}
            disabled={loading || calibrating || finishing}>
            <Icon name="restart" size={19} /><span>Reiniciar</span>
          </button>}
          <div className="tempo-control" role="group" aria-label="Tempo">
            <button className="icon-button" onClick={() => changeBpm(bpm - 1)} disabled={bpm <= 30} aria-label="Bajar BPM"><Icon name="minus" size={16} /></button>
            <div className="tempo-display">
              <input type="number" aria-label="BPM" min="30" max="240" key={bpm} defaultValue={bpm}
                onBlur={event => {
                  const value = event.target.valueAsNumber;
                  if (Number.isInteger(value)) changeBpm(value);
                  event.target.value = String(Number.isInteger(value) ? Math.min(240, Math.max(30, value)) : bpm);
                }}
                onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
              <span>BPM</span>
            </div>
            <button className="icon-button" onClick={() => changeBpm(bpm + 1)} disabled={bpm >= 240} aria-label="Subir BPM"><Icon name="plus" size={16} /></button>
          </div>
          {free ?
            <button className="transport-toggle metronome-button" aria-label="Metrónomo" aria-pressed={player.metronome}
              onClick={() => { player.setMetronome(!player.metronome); refresh(); }}>
              <Icon name="metronome" size={19} /><span>Metrónomo</span>
            </button> :
            <button className="transport-toggle" aria-label="Loop" aria-pressed={player.loop}
              onClick={() => { player.setLoop(!player.loop); refresh(); }}>
              <Icon name="loop" size={19} /><span>Loop</span>
            </button>}
        </div>
      </footer>
      </>}
    </div>
  </main>;
}
