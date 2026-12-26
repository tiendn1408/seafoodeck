import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Check, X } from 'lucide-react';
import { randomUuid } from '../../../domain/uuid';
import {
  api,
  readLocal,
  writeLocal,
  type ApiError,
  type ApiQuestion,
  type Game,
  type Score,
} from '../../../pilot/api';
import { Pronunciation, stopAudio } from '../../../pilot/Media';
import { ErrorNote } from '../../ErrorNote';
import { setFeedbackContext, useFeedbackOpen } from '../../feedbackContext';
import { draftStorageKey, ListeningVoice } from '../QuestionView';
import { timeoutKey } from '../sessionTimer';
import { resendLost, sendAnswer } from '../submitQueues';
import { AskedGoods } from './AskedGoods';
import { AskedName } from './AskedName';
import { FeedbackSheet } from './FeedbackSheet';
import { OtherNames } from './OtherNames';
import { QuickPhoto } from './QuickPhoto';
import { ANSWER_RETRY_MS, optionColumns, optionLang, TAP_GUARD_MS } from './quickRound';

/** Gap kept between the correct option and the sheet. */
const SHEET_GAP = 10;

type Sent = { answer: Record<string, unknown>; key: string };

/**
 * One question of a quick round: a tap on an option is the answer. Exactly one answer is on its
 * way at a time, whether from a tap or from the clock running out; one the network lost is sent
 * again quietly, then stays on screen for the learner to resend, always as it was. Must be keyed
 * per question asked.
 */
