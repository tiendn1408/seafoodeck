export interface StepDraft {
  prompt: string;
  correct: string;
  wrong: string;
  trap: string;
}
export const MAX_STEPS = 3;
export const emptyStep: StepDraft = { prompt: '', correct: '', wrong: '', trap: '' };

const splitWrong = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

export function stepProblem(steps: StepDraft[]): string | null {
  for (const [i, s] of steps.entries()) {
    if (!s.prompt.trim()) return `Bước ${i + 1}: cần nhập câu hỏi của bước.`;
    if (!s.correct.trim()) return `Bước ${i + 1}: cần nhập đáp án đúng.`;
    if (splitWrong(s.wrong).length < 1) return `Bước ${i + 1}: cần ít nhất một đáp án sai.`;
  }
  return null;
}

export function stepsPayload(steps: StepDraft[]) {
  return steps.map((s) => ({
    prompt: s.prompt.trim(),
    options: [
      { label: s.correct.trim(), correct: true },
      ...splitWrong(s.wrong).map((label) => ({ label, correct: false })),
    ],
    ...(s.trap.trim() ? { trap: s.trap.trim() } : {}),
  }));
}

export function StepFields({
  steps,
  onChange,
}: {
  steps: StepDraft[];
  onChange: (steps: StepDraft[]) => void;
}) {
  const patch = (i: number, p: Partial<StepDraft>) =>
    onChange(steps.map((s, j) => (j === i ? { ...s, ...p } : s)));
  return (
    <>
      {steps.map((s, i) => (
        <fieldset key={i}>
          <legend>Bước dẫn {i + 1}</legend>
          <label>
            Câu hỏi của bước
            <input value={s.prompt} onChange={(e) => patch(i, { prompt: e.target.value })} />
          </label>
          <label>
            Đáp án đúng
            <input value={s.correct} onChange={(e) => patch(i, { correct: e.target.value })} />
          </label>
          <label>
            Đáp án sai (cách nhau bằng dấu phẩy)
            <input value={s.wrong} onChange={(e) => patch(i, { wrong: e.target.value })} />
          </label>
          <label>
            Ghi chú bẫy (chỉ hiện sau khi người học nộp bước)
            <input value={s.trap} onChange={(e) => patch(i, { trap: e.target.value })} />
          </label>
          <button
            type="button"
            className="btn secondary"
            onClick={() => onChange(steps.filter((_, j) => j !== i))}
          >
            Xóa bước
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        className="btn secondary"
        disabled={steps.length >= MAX_STEPS}
        onClick={() => onChange([...steps, { ...emptyStep }])}
      >
        Thêm bước dẫn
      </button>
    </>
  );
}
