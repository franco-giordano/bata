import type { Feedback, Grade, Totals } from "../lib/scoring";
import { instrumentNames } from "../lib/song";

export const gradeLabels: Record<Grade, string> = {
  onTime: "A tiempo",
  early: "Temprano",
  late: "Tarde",
  missed: "Omitido",
  extra: "Extra",
};

const symbols: Record<Grade, string> = {
  onTime: "✓", early: "‹", late: "›", missed: "×", extra: "+",
};

export function GradeBadge({ grade }: { grade: Grade }) {
  return <span className="grade-badge" data-grade={grade}>
    <span aria-hidden="true">{symbols[grade]}</span> {gradeLabels[grade]}
  </span>;
}

export function signedOffset(offset: number) {
  return `${offset > 0 ? "+" : ""}${offset} ms`;
}

export function GradeTotals({ totals }: { totals: Readonly<Totals> }) {
  return <dl className="totals">
    {(Object.keys(gradeLabels) as Grade[]).map(grade => <div key={grade} data-grade={grade}>
      <dt><GradeBadge grade={grade} /></dt><dd className="mono">{totals[grade]}</dd>
    </div>)}
  </dl>;
}

export function LatestFeedback({ feedback }: { feedback: Feedback }) {
  return <>
    <GradeBadge grade={feedback.grade} />
    <span className="feedback-instrument">{instrumentNames[feedback.instrument]}</span>
    {feedback.offsetMs !== undefined && <span className="mono">{signedOffset(feedback.offsetMs)}</span>}
  </>;
}
