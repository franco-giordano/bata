import { useFormatter, useTranslations } from "use-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { measureTicks, type Hit, type Song } from "../lib/song";
import { noteMarkKey, type ScoreMark, type TakePass } from "../lib/take";
import { GradeBadge, GradeTotals, SignedOffset } from "./feedback";
import { Score } from "./score";

function firstReviewBar(pass: TakePass) {
  const bar = pass.bars.findIndex(item => item.totals.early + item.totals.late + item.totals.missed + item.totals.extra > 0);
  return Math.max(0, bar);
}

function syncScroll(source: HTMLDivElement, other: HTMLDivElement | null) {
  if (other && other.scrollTop !== source.scrollTop) other.scrollTop = source.scrollTop;
}

export function TakeReport({ song, passes }: { song: Song; passes: readonly TakePass[] }) {
  const t = useTranslations();
  const format = useFormatter();
  const [passIndex, setPassIndex] = useState(passes.length - 1);
  const pass = passes[passIndex];
  const [bar, setBar] = useState(() => firstReviewBar(pass));
  const heading = useRef<HTMLHeadingElement>(null);
  const exercisePane = useRef<HTMLDivElement>(null);
  const performedPane = useRef<HTMLDivElement>(null);
  const length = measureTicks(song.ppqn, song.timeSignature);
  const count = pass.bars.length;
  const chosenBar = pass.bars[bar];
  const offset = bar < 0 ? 0 : bar * length;
  const bars = bar < 0 ? count : 1;
  const hasResults = Object.values(pass.totals).some(Boolean);

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    if (exercisePane.current) exercisePane.current.scrollTop = 0;
    if (performedPane.current) performedPane.current.scrollTop = 0;
  }, [bar, passIndex]);

  const { exercise, performance, exerciseMarks, performanceMarks } = useMemo(() => {
    const events = (bar < 0 ? pass.bars : [pass.bars[bar]]).flatMap(item => item.events);
    const exerciseMarks: ScoreMark[] = [];
    const performanceMarks: ScoreMark[] = [];
    const played: Hit[] = [];
    const written = new Set(events.flatMap(({ feedback, writtenTick }) =>
      writtenTick !== undefined && feedback.grade !== "extra" ? [noteMarkKey(writtenTick, feedback.instrument)] : []));
    for (const { feedback, tick, writtenTick } of events) {
      if (feedback.grade !== "extra") {
        exerciseMarks.push({ tick: tick - offset, instrument: feedback.instrument, grade: feedback.grade });
      }
      if (writtenTick === undefined || !feedback.played) continue;
      const key = noteMarkKey(writtenTick, feedback.instrument);
      const floating = feedback.grade === "extra" && written.has(key);
      performanceMarks.push({
        tick: writtenTick - offset,
        instrument: feedback.instrument,
        grade: feedback.grade,
        floating,
      });
      if (!floating) {
        written.add(key);
        played.push({ tick: writtenTick - offset, instrument: feedback.instrument, velocity: feedback.played.velocity });
      }
    }

    const expected = song.hits
      .filter(hit => hit.tick >= offset && hit.tick < offset + bars * length)
      .map(hit => ({ ...hit, tick: hit.tick - offset }));
    return {
      exercise: { ...song, bars, hits: expected },
      performance: { ...song, bars, hits: played.sort((a, b) => a.tick - b.tick) },
      exerciseMarks, performanceMarks,
    };
  }, [bar, bars, length, offset, pass.bars, song]);
  const scrolling = bar < 0 && count > 1;

  return <article className="take-report" aria-labelledby="take-report-title">
    <header className="report-heading">
      <div>
        <h2 ref={heading} id="take-report-title" tabIndex={-1}>{t("report.title")}</h2>
        <p>{t("report.barCount", { count })}</p>
      </div>
      {passes.length > 1 && <label>{t("report.pass")} <select value={passIndex} onChange={event => {
        const index = Number(event.target.value);
        setPassIndex(index);
        setBar(firstReviewBar(passes[index]));
      }}>{passes.map(({ pass }, index) => <option key={pass} value={index}>{pass + 1}</option>)}</select></label>}
    </header>
    <GradeTotals totals={pass.totals} />
    {!hasResults && <p className="report-empty">{t("report.empty")}</p>}
    <div className="report-tools">
      <select aria-label={t("report.barToReview")} value={bar} onChange={event => setBar(Number(event.target.value))}>
        <option value={-1}>{t("report.allBars")}</option>
        {pass.bars.map((item, index) => {
          const errors = item.totals.early + item.totals.late + item.totals.missed + item.totals.extra;
          return <option key={index} value={index}>{t("bar.label", { bar: index + 1 })}{errors > 0 && ` · ${t("report.errors", { count: errors })}`}</option>;
        })}
      </select>
    </div>
    <div className="report-scores">
      <section className="report-pane" aria-labelledby="report-exercise">
        <h3 id="report-exercise">{t("report.exercise")}</h3>
        <div className="report-score" ref={exercisePane} tabIndex={scrolling ? 0 : undefined}
          role="group" aria-labelledby="report-exercise" onScroll={event => syncScroll(event.currentTarget, performedPane.current)}>
          <Score song={exercise} length={length} marks={exerciseMarks} barOffset={Math.max(0, bar)} />
        </div>
      </section>
      <section className="report-pane" aria-labelledby="report-performed">
        <h3 id="report-performed">{t("report.performed")}</h3>
        <div className="report-score" ref={performedPane} tabIndex={scrolling ? 0 : undefined}
          role="group" aria-labelledby="report-performed" onScroll={event => syncScroll(event.currentTarget, exercisePane.current)}>
          <Score song={performance} length={length} marks={performanceMarks} barOffset={Math.max(0, bar)} />
        </div>
      </section>
    </div>
    <p className="report-note">{t("report.notation")}</p>
    {chosenBar && <section className="report-detail" aria-label={t("report.detail", { bar: bar + 1 })}>
      <h3>{t("report.detail", { bar: bar + 1 })}</h3>
      {chosenBar.events.length ? <table>
        <thead><tr><th>{t("report.beat")}</th><th>{t("report.instrument")}</th><th>{t("report.grade")}</th><th>{t("report.offset")}</th></tr></thead>
        <tbody>{chosenBar.events.map(({ feedback, tick }, index) => <tr key={index}>
          <td className="mono">{format.number(1 + (tick - offset) / (length / song.timeSignature[0]), { maximumFractionDigits: 2 })}</td>
          <td>{t(`instruments.${feedback.instrument}`)}</td>
          <td><GradeBadge grade={feedback.grade} /></td>
          <td className="mono">{feedback.offsetMs === undefined ? "—" : <SignedOffset offset={feedback.offsetMs} />}</td>
        </tr>)}</tbody>
      </table> : <p className="report-empty">{t("report.emptyBar")}</p>}
    </section>}
  </article>;
}
