"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "./icon";
import { PadControls } from "./pad-controls";
import type { Song } from "../lib/music/song";
import { useTranslations } from "use-intl";
import { LanguageSelect } from "./language-provider";

type LibrarySong = Pick<Song, "id" | "title" | "artist" | "timeSignature" | "bars" | "bpm">;

const meterOf = (song: LibrarySong) => song.timeSignature.join("/");
const normalize = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function Library({ songs }: { songs: readonly LibrarySong[] }) {
  const t = useTranslations();
  const titleOf = (song: LibrarySong) => t.has(`songs.${song.id}`) ? t(`songs.${song.id}`) : song.title;
  const [query, setQuery] = useState("");
  const [meter, setMeter] = useState("");
  const meters = [...new Set(songs.map(meterOf))];
  const terms = normalize(query.trim()).split(/\s+/);
  const found = songs.filter(song => {
    const searchable = normalize(`${titleOf(song)} ${song.artist ?? ""} ${meterOf(song)} ${t("bar.count", { count: song.bars })} ${song.bpm} bpm`);
    return terms.every(term => searchable.includes(term));
  });
  const visible = found.filter(song => !meter || meterOf(song) === meter);

  return <div className="library-shell">
    <title>{t("metadata.library", { title: t("library.title") })}</title>
    <meta name="description" content={t("metadata.description")} />
    <header className="library-header">
      <div className="library-width library-toolbar">
        <div className="wordmark"><span className="brand-icon"><Icon name="brand" size={20} /></span>Bata</div>
        <div className="header-controls"><LanguageSelect /><PadControls /></div>
      </div>
    </header>
    <main className="library-width library">
      <h1>{t("library.title")}</h1>
      <div className="search">
        <Icon name="search" size={20} />
        <input type="search" aria-label={t("library.search")} placeholder={t("library.searchPlaceholder")} value={query}
          onChange={event => setQuery(event.target.value)} />
      </div>
      <div className="filters" role="group" aria-label={t("library.filter")}>
        <button aria-pressed={!meter} onClick={() => setMeter("")}>
          {t("library.all")} <span>{found.length}</span>
        </button>
        {meters.map(value => <button key={value} aria-pressed={meter === value} onClick={() => setMeter(value)}>
          {value} <span>{found.filter(song => meterOf(song) === value).length}</span>
        </button>)}
      </div>
      <ul className="catalog free-catalog">
        <li><Link className="song-link" href="/practice/free/">
          <div className="meter"><Icon name="pad" size={20} /></div>
          <span>{t("practice.freeMode")}</span>
          <Icon name="arrow" size={17} />
        </Link></li>
      </ul>
      <div className="catalog-heading">
        <h2>{t("library.exercises")}</h2>
        <span className="mono" aria-live="polite">{t("library.result", { count: visible.length })}</span>
      </div>
      <ul className="catalog">
        {visible.map(song => <li key={song.id}>
          <Link className="song-link" href={`/practice/${song.id}/`}>
            <div className="meter" aria-label={t("library.meter", { meter: meterOf(song) })}>{song.timeSignature.map((number, index) => <span key={index} aria-hidden="true">{number}</span>)}</div>
            <div className="song-info">
              <h3>{titleOf(song)}</h3>
              <span>{song.artist && `${song.artist} · `}{t("bar.count", { count: song.bars })}</span>
            </div>
            <span className="song-tempo mono">{song.bpm} <small>BPM</small></span>
            <Icon name="arrow" size={17} />
          </Link>
        </li>)}
      </ul>
      {!visible.length && <p className="empty-library">{t("library.empty")}</p>}
    </main>
  </div>;
}
