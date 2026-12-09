import { Library } from "../components/library";
import { catalog } from "../lib/catalog/catalog";

export default function Home() {
  return <Library songs={catalog} />;
}
