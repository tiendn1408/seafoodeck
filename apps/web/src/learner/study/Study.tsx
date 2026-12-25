import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Pause, Timer, TimerOff } from 'lucide-react';
import { api, ApiError, type Game, type Score } from '../../pilot/api';
import { stopAudio } from '../../pilot/Media';
import { useRoundGain } from '../daily/useRoundGain';
import { ErrorNote } from '../ErrorNote';
import { setFeedbackContext, useFeedbackOpen } from '../feedbackContext';
import { FloatRope, type RopeFloat } from '../FloatRope';
import { QuestionView, coverName, type QuestionHandle } from './QuestionView';
import { SoundControl } from '../sound/SoundControl';
import { installSoundUnlock, playSfx } from '../sound/sfx';
import { ComboChip } from './ComboChip';
import { sessionCombo } from './combo';
import { Summary } from './HaulSummary';
import { findSpecies, useSpeciesIndex } from './species';
import { sessionQueue, withResult, type GameUpdate } from './submitQueues';
import { isQuickGame, type ReplayKind } from './quick/quickRound';
import { QuickStudy } from './quick/QuickStudy';
import { isMatchRound } from './board/board';
import { MatchRound } from './board/MatchRound';
import { useFront } from './flash/frontSetting';
import { usePrefetchReveal } from './flash/useReveal';
import { progressOf } from './summary';
import { usePrefetch } from './usePrefetch';
import { useSessionSummary } from './useSessionSummary';
import { timeoutKey, timerBudgetMs, useSessionTimer } from './sessionTimer';
import { adoptServerTime, reportShown, RESYNC_FLOOR_MS, useServerClock } from './serverClock';
import { setTimerOn, useTimerOn } from './timerSetting';
import { TimerBar, WARM_MS } from './TimerBar';
import './study.css';

const modeNames: Record<string, string> = {
  flashcard: 'Flashcard tên loài',
  match: 'Ghép tên thương mại',
  image: 'Đoán hình nguyên liệu',
  hs: 'HS theo dạng hàng',
};

export type UserKind = 'student' | 'trial';
export type { GameUpdate };

/** Đoán hình and Dễ nhầm: the only modes with a session clock. */
const isImageSession = (game: Game) =>
  (game.mode === 'image' || game.mode === 'lookalike') &&
  game.questions.length > 0 &&
  game.questions.every((x) => x.type === 'image');

const noop = () => {};

export type StudyProps = {
  game: Game;
  userKind: UserKind;
  /** The signed-in student; trial learners have none. */
  userId?: string;
  onChange: GameUpdate;
  onRetry: () => void;
  pending: boolean;
  /** Starts a new round of the same mode with names in this language (quick rounds). */
  onReplay: (kind: ReplayKind) => void;
  /** This round was opened by "Chơi lại": its first question takes the focus. */
  replayed?: boolean;
};

/** Quick and name-matching rounds have their own screens; every other session keeps the one below. */
export function Study(props: StudyProps) {
  if (isQuickGame(props.game)) return <QuickStudy {...props} />;
  if (isMatchRound(props.game)) return <MatchRound {...props} />;
  return <SessionStudy {...props} />;
}

/**
 * A study session on the deep-sea frame: the haul's float rope on top, then the current
 * question, then the haul summary once every question is answered. Self-rated cards move on
 * at once and are sent in the background; graded questions wait for the server.
 */
