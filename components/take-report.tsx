import { useEffect, useMemo, useRef, useState } from "react";
import { instrumentNames, measureTicks, type Hit, type Song } from "../lib/song";
import { noteMarkKey, type ScoreMark, type TakePass } from "../lib/take";
import { GradeBadge, GradeTotals, signedOffset } from "./feedback";
import { Score } from "./score";

const beatFormat = new Intl.NumberFormat("es", { maximumFractionDigits: 2 });

function firstReviewBar(pass: TakePass) {
  const bar = pass.bars.findIndex(item => item.totals.early + item.totals.late + item.totals.missed + item.totals.extra > 0);
  return Math.max(0, bar);
}

export function TakeReport({ song, passes }: { song: Song; passes: readonly TakePass[] }) {
  const [passIndex, setPassIndex] = useState(passes.length - 1);
  const pass = passes[passIndex];
  const [bar, setBar] = useState(() => firstReviewBar(pass));
  const [performed, setPerformed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const length = measureTicks(song.ppqn, song.timeSignature);
  const count = pass.bars.length;
  const chosenBar = pass.bars[bar];
  const offset = bar < 0 ? 0 : bar * length;
  const bars = bar < 0 ? count : 1;
  const hasResults = Object.values(pass.totals).some(Boolean);

  useEffect(() => { heading.current?.focus(); }, []);

  const { sheet, marks } = useMemo(() => {
    const events = (bar < 0 ? pass.bars : [pass.bars[bar]]).flatMap(item => item.events);
    const marks: ScoreMark[] = [];
    const played: Hit[] = [];
    const written = new Set(events.flatMap(({ feedback, writtenTick }) =>
      writtenTick !== undefined && feedback.grade !== "extra" ? [noteMarkKey(writtenTick, feedback.instrument)] : []));
    for (const { feedback, tick, writtenTick } of events) {
      const position = performed ? writtenTick : tick;
      if (position === undefined) continue;
      const key = noteMarkKey(position, feedback.instrument);
      const floating = feedback.grade === "extra" && (!performed || written.has(key));
      marks.push({
        tick: position - offset,
        instrument: feedback.instrument,
        grade: feedback.grade,
        floating,
      });
      if (performed && feedback.played && !floating) {
        written.add(key);
        played.push({ tick: position - offset, instrument: feedback.instrument, velocity: feedback.played.velocity });
      }
    }

    const hits = performed ? played.sort((a, b) => a.tick - b.tick) : song.hits
      .filter(hit => hit.tick >= offset && hit.tick < offset + bars * length)
      .map(hit => ({ ...hit, tick: hit.tick - offset }));
    const sheet = { ...song, bars, hits };
    return { sheet, marks };
  }, [bar, bars, length, offset, pass.bars, performed, song]);

  return <article className="take-report" aria-labelledby="take-report-title">
    <header className="report-heading">
      <div>
        <h2 ref={heading} id="take-report-title" tabIndex={-1}>Resultados de la toma</h2>
        <p>{count} {count === 1 ? "compás recorrido" : "compases recorridos"}</p>
      </div>
      {passes.length > 1 && <label>Vuelta <select value={passIndex} onChange={event => {
        const index = Number(event.target.value);
        setPassIndex(index);
        setBar(firstReviewBar(passes[index]));
      }}>{passes.map(({ pass }, index) => <option key={pass} value={index}>{pass + 1}</option>)}</select></label>}
    </header>
    <GradeTotals totals={pass.totals} />
    {!hasResults && <p className="report-empty">No hubo golpes ni notas evaluadas en esta toma.</p>}
    <div className="report-tools">
      <div className="report-tabs" role="group" aria-label="Partitura para revisar">
        <button aria-pressed={!performed} onClick={() => setPerformed(false)}>Ejercicio</button>
        <button aria-pressed={performed} onClick={() => setPerformed(true)}>Tu interpretación</button>
      </div>
      <select aria-label="Compás para revisar" value={bar} onChange={event => setBar(Number(event.target.value))}>
        <option value={-1}>Todos los compases</option>
        {pass.bars.map((item, index) => {
          const errors = item.totals.early + item.totals.late + item.totals.missed + item.totals.extra;
          return <option key={index} value={index}>Compás {index + 1}{errors ? ` · ${errors} ${errors === 1 ? "error" : "errores"}` : ""}</option>;
        })}
      </select>
    </div>
    {performed && <p className="report-note">Los golpes que coinciden se escriben en la nota del ejercicio. Los extra se ubican en la semicorchea más cercana.</p>}
    <Score song={sheet} length={length} marks={marks} barOffset={Math.max(0, bar)} />
    {chosenBar && <section className="report-detail" aria-label={`Detalle del compás ${bar + 1}`}>
      <h3>Detalle del compás {bar + 1}</h3>
      {chosenBar.events.length ? <table>
        <thead><tr><th>Pulso</th><th>Instrumento</th><th>Resultado</th><th>Desfase</th></tr></thead>
        <tbody>{chosenBar.events.map(({ feedback, tick }, index) => <tr key={index}>
          <td className="mono">{beatFormat.format(1 + (tick - offset) / (length / song.timeSignature[0]))}</td>
          <td>{instrumentNames[feedback.instrument]}</td>
          <td><GradeBadge grade={feedback.grade} /></td>
          <td className="mono">{feedback.offsetMs === undefined ? "—" : signedOffset(feedback.offsetMs)}</td>
        </tr>)}</tbody>
      </table> : <p className="report-empty">Sin notas evaluadas en este compás.</p>}
    </section>}
  </article>;
}
