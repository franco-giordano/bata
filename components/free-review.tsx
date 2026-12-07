import { useState } from "react";
import type { TranscribedBar } from "../lib/free-take";
import { automatic, editGrid, freePpqn, noteValues, tickNumber, tupletRatios, tupletValues,
  type NoteValue, type Reading, type ScoreTick } from "../lib/rhythm";
import { instrumentNames, instruments, type Instrument } from "../lib/song";

const names: Record<NoteValue, string> = {
  1: "Redonda", 2: "Blanca", 4: "Negra", 8: "Corchea", 16: "Semicorchea", 32: "Fusa", 64: "Semifusa",
};

function beatLabel(tick: ScoreTick) {
  const position = tickNumber(tick);
  const beat = Math.floor(position / freePpqn);
  const divisor = typeof tick === "number" ? 1 : tick.denominator;
  const numerator = (typeof tick === "number" ? tick : tick.numerator) - beat * freePpqn * divisor;
  if (!numerator) return String(beat + 1);
  const denominator = freePpqn * divisor;
  let a = numerator;
  let b = denominator;
  while (b !== 0) [a, b] = [b, a % b];
  return `${beat + 1}+${numerator / a}/${denominator / a}`;
}

export function FreeReview({ bars, bar, canUndo, selectBar, reinterpret, edit, undo }: {
  bars: readonly TranscribedBar[];
  bar: TranscribedBar;
  canUndo: boolean;
  selectBar: (index: number) => void;
  reinterpret: (reading: Reading) => void;
  edit: (instrument: Instrument, tick: ScoreTick, action: "add" | "remove" | "move", to?: ScoreTick) => void;
  undo: () => void;
}) {
  return <section className="free-review practice-width" aria-labelledby="free-review-heading">
    <div className="free-review-heading">
      <h2 id="free-review-heading">Editar compás</h2>
      <select aria-label="Compás para editar" value={bar.index}
        onChange={event => selectBar(Number(event.target.value))}>
        {bars.map(({ index }, display) => <option key={index} value={index}>Compás {display + 1}</option>)}
      </select>
      <button className="small-button" disabled={!canUndo} onClick={undo}>Deshacer</button>
    </div>
    <BarEditor key={bar.index} bar={bar} reinterpret={reinterpret} edit={edit} />
  </section>;
}

function BarEditor({ bar, reinterpret, edit }: {
  bar: TranscribedBar;
  reinterpret: (reading: Reading) => void;
  edit: (instrument: Instrument, tick: ScoreTick, action: "add" | "remove" | "move", to?: ScoreTick) => void;
}) {
  const [draft, setDraft] = useState<{ current: Reading; next: Reading }>();
  const reading = draft?.current === bar.reading ? draft.next : bar.reading;
  const setReading = (next: Reading) => setDraft({ current: bar.reading, next });
  const [instrument, setInstrument] = useState<Instrument>(
    instruments.find(instrument => bar.hits[instrument].length) ?? "snare");
  const [selected, setSelected] = useState<number>();
  const [moving, setMoving] = useState(false);
  const groups = bar.voices[instrument];
  const grid = editGrid(groups, bar.reading);
  const counts = new Map(groups.flatMap(group => group.slots.map(({ tick, strikes }) => [tickNumber(tick), strikes.length])));
  const tick = grid.find(tick => tickNumber(tick) === selected);
  const occupied = selected !== undefined && !!counts.get(selected);

  return <>
    <div className="free-review-fields">
      <label>Lectura
        <select value={reading.kind === "tuplet" ? reading.count : reading.kind}
          onChange={event => {
            const kind = event.target.value;
            if (kind === "auto") setReading(automatic);
            else if (kind === "straight") setReading({ kind, value: reading.kind === "auto" ? 16 : reading.value });
            else {
              const count = Number(kind);
              const values = tupletValues(count);
              const value = reading.kind === "auto" ? 8 : reading.value;
              setReading({ kind: "tuplet", count, value: values.includes(value) ? value : values[0] });
            }
          }}>
          <option value="auto">Automático</option>
          <option value="straight">Recta</option>
          {tupletRatios.map(({ count, occupied }) => <option key={count} value={count}>
            {count === 3 ? "Tresillo (3:2)" : `Grupo ${count}:${occupied}`}
          </option>)}
        </select>
      </label>
      {reading.kind !== "auto" && <label>Valor escrito
        <select value={reading.value}
          onChange={event => setReading({ ...reading, value: Number(event.target.value) as NoteValue })}>
          {(reading.kind === "tuplet" ? tupletValues(reading.count) : noteValues).map(value =>
            <option key={value} value={value}>{names[value]}</option>)}
        </select>
      </label>}
      <button className="small-button" onClick={() => {
        reinterpret(reading);
        setDraft(undefined);
        setSelected(undefined);
        setMoving(false);
      }}>Reinterpretar</button>
    </div>
    <div className="free-review-fields">
      <label>Instrumento
        <select value={instrument} onChange={event => {
          setInstrument(event.target.value as Instrument);
          setSelected(undefined);
          setMoving(false);
        }}>
          {instruments.map(instrument => <option key={instrument} value={instrument}>{instrumentNames[instrument]}</option>)}
        </select>
      </label>
      <div className="free-edit-actions" aria-label="Editar golpe" role="group">
        <button className="small-button" disabled={tick === undefined || moving}
          onClick={() => { if (tick !== undefined) edit(instrument, tick, "add"); }}>Agregar</button>
        <button className="small-button" disabled={!occupied || moving}
          onClick={() => { if (tick !== undefined) edit(instrument, tick, "remove"); }}>Quitar</button>
        <button className="small-button" aria-pressed={moving} disabled={!occupied}
          onClick={() => setMoving(!moving)}>{moving ? "Cancelar" : "Mover"}</button>
      </div>
    </div>
    <div className="free-edit-grid" role="group" aria-label="Cuadrícula del compás">
      {grid.map(position => {
        const value = tickNumber(position);
        const count = counts.get(value) ?? 0;
        const label = beatLabel(position);
        return <button className="rhythm-cell" key={value} type="button" aria-pressed={value === selected}
          data-note={count > 0} aria-label={`Tiempo ${label}, ${count} ${count === 1 ? "golpe" : "golpes"}`}
          onClick={() => {
            if (moving && tick !== undefined && value !== selected) edit(instrument, tick, "move", position);
            setSelected(value);
            setMoving(false);
          }}>
          <span>{label}</span><strong>{count ? count === 1 ? "●" : `×${count}` : "·"}</strong>
        </button>;
      })}
    </div>
    <p className="free-edit-hint" aria-live="polite">{moving ? "Elegí el tiempo de destino." : "Elegí un tiempo para editar."}</p>
  </>;
}