function SessionStudy({ game, userKind, userId, onChange, onRetry, pending }: StudyProps) {
  const [cursor, setCursor] = useState(() =>
    game.questions.findIndex((q) => !q.result) < 0
      ? game.questions.length
      : game.questions.findIndex((q) => !q.result),
  );
  const { index: speciesIndex, settled } = useSpeciesIndex(game.releaseId);
  const progress = progressOf(game);
  // Confirmed answers without progress rows (restored from the server after a reload or a
  // resume, or answered with `progress: []`) leave the review days unknown; a student's summary
  // then asks the server for them once.
  const restored = game.questions.some(
    (q) => q.result && !q.result.provisional && !q.result.progress?.length,
  );
  // One queue per session, owned outside this screen: pausing and coming back shows the same
  // pending saves and failures, and results land in the parent's game either way.
  const queue = sessionQueue(game.id, onChange);
  // iPhone/Safari only start audio after a gesture: unlock on the first press in this screen.
  useEffect(() => installSoundUnlock(), []);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => queue.subscribe(redraw), [queue]);
  const saving = queue.pendingCount() > 0;
  const failures = queue.failures();
  const saveError = failures.length > 0 && (
    <ErrorNote
      message={`Chưa lưu được ${failures.length} thẻ tự đánh giá: ${failures[0].error.message}`}
      retry={() => failures.forEach((f) => queue.enqueue(f.job))}
      retryLabel="Thử gửi lại"
    />
  );

  // After "Tiếp tục" the old button is gone: start the next screen at the top and give it
  // focus so keyboard and screen-reader users land on the new question or the summary.
  const [advanced, setAdvanced] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const upcoming = game.questions[cursor + 1];
  usePrefetch(upcoming);
  const front = useFront();
  usePrefetchReveal(
    game.id,
    front === 'foreign' && upcoming?.type === 'flashcard' ? upcoming.id : undefined,
  );
  const combo = sessionCombo(game.questions);
  // Đoán hình session clock (15 s per question for the whole session). It measures recognition:
  // it runs only while the question on screen is open and its image is ready (loaded, failed, or
  // there is none), so feedback and a slow image do not eat the budget. It stops for good once
  // every question has a result.
  // A timed session (started with "Tính giờ" on) carries the server's clock: the server charges
  // each question from its `shown` report to its answer and owns the time left; this screen only
  // displays it, and hidden pages, "Góp ý" or leaving the screen never stop it. A session without
  // a server clock (untimed, or an older API) keeps the local timer, which "Tính giờ" turns on and
  // off and leaving the screen pauses (the hook saves the time left).
  const imageSession = isImageSession(game);
  const serverTimed = imageSession && !!game.clock;
  const timerOn = useTimerOn();
  const feedbackOpen = useFeedbackOpen();
  const allDone = game.questions.every((x) => !!x.result);
  const timerEnabled = imageSession && (serverTimed || timerOn) && !allDone;
  // The question whose image last settled; a new question waits for its own image.
  const [settledFor, setSettledFor] = useState<string | null>(null);
  const settleImage = useCallback((id: string) => setSettledFor(id), []);
  const current = game.questions[cursor];
  const questionOpen = !!current && settledFor === current.id && !current.result && !allDone;
  const totalMs = game.clock?.budgetMs ?? timerBudgetMs(game.questions.length);
  // The expiry is driven by `expired` (below), not by `onExpire`: a budget restored as 0 (it ran
  // out as the screen closed, or the closing failed before a reload) is expired without a call.
  const localTimer = useSessionTimer({
    gameId: game.id,
    totalMs,
    enabled: timerEnabled && !serverTimed,
    running: questionOpen && !feedbackOpen,
    onExpire: noop,
  });
  const serverTimer = useServerClock(
    game.id,
    serverTimed ? game.clock : undefined,
    timerEnabled && questionOpen,
  );
  const timer = serverTimer ?? localTimer;
  // The server starts charging the question once it is on screen; answering never waits for it.
  const shownId = serverTimed && questionOpen ? current.id : null;
  useEffect(() => (shownId ? reportShown(game.id, shownId) : undefined), [game.id, shownId]);
  const [timedOut, setTimedOut] = useState(false);
  const [closeError, setCloseError] = useState('');
  const [closingNow, setClosingNow] = useState(false);
  const closeNoteRef = useRef<HTMLDivElement>(null);
  const focusNote = useRef(false);
  const shown = useRef<QuestionHandle>(null);
  const closing = useRef(new Set<string>());
  const closedFor = useRef<string | null>(null);
  const latest = useRef({ game, cursor, onChange });
  useEffect(() => {
    latest.current = { game, cursor, onChange };
  });

  /**
   * Gives every question without a result one: the question on screen sends its selected option
   * (or a timeout) through its own submit, the later ones a timeout with the deterministic key.
   * A 409 means the server already holds a result: it is read back instead. Safe to run again
   * (retry): questions with a result or a request on its way are left alone.
   */
  const closeAll = useCallback(async () => {
    const { game: g, cursor: at } = latest.current;
    const apply = (id: string, s: Score) =>
      latest.current.onChange((x) => withResult(x, g.id, id, s));
    const open = g.questions.filter((x) => !x.result && !closing.current.has(x.id));
    if (!open.length) return;
    setClosingNow(true);
    const outcomes = await Promise.allSettled(
      open.map((x) => {
        closing.current.add(x.id);
        const sent =
          x.id === g.questions[at]?.id && shown.current
            ? shown.current.closeOut()
            : api<Score>(`/learning/sessions/${g.id}/questions/${x.id}/attempts`, {
                key: timeoutKey(g.id, x.id),
                answer: { timeout: true },
              }).then((s) => apply(x.id, s));
        return sent.finally(() => closing.current.delete(x.id));
      }),
    );
    const failed = outcomes.flatMap((o, i) =>
      o.status === 'rejected' ? [{ id: open[i].id, error: o.reason as ApiError }] : [],
    );
    // The server clock still runs (timeouts refused with its time left): take that time and
    // carry on; the next expiry closes again. At least a second later, whatever the server says.
    const refused = failed.filter(
      (f) => f.error.status === 409 && f.error.remainingMs !== undefined,
    );
    if (refused.length) {
      adoptServerTime(
        g.id,
        Math.max(RESYNC_FLOOR_MS, ...refused.map((f) => f.error.remainingMs ?? 0)),
      );
      closedFor.current = null;
      setTimedOut(false);
    }
    let errors = failed.filter((f) => f.error.status !== 409);
    const conflicts = failed.filter(
      (f) => f.error.status === 409 && f.error.remainingMs === undefined,
    );
    if (conflicts.length) {
      try {
        const fresh = await api<Game>('/learning/sessions/' + g.id);
        for (const c of conflicts) {
          const stored = fresh.questions.find((x) => x.id === c.id)?.result;
          if (stored) apply(c.id, stored);
          else errors.push(c);
        }
      } catch (e) {
        errors = [...errors, ...conflicts.map((c) => ({ ...c, error: e as ApiError }))];
      }
    }
    setClosingNow(closing.current.size > 0);
    // After a refusal nothing is out of time yet: the next expiry sends the open ones again.
    setCloseError(
      errors.length && !refused.length
        ? `Chưa nộp được ${errors.length} câu khi hết giờ: ${errors[0].error.message}`
        : '',
    );
  }, []);

  // Once per mount and game: the clock is out while questions are still open.
  const timeUp = timerEnabled && timer.expired;
  useEffect(() => {
    if (!timeUp || closedFor.current === game.id) return;
    closedFor.current = game.id;
    setTimedOut(true);
    void closeAll();
  }, [timeUp, game.id, closeAll]);
  const announce =
    timedOut || timeUp
      ? 'Hết giờ'
      : timerEnabled && timer.remainingMs <= WARM_MS
        ? 'Còn 10 giây'
        : '';
  // After the clock ran out the session ends on the summary as soon as every question is closed.
  const q = timedOut && allDone ? undefined : game.questions[cursor];
  // "Góp ý" attaches the question on screen: ids and the prompt's first line only, never
  // options or answers. Cleared on the summary and when the screen closes.
  const feedbackQuestion = q?.id;
  const feedbackLine = q?.prompt.split('\n', 1)[0].trim();
  useEffect(() => {
    setFeedbackContext(
      feedbackQuestion
        ? { sessionId: game.id, questionId: feedbackQuestion, targetLabel: feedbackLine }
        : null,
    );
  }, [game.id, feedbackQuestion, feedbackLine]);
  useEffect(() => () => setFeedbackContext(null), []);
  const server = useSessionSummary(
    game.id,
    userKind === 'student' && restored && !q && !saving && !failures.length,
  );
  const gain = useRoundGain(game, userKind === 'student', userId);
  const timeNotice =
    timedOut || game.questions.some((x) => x.result?.explanation?.startsWith('Hết giờ'));

  const ended = timedOut && allDone;
  useEffect(() => {
    if (!advanced && !ended) return;
    window.scrollTo(0, 0);
    stage.current
      ?.querySelector<HTMLElement>('[data-focus-target]')
      ?.focus({ preventScroll: true });
  }, [cursor, ended, advanced]);
  // "Tiếp tục" after the time ran out retries the closing; the note (if it is or comes back) takes
  // focus so a phone user sees it even when it is above the fold.
  useEffect(() => {
    const note = closeNoteRef.current;
    if (!focusNote.current || !note) return;
    focusNote.current = false;
    note.scrollIntoView?.({ block: 'center' });
    note.focus({ preventScroll: true });
  });
  /** The next screen; the effect above gives it the focus. */
  const moveTo = (index: number) => {
    stopAudio();
    setAdvanced(true);
    setCursor(index);
  };
  const lookup = (vi: string | undefined) => findSpecies(speciesIndex, game.releaseId, vi);
  const floats: RopeFloat[] = game.questions.flatMap((x, i) =>
    x.result
      ? [{ index: i, group: lookup(coverName(x))?.group ?? 'none', correct: x.result.correct }]
      : [],
  );
  const rope = (
    <FloatRope
      total={game.questions.length}
      done={floats}
      current={cursor}
      className="study-rope"
    />
  );
  // Polite, outside the screens below so it survives the move to the summary; the bar itself is
  // not a live region (no per-second announcements).
  const status = imageSession && (
    <p className="study-visually-hidden study-timer-status" role="status">
      {announce}
    </p>
  );
  if (!q)
    return (
      <>
        {status}
        <div ref={stage}>
          <Summary
            game={game}
            progress={progress}
            server={server}
            saving={saving}
            saveError={saveError}
            rope={rope}
            lookup={lookup}
            onRetry={onRetry}
            pending={pending}
            bestCombo={combo.best}
            timedOut={timeNotice}
            gain={gain}
          />
        </div>
      </>
    );
  const closeNote = closeError && (
    <ErrorNote
      message={closeError}
      retry={() => void closeAll().catch(noop)}
      noteRef={closeNoteRef}
    />
  );
  return (
    <>
      {status}
      <div className="study" data-type={q.type} ref={stage}>
        <div className="study-frame">
          <div className="study-bar">
            <p className="study-mode">
              <span>
                {(game.mode === 'lookalike' && 'Dễ nhầm') ||
                  modeNames[q.type] ||
                  (q.type === 'listening' ? 'Nghe và chọn tên' : 'Ôn tập')}
              </span>
              <span className="study-count">
                Câu {cursor + 1} / {game.questions.length}
              </span>
              <ComboChip current={combo.current} />
              {imageSession && (serverTimed || timerOn) && (
                <TimerBar remainingMs={timer.remainingMs} totalMs={totalMs} />
              )}
              {serverTimed && !timerOn && !allDone && (
                <span className="study-timer-note">
                  Lượt này vẫn tính giờ; lượt sau sẽ không tính giờ.
                </span>
              )}
              <span className="study-saving" role="status">
                {saving ? 'Đang lưu…' : ''}
              </span>
            </p>
            <div className="study-tools">
              <SoundControl />
              {imageSession && (
                <button
                  type="button"
                  className="study-timer-toggle"
                  aria-pressed={timerOn}
                  title="Tính giờ"
                  onClick={() => setTimerOn(!timerOn)}
                >
                  {timerOn ? (
                    <Timer size={18} aria-hidden="true" />
                  ) : (
                    <TimerOff size={18} aria-hidden="true" />
                  )}
                  <span className="study-visually-hidden">Tính giờ</span>
                </button>
              )}
              <a className="study-pause" href="#home" title="Tạm dừng">
                <Pause size={18} aria-hidden="true" />
                <span className="study-pause-text">Tạm dừng</span>
              </a>
            </div>
          </div>
          {rope}
        </div>
        {saveError}
        {closeNote}
        <QuestionView
          key={q.id}
          ref={shown}
          fresh={advanced}
          onImageSettled={settleImage}
          onGame={onChange}
          timeUp={timedOut}
          closing={closingNow}
          game={game}
          q={q}
          index={cursor}
          species={lookup(coverName(q))}
          speciesSettled={settled}
          onScore={(s) => {
            onChange((g) => withResult(g, game.id, q.id, s));
            // The server forced a timeout: its clock is out, so is this one (the rest close).
            if (serverTimed && s.timedOut) adoptServerTime(game.id, 0);
          }}
          onQueue={(job, provisional) => {
            onChange((g) => withResult(g, game.id, q.id, provisional));
            queue.enqueue(job);
            const next = game.questions.findIndex((x, i) => i > cursor && !x.result);
            moveTo(next < 0 ? game.questions.length : next);
            playSfx('neutral');
          }}
          onNext={() => {
            // Time is up: no new question. Retry the closing (questions already being sent are
            // left alone); the summary follows on its own once every question has a result.
            if (timedOut) {
              focusNote.current = true;
              void closeAll().catch(noop);
              return;
            }
            moveTo(cursor + 1);
          }}
          onRefresh={async () => {
            const fresh = await api<Game>('/learning/sessions/' + game.id);
            // Fresh signed URLs, but answers this tab already holds (some not yet saved) stay.
            onChange((g) =>
              g.id !== fresh.id
                ? g
                : {
                    ...fresh,
                    questions: fresh.questions.map((fq) => {
                      const mine = g.questions.find((x) => x.id === fq.id)?.result;
                      return mine ? { ...fq, result: mine } : fq;
                    }),
                  },
            );
            return fresh.questions.find((x) => x.id === q.id);
          }}
        />
      </div>
    </>
  );
}
