import { Check, ChevronRight } from 'lucide-react';
import type { MeDaily } from '../../pilot/api';

/** The optional bonus quests, folded away under the goal. The browser alone keeps it open or closed. */
export function QuestList({ quests }: { quests: MeDaily['quests'] }) {
  if (!quests.length) return null;
  return (
    <details className="quests">
      <summary>
        <ChevronRight className="quests-mark" size={18} aria-hidden="true" />
        <span>Thưởng thêm hôm nay</span>{' '}
        <span className="quests-count">
          {quests.filter((q) => q.completed).length}/{quests.length}
        </span>
      </summary>
      <ul>
        {quests.map((q) => (
          <li key={q.code}>
            <span className="quests-label">{q.label}</span>{' '}
            <span className="quests-state">
              {q.completed ? (
                <>
                  <Check size={16} aria-hidden="true" /> Xong
                </>
              ) : (
                `${q.done}/${q.target}`
              )}
            </span>{' '}
            <span className="quests-points">+{q.points}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
