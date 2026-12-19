"use client";

import Link from "next/link";
import { useTranslations } from "use-intl";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { FreeTake, type EmptyBars } from "../lib/practice/free-take";
import { Player } from "../lib/audio/player";
import { PadPractice } from "../lib/practice/pad-practice";
import { emptyTotals } from "../lib/practice/scoring";
import type { BarRange, Song } from "../lib/music/song";
import { buildTake, liveMarks, type Take } from "../lib/practice/take";
import { GradeTotals, LatestFeedback } from "./feedback";
import { FreeReview } from "./free-review";
import { Icon } from "./icon";
import { PadControls } from "./pad-controls";
import { usePadSession } from "./pad-provider";
import { Score, type ScoreView } from "./score";
import { useScoreSelection } from "./score-selection";
import { TakeReport } from "./take-report";

export function Practice({ song, free = false }: { song: Song; free?: boolean }) {
  const t = useTranslations();
  const title = t.has(`songs.${song.id}`) ? t(`songs.${song.id}`) : song.title;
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
  const [error, setError] = useState(false);
  const [report, setReport] = useState<Take>();
  const [reportOpen, setReportOpen] = useState(false);
  const taking = useRef(false);
  const pad = useRef<PadPractice>(null);
  const scoreViewport = useRef<HTMLDivElement>(null);
  const scoreView = useRef<ScoreView>(null);
  const progress = useRef<HTMLDivElement>(null);
  const reportHeading = useRef<HTMLHeadingElement>(null);
  const playButton = useRef<HTMLButtonElement>(null);
  const restorePlayFocus = useRef(false);
  const calibrating = !!session?.calibrating;
  const finishing = taking.current && player.ended;
  const scoreBusy = loading || calibrating || finishing;

  const playbackKey = `bata2.playback.${song.id}`;
  useEffect(() => {
    try {
      const stored = localStorage.getItem(playbackKey);
      if (!stored) return;
      const settings = JSON.parse(stored);
      if (typeof settings?.countIn === "boolean") player.countInEnabled = settings.countIn;
      if (typeof settings?.metronome === "boolean") player.setMetronome(settings.metronome);
      if (typeof settings?.loop === "boolean") player.setLoop(settings.loop);
      refresh();
    } catch { /* Keep the defaults when storage is unavailable or invalid. */ }
  }, [player, playbackKey]);

  function savePlaybackSettings() {
    const { countInEnabled: countIn, metronome, loop } = player;
    try { localStorage.setItem(playbackKey, JSON.stringify({ countIn, metronome, loop })); }
    catch { /* The controls still work without browser storage. */ }
    refresh();
  }

  const revealBar = useCallback((bar: number) => {
    const viewport = scoreViewport.current;
    if (!viewport) return;
    if (bar === 0) viewport.scrollTop = 0;
    else viewport.querySelector(`[data-measure="${bar + 1}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);

  const seek = useCallback((bar: number, range?: BarRange) => {
    if (scoreBusy) return;
    pad.current?.reset();
    taking.current = false;
    player.seek(bar, range);
    revealBar(bar);
    refresh();
  }, [player, revealBar, scoreBusy]);

  const activateBar = useCallback((bar: number, extend: boolean) => {
    const range = player.focus;
    if (extend) {
      const anchor = Math.min(range?.last ?? song.bars - 1, Math.floor(player.position.tick / player.measureLength));
      const first = Math.min(anchor, bar);
      seek(first, { first, last: Math.max(anchor, bar) });
    } else {
      seek(bar, range && bar >= range.first && bar <= range.last ? range : undefined);
    }
  }, [player, seek, song.bars]);

  const { handlers, preview, gesture } = useScoreSelection(scoreViewport, !free && !reportOpen && !scoreBusy,
    activateBar, range => seek(range.first, range));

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
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let previousFrame = performance.now();
    let lastScrollTop: number | undefined;
    let manualScrollAt: number | undefined;

    function followMeasure(now: number, viewport: HTMLDivElement, measure: HTMLDivElement) {
      const scrollTop = viewport.scrollTop;
      // A change since our last write comes from scrolling outside of playback.
      if (lastScrollTop !== undefined && scrollTop !== lastScrollTop) manualScrollAt = now;
      lastScrollTop = scrollTop;

      const bounds = measure.getBoundingClientRect();
      const height = viewport.clientHeight;
      const top = bounds.top - viewport.getBoundingClientRect().top;
      if (manualScrollAt !== undefined) {
        // Let the gesture settle and wait for the active bar to come back into view.
        if (now - manualScrollAt < 160 || top >= height || top + bounds.height <= 0) return;
        manualScrollAt = undefined;
      }

      const leadIn = Math.min(bounds.height + 16, height / 4, Math.max(0, height - bounds.height));
      const target = Math.max(0, Math.min(scrollTop + top - leadIn, viewport.scrollHeight - height));
      const distance = target - scrollTop;
      if (Math.abs(distance) < 1) return;

      const fraction = reducedMotion.matches ? 1 : 1 - Math.exp(-Math.min(32, now - previousFrame) / 70);
      const step = Math.max(1, Math.round(Math.abs(distance) * fraction));
      viewport.scrollTop = scrollTop + Math.sign(distance) * step;
      lastScrollTop = viewport.scrollTop;
    }

    const draw = (now: number) => {
      const { tick, pass } = player.position;
      const countInBeat = player.countInBeat;
      const lastBar = player.focus?.last ?? song.bars - 1;
      const bar = freeTake ? freeBarCount.current - 1 : Math.min(lastBar, Math.floor(tick / player.measureLength));
      const barChanged = bar !== active;
      const playhead = freeTake ? player.running ? bar * player.measureLength + tick : undefined : tick;
      const measure = scoreView.current?.showPosition(playhead, freeTake ? undefined : lastBar);
      if (!player.running) {
        lastScrollTop = undefined;
        manualScrollAt = undefined;
      } else if (!gesture.current && measure && scoreViewport.current) {
        followMeasure(now, scoreViewport.current, measure.element);
      }
      previousFrame = now;
      progress.current?.style.setProperty("--progress", String(freeTake && !player.running ? 0 : player.progress));
      controller.advance(now);
      const takeStarted = !freeTake && player.running && countInBeat === undefined && controller.canScore && !taking.current;
      if (takeStarted) taking.current = true;
      if (freeTake && taking.current && !player.running && !player.ended) player.finish();
      if (taking.current && player.ended && controller.readyToReview(now)) {
        taking.current = false;
        const events = controller.closeTake(!freeTake && player.completed);
        if (freeTake) {
          freeTake.finish(pass);
          updateFreeScore();
        } else {
          setReport(buildTake(song, events, { tick, pass }, { range: player.focus, startBar: player.takeStartBar }));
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
  }, [player, song, freeTake, session, gesture]);

  useEffect(() => {
    if (reportOpen) reportHeading.current?.focus();
  }, [reportOpen]);

  useEffect(() => {
    if (!loading && restorePlayFocus.current) {
      restorePlayFocus.current = false;
      playButton.current?.focus();
    }
  }, [loading]);

  const controller = pad.current;
  const { tick, pass } = player.position;
  const livePass = player.running || taking.current ? pass : undefined;
  const freeMeasures = useMemo(() => freeTake?.measures(emptyBars, livePass), [emptyBars, freeRevision, freeTake, livePass]);
  const freeBar = freeMeasures?.find(bar => bar.index === editingBar) ?? freeMeasures?.at(-1);
  useEffect(() => { freeBarCount.current = freeMeasures?.length ?? 1; }, [freeMeasures]);
  const focus = player.focus;
  const bar = freeMeasures?.length ?? Math.min((focus?.last ?? song.bars - 1) + 1, Math.floor(tick / player.measureLength) + 1);
  const score = controller?.scorer.result(pass);
  const totals = score?.totals ?? emptyTotals;
  const marks = useMemo(() => liveMarks(song, controller?.scorer.feedback(pass) ?? []), [controller, pass, score, song]);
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
  const playLabel = free ? player.running ? t("practice.stopRecording") : t("practice.record") : player.running ? t("practice.pause") : t("practice.play");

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
    setError(false);
    try {
      await player.play({ fromStart });
      if (!player.running) return;
      if (fromStart) {
        controller?.reset();
        taking.current = false;
        restorePlayFocus.current = true;
        revealBar(player.focus?.first ?? 0);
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
    catch { setError(true); }
    finally { setLoading(false); }
  }

  function changeBpm(value: number) {
    if (!Number.isInteger(value)) return;
    const next = Math.min(240, Math.max(30, value));
    if (next === bpm) return;
    player.setBpm(next);
    setBpm(next);
  }

  return <main className={reportOpen ? "practice reviewing-take" : reviewingFree ? "practice reviewing-free" : "practice"}>
    <title>{t("metadata.practice", { title })}</title>
    <meta name="description" content={t("metadata.description")} />
    <header className="practice-header">
      <div className="practice-width practice-title">
        {reportOpen ? <button className="icon-button back" aria-label={t("practice.returnPractice")}
          onClick={() => setReportOpen(false)}><Icon name="back" /></button> :
          <Link className="icon-button back" href="/" aria-label={t("practice.back")}><Icon name="back" /></Link>}
        <div className="practice-heading">
          {reportOpen
            ? <><h1 id="take-report-title" ref={reportHeading} tabIndex={-1}>{t("report.title")}</h1><p>{title}</p></>
            : <><h1>{title}</h1><p className="mono">
              {free
                ? t.rich("bar.current", { bar, strong: chunks => <strong>{chunks}</strong> })
                : t.rich("bar.progress", { bar, total: song.bars, strong: chunks => <strong>{chunks}</strong> })}
              {countInBeat !== undefined && <span> · {t("practice.countIn", { beat: countInBeat, total: song.timeSignature[0] })}</span>}
            </p></>}
        </div>
        <PadControls recording={free && taking.current} busy={loading || finishing} onCalibrate={() => {
          controller?.advance(performance.now());
          player.pause();
          refresh();
        }} />
      </div>
      <div className="progress" aria-hidden="true"><div ref={progress} /></div>
    </header>
    {reportOpen && report ? <TakeReport song={song} take={report} /> :
      <div className="practice-score">
        {!free && <span className="visually-hidden" id="practice-focus-help">{t("practice.focusKeyboard")}</span>}
        {focus && <div className="practice-focus practice-width">
          <p role="status">{focus.first === focus.last
            ? t("practice.focusBar", { bar: focus.first + 1 })
            : t("practice.focusBars", { first: focus.first + 1, last: focus.last + 1 })}</p>
          <button className="small-button" disabled={scoreBusy} onClick={() => seek(0)}>{t("practice.clearFocus")}</button>
        </div>}
        <div className={free ? "score-viewport" : "score-viewport interactive-score"} ref={scoreViewport} {...handlers}
          onContextMenu={event => { if (gesture.current?.touch) event.preventDefault(); }}>
          <Score ref={scoreView} song={song} length={player.measureLength} marks={marks}
            transcription={freeMeasures} selectedMeasure={selectedMeasure}
            focus={preview ?? focus} onBarActivate={free ? undefined : activateBar} barActionsDisabled={scoreBusy}
            showFinal={!free || (player.ended && !finishing)} />
        </div>
      </div>}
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
    {!reportOpen && <div className="practice-bottom">
      {error && <p role="alert" className="audio-error">{t("practice.audioError")}</p>}
      {free && <div className="feedback-strip">
        <div className="practice-width feedback-strip-inner">
          <p className="feedback-status" role="status">
            {finishing ? t("practice.finalizing") : player.running ? canRecord ? t("practice.recording") : t("practice.recordingUnavailable") :
              player.ended ? t("practice.stopped") : canRecord ? t("practice.ready") : t("practice.connectPads")}
          </p>
          <label className="empty-bars">{t("practice.emptyBars")}
            <select value={emptyBars} onChange={event => setEmptyBars(event.target.value as EmptyBars)}>
              <option value="repeat">{t("practice.repeat")}</option>
              <option value="keep">{t("practice.keep")}</option>
            </select>
          </label>
        </div>
      </div>}
      {!free && (taking.current || (report && !player.running)) && <div className="feedback-strip">
        <div className="practice-width feedback-strip-inner">
          <p className="feedback-status" role="status">
            {taking.current ? <>
              <span className="mono">{t("practice.pass", { pass: pass + 1 })}</span>
              {score?.latest ? <LatestFeedback feedback={score.latest} /> : <span>{t("practice.playPad")}</span>}
            </> : <span>{t("practice.lastTake")}</span>}
          </p>
          {taking.current ? <button className="small-button finish-button" disabled={finishing || calibrating || loading}
            onClick={() => { player.finish(); refresh(); }}>
            {finishing ? t("practice.finalizing") : t("practice.finishTake")}
          </button> :
            <button className="small-button" onClick={() => setReportOpen(true)}>{t("practice.results")}</button>}
        </div>
        {taking.current && <div className="practice-width live-totals"><GradeTotals totals={totals} /></div>}
      </div>}
      <footer className="transport" aria-label={t("practice.transport")}>
        <div className="practice-width transport-inner">
          <button ref={playButton} className={free ? "play-button record-button" : "play-button"}
            aria-label={playLabel} onClick={() => void togglePlay()}
            disabled={!controller || loading || calibrating || finishing || (free && !player.running && !canRecord)}>
            <Icon name={free ? player.running ? "stop" : "record" : player.running ? "pause" : "play"} size={22} />
            {free && <span>{player.running ? t("practice.stop") : t("practice.record")}</span>}
          </button>
          {canRestart && <button className="transport-toggle restart-button" aria-label={t("practice.restart")} onClick={() => void togglePlay(true)}
            disabled={loading || calibrating || finishing}>
            <Icon name="restart" size={19} /><span>{t("practice.restart")}</span>
          </button>}
          <div className="tempo-control" role="group" aria-label={t("practice.tempo")}>
            <button className="icon-button" onClick={() => changeBpm(bpm - 1)} disabled={bpm <= 30} aria-label={t("practice.lowerBpm")}><Icon name="minus" size={16} /></button>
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
            <button className="icon-button" onClick={() => changeBpm(bpm + 1)} disabled={bpm >= 240} aria-label={t("practice.raiseBpm")}><Icon name="plus" size={16} /></button>
          </div>
          <div className="playback-options">
            {!free && <button className="transport-toggle" aria-label={t("practice.countInToggle")} aria-pressed={player.countInEnabled}
              onClick={() => { player.countInEnabled = !player.countInEnabled; savePlaybackSettings(); }}>
              <Icon name="countIn" size={19} /><span>{t("practice.countInToggle")}</span>
            </button>}
            <button className="transport-toggle" aria-label={t("practice.metronome")} aria-pressed={player.metronome}
              onClick={() => { player.setMetronome(!player.metronome); savePlaybackSettings(); }}>
              <Icon name="metronome" size={19} /><span>{t("practice.metronome")}</span>
            </button>
            {!free && <button className="transport-toggle" aria-label={t("practice.loop")} aria-pressed={player.loop}
              onClick={() => { player.setLoop(!player.loop); savePlaybackSettings(); }}>
              <Icon name="loop" size={19} /><span>{t("practice.loop")}</span>
            </button>}
          </div>
        </div>
      </footer>
    </div>}
  </main>;
}
