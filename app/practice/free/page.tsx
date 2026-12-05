import type { Metadata } from "next";
import { Practice } from "../../../components/practice";
import { freeSong } from "../../../lib/free-take";

export const metadata: Metadata = { title: "Modo libre" };

export default function FreePracticePage() {
  return <Practice song={freeSong} free />;
}
