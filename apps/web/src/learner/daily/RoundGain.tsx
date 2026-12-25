import { useEffect, useState } from 'react';
import { Check, ChevronsUp, Flag } from 'lucide-react';
import type { MeDaily } from '../../pilot/api';
import { dayMonth } from './day';
import { GoalBar } from './GoalBar';
import type { RoundGainState } from './useRoundGain';
import './daily.css';

const vn = (n: number) => n.toLocaleString('vi-VN');

function Gain({ total, round }: { total: number; round: NonNullable<MeDaily['round']> }) {
  const date = dayMonth(round.day);
  return (
    <>
      <p className="round-gain-points">
        {round.points > 0 ? (
          <>
            <strong>+{vn(round.points)} điểm</strong> · tổng {vn(total)}
          </>
        ) : (
          `Tổng ${vn(total)} điểm`
        )}
      </p>
      <GoalBar
        answered={round.answered}
        goal={round.goal}
        label={round.isToday ? 'Hôm nay' : `Ngày ${date}`}
      />
      {(round.goalReached || round.quests.length > 0 || round.levelUp) && (
        <ul>
          {round.goalReached && (
            <li>
              <Flag size={22} aria-hidden="true" />
              <span>Đạt mục tiêu {round.isToday ? 'hôm nay' : `ngày ${date}`}</span>
            </li>
          )}
          {round.quests.map((q) => (
            <li key={q.code}>
              <Check size={22} aria-hidden="true" />
              <span>{q.label}</span> <strong>+{q.points}</strong>
            </li>
          ))}
          {round.levelUp && (
            <li data-level="">
              <ChevronsUp size={22} aria-hidden="true" />
              <span>Lên cấp {round.levelUp}</span>
            </li>
          )}
        </ul>
      )}
    </>
  );
}

/**
 * What the round earned, under the session figures. The actions below must not move under the
 * learner's finger: when the answer is already here the block opens at its real height; when it
 * is still on its way, room for every possible line is held and stays held. Only a failure
 * closes it.
 */
export function RoundGain({ gain }: { gain: RoundGainState }) {
  const loading = gain === 'loading';
  const [reserved, setReserved] = useState(loading);
  if (loading && !reserved) setReserved(true);
  // A live region announces only what changes after it exists: the content stays hidden (at full
  // height) for a moment, so an answer that came before the summary is announced too, once.
  const [live, setLive] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLive(true), 100);
    return () => clearTimeout(t);
  }, []);
  if (gain === null) return null;
  return (
    <div className="round-gain" role="status" data-reserved={reserved ? '' : undefined}>
      {gain === 'loading' ? (
        <span className="round-gain-wait" aria-hidden="true" />
      ) : (
        <div className="round-gain-body" data-live={live ? '' : undefined}>
          {gain.round && <Gain total={gain.points} round={gain.round} />}
        </div>
      )}
    </div>
  );
}
