import { Library } from "../components/library";
import { catalog } from "../lib/catalog";

export default function Home() {
  return <Library songs={catalog} />;
}
