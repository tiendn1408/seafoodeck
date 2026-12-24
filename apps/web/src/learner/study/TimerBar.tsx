/** At or below this the bar turns warm (colour only: no blinking, no sound). */
export const WARM_MS = 10_000;
/** The same for the 10-second clock of one quick question. */
const QUESTION_WARM_MS = 3_000;

/** `mm:ss`, counting a started second as a whole one (44.2 s left reads 00:45). */
function clockText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

/**
 * The session clock of the image mode: a thin track and the time left as `mm:ss`. Named for
 * screen readers but not a live region; Study announces 10 s left and the end once each.
 * `perQuestion` is the clock of one quick question: whole seconds ("7 giây"), warm at the end.
 */
export function TimerBar({
  remainingMs,
  totalMs,
  perQuestion = false,
}: {
  remainingMs: number;
  totalMs: number;
  perQuestion?: boolean;
}) {
  const share = totalMs > 0 ? Math.min(1, Math.max(0, remainingMs / totalMs)) : 0;
  const warm = remainingMs <= (perQuestion ? QUESTION_WARM_MS : WARM_MS);
  return (
    <span
      className={'study-timer' + (warm ? ' is-warm' : '')}
      role="group"
      aria-label="Thời gian còn lại"
    >
      <span className="study-timer-track" aria-hidden="true">
        <span className="study-timer-fill" style={{ transform: `scaleX(${share})` }} />
      </span>
      <span className="study-timer-text">
        {perQuestion
          ? `${Math.max(0, Math.ceil(remainingMs / 1000))} giây`
          : clockText(remainingMs)}
      </span>
    </span>
  );
}
