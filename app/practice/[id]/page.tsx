import { notFound } from "next/navigation";
import { Practice } from "../../../components/practice";
import { catalog } from "../../../lib/catalog/catalog";

type Props = { params: Promise<{ id: string }> };

const legacyFillId = "always-on-the-run";

export const dynamicParams = false;
export function generateStaticParams() {
  return [...catalog.map(({ id }) => ({ id })), { id: legacyFillId }];
}

export default async function PracticePage({ params }: Props) {
  const { id } = await params;
  const song = catalog.find(song => song.id === (id === legacyFillId ? "fills-practice" : id));
  if (!song) notFound();
  return <Practice key={song.id} song={song} />;
}
