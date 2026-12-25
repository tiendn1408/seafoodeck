import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react';
import {
  ArrowRight,
  BookmarkCheck,
  Check,
  CircleCheck,
  CircleX,
  Hand,
  LockKeyhole,
  SkipForward,
  X,
} from 'lucide-react';
import { playSfx } from '../sound/sfx';
import { randomUuid } from '../../domain/uuid';
import {
  api,
  readLocal,
  type ApiError,
  writeLocal,
  type ApiQuestion,
  type Game,
  type Reveal,
  type Score,
  type StepResult,
} from '../../pilot/api';
import { Pronunciation } from '../../pilot/Media';
import { MachineVoice } from '../../pilot/MachineVoice';
import { pickVoice, type VoiceKind } from '../../pilot/speechVoice';
import { useDeviceVoices } from '../../pilot/useDeviceVoices';
import { ErrorNote } from '../ErrorNote';
import { SpeciesCover } from '../SpeciesCover';
import { lightItem, useCatalogItem, type SpeciesRef } from './species';
import type { Job } from './submitQueue';
import { pairCombo } from './combo';
import { timeoutKey } from './sessionTimer';
import { HsSteps, HsStepsResult } from './HsSteps';
import type { GameUpdate } from './submitQueues';
import { BoardEnd } from './board/LegEnd';
import { MatchBoard } from './board/MatchBoard';

/** The flashcard prompt names the language being asked; the code and lang follow from it. */
const answerLanguage: Record<string, { code: string; lang: string; skill: string }> = {
  'Tên tiếng Anh': { code: 'EN', lang: 'en', skill: 'name:en' },
  'Tên tiếng Nhật': { code: 'JP', lang: 'ja', skill: 'name:ja' },
  'Tên khoa học': { code: 'LAT', lang: 'la', skill: 'name:scientific' },
};

/**
 * What a self-rating means before the server answers: right for "Đã nhớ", self-rated, never
 * skipped. The flashcard carries no target id, so the species name stands in until the
 * server's score (with its `progress`) replaces this one.
 */
export function provisionalScore(game: Game, q: ApiQuestion, rating: 'known' | 'again'): Score {
  return {
    provisional: true,
    answered: true,
    skipped: false,
    correct: rating === 'known',
    selfRated: true,
    questionId: q.id,
    targetId: 'front:' + (q.front ?? q.id),
    targetLabel: q.front,
    skill: answerLanguage[q.prompt]?.skill ?? 'name',
    contentVersion: game.releaseId,
    explanation: '',
    at: new Date().toISOString(),
  };
}

/** The Vietnamese species name a question is about, when the question tells us. */
export function coverName(q: ApiQuestion): string | undefined {
  if (q.type === 'flashcard') return q.front;
  if (q.type === 'image') return q.result?.targetLabel;
  return undefined;
}

/**
 * Desktop flashcard front: the species' other cards in this haul as locked rows (code, which
 * question asks it, whether it is done), so the answer column is not one button on a void.
 * Names are never shown here; each card reveals only its own language.
 */
