const paths = {
  search: <><circle cx="10.5" cy="10.5" r="5.5" /><path d="m15 15 4.5 4.5" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" /></>,
  system: <><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor" /></>,
  light: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></>,
  dark: <path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z" />,
  arrow: <path d="m9 6 6 6-6 6" />,
  back: <path d="m14 6-6 6 6 6" />,
  play: <path d="m9 5 11 7-11 7z" fill="currentColor" strokeLinejoin="round" />,
  record: <circle cx="12" cy="12" r="6" fill="currentColor" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="1" fill="currentColor" />,
  countIn: <><circle cx="12" cy="14" r="8" /><path d="M10 2h4m-2 0v4m0 4v4l3 2m3-8 2-2" /></>,
  metronome: <path d="M7 4h6l4 16H4L7 4Zm4 12 9-12M8 16h3" />,
  pause: <path d="M9 5v14m6-14v14" strokeWidth="3" />,
  restart: <path d="M4 10a8 8 0 1 1 2 8m-2-8V5m0 5h5" />,
  loop: <path d="m16 3 4 4-4 4M20 7H7a3 3 0 0 0-3 3v1m4 10-4-4 4-4m-4 4h13a3 3 0 0 0 3-3v-1" />,
  pad: <><rect x="4" y="4" width="16" height="16" rx="3" /><circle cx="12" cy="12" r="3" /></>,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  minus: <path d="M5 12h14" />,
  plus: <path d="M5 12h14M12 5v14" />,
  brand: <><path d="M4 7.5v9m4-12v15m4-9v3m4-7v11m4-10v9" strokeWidth="2.5" /></>,
};

export function Icon({ name, size = 22 }: { name: keyof typeof paths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
