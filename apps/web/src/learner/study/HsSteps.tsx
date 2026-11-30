import { Check, TriangleAlert, X } from 'lucide-react';
import type { ApiStep, ScoreStep } from '../../pilot/api';
import { ErrorNote } from '../ErrorNote';

/** The trap note of a step: shown only once the step is committed (the server sends it then). */
function TrapNote({ trap }: { trap: string }) {
  return (
    <p className="hs-trap">
      <TriangleAlert size={18} aria-hidden="true" />
      <span>
        <strong>Bẫy:</strong> {trap}
      </span>
    </p>
  );
}

/** A read-only option row, styled like an option button, with a right/wrong mark. */
function Mark({ right, label, caption }: { right: boolean; label: string; caption: string }) {
  return (
    <div className={'pilot-option ' + (right ? 'is-right' : 'is-wrong')}>
      <span className="study-radio" aria-hidden="true">
        {right ? <Check size={14} /> : <X size={14} />}
      </span>
      <span className="study-option-label">
        {label}
        <small>{caption}</small>
      </span>
    </div>
  );
}

const labelOf = (step: { options: { id: string; label: string }[] } | undefined, id?: string) =>
  step?.options.find((o) => o.id === id)?.label ?? '';

/**
 * The guide steps of an HS case. Committed steps (those with `picked`, from the server) are
 * read-only with their feedback and trap note; the first uncommitted step is the current one,
 * with option buttons and `Nộp bước`. `current` is the learner's unsent pick (from the draft); it
 * counts only when it is an option of the current step, and is never shown as committed.
 */
export function HsSteps({
  steps,
  current,
  pending,
  error,
  locked = false,
  onPick,
  onSubmitStep,
}: {
  steps: ApiStep[];
  current?: string;
  pending: boolean;
  error: string;
  /** Nothing can be picked or sent (the session clock ran out). */
  locked?: boolean;
  onPick: (optionId: string) => void;
  onSubmitStep: () => void;
}) {
  const at = steps.findIndex((s) => !s.picked);
  const open = at === -1 ? undefined : steps[at];
  const pick = open?.options.some((o) => o.id === current) ? current : undefined;
  const last = (at === -1 ? steps.length : at) - 1;
  return (
    <div className="hs-steps">
      <ol className="hs-step-list">
        {steps.map((s, i) => {
          const committed = !!s.picked;
          if (!committed && i !== at) return null;
          return (
            <li key={i} className="hs-step" data-state={committed ? 'done' : 'current'}>
              <p className="hs-step-label">Bước {i + 1}</p>
              {committed ? (
                <h2 className="hs-step-prompt">{s.prompt}</h2>
              ) : (
                // Focus lands here after the previous step is committed (see QuestionView).
                <h2 className="hs-step-prompt" tabIndex={-1} data-step-focus="">
                  {s.prompt}
                </h2>
              )}
              {committed ? (
                <div className="hs-step-picks">
                  <Mark
                    right={!!s.correct}
                    label={labelOf(s, s.picked)}
                    caption={s.correct ? 'Bạn chọn đúng' : 'Bạn chọn sai'}
                  />
                  {!s.correct && s.correctOption && (
                    <Mark right label={labelOf(s, s.correctOption)} caption="Đáp án đúng" />
                  )}
                  {s.trap && <TrapNote trap={s.trap} />}
                </div>
              ) : (
                <div className="pilot-options study-options">
                  {s.options.map((o) => (
                    <button
                      key={o.id}
                      className={'pilot-option ' + (pick === o.id ? 'selected' : '')}
                      aria-pressed={pick === o.id}
                      disabled={pending || locked}
                      onClick={() => onPick(o.id)}
                    >
                      <span className="study-radio" aria-hidden="true" />
                      <span className="study-option-label">{o.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="study-visually-hidden" role="status">
        {last >= 0 && `Đã nộp bước ${last + 1}: ${steps[last].correct ? 'đúng' : 'chưa đúng'}.`}
      </p>
      {open && (
        <>
          {error && <ErrorNote message={error} />}
          <div className="pilot-actions study-actions">
            <button
              className="btn primary"
              // Not disabled while pending: a disabled button drops the focus to <body>.
              // aria-disabled tells assistive tech; submitStep ignores a click while pending.
              disabled={!pick || locked}
              aria-disabled={pending || undefined}
              onClick={() => onSubmitStep()}
            >
              Nộp bước
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** The final result's list of guide steps: each with its verdict, the pick, the answer, the trap. */
export function HsStepsResult({ steps, view }: { steps: ScoreStep[]; view?: ApiStep[] }) {
  return (
    <div className="hs-result-block">
      <p className="hs-result-head">Các bước dẫn</p>
      <ol className="hs-result">
        {steps.map((s, i) => (
          <li key={i} className={s.correct ? 'is-right' : 'is-wrong'}>
            <p className="hs-result-line">
              <span className="hs-result-mark">
                {s.correct ? (
                  <Check size={16} aria-hidden="true" />
                ) : (
                  <X size={16} aria-hidden="true" />
                )}
                <span className="study-visually-hidden">{s.correct ? 'Đúng: ' : 'Sai: '}</span>
              </span>
              <span>{s.prompt}</span>
            </p>
            {labelOf(view?.[i], s.picked) && (
              <p className="hs-result-pick">
                Bạn chọn:{' '}
                <span className="study-feedback-answer">{labelOf(view?.[i], s.picked)}</span>
                {!s.correct && labelOf(view?.[i], s.correctOption) && (
                  <>
                    {' · Đáp án: '}
                    <span className="study-feedback-answer">
                      {labelOf(view?.[i], s.correctOption)}
                    </span>
                  </>
                )}
              </p>
            )}
            {s.trap && <TrapNote trap={s.trap} />}
          </li>
        ))}
      </ol>
    </div>
  );
}
