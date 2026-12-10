import { Practice } from "../../../components/practice";
import { freeSong } from "../../../lib/practice/free-take";

export default function FreePracticePage() {
  return <Practice song={freeSong} free />;
}
