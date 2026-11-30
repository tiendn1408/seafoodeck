export interface StepDraft {
  prompt: string;
  correct: string;
  wrong: string;
  trap: string;
}
export const MAX_STEPS = 3;
const MAX_WRONG = 5;
const MAX_PROMPT = 500;
const MAX_LABEL = 200;
const MAX_TRAP = 400;
export const emptyStep: StepDraft = { prompt: '', correct: '', wrong: '', trap: '' };

const splitWrong = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

export function stepProblem(steps: StepDraft[]): string | null {
  for (const [i, s] of steps.entries()) {
    const at = `Bước ${i + 1}: `;
    const wrong = splitWrong(s.wrong);
    const correct = s.correct.trim();
    if (!s.prompt.trim()) return `${at}cần nhập câu hỏi của bước.`;
    if (!correct) return `${at}cần nhập đáp án đúng.`;
    if (wrong.length < 1) return `${at}cần ít nhất một đáp án sai.`;
    if (wrong.length > MAX_WRONG) return `${at}tối đa ${MAX_WRONG} đáp án sai.`;
    if (s.prompt.trim().length > MAX_PROMPT) return `${at}câu hỏi tối đa ${MAX_PROMPT} ký tự.`;
    if ([correct, ...wrong].some((l) => l.length > MAX_LABEL))
      return `${at}mỗi đáp án tối đa ${MAX_LABEL} ký tự.`;
    if (s.trap.trim().length > MAX_TRAP) return `${at}ghi chú bẫy tối đa ${MAX_TRAP} ký tự.`;
    if (wrong.some((l) => l.toLowerCase() === correct.toLowerCase()))
      return `${at}đáp án sai không được trùng đáp án đúng.`;
    const lowered = wrong.map((l) => l.toLowerCase());
    if (new Set(lowered).size !== lowered.length) return `${at}hai đáp án sai bị trùng nhau.`;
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
            <input
              maxLength={MAX_PROMPT}
              value={s.prompt}
              onChange={(e) => patch(i, { prompt: e.target.value })}
            />
          </label>
          <label>
            Đáp án đúng
            <input
              maxLength={MAX_LABEL}
              value={s.correct}
              onChange={(e) => patch(i, { correct: e.target.value })}
            />
          </label>
          <label>
            Đáp án sai (cách nhau bằng dấu phẩy)
            <input value={s.wrong} onChange={(e) => patch(i, { wrong: e.target.value })} />
          </label>
          <label>
            Ghi chú bẫy (chỉ hiện sau khi người học nộp bước)
            <input
              maxLength={MAX_TRAP}
              value={s.trap}
              onChange={(e) => patch(i, { trap: e.target.value })}
            />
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
