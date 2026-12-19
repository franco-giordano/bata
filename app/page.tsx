import { Library } from "../components/library";
import { getCatalog } from "../lib/catalog/catalog";

export default function Home() {
  const songs = getCatalog().map(({ id, title, artist, categories, timeSignature, bars, bpm }) =>
    ({ id, title, artist, categories, timeSignature, bars, bpm }));
  return <Library songs={songs} />;
}
