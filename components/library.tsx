"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "./icon";
import { PadControls } from "./pad-controls";
import type { Song } from "../lib/song";

const meterOf = (song: Song) => song.timeSignature.join("/");
const normalize = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function Library({ songs }: { songs: readonly Song[] }) {
  const [query, setQuery] = useState("");
  const [meter, setMeter] = useState("");
  const meters = [...new Set(songs.map(meterOf))];
  const terms = normalize(query.trim()).split(/\s+/);
  const found = songs.filter(song => {
    const searchable = normalize(`${song.title} ${song.artist ?? ""} ${meterOf(song)} ${song.bars} compases ${song.bpm} bpm`);
    return terms.every(term => searchable.includes(term));
  });
  const visible = found.filter(song => !meter || meterOf(song) === meter);

  return <div className="library-shell">
    <header className="library-header">
      <div className="library-width library-toolbar">
        <div className="wordmark"><span className="brand-icon"><Icon name="brand" size={20} /></span>Bata</div>
        <PadControls />
      </div>
    </header>
    <main className="library-width library">
      <div className="library-title">
        <h1>Biblioteca</h1>
        <Link href="/practice/free/" className="small-button free-link">
          <Icon name="pad" size={17} /> Modo libre
        </Link>
      </div>
      <div className="search">
        <Icon name="search" size={20} />
        <input type="search" aria-label="Buscar ejercicios" placeholder="Buscar ejercicios…" value={query}
          onChange={event => setQuery(event.target.value)} />
      </div>
      <div className="filters" role="group" aria-label="Filtrar por compás">
        <button aria-pressed={!meter} onClick={() => setMeter("")}>
          Todos <span>{found.length}</span>
        </button>
        {meters.map(value => <button key={value} aria-pressed={meter === value} onClick={() => setMeter(value)}>
          {value} <span>{found.filter(song => meterOf(song) === value).length}</span>
        </button>)}
      </div>
      <div className="catalog-heading">
        <h2>Ejercicios</h2>
        <span className="mono" aria-live="polite">{visible.length} {visible.length === 1 ? "resultado" : "resultados"}</span>
      </div>
      <ul className="catalog">
        {visible.map(song => <li key={song.id}>
          <Link className="song-link" href={`/practice/${song.id}/`}>
            <div className="meter" aria-label={`Compás ${meterOf(song)}`}>{song.timeSignature.map((number, index) => <span key={index} aria-hidden="true">{number}</span>)}</div>
            <div className="song-info">
              <h3>{song.title}</h3>
              <span>{song.artist && `${song.artist} · `}{song.bars} compases</span>
            </div>
            <span className="song-tempo mono">{song.bpm} <small>BPM</small></span>
            <Icon name="arrow" size={17} />
          </Link>
        </li>)}
      </ul>
      {!visible.length && <p className="empty-library">No se encontraron ejercicios.</p>}
    </main>
  </div>;
}