function LockedCards({ game, q, index }: { game: Game; q: ApiQuestion; index: number }) {
  const rows = game.questions.flatMap((x, i) =>
    x.type === 'flashcard' && x.front === q.front && i !== index && answerLanguage[x.prompt]
      ? [{ i, code: answerLanguage[x.prompt].code, prompt: x.prompt, done: !!x.result }]
      : [],
  );
  if (!rows.length) return null;
  return (
    <ul className="study-locked" aria-label="Các thẻ khác của loài này">
      {rows.map((r) => (
        <li key={r.i} data-done={r.done ? '' : undefined}>
          <span className="cover-code" aria-hidden="true">
            {r.code}
          </span>
          <span className="study-locked-name">{r.prompt}</span>
          <span className="study-locked-state">
            {r.done ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <LockKeyhole size={16} aria-hidden="true" />
            )}
            {r.done ? `Đã lật ở câu ${r.i + 1}` : `Lật ở câu ${r.i + 1}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Where a question's unsent answer is kept between visits. */
export const draftStorageKey = (gameId: string, questionId: string) =>
  `seafood-deck:draft:${gameId}:${questionId}`;

/** Photo credit carried by an answered image question ("credit · rights\nsource"). */
export function SourceCredit({ source }: { source: string }) {
  const [line, link = ''] = source.split('\n');
  return (
    <div className="pilot-media-credit">
      <p>{line}</p>
      {/^https?:\/\/\S+$/.test(link) ? (
        <a href={link} target="_blank" rel="noreferrer">
          Nguồn ảnh và quyền sử dụng
        </a>
      ) : (
        link && <p>{link}</p>
      )}
    </div>
  );
}

function Feedback({ q, result }: { q: ApiQuestion; result: Score }) {
  // One sound per question: not again for a re-render or a provisional score that the server
  // score replaces; the ref also holds against StrictMode's double-run mount effect.
  const played = useRef<string | null>(null);
  const tone = result.skipped
    ? 'skip'
    : result.selfRated
      ? 'self'
      : result.correct
        ? 'correct'
        : 'wrong';
  const Icon = { skip: SkipForward, self: BookmarkCheck, correct: CircleCheck, wrong: CircleX }[
    tone
  ];
  useEffect(() => {
    if (played.current === result.questionId) return;
    played.current = result.questionId;
    playSfx(tone === 'correct' ? 'correct' : tone === 'wrong' ? 'wrong' : 'neutral');
  }, [result.questionId, tone]);
  return (
    <div className="pilot-feedback study-feedback" data-tone={tone} role="status">
      <p className="study-feedback-head">
        <Icon size={22} aria-hidden="true" />
        <strong>
          {result.skipped
            ? 'Đã bỏ qua'
            : result.selfRated
              ? result.provisional
                ? 'Đã ghi tự đánh giá'
                : 'Đã lưu tự đánh giá'
              : result.correct
                ? 'Chính xác'
                : 'Chưa chính xác'}
        </strong>
      </p>
      {!result.selfRated && <p>{result.explanation}</p>}
      {result.correctOption && (
        <p>
          Đáp án:{' '}
          <span className="study-feedback-answer">
            {q.options?.find((o) => o.id === result.correctOption)?.label}
          </span>
        </p>
      )}
      {result.steps?.length ? <HsStepsResult steps={result.steps} view={q.steps} /> : null}
      {result.correctPairs && (
        <ul>
          {Object.entries(result.correctPairs).map(([l, r]) => (
            <li key={l}>
              {q.left?.find((o) => o.id === l)?.label} — {q.right?.find((o) => o.id === r)?.label}
            </li>
          ))}
        </ul>
      )}
      {result.source && (
        <details>
          <summary>Nguồn và ghi công</summary>
          <p>{result.source}</p>
        </details>
      )}
    </div>
  );
}

const noop = () => {};

/** What Study may ask of the question on screen. */
export type QuestionHandle = {
  /**
   * The session clock ran out: send the selected option (with this question's own key), or a
   * timeout when nothing is selected. Resolves once the question has its result; an answer
   * already on its way is reused, never sent twice. Rejects with the request's error.
   */
  closeOut: () => Promise<void>;
};

/**
 * One question of a session. Flashcard and image questions sit on the species cover
 * ("Ấn bản loài"); matching, HS and listening sit on a light card on the deep frame.
 * Graded answers wait for the server; self-ratings go through `onQueue` when it is given.
 * Reveal, drafts and idempotency keys are unchanged from the pilot.
 */
export function QuestionView({
  game,
  q,
  index,
  species,
  speciesSettled,
  onScore,
  onQueue,
  onNext,
  onRefresh,
  onGame = noop,
  onImageSettled,
  timeUp = false,
  closing = false,
  ref,
}: {
  game: Game;
  q: ApiQuestion;
  index: number;
  species: SpeciesRef | null;
  speciesSettled: boolean;
  onScore: (s: Score) => void;
  /**
   * Self-ratings need no grading: when given, a rating shows `provisional` at once and the
   * job (same idempotency key as an awaited submit) is sent in the background.
   */
  onQueue?: (job: Job, provisional: Score) => void;
  onNext: () => void;
  onRefresh: () => Promise<ApiQuestion | undefined>;
  /** Matching boards: each graded pair changes the game before the question has its result. */
  onGame?: GameUpdate;
  /** The image of this question (by id) has loaded, failed, or there is none to wait for. */
  onImageSettled?: (questionId: string) => void;
  /**
   * The session clock ran out: the answer can no longer be changed, sent or skipped by hand
   * (Study closes it through `closeOut` and shows the one error note for that).
   */
  timeUp?: boolean;
  /** Study is still sending the open questions after the time ran out. */
  closing?: boolean;
  ref?: Ref<QuestionHandle>;
}) {
  const draftKey = draftStorageKey(game.id, q.id);
  const [draft, setDraft] = useState(() =>
    readLocal<{
      optionId?: string;
      followUpId?: string;
      pairs?: Record<string, string>;
      flipped?: boolean;
      /** HS guide step: the pick of the current step, not yet committed. */
      stepOptionId?: string;
    }>(draftKey, {}),
  );
  const [reveal, setReveal] = useState<Reveal | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [left, setLeft] = useState(''),
    [image, setImage] = useState(q.image?.url),
    [broken, setBroken] = useState(q.unavailable),
    [refreshed, setRefreshed] = useState(false),
    [stepError, setStepError] = useState(''),
    [stepPending, setStepPending] = useState(false);
  const [imageGeneration, setImageGeneration] = useState(0);
  const tokenKey = draftKey + ':key';
  const [token] = useState(() => readLocal(tokenKey, '') || randomUuid());
  const catalog = useCatalogItem(species, speciesSettled);
  const section = useRef<HTMLElement>(null);
  const [answeredHere, setAnsweredHere] = useState(false);
  // Phone image question: the answer reveals the names above the options; bring them into
  // view (the feedback and "Tiếp tục" follow right below).
  useEffect(() => {
    if (!answeredHere || q.type !== 'image' || !matchMedia('(max-width: 899px)').matches) return;
    section.current?.querySelector('.cover-text')?.scrollIntoView({
      block: 'start',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, [answeredHere, q.type]);
  useEffect(() => {
    writeLocal(tokenKey, token);
  }, [token, tokenKey]);
  // After a step commit the pressed button unmounts (or is disabled): move keyboard and screen
  // reader focus to the new current step's heading, or to "Bước cuối" once every step is in.
  // Only after a successful commit; never on mount, reload or error.
  const [stepFocus, setStepFocus] = useState(0);
  useEffect(() => {
    if (!stepFocus) return;
    section.current?.querySelector<HTMLElement>('[data-step-focus]')?.focus();
  }, [stepFocus]);
  async function flip() {
    try {
      setReveal(await api<Reveal>(`/learning/sessions/${game.id}/questions/${q.id}/reveal`, {}));
      update({ ...draft, flipped: true });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    if (!draft.flipped || q.type !== 'flashcard') return;
    let alive = true;
    api<Reveal>(`/learning/sessions/${game.id}/questions/${q.id}/reveal`, {})
      .then((r) => {
        if (alive) setReveal(r);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [draft.flipped, q.type, q.id, game.id]);
  function update(next: typeof draft) {
    setDraft(next);
    writeLocal(draftKey, next);
  }
  // The answer on its way, if any: a second send (a double press, or the clock running out at
  // the same moment) waits for it instead of posting again.
  const sending = useRef<Promise<void> | null>(null);
  // What was sent last (the in-flight answer, when the clock runs out during a send).
  const lastSent = useRef<{ answer: unknown; key: string } | null>(null);
  // The close-out answer, fixed at its first call: a retry sends exactly the same thing.
  const closeShot = useRef<{ answer: unknown; key: string } | null>(null);
  function send(answer: unknown, key: string = token): Promise<void> {
    if (q.result) return Promise.resolve();
    if (sending.current) return sending.current;
    lastSent.current = { answer, key };
    setBusy(true);
    setError('');
    const done = api<Score>(`/learning/sessions/${game.id}/questions/${q.id}/attempts`, {
      key,
      answer,
    })
      .then((score) => {
        onScore(score);
        setAnsweredHere(true);
      })
      .finally(() => {
        sending.current = null;
        setBusy(false);
      });
    sending.current = done;
    return done;
  }
  function submit(answer: unknown) {
    if (busy || timeUp) return;
    send(answer).catch((e: ApiError) => {
      // A final 409 (same key, other payload; already answered) means the server may already
      // hold this question's result: read the session back and show it, as the time-up close
      // does. A 409 with the server's time left is a refused timeout, not a stored result.
      if (e.status !== 409 || e.remainingMs !== undefined) return setError(e.message);
      setBusy(true);
      api<Game>(`/learning/sessions/${game.id}`)
        .then((fresh) => {
          const stored = fresh.questions.find((x) => x.id === q.id)?.result;
          if (!stored) return setError(e.message);
          onScore(stored);
          setAnsweredHere(true);
        })
        .catch(() => setError(e.message))
        .finally(() => setBusy(false));
    });
  }
  // A refused close-out (the server clock still ran) unlocks the question: the next close-out
  // sends what is picked by then.
  useEffect(() => {
    if (!timeUp) closeShot.current = null;
  }, [timeUp]);
  useImperativeHandle(ref, () => ({
    closeOut: () => {
      closeShot.current ??=
        sending.current && lastSent.current
          ? lastSent.current
          : draft.optionId
            ? { answer: { optionId: draft.optionId }, key: token }
            : { answer: { timeout: true }, key: timeoutKey(game.id, q.id) };
      return send(closeShot.current.answer, closeShot.current.key);
    },
  }));
  // Nothing to wait for: the image is gone or was never there.
  const noImage = q.type === 'image' && (broken || !image);
  useEffect(() => {
    if (noImage) onImageSettled?.(q.id);
  }, [noImage, onImageSettled, q.id]);
  function rate(rating: 'known' | 'again') {
    if (!onQueue) return void submit({ rating });
    if (busy || q.result) return;
    setError('');
    onQueue(
      { gameId: game.id, questionId: q.id, key: token, answer: { rating } },
      provisionalScore(game, q, rating),
    );
    setAnsweredHere(true);
  }
  const done = !!q.result;
  const result = q.result;
  // A board closes by itself, with the focus on its last cell: "Tiếp tục" is next, unless the
  // learner is somewhere else by then ("Góp ý").
  const [wasOpen] = useState(!done);
  const boardClosed = !!q.board && done && wasOpen;
  useEffect(() => {
    const own = section.current;
    const at = document.activeElement;
    if (boardClosed && own && (own.contains(at) || at === document.body))
      own.querySelector<HTMLElement>('.study-next')?.focus();
  }, [boardClosed]);
  // HS guide steps: the code question (options and its actions) opens once every step is
  // committed; a step pick is final on the server, so the next step comes from a refresh.
  const codeOpen = !q.steps?.length || q.steps.every((s) => s.picked);
  async function submitStep() {
    const n = q.steps?.findIndex((s) => !s.picked) ?? -1;
    const optionId = draft.stepOptionId;
    if (n < 0 || !optionId || stepPending || timeUp) return;
    setStepPending(true);
    setStepError('');
    try {
      await api<StepResult>(`/learning/sessions/${game.id}/questions/${q.id}/steps/${n}`, {
        optionId,
      });
      await onRefresh();
      // Read the draft as stored: the question may have changed while the request was out.
      const stored = readLocal<typeof draft>(draftKey, {});
      delete stored.stepOptionId;
      update(stored);
      setStepFocus((n) => n + 1);
    } catch (e) {
      setStepError((e as Error).message);
    } finally {
      setStepPending(false);
    }
  }
  // Per left option in displayed order: an unpaired option counts as wrong. The streak (display
  // only) is shown only once an answered, not skipped, result exists, so nothing leaks early.
  const pairRight = (q.left ?? []).map((o) => {
    const pair = draft.pairs?.[o.id];
    return !!pair && result?.correctPairs?.[o.id] === pair;
  });
  const pairStreak = result && !result.skipped ? pairCombo(pairRight) : [];
  const next = done && (
    <div className="pilot-question-next">
      <button
        className="btn primary study-next"
        onClick={(e) => {
          if (e.detail > 1) return;
          onNext();
        }}
      >
        {timeUp && closing
          ? 'Đang nộp các câu còn lại…'
          : index === game.questions.length - 1
            ? 'Xem tổng kết'
            : 'Tiếp tục'}
        {!(timeUp && closing) && <ArrowRight size={18} aria-hidden="true" />}
      </button>
    </div>
  );
  const feedback = result && <Feedback q={q} result={result} />;

  // Option buttons: one choice, pressed state as today; after the answer they show which
  // option was right (and whether the learner's pick was wrong) by icon as well as colour.
  const options = (
    <div className="pilot-options study-options">
      {q.options?.map((o) => {
        const picked = draft.optionId === o.id;
        const right = !!result?.correctOption && result.correctOption === o.id;
        const wrong = !!result?.correctOption && picked && !right;
        return (
          <button
            key={o.id}
            className={
              'pilot-option ' +
              (picked ? 'selected ' : '') +
              (right ? 'is-right ' : '') +
              (wrong ? 'is-wrong' : '')
            }
            aria-pressed={picked}
            disabled={done || timeUp}
            onClick={() => update({ ...draft, optionId: o.id })}
          >
            <span className="study-radio" aria-hidden="true">
              {right ? <Check size={14} /> : wrong ? <X size={14} /> : null}
            </span>
            <span className="study-option-label">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
  const followUp =
    q.followUps?.length && !done ? (
      <label className="select-label study-followup">
        Nếu chọn “Chưa đủ thông tin”, cần hỏi gì?
        <select
          aria-label="Dữ kiện cần hỏi thêm"
          value={draft.followUpId ?? ''}
          onChange={(e) => update({ ...draft, followUpId: e.target.value })}
        >
          <option value="">Chọn dữ kiện</option>
          {q.followUps.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    ) : null;
  const steps =
    q.steps?.length && !done ? (
      <HsSteps
        steps={q.steps}
        current={draft.stepOptionId}
        pending={stepPending}
        error={stepError}
        locked={timeUp}
        onPick={(optionId) => update({ ...draft, stepOptionId: optionId })}
        onSubmitStep={() => void submitStep()}
      />
    ) : null;
  const actions = !done && codeOpen && (
    <div className="pilot-actions study-actions">
      <button
        className="btn primary"
        disabled={
          busy ||
          timeUp ||
          (q.type === 'match'
            ? Object.keys(draft.pairs ?? {}).length !== q.left?.length
            : !draft.optionId) ||
          (q.type === 'image' && broken)
        }
        onClick={() =>
          void submit(
            q.type === 'match'
              ? { pairs: draft.pairs }
              : {
                  optionId: draft.optionId,
                  ...(draft.followUpId ? { followUpId: draft.followUpId } : {}),
                },
          )
        }
      >
        Nộp câu trả lời
      </button>
      {['image', 'listening'].includes(q.type) && (
        <button
          className="btn secondary"
          disabled={busy || timeUp}
          onClick={() => void submit({ skip: true })}
        >
          {q.type === 'listening' ? (q.voice ? 'Bỏ qua câu' : 'Bỏ qua bản thu') : 'Bỏ qua ảnh'}
        </button>
      )}
    </div>
  );

  let body: ReactNode;
  if (q.type === 'flashcard') {
    const language = answerLanguage[q.prompt];
    body = (
      <SpeciesCover
        item={catalog.item ?? lightItem(q.front ?? '', species?.group)}
        reveal={{ names: false }}
        mode="flashcard"
        photo={
          catalog.status === 'loading' ? (
            <div className="pilot-media-placeholder">Đang tải ảnh…</div>
          ) : undefined
        }
      >
        <div className="study-answer" data-flipped={reveal ? '' : undefined}>
          <p className="study-answer-label">
            {language && (
              <span className="cover-code" aria-hidden="true">
                {language.code}
              </span>
            )}
            {q.prompt}
          </p>
          {reveal ? (
            <div className="study-answer-face">
              <p className="study-answer-name" lang={language?.lang}>
                {reveal.label}
              </p>
              <div className="study-answer-meta">
                <p className="study-answer-reading">
                  {reveal.pronunciation || 'Hướng dẫn đọc đang bổ sung.'}
                </p>
                {reveal.audio?.url ? (
                  <Pronunciation
                    initialUrl={reveal.audio.url}
                    onRefresh={async () => {
                      const fresh = await api<Reveal>(
                        `/learning/sessions/${game.id}/questions/${q.id}/reveal`,
                        {},
                      );
                      return fresh.audio?.url;
                    }}
                  />
                ) : (
                  <>
                    <span className="study-chip">Chưa có bản thu</span>
                    {language && (
                      <MachineVoice
                        key={q.id}
                        kind={
                          language.lang === 'la' ? 'scientific' : (language.lang as 'en' | 'ja')
                        }
                        label={reveal.label}
                      />
                    )}
                  </>
                )}
              </div>
            </div>
          ) : (
            <button className="pilot-flip study-flip" onClick={() => void flip()}>
              <Hand size={20} aria-hidden="true" />
              Chạm để lật thẻ
            </button>
          )}
        </div>
        {!reveal && <LockedCards game={game} q={q} index={index} />}
        {reveal && !done && (
          <div className="pilot-actions study-actions study-rate">
            <button className="btn secondary" disabled={busy} onClick={() => rate('again')}>
              Chưa nhớ
            </button>
            <button className="btn primary" disabled={busy} onClick={() => rate('known')}>
              Đã nhớ
            </button>
          </div>
        )}
        {done && (
          <div className="study-done">
            {feedback}
            {next}
          </div>
        )}
      </SpeciesCover>
    );
  } else if (q.type === 'image') {
    const name = coverName(q);
    body = (
      <SpeciesCover
        item={catalog.item ?? lightItem(name ?? '', species?.group)}
        reveal={{ names: done, rows: catalog.status === 'ready' }}
        mode="image"
        photo={
          broken || !image ? (
            <div className="pilot-media-placeholder">
              <p>Ảnh chưa tải được hoặc đã thu hồi.</p>
              <button
                className="btn secondary"
                onClick={() =>
                  void onRefresh()
                    .then((f) => {
                      setImage(f?.image?.url);
                      setImageGeneration((n) => n + 1);
                      setBroken(!f?.image);
                      setRefreshed(false);
                    })
                    .catch((e) => setError(e.message))
                }
              >
                Thử tải lại
              </button>
            </div>
          ) : (
            <img
              key={imageGeneration}
              src={image}
              alt="Mẫu nguyên liệu cần nhận diện"
              width="640"
              height="420"
              onLoad={() => onImageSettled?.(q.id)}
              onError={() => {
                onImageSettled?.(q.id);
                if (!refreshed) {
                  setRefreshed(true);
                  void onRefresh()
                    .then((f) => {
                      setImage(f?.image?.url);
                      setImageGeneration((n) => n + 1);
                      if (!f?.image) setBroken(true);
                    })
                    .catch(() => setBroken(true));
                } else setBroken(true);
              }}
            />
          )
        }
        credit={
          result?.source && !broken && image ? <SourceCredit source={result.source} /> : undefined
        }
      >
        {!done && <h1 className="study-prompt">{q.prompt}</h1>}
        {options}
        {actions}
        {feedback}
        {next}
      </SpeciesCover>
    );
  } else if (q.board) {
    body = (
      <div className="study-card">
        <h1 className="study-card-prompt">{q.prompt}</h1>
        <MatchBoard game={game} q={q} onGame={onGame} onScore={onScore} />
        <BoardEnd q={q} />
        {next}
      </div>
    );
  } else {
    // A goods description: its first line is the case title, the rest the description.
    const [title, ...rest] = q.prompt.split('\n');
    const detail = rest.join('\n').trim();
    body = (
      <div className="study-card">
        {q.catalog && <p className="pilot-question-meta">{q.catalog}</p>}
        <h1 className="study-card-prompt">{title}</h1>
        {detail && <p className="study-card-detail">{detail}</p>}
        {q.type === 'listening' && q.voice && (
          <ListeningVoice key={q.id} kind={q.voice.kind} text={q.voice.text} />
        )}
        {q.type === 'listening' && !q.voice && (
          <Pronunciation
            initialUrl={q.audio?.url}
            onRefresh={async () => {
              const fresh = await onRefresh();
              return fresh?.audio?.url;
            }}
          />
        )}
        {q.type === 'match' && !done && (
          <p className="study-hint">
            Chọn một tên tiếng Việt, rồi chọn tên tương ứng ở cột bên phải.
          </p>
        )}
        {q.type === 'match' ? (
          <div className="pilot-match">
            <div role="group" aria-label="Tên tiếng Việt">
              {q.left?.map((o, i) => {
                const pair = draft.pairs?.[o.id];
                const verdict =
                  result?.correctPairs && pair ? (pairRight[i] ? 'is-right' : 'is-wrong') : '';
                const streak = pairStreak[i] ?? 0;
                return (
                  <button
                    key={o.id}
                    className={
                      'pilot-option ' +
                      (left === o.id ? 'selected ' : '') +
                      (pair ? 'paired ' : '') +
                      verdict
                    }
                    disabled={done}
                    aria-pressed={left === o.id}
                    onClick={() => setLeft(o.id)}
                  >
                    <span className="study-option-label">
                      {o.label}
                      {draft.pairs?.[o.id] && (
                        <small>{q.right?.find((r) => r.id === draft.pairs![o.id])?.label}</small>
                      )}
                    </span>
                    {streak >= 2 && (
                      <span
                        className="pair-combo"
                        style={{ '--pair-delay': `${i * 100}ms` } as CSSProperties}
                      >
                        <span aria-hidden="true">{`×${streak}`}</span>
                        <span className="study-visually-hidden">{` combo ${streak}`}</span>
                      </span>
                    )}
                    {verdict && (
                      <span className="study-verdict" aria-hidden="true">
                        {verdict === 'is-right' ? <Check size={16} /> : <X size={16} />}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div role="group" aria-label="Tên cần ghép">
              {q.right?.map((o) => (
                <button
                  key={o.id}
                  className={
                    'pilot-option ' +
                    (Object.values(draft.pairs ?? {}).includes(o.id) ? 'paired' : '')
                  }
                  disabled={done || !left}
                  onClick={() => {
                    const pairs = { ...draft.pairs };
                    for (const [l, r] of Object.entries(pairs)) if (r === o.id) delete pairs[l];
                    pairs[left] = o.id;
                    update({ ...draft, pairs });
                    setLeft('');
                  }}
                >
                  <span className="study-option-label">{o.label}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {steps}
            {codeOpen && (
              <>
                {q.steps?.length && !done ? (
                  <p className="hs-step-label" tabIndex={-1} data-step-focus="">
                    Bước cuối
                  </p>
                ) : null}
                {options}
              </>
            )}
          </>
        )}
        {codeOpen && followUp}
        {actions}
        {feedback}
        {next}
      </div>
    );
  }

  return (
    <section
      ref={section}
      className="pilot-question study-question"
      data-type={q.type}
      data-focus-target=""
      tabIndex={-1}
      aria-label={`Câu ${index + 1} / ${game.questions.length}`}
    >
      {error && !timeUp && <ErrorNote message={error} />}
      <div className="pilot-question-body">{body}</div>
    </section>
  );
}

/** Machine-voice listening: the spoken name is only ever sent to the speaker, never rendered. */
export function ListeningVoice({
  kind,
  text,
  autoPlay,
  onStarted,
}: {
  kind: VoiceKind;
  text: string;
  autoPlay?: boolean;
  onStarted?: () => void;
}) {
  const voices = useDeviceVoices();
  if (!pickVoice(kind, voices)) {
    return <p className="study-hint">Thiết bị chưa có giọng đọc cho ngôn ngữ này.</p>;
  }
  return <MachineVoice kind={kind} label={text} autoPlay={autoPlay} onStarted={onStarted} />;
}
