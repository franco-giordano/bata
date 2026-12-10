import { useFormatter, useTranslations } from "use-intl";
import { memo, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import type { EngravedMeasure, MeasureLayout, Position } from "../lib/notation/engraving";
import type { TranscribedBar } from "../lib/practice/free-take";
import { tickNumber } from "../lib/music/rhythm";
import { groupMeasures, instruments, type BarRange, type Instrument, type MeasureHits, type Song } from "../lib/music/song";
import { noteMarkKey, type ScoreMark } from "../lib/practice/take";

type EngraveRow = typeof import("../lib/notation/engraving").engraveRow;

interface MeasureView {
  element: HTMLDivElement;
  positions: readonly Position[];
}

export interface ScoreView {
  showPosition(tick?: number, lastBar?: number): MeasureView | undefined;
}

function xAtTick(positions: readonly Position[], tick: number) {
  const next = positions.findIndex(position => position.tick > tick);
  if (next < 0) return positions.at(-1)!.x;
  if (next === 0) return positions[0].x;
  const [left, right] = [positions[next - 1], positions[next]];
  return left.x + (right.x - left.x) * (tick - left.tick) / (right.tick - left.tick);
}

const noMarks: readonly ScoreMark[] = [];

export const Score = memo(function Score({
  song, length, ref, marks = noMarks, recorded, transcription, selectedMeasure, showFinal = true, referenceInstruments,
  barOffset = 0, focus, onBarActivate, barActionsDisabled = false,
}: {
  song: Song; length: number; ref?: Ref<ScoreView>; marks?: readonly ScoreMark[];
  recorded?: readonly MeasureHits[]; transcription?: readonly TranscribedBar[]; selectedMeasure?: number; showFinal?: boolean;
  referenceInstruments?: ReadonlySet<Instrument>;
  barOffset?: number; focus?: BarRange; onBarActivate?: (bar: number, extend: boolean) => void; barActionsDisabled?: boolean;
}) {
  const t = useTranslations("practice");
  const sheet = useRef<HTMLDivElement>(null);
  const views = useRef<MeasureView[]>([]);
  const current = useRef<MeasureView | undefined>(undefined);
  const [width, setWidth] = useState(0);
  const [engrave, setEngrave] = useState<EngraveRow>();
  const [error, setError] = useState(false);
  const bars = useMemo(() => transcription?.map(bar => bar.hits) ?? recorded ?? groupMeasures(song), [transcription, recorded, song]);
  const barCount = bars.length;
  const marksByBar = useMemo(() => {
    const grouped = new Map<number, ScoreMark[]>();
    for (const mark of marks) {
      const bar = Math.floor(mark.tick / length);
      const local = grouped.get(bar) ?? [];
      local.push({ ...mark, tick: mark.tick - bar * length });
      grouped.set(bar, local);
    }
    return grouped;
  }, [length, marks]);
  const rows = useMemo(() => {
    if (!width) return [];
    const perRow = Math.min(3, Math.max(1, Math.floor(width / 290)));
    const rows: MeasureLayout[][] = [];
    for (let first = 0; first < bars.length; first += perRow) {
      const clefSpace = first === 0 && perRow > 1 ? 32 : 0;
      const barWidth = (width - 2 - clefSpace) / perRow;
      let x = 1;
      rows.push(bars.slice(first, first + perRow).map((hits, index) => {
        const bar = first + index;
        const written = transcription?.[bar];
        const positions = written ? new Set(instruments.filter(instrument => hits[instrument].length).flatMap(instrument =>
          written.voices[instrument].flatMap(group => group.slots.some(slot => slot.strikes.length)
            ? group.slots.map(({ tick }) => tickNumber(tick)) : [group.start]))).size : 0;
        const width = Math.max(barWidth + (index === 0 ? clefSpace : 0), positions * 19 + (bar === 0 ? 64 : 24));
        const measure = { bar, x, width, hits, transcription: written, final: showFinal && bar === bars.length - 1 };
        x += width;
        return measure;
      }));
    }
    return rows;
  }, [bars, showFinal, transcription, width]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    if (sheet.current) observer.observe(sheet.current);
    let live = true;
    void import("../lib/notation/engraving").then(async ({ engraveRow }) => {
      await document.fonts.ready;
      if (live) setEngrave(() => engraveRow);
    }).catch(() => { if (live) setError(true); });
    return () => { live = false; observer.disconnect(); };
  }, []);

  useImperativeHandle(ref, () => ({
    showPosition(tick, lastBar = barCount - 1) {
      const bar = tick === undefined ? -1 : Math.min(lastBar, Math.floor(tick / length));
      const view = views.current[bar];
      if (view !== current.current) {
        current.current?.element.removeAttribute("data-active");
        view?.element.setAttribute("data-active", "true");
        current.current = view;
      }
      if (view && tick !== undefined) view.element.style.setProperty("--playhead-x", `${xAtTick(view.positions, tick - bar * length)}px`);
      return view;
    },
  }), [length, barCount]);

  return <div ref={sheet} className={transcription ? "sheet transcription" : "sheet"} role="group" aria-label={t("padSheet")}>
    {error && <p role="alert">{t("scoreError")}</p>}
    {!engrave && !error && <p role="status">{t("scoreLoading")}</p>}
    {engrave && rows.map(measures => <ScoreRow key={measures[0].bar} song={song} measures={measures}
      engrave={engrave} length={length} width={Math.max(width, measures.at(-1)!.x + measures.at(-1)!.width + 1)} views={views} onError={setError}
      marks={marksByBar} selectedMeasure={selectedMeasure} referenceInstruments={referenceInstruments}
      barOffset={barOffset} focus={focus} onBarActivate={onBarActivate} barActionsDisabled={barActionsDisabled} />)}
  </div>;
});

