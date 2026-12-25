import { useEffect } from 'react';
import { CircleCheck, Flame } from 'lucide-react';
import type { MeDaily, MeProgress } from '../../pilot/api';
import { refreshMe, useMe } from '../meStore';
import { vnToday } from './day';
import { GoalBar } from './GoalBar';
import { QuestList } from './QuestList';
import './daily.css';

/**
 * Home's "Hôm nay" block for account students: streak, level, daily goal and bonus quests. The
 * streak and the daily figures load on their own; a slow or failed load leaves out only its part.
 */
export function Today({ userId }: { userId: string | undefined }) {
  const streak = useMe<MeProgress>('/me/progress', userId).data?.achievements.streak;
  const daily = useMe<MeDaily>('/me/daily', userId).data;
  // Left open overnight: when seen again on another Vietnam day, "Hôm nay" is read anew.
  const shownDay = daily?.days.at(-1)?.day;
  useEffect(() => {
    if (!shownDay) return;
    const seen = () => {
      if (document.visibilityState !== 'visible' || vnToday() === shownDay) return;
      refreshMe('/me/daily');
      refreshMe('/me/progress');
    };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [shownDay]);
  if (!streak && !daily) return null;
  const left = daily ? daily.goal - daily.answeredToday : 0;
  return (
    <div className="today">
      <div className="today-line">
        {streak && (
          <p className="today-streak">
            <Flame size={17} aria-hidden="true" />
            {streak.current > 0 ? (
              <>
                <strong>Chuỗi {streak.current} ngày</strong>
                <span>{streak.studiedToday ? 'Hôm nay đã học' : 'Hôm nay chưa học'}</span>
              </>
            ) : (
              <span>Học hôm nay để bắt đầu chuỗi ngày</span>
            )}
          </p>
        )}
        {daily && (
          <p className="today-level">
            <strong>{daily.level.name}</strong> ·{' '}
            <span>{daily.points.toLocaleString('vi-VN')} điểm</span>
          </p>
        )}
      </div>
      {daily && (
        <>
          <GoalBar answered={daily.answeredToday} goal={daily.goal} label="Hôm nay" />
          <p className="today-note">
            {left <= 0 ? (
              <>
                <CircleCheck size={17} aria-hidden="true" />
                Đã đạt mục tiêu hôm nay
              </>
            ) : daily.answeredToday > 0 ? (
              `Còn ${left} câu là đạt mục tiêu`
            ) : (
              `Học ${daily.goal} câu hôm nay`
            )}
          </p>
          <QuestList quests={daily.quests} />
        </>
      )}
    </div>
  );
}
