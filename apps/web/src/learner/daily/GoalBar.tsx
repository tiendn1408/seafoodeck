import type { CSSProperties } from 'react';
import './daily.css';

/**
 * A day's answers towards the goal, as the same short rope and buoy as the skill gauges. The
 * drawing is decorative; the label and the count beside it are the accessible figure. Text and
 * rope take the surrounding text colour, so it sits on deep water and on ice alike.
 */
export function GoalBar({
  answered,
  goal,
  label,
}: {
  answered: number;
  goal: number;
  /** The day shown: "Hôm nay", or a date when that day is over. */
  label: string;
}) {
  return (
    <p className="goal-bar">
      <strong>{label}</strong>{' '}
      <span
        className="goal-bar-gauge"
        aria-hidden="true"
        style={{ '--fill': Math.min(1, answered / goal) } as CSSProperties}
      >
        <i />
        <b />
      </span>
      <span className="goal-bar-count">
        {answered}/{goal} câu
      </span>
    </p>
  );
}
