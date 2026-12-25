import type { CSSProperties } from 'react';
import type { MeDaily } from '../../pilot/api';
import { dayMonth, weekday } from './day';
import './daily.css';

/**
 * Answers per day of the last seven, scaled to the highest of them. The goal is not drawn: no day
 * passes or fails. Each day's figure is one line of text; what is drawn repeats it.
 */
export function WeekBars({ days }: Pick<MeDaily, 'days'>) {
  const top = Math.max(1, ...days.map((d) => d.answered));
  return (
    <section className="week" aria-labelledby="week-title">
      <h2 id="week-title" className="ice-h2">
        7 ngày gần nhất
      </h2>
      <ol className="week-bars">
        {days.map((d) => (
          <li key={d.day}>
            <span className="cover-sr">
              {weekday(d.day)} {dayMonth(d.day)}: {d.answered} câu
            </span>
            <span className="week-plot" aria-hidden="true">
              <b>{d.answered}</b>
              <i className="week-bar" style={{ '--fill': d.answered / top } as CSSProperties} />
            </span>
            <span className="week-day" aria-hidden="true">
              <strong>{weekday(d.day)}</strong>
              {dayMonth(d.day)}
            </span>
          </li>
        ))}
      </ol>
      <p className="ice-note">Số câu đã trả lời mỗi ngày.</p>
    </section>
  );
}
