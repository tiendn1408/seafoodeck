import { useEffect, useRef, useState } from 'react';
import { Pause, Timer, TimerOff } from 'lucide-react';
import { api, type Game } from '../../../pilot/api';
import { stopAudio } from '../../../pilot/Media';
import { useRoundGain } from '../../daily/useRoundGain';
import { FloatRope, type RopeFloat } from '../../FloatRope';
import { installSoundUnlock } from '../../sound/sfx';
import { SoundControl } from '../../sound/SoundControl';
import { sessionCombo } from '../combo';
import { ComboChip } from '../ComboChip';
import { Summary } from '../HaulSummary';
import { coverName } from '../QuestionView';
import { adoptServerTime, RESYNC_FLOOR_MS } from '../serverClock';
import { findSpecies, useSpeciesIndex } from '../species';
import type { StudyProps } from '../Study';
import { withResult } from '../submitQueues';
import { progressOf } from '../summary';
import { TimerBar } from '../TimerBar';
import { setTimerOn, useTimerOn } from '../timerSetting';
import { usePrefetch } from '../usePrefetch';
import { useSessionSummary } from '../useSessionSummary';
import { QuickQuestion } from './QuickQuestion';
import { QuickReview } from './QuickReview';
import {
  advanceDelay,
  mergeFresh,
  missedQuestions,
  nextOpen,
  replaySetup,
  totalPoints,
} from './quickRound';
import { RetryPhase } from './RetryPhase';
import { useAutoAdvance } from './useAutoAdvance';
import { questionClockKey, useQuestionClock } from './useQuestionClock';
import '../study.css';
import './quick.css';

/** Rounds that say their name. */
const TITLES: Record<string, string> = { quiz: 'Đố nhanh', hsform: 'Đoán mã HS' };
/** Combo lengths that get the burst. */
const MILESTONES = [3, 5];

/**
 * A quick round (Đố nhanh, Đoán hình, Dễ nhầm, Nghe, Đoán mã HS): one tap answers, the result
 * slides up, and the next question follows by itself unless the answer was wrong. Each question
 * has its own server clock. Đoán mã HS is never timed, and waits after a right answer too.
 */
