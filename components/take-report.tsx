import { useTranslations } from "use-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { measureTicks, type Hit, type Song } from "../lib/song";
import { noteMarkKey, type ScoreMark, type TakePass } from "../lib/take";
import { GradeTotals } from "./feedback";
import { Score } from "./score";

function syncScroll(source: HTMLDivElement, other: HTMLDivElement | null) {
  if (other && other.scrollTop !== source.scrollTop) other.scrollTop = source.scrollTop;
}

export function TakeReport({ song, passes }: { song: Song; passes: readonly TakePass[] }) {
  const t = useTranslations();
  const [passIndex, setPassIndex] = useState(passes.length - 1);
  const pass = passes[passIndex];
  const heading = useRef<HTMLHeadingElement>(null);
  const exercisePane = useRef<HTMLDivElement>(null);
  const performedPane = useRef<HTMLDivElement>(null);
  const length = measureTicks(song.ppqn, song.timeSignature);
  const bars = pass.bars.length;
  const hasResults = Object.values(pass.totals).some(Boolean);

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    if (exercisePane.current) exercisePane.current.scrollTop = 0;
    if (performedPane.current) performedPane.current.scrollTop = 0;
  }, [passIndex]);

  const { exercise, performance, exerciseMarks, performanceMarks } = useMemo(() => {
    const events = pass.bars.flatMap(item => item.events);
    const exerciseMarks: ScoreMark[] = [];
    const performanceMarks: ScoreMark[] = [];
    const played: Hit[] = [];
    const written = new Set(events.flatMap(({ feedback, writtenTick }) =>
      writtenTick !== undefined && feedback.grade !== "extra" ? [noteMarkKey(writtenTick, feedback.instrument)] : []));
    for (const { feedback, tick, writtenTick } of events) {
      if (feedback.grade !== "extra") {
        exerciseMarks.push({ tick, instrument: feedback.instrument, grade: feedback.grade });
      }
      if (writtenTick === undefined || !feedback.played) continue;
      const key = noteMarkKey(writtenTick, feedback.instrument);
      const floating = feedback.grade === "extra" && written.has(key);
      performanceMarks.push({
        tick: writtenTick,
        instrument: feedback.instrument,
        grade: feedback.grade,
        floating,
      });
      if (!floating) {
        written.add(key);
        played.push({ tick: writtenTick, instrument: feedback.instrument, velocity: feedback.played.velocity });
      }
    }

    const expected = song.hits.filter(hit => hit.tick < bars * length);
    return {
      exercise: { ...song, bars, hits: expected },
      performance: { ...song, bars, hits: played.sort((a, b) => a.tick - b.tick) },
      exerciseMarks, performanceMarks,
    };
  }, [bars, length, pass.bars, song]);

  return <article className="take-report" aria-labelledby="take-report-title">
    <header className="report-heading">
      <div>
        <h2 ref={heading} id="take-report-title" tabIndex={-1}>{t("report.title")}</h2>
        <p>{t("report.barCount", { count: bars })}</p>
      </div>
      {passes.length > 1 && <label>{t("report.pass")} <select value={passIndex}
        onChange={event => setPassIndex(Number(event.target.value))}>
        {passes.map(({ pass }, index) => <option key={pass} value={index}>{pass + 1}</option>)}
      </select></label>}
    </header>
    <GradeTotals totals={pass.totals} />
    {!hasResults && <p className="report-empty">{t("report.empty")}</p>}
    <div className="report-scores">
      <section className="report-pane" aria-labelledby="report-exercise">
        <h3 id="report-exercise">{t("report.exercise")}</h3>
        <div className="report-score" ref={exercisePane} tabIndex={0}
          role="group" aria-labelledby="report-exercise" onScroll={event => syncScroll(event.currentTarget, performedPane.current)}>
          <Score song={exercise} length={length} marks={exerciseMarks} />
        </div>
      </section>
      <section className="report-pane" aria-labelledby="report-performed">
        <h3 id="report-performed">{t("report.performed")}</h3>
        <div className="report-score" ref={performedPane} tabIndex={0}
          role="group" aria-labelledby="report-performed" onScroll={event => syncScroll(event.currentTarget, exercisePane.current)}>
          <Score song={performance} length={length} marks={performanceMarks} />
        </div>
      </section>
    </div>
  </article>;
}