const ScoreRow = memo(function ScoreRow({ measures, engrave, song, length, width, views, onError, marks, selectedMeasure, referenceInstruments,
  barOffset, focus, onBarActivate, barActionsDisabled,
}: {
  measures: readonly MeasureLayout[];
  engrave: EngraveRow;
  song: Song;
  length: number;
  width: number;
  views: { current: MeasureView[] };
  onError: (failed: boolean) => void;
  marks: ReadonlyMap<number, ScoreMark[]>;
  selectedMeasure?: number;
  referenceInstruments?: ReadonlySet<Instrument>;
  barOffset: number;
  focus?: BarRange;
  onBarActivate?: (bar: number, extend: boolean) => void;
  barActionsDisabled: boolean;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const host = useRef<HTMLDivElement>(null);
  const overlays = useRef<(HTMLDivElement | null)[]>([]);
  const [engraved, setEngraved] = useState<EngravedMeasure[]>([]);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    try {
      const layout = engrave(element, measures, width, song, length, referenceInstruments);
      setEngraved(layout);
      for (const [index, { bar }] of measures.entries()) {
        const overlay = overlays.current[index];
        if (overlay) views.current[bar] = { element: overlay, positions: layout[index].positions };
      }
    } catch (error) {
      console.error("Could not engrave drum score", error);
      onError(true);
    }
    return () => {
      element.replaceChildren();
      for (const { bar } of measures) delete views.current[bar];
    };
  }, [engrave, length, measures, onError, referenceInstruments, song, views, width]);

  useEffect(() => {
    for (const [index, measure] of engraved.entries()) {
      for (const head of measure.heads.values()) head.removeAttribute("data-grade");
      for (const mark of marks.get(measures[index]?.bar) ?? noMarks) {
        if (!mark.floating) measure.heads.get(noteMarkKey(mark.tick, mark.instrument))?.setAttribute("data-grade", mark.grade);
      }
    }
  }, [engraved, marks, measures]);

  return <div className="sheet-row">
    <div className="engraved-staff" ref={host} />
    {measures.map(({ bar, x, width, hits }, index) => {
      const barNumber = bar + barOffset + 1;
      const cue = song.cues?.[bar];
      const sectionData = cue?.section;
      const sectionKey = sectionData?.id ? `sections.${sectionData.id}` : undefined;
      const section = sectionData && t("score.section", {
        name: sectionKey && t.has(sectionKey) ? t(sectionKey) : sectionData.name,
        count: sectionData.bars,
      });
      const fill = cue?.fill && t("score.fill", { fill: cue.fill });
      const notes: string[] = [];
      const referenceNotes: string[] = [];
      for (const instrument of instruments) {
        if (!hits[instrument].length) continue;
        const labels = referenceInstruments?.has(instrument) ? referenceNotes : notes;
        labels.push(t("score.hits", { instrument: t(`instruments.${instrument}`), count: hits[instrument].length }));
      }
      const label = [t("bar.label", { bar: barNumber }), section, fill,
        notes.length ? format.list(notes) : !referenceNotes.length && t("score.silence"),
        referenceNotes.length && t("score.reference", { notes: format.list(referenceNotes) })].filter(Boolean).join(". ");
      return <div className="measure" key={bar} data-measure={barNumber} style={{ left: x, width }}
        ref={element => { overlays.current[index] = element; }}
        data-selected={selectedMeasure === barNumber || undefined}
        data-focused-bar={focus && bar >= focus.first && bar <= focus.last ? true : undefined}>
        <div className="measure-notation" role="img" aria-label={label}>
          <div className="measure-caption" aria-hidden="true">
            <span className="measure-number mono">{barNumber}</span>
            {section && <span className="measure-section">{section}</span>}
          </div>
          <span className="playhead" aria-hidden="true" />
          {engraved[index] && marks.get(bar)?.map((mark, indexInBar) => mark.floating &&
            <span key={indexInBar} className="extra-mark" data-grade="extra" aria-hidden="true"
              style={{ left: xAtTick(engraved[index].positions, mark.tick) }}>+</span>)}
        </div>
        {onBarActivate && <button type="button" className="measure-action" disabled={barActionsDisabled}
          aria-label={t("practice.jumpToBar", { bar: barNumber })} aria-describedby="practice-focus-help"
          onClick={event => { if (event.detail === 0) onBarActivate(bar, event.shiftKey); }} />}
      </div>;
    })}
  </div>;
}, (previous, next) =>
  previous.engrave === next.engrave &&
  previous.song === next.song &&
  previous.length === next.length &&
  previous.width === next.width &&
  previous.views === next.views &&
  previous.onError === next.onError &&
  previous.marks === next.marks &&
  previous.selectedMeasure === next.selectedMeasure &&
  previous.referenceInstruments === next.referenceInstruments &&
  previous.barOffset === next.barOffset &&
  previous.focus === next.focus &&
  previous.onBarActivate === next.onBarActivate &&
  previous.barActionsDisabled === next.barActionsDisabled &&
  previous.measures.length === next.measures.length &&
  previous.measures.every(({ bar, x, width, hits, final, transcription }, index) => {
    const measure = next.measures[index];
    return bar === measure.bar && x === measure.x && width === measure.width && hits === measure.hits && final === measure.final && transcription === measure.transcription;
  }),
);