export function QuickQuestion({
  game,
  q,
  label,
  fresh,
  expired,
  onReady,
  onSending,
  onResync,
  onScore,
  onPick,
  onRefresh,
  onNext,
}: {
  game: Game;
  q: ApiQuestion;
  /** Names the question for screen readers ("Câu 4 / 10"). */
  label: string;
  /** Reached by moving on inside this screen: voice plays by itself, the first taps are ignored. */
  fresh: boolean;
  /** The question's clock is out. */
  expired: boolean;
  /** The photo is on screen, or the voice has started: the clock may run. */
  onReady: () => void;
  /** An answer is on its way: from here on the time shown stands still, until `onResync`. */
  onSending?: () => void;
  /** The server refused a timeout: it still had this much time left. */
  onResync: (remainingMs: number) => void;
  onScore: (s: Score) => void;
  /** The retry phase: the parent grades the tapped option, nothing is sent, no "Bỏ qua". */
  onPick?: (optionId: string) => void;
  onRefresh: () => Promise<ApiQuestion | undefined>;
  /** Present when the answered question waits for "Tiếp". */
  onNext?: () => void;
}) {
  const tokenKey = draftStorageKey(game.id, q.id) + ':key';
  const [token] = useState(() => readLocal(tokenKey, '') || randomUuid());
  useEffect(() => void writeLocal(tokenKey, token), [token, tokenKey]);
  const [picked, setPicked] = useState<string | null>(null);
  // Kept when the photo is withdrawn meanwhile: the options must not move under a finger.
  const [withPhoto] = useState(!!q.image);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<(Sent & { message: string }) | null>(null);
  const sending = useRef(false);
  const section = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const result = q.result;

  // "Góp ý" attaches the question on screen: ids and the prompt's first line only.
  const promptLine = q.prompt.split('\n', 1)[0].trim();
  useEffect(() => {
    setFeedbackContext({ sessionId: game.id, questionId: q.id, targetLabel: promptLine });
    return () => setFeedbackContext(null);
  }, [game.id, q.id, promptLine]);

  const guarded = useRef(false);
  useEffect(() => {
    if (!fresh) return;
    guarded.current = true;
    const timer = setTimeout(() => (guarded.current = false), TAP_GUARD_MS);
    return () => clearTimeout(timer);
  }, [fresh]);

  // Leaving the screen cancels the resend being waited for, and any later one.
  const alive = useRef(true);
  const resend = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(resend.current);
    };
  }, []);
  /** Waits before a quiet resend; false once the screen is gone. */
  async function waitToResend(ms: number) {
    if (!alive.current) return false;
    await new Promise<void>((r) => {
      resend.current = setTimeout(r, ms);
    });
    return true;
  }
  async function send(sent: Sent) {
    if (sending.current || result) return;
    sending.current = true;
    setBusy(true);
    setFailed(null);
    onSending?.();
    // The voice must not talk over the result sound (nor start the clock any more).
    stopAudio();
    try {
      const job = { gameId: game.id, questionId: q.id, ...sent };
      onScore(await resendLost(() => sendAnswer(job), ANSWER_RETRY_MS, waitToResend));
    } catch (e) {
      const { status, remainingMs, message } = e as ApiError;
      if (status === 409 && remainingMs !== undefined) {
        onResync(remainingMs);
        return;
      }
      // Any other 409: the server may already hold this question's result. Show that one.
      const stored =
        status === 409
          ? await api<Game>(`/learning/sessions/${game.id}`)
              .then((g) => g.questions.find((x) => x.id === q.id)?.result)
              .catch(() => undefined)
          : undefined;
      if (stored) {
        // It may come from another answer than this tap: no mark on the tapped option.
        setPicked(null);
        onScore(stored);
      } else setFailed({ ...sent, message });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  // The tapped option is disabled now: move the focus to the note, but not out of "Góp ý".
  const note = useRef<HTMLDivElement>(null);
  const feedbackOpen = useFeedbackOpen();
  useEffect(() => {
    if (failed && !feedbackOpen) note.current?.focus();
  }, [failed, feedbackOpen]);
  const locked = busy || !!failed || !!result;
  function answer(optionId: string | null) {
    if (locked || sending.current || guarded.current) return;
    setPicked(optionId);
    if (onPick) {
      if (!optionId) return;
      sending.current = true;
      stopAudio();
      onPick(optionId);
      return;
    }
    void send({ answer: optionId ? { optionId } : { skip: true }, key: token });
  }

  // The clock ran out with nothing sent. An answer that failed to go out is kept instead: the
  // learner resends it and the server decides whether it was in time.
  const latestSend = useRef(send);
  useEffect(() => {
    latestSend.current = send;
  });
  const timeUp = expired && !locked;
  useEffect(() => {
    if (timeUp)
      void latestSend.current({ answer: { timeout: true }, key: timeoutKey(game.id, q.id) });
  }, [timeUp, game.id, q.id]);

  // The sheet covers the bottom of the page: add its height below the round and scroll until the
  // correct option is above it.
  useLayoutEffect(() => {
    const card = sheet.current;
    const round = section.current?.closest<HTMLElement>('.quick');
    if (!result || !card || !round) return;
    // Its height is held, so the added room does not come out of the photo.
    round.style.minHeight = `${round.offsetHeight}px`;
    round.style.setProperty('--quick-sheet-h', `${card.offsetHeight}px`);
    const right = round.querySelector('.is-right');
    const over = right
      ? right.getBoundingClientRect().bottom + SHEET_GAP - card.getBoundingClientRect().top
      : 0;
    if (over > 0)
      window.scrollBy({
        top: over,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    return () => {
      round.style.minHeight = '';
      round.style.removeProperty('--quick-sheet-h');
    };
  }, [result]);

  const autoPlay = fresh && !locked;
  let media: ReactNode = null;
  if (q.type === 'image') media = <QuickPhoto q={q} onLoaded={onReady} onRefresh={onRefresh} />;
  else if (q.type === 'code') media = withPhoto && <QuickPhoto q={q} onRefresh={onRefresh} />;
  else if (q.type === 'listening')
    media = (
      <div className="quick-voice">
        {q.voice ? (
          <ListeningVoice
            key={q.id}
            kind={q.voice.kind}
            text={q.voice.text}
            autoPlay={autoPlay}
            onStarted={onReady}
          />
        ) : (
          <Pronunciation
            key={q.id}
            initialUrl={q.audio?.url}
            onRefresh={async () => (await onRefresh())?.audio?.url}
            autoPlay={autoPlay}
            onStarted={onReady}
          />
        )}
      </div>
    );
  const labelLang = optionLang(q);

  return (
    <section
      ref={section}
      className="quick-question"
      data-type={q.type}
      // The heading of a name or code question takes the focus instead.
      {...(q.asked || q.goods ? {} : { 'data-focus-target': '', tabIndex: -1 })}
      aria-label={label}
    >
      {q.goods ? (
        <>
          {media}
          <AskedGoods goods={q.goods} />
        </>
      ) : (
        <>
          {q.asked ? <AskedName asked={q.asked} /> : <h1 className="quick-prompt">{q.prompt}</h1>}
          {media}
        </>
      )}
      <div
        className="quick-options"
        data-columns={optionColumns(q.options?.map((o) => o.label) ?? [])}
        aria-busy={busy}
      >
        {q.options?.map((o) => {
          const right = !!result && result.correctOption === o.id;
          const wrong = !!result?.correctOption && picked === o.id && !right;
          return (
            <button
              key={o.id}
              type="button"
              className={
                'pilot-option quick-option' +
                (picked === o.id ? ' selected' : '') +
                (right ? ' is-right' : '') +
                (wrong ? ' is-wrong' : '')
              }
              aria-pressed={picked === o.id}
              disabled={locked}
              onClick={() => answer(o.id)}
            >
              <span className="study-option-label">
                <span lang={labelLang}>{o.label}</span>
                <OtherNames names={result?.skipped ? undefined : result?.optionNames?.[o.id]} />
                {result?.optionUses?.[o.id] && (
                  <small className="quick-names">{result.optionUses[o.id]}</small>
                )}
              </span>
              {(right || wrong) && (
                <span className="quick-verdict" aria-hidden="true">
                  {right ? <Check size={14} /> : <X size={14} />}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {failed && !result ? (
        <ErrorNote
          message={failed.message}
          retry={() => void send({ answer: failed.answer, key: failed.key })}
          retryLabel="Gửi lại"
          noteRef={note}
        />
      ) : (
        !onPick && (
          <button
            type="button"
            className="quick-skip"
            disabled={locked}
            onClick={() => answer(null)}
          >
            Bỏ qua
          </button>
        )
      )}
      <FeedbackSheet q={q} result={result} onNext={onNext} ref={sheet} />
    </section>
  );
}