export function QuickStudy({
  game,
  userKind,
  userId,
  onChange,
  onRetry,
  onReplay,
  pending,
  replayed = false,
}: StudyProps) {
  const { questions } = game;
  // `fresh`: this question was reached by moving on here, not by opening or reloading the screen.
  // `retry`: the questions the retry phase asks again before the summary.
  const [step, setStep] = useState(() => ({
    at: nextOpen(questions, -1),
    fresh: false,
    retry: [] as string[],
  }));
  const { at, fresh, retry } = step;
  const retrying = retry.length > 0;
  const q = questions[at];
  const [readyFor, setReadyFor] = useState<string | null>(null);
  // A name needs no loading: it is on screen with its question.
  const ready = !!q && (q.type === 'name' || readyFor === q.id);
  const clock = useQuestionClock(game.id, q, ready);
  const timerOn = useTimerOn();
  const { index: speciesIndex } = useSpeciesIndex(game.releaseId);
  usePrefetch(questions[nextOpen(questions, at)]);
  useEffect(() => installSoundUnlock(), []);

  function advance() {
    stopAudio();
    const next = nextOpen(questions, at);
    // Only finishing the last question here opens the retry phase; a reload goes to the summary.
    const retry = questions[next] ? [] : missedQuestions(questions).map((x) => x.id);
    setStep({ at: next, fresh: true, retry });
  }
  const delay = advanceDelay(questions, at);
  useAutoAdvance(delay, advance);

  // A new question (or the summary) starts at the top, with the focus on it.
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!fresh) return;
    window.scrollTo(0, 0);
    stage.current
      ?.querySelector<HTMLElement>('[data-focus-target]')
      ?.focus({ preventScroll: true });
  }, [at, fresh, retrying]);
  // After "Chơi lại" the button is gone. Not `fresh`: the first voice still waits for a tap.
  useEffect(() => {
    if (replayed)
      stage.current
        ?.querySelector<HTMLElement>('[data-focus-target]')
        ?.focus({ preventScroll: true });
  }, [replayed]);

  // Results restored after a reload carry no review rows: a student's summary asks for the days.
  const restored = questions.some((x) => x.result && !x.result.progress?.length);
  const server = useSessionSummary(game.id, userKind === 'student' && restored && !q && !retrying);
  const gain = useRoundGain(game, userKind === 'student', userId);

  async function refresh(id: string) {
    const view = await api<Game>('/learning/sessions/' + game.id);
    onChange((g) => mergeFresh(g, view));
    return view.questions.find((x) => x.id === id);
  }

  if (retrying)
    return (
      <RetryPhase
        game={game}
        first={retry}
        onRefresh={refresh}
        onDone={() => {
          stopAudio();
          setStep((s) => ({ ...s, retry: [] }));
        }}
      />
    );

  const lookup = (vi: string | undefined) => findSpecies(speciesIndex, game.releaseId, vi);
  const combo = sessionCombo(questions);
  const floats: RopeFloat[] = questions.flatMap((x, i) =>
    x.result
      ? [{ index: i, group: lookup(coverName(x))?.group ?? 'none', correct: x.result.correct }]
      : [],
  );
  const rope = (
    <FloatRope total={questions.length} done={floats} current={at} className="study-rope" />
  );
  if (!q)
    return (
      <div ref={stage}>
        <Summary
          game={game}
          userKind={userKind}
          progress={progressOf(game)}
          server={server}
          saving={false}
          saveError={null}
          rope={rope}
          lookup={lookup}
          onRetry={onRetry}
          pending={pending}
          bestCombo={combo.best}
          gain={gain}
          round={{
            points: totalPoints(questions),
            onReplay: () => onReplay(replaySetup(game)),
            review: <QuickReview questions={questions} />,
          }}
        />
      </div>
    );

  const limitMs = q.quick?.limitMs ?? null;
  return (
    <div className="quick" ref={stage}>
      <div className="quick-head">
        <div className="study-bar">
          <p className="study-mode">
            {TITLES[game.mode] && <span className="quick-title">{TITLES[game.mode]}</span>}
            <span className="study-count">
              Câu {at + 1} / {questions.length}
            </span>
            <span className="quick-points">{totalPoints(questions)} điểm</span>
          </p>
          <div className="study-tools">
            <SoundControl />
            {game.mode !== 'hsform' && (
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
        <div className="quick-clock">
          {limitMs !== null && clock.remainingMs !== null && (
            <TimerBar remainingMs={clock.remainingMs} totalMs={limitMs} perQuestion />
          )}
          <ComboChip
            current={combo.current}
            burst={!!q.result?.correct && MILESTONES.includes(combo.current)}
          />
        </div>
        {limitMs !== null && !timerOn && (
          <p className="study-timer-note">Lượt này vẫn tính giờ; lượt sau sẽ không tính giờ.</p>
        )}
      </div>
      <QuickQuestion
        key={q.id}
        game={game}
        q={q}
        label={`Câu ${at + 1} / ${questions.length}`}
        fresh={fresh}
        expired={clock.expired}
        onReady={() => setReadyFor(q.id)}
        onSending={() => clock.hold(true)}
        onResync={(remainingMs) => {
          clock.hold(false);
          // At least a second, whatever the server says, so a refusal cannot loop.
          adoptServerTime(questionClockKey(game.id, q.id), Math.max(RESYNC_FLOOR_MS, remainingMs));
        }}
        onScore={(s) => onChange((g) => withResult(g, game.id, q.id, s))}
        onRefresh={() => refresh(q.id)}
        onNext={q.result && delay === null ? advance : undefined}
      />
    </div>
  );
}
