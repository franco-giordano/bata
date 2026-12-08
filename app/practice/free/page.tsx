import { Practice } from "../../../components/practice";
import { freeSong } from "../../../lib/free-take";

export default function FreePracticePage() {
  return <Practice song={freeSong} free />;
}
