import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Pause } from 'lucide-react';
import { useRoundGain } from '../../daily/useRoundGain';
import { setFeedbackContext } from '../../feedbackContext';
import { FloatRope } from '../../FloatRope';
import { installSoundUnlock } from '../../sound/sfx';
import { SoundControl } from '../../sound/SoundControl';
import { ComboChip } from '../ComboChip';
import { Summary } from '../HaulSummary';
import { CORRECT_MS, nextOpen, replaySetup } from '../quick/quickRound';
import { useAutoAdvance } from '../quick/useAutoAdvance';
import { findSpecies, useSpeciesIndex } from '../species';
import type { StudyProps } from '../Study';
import { withResult } from '../submitQueues';
import { progressOf } from '../summary';
import { useSessionSummary } from '../useSessionSummary';
import { boardCombo, boardPoints, KINDS, roundPicks } from './board';
import { LegEnd } from './LegEnd';
import { MatchBoard } from './MatchBoard';
import '../study.css';
import '../quick/quick.css';
import './board.css';

/** Combo lengths that get the burst; the run goes on through all three legs. */
const MILESTONES = [3, 5, 10, 15];

/**
 * A name-matching round: the same species over three legs, one language each, so the names build
 * up under each species. A leg without a miss moves on by itself; one with misses waits.
 */
export function MatchRound({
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
  // `fresh`: this leg was reached by moving on here, not by opening or reloading the screen.
  const [{ at, fresh }, setStep] = useState(() => ({ at: nextOpen(questions, -1), fresh: false }));
  const q = questions[at];
  const result = q?.result;
  const { index: speciesIndex } = useSpeciesIndex(game.releaseId);
  useEffect(() => installSoundUnlock(), []);

  const advance = () => setStep({ at: nextOpen(questions, at), fresh: true });
  const waits = !!result && !result.correct;
  useAutoAdvance(result?.correct ? CORRECT_MS : null, advance);

  // A new leg (or the summary) starts at the top, with the focus on it.
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!fresh) return;
    window.scrollTo(0, 0);
    stage.current
      ?.querySelector<HTMLElement>('[data-focus-target]')
      ?.focus({ preventScroll: true });
  }, [at, fresh]);
  // After "Chơi lại" the button is gone.
  useEffect(() => {
    if (replayed)
      stage.current
        ?.querySelector<HTMLElement>('[data-focus-target]')
        ?.focus({ preventScroll: true });
  }, [replayed]);

  // "Góp ý" attaches the leg on screen: ids and the prompt only.
  const questionId = q?.id;
  const targetLabel = q?.prompt;
  useEffect(() => {
    if (questionId) setFeedbackContext({ sessionId: game.id, questionId, targetLabel });
    return () => setFeedbackContext(null);
  }, [game.id, questionId, targetLabel]);

  // The sheet covers the last rows: room below, so the whole board can be scrolled above it.
  const sheet = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const round = stage.current;
    if (!result || !round || !sheet.current) return;
    round.style.setProperty('--quick-sheet-h', `${sheet.current.offsetHeight}px`);
    return () => void round.style.removeProperty('--quick-sheet-h');
  }, [result]);

  // Results restored after a reload carry no review rows: a student's summary asks for the days.
  const restored = questions.some((x) => x.result && !x.result.progress?.length);
  const server = useSessionSummary(game.id, userKind === 'student' && restored && !q);
  const gain = useRoundGain(game, userKind === 'student', userId);
  const combo = boardCombo(roundPicks(game));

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
          rope={
            <FloatRope
              total={questions.length}
              done={questions.flatMap((x, index) =>
                x.result ? [{ index, group: 'none' as const, correct: x.result.correct }] : [],
              )}
              current={at}
              className="study-rope"
            />
          }
          lookup={(vi) => findSpecies(speciesIndex, game.releaseId, vi)}
          onRetry={onRetry}
          pending={pending}
          bestCombo={combo.best}
          gain={gain}
          round={{ points: boardPoints(game), onReplay: () => onReplay(replaySetup(game)) }}
        />
      </div>
    );

  const line = `Chặng ${at + 1}/${questions.length} · ${KINDS[q.board!.kind].name}`;
  return (
    <div className="board-round" ref={stage}>
      <div className="study-bar">
        <div className="board-status">
          <h1 className="board-leg">{line}</h1>
          <span className="quick-points board-points">{boardPoints(game)} điểm</span>
          <ComboChip current={combo.current} burst={MILESTONES.includes(combo.current)} silent />
        </div>
        <div className="study-tools">
          <SoundControl />
          <a className="study-pause" href="#home" title="Tạm dừng">
            <Pause size={18} aria-hidden="true" />
            <span className="study-pause-text">Tạm dừng</span>
          </a>
        </div>
      </div>
      <ol className="board-legs" aria-label="Các chặng">
        {questions.map((x, i) => (
          <li
            key={x.id}
            data-done={x.result ? '' : undefined}
            aria-current={i === at ? 'step' : undefined}
          >
            {x.result && <Check size={14} aria-hidden="true" />}
            {KINDS[x.board!.kind].short}
            {x.result && <span className="study-visually-hidden"> đã xong</span>}
          </li>
        ))}
      </ol>
      <section className="board-play" data-focus-target="" tabIndex={-1} aria-label={line}>
        <MatchBoard
          key={q.id}
          game={game}
          q={q}
          legs={questions}
          combo={combo.current}
          fresh={fresh}
          onGame={onChange}
          onScore={(s) => onChange((g) => withResult(g, game.id, q.id, s))}
        />
      </section>
      <LegEnd q={q} onNext={waits ? advance : undefined} ref={sheet} />
    </div>
  );
}
