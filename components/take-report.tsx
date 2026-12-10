import { useTranslations } from "use-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { instruments, measureTicks, type Hit, type Song } from "../lib/music/song";
import { noteMarkKey, type ScoreMark, type Take } from "../lib/practice/take";
import { GradeTotals } from "./feedback";
import { Score } from "./score";

function syncScroll(source: HTMLDivElement, other: HTMLDivElement | null) {
  if (other && other.scrollTop !== source.scrollTop) other.scrollTop = source.scrollTop;
}

export function TakeReport({ song, take }: { song: Song; take: Take }) {
  const t = useTranslations();
  const { passes, playedInstruments } = take;
  const [passIndex, setPassIndex] = useState(passes.length - 1);
  const pass = passes[passIndex];
  const exercisePane = useRef<HTMLDivElement>(null);
  const performedPane = useRef<HTMLDivElement>(null);
  const length = measureTicks(song.ppqn, song.timeSignature);
  const { firstBar, bars: takeBars } = pass;
  const bars = takeBars.length;
  const hasResults = Object.values(pass.totals).some(Boolean);
  const referenceInstruments = useMemo(() => new Set(instruments.filter(instrument => !playedInstruments.has(instrument))),
    [playedInstruments]);

  useEffect(() => {
    if (exercisePane.current) exercisePane.current.scrollTop = 0;
    if (performedPane.current) performedPane.current.scrollTop = 0;
  }, [passIndex]);

  const { exercise, performance, exerciseMarks, performanceMarks } = useMemo(() => {
    const events = takeBars.flatMap(item => item.events);
    const exerciseMarks: ScoreMark[] = [];
    const performanceMarks: ScoreMark[] = [];
    const start = firstBar * length;
    const end = start + bars * length;
    const expected = song.hits.filter(hit => hit.tick >= start && hit.tick < end)
      .map(hit => ({ ...hit, tick: hit.tick - start }));
    const sections = Array.from({ length: bars }, (_, index) => song.sections?.[firstBar + index]);
    const performed: Hit[] = expected.filter(hit => referenceInstruments.has(hit.instrument));
    const written = new Set(events.flatMap(({ feedback, writtenTick }) =>
      writtenTick !== undefined && feedback.grade !== "extra" ? [noteMarkKey(writtenTick, feedback.instrument)] : []));
    for (const { feedback, tick, writtenTick } of events) {
      if (feedback.grade !== "extra") {
        exerciseMarks.push({ tick: tick - start, instrument: feedback.instrument, grade: feedback.grade });
      }
      if (writtenTick === undefined || !feedback.played) continue;
      const key = noteMarkKey(writtenTick, feedback.instrument);
      const floating = feedback.grade === "extra" && written.has(key);
      performanceMarks.push({
        tick: writtenTick - start,
        instrument: feedback.instrument,
        grade: feedback.grade,
        floating,
      });
      if (!floating) {
        written.add(key);
        performed.push({ tick: writtenTick - start, instrument: feedback.instrument, velocity: feedback.played.velocity });
      }
    }

    return {
      exercise: { ...song, bars, sections, hits: expected },
      performance: { ...song, bars, sections, hits: performed.sort((a, b) => a.tick - b.tick) },
      exerciseMarks, performanceMarks,
    };
  }, [bars, firstBar, length, referenceInstruments, song, takeBars]);

  return <article className="take-report" aria-labelledby="take-report-title">
    {passes.length > 1 && <label className="report-pass">{t("report.pass")} <select value={passIndex}
      onChange={event => setPassIndex(Number(event.target.value))}>
      {passes.map(({ pass }, index) => <option key={pass} value={index}>{pass + 1}</option>)}
    </select></label>}
    <GradeTotals totals={pass.totals} />
    {!hasResults && <p className="report-empty">{t("report.empty")}</p>}
    <div className="report-scores">
      <section className="report-pane" aria-labelledby="report-exercise">
        <h2 id="report-exercise">{t("report.exercise")}</h2>
        <div className="report-score" ref={exercisePane} tabIndex={0}
          role="group" aria-labelledby="report-exercise" onScroll={event => syncScroll(event.currentTarget, performedPane.current)}>
          <Score song={exercise} length={length} barOffset={firstBar} marks={exerciseMarks} referenceInstruments={referenceInstruments} />
        </div>
      </section>
      <section className="report-pane" aria-labelledby="report-performed">
        <h2 id="report-performed">{t("report.performed")}</h2>
        <div className="report-score" ref={performedPane} tabIndex={0}
          role="group" aria-labelledby="report-performed" onScroll={event => syncScroll(event.currentTarget, exercisePane.current)}>
          <Score song={performance} length={length} barOffset={firstBar} marks={performanceMarks} referenceInstruments={referenceInstruments} />
        </div>
      </section>
    </div>
  </article>;
}
