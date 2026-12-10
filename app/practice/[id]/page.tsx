import { notFound } from "next/navigation";
import { Practice } from "../../../components/practice";
import { getCatalog, legacyFillId } from "../../../lib/catalog/catalog";

type Props = { params: Promise<{ id: string }> };

export const dynamicParams = false;
export function generateStaticParams() {
  return [...getCatalog().map(({ id }) => ({ id })), { id: legacyFillId }];
}

export default async function PracticePage({ params }: Props) {
  const { id } = await params;
  const song = getCatalog().find(song => song.id === (id === legacyFillId ? "fills-practice" : id));
  if (!song) notFound();
  return <Practice key={song.id} song={song} />;
}
