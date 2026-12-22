import { useFormatter, useTranslations } from "use-intl";
import type { Feedback, Grade, Totals } from "../lib/practice/scoring";
const symbols: Record<Grade, string> = {
  onTime: "✓", early: "‹", late: "›", missed: "×", extra: "+",
};
const grades = Object.keys(symbols) as Grade[];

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
    {grades.map(grade => <div key={grade} data-grade={grade}>
      <dt><GradeBadge grade={grade} /></dt><dd className="mono">{totals[grade]}</dd>
    </div>)}
  </dl>;
}

export function TakeSummary({ totals }: { totals: Readonly<Totals> }) {
  const t = useTranslations();
  const format = useFormatter();
  const total = grades.reduce((sum, grade) => sum + totals[grade], 0);
  if (!total) return <p className="report-empty">{t("report.empty")}</p>;

  return <div className="take-summary">
    <p className="on-time-rate" data-grade="onTime">
      <strong>{format.number(totals.onTime / total, { style: "percent" })}</strong>
      {t("grades.onTime")}
    </p>
    <div className="grade-distribution" aria-hidden="true">
      {grades.map(grade => <span key={grade} data-grade={grade} style={{ flexGrow: totals[grade] }} />)}
    </div>
    <GradeTotals totals={totals} />
  </div>;
}

export function LatestFeedback({ feedback }: { feedback: Feedback }) {
  const t = useTranslations("instruments");
  return <>
    <GradeBadge grade={feedback.grade} />
    <span className="feedback-instrument">{t(feedback.instrument)}</span>
    {feedback.offsetMs !== undefined && <span className="mono"><SignedOffset offset={feedback.offsetMs} /></span>}
  </>;
}
