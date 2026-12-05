import { notFound } from "next/navigation";
import { Practice } from "../../../components/practice";
import { catalog } from "../../../lib/catalog";

type Props = { params: Promise<{ id: string }> };

export const dynamicParams = false;
export function generateStaticParams() {
  return catalog.map(({ id }) => ({ id }));
}

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  return { title: catalog.find(song => song.id === id)?.title ?? "Práctica" };
}

export default async function PracticePage({ params }: Props) {
  const { id } = await params;
  const song = catalog.find(song => song.id === id);
  if (!song) notFound();
  return <Practice key={song.id} song={song} />;
}
