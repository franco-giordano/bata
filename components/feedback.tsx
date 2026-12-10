import { useFormatter, useTranslations } from "use-intl";
import type { Feedback, Grade, Totals } from "../lib/practice/scoring";
const symbols: Record<Grade, string> = {
  onTime: "✓", early: "‹", late: "›", missed: "×", extra: "+",
};

export function GradeBadge({ grade }: { grade: Grade }) {
  const t = useTranslations("grades");
  return <span className="grade-badge" data-grade={grade}>
    <span aria-hidden="true">{symbols[grade]}</span> {t(grade)}
  </span>;
}

export function SignedOffset({ offset }: { offset: number }) {
  const format = useFormatter();
  return <>{format.number(offset, { signDisplay: "exceptZero" })} ms</>;
}

export function GradeTotals({ totals }: { totals: Readonly<Totals> }) {
  return <dl className="totals">
    {(Object.keys(symbols) as Grade[]).map(grade => <div key={grade} data-grade={grade}>
      <dt><GradeBadge grade={grade} /></dt><dd className="mono">{totals[grade]}</dd>
    </div>)}
  </dl>;
}

export function LatestFeedback({ feedback }: { feedback: Feedback }) {
  const t = useTranslations("instruments");
  return <>
    <GradeBadge grade={feedback.grade} />
    <span className="feedback-instrument">{t(feedback.instrument)}</span>
    {feedback.offsetMs !== undefined && <span className="mono"><SignedOffset offset={feedback.offsetMs} /></span>}
  </>;
}
