import { useEffect, useRef, useState } from 'react';
import { api, type Game, type MeDaily } from '../../pilot/api';

/** The answer with this round's part, 'loading' on its way, or null: not asked, failed, unknown. */
export type RoundGainState = MeDaily | 'loading' | null;

/**
 * `GET /me/daily?session=<id>`, once per game, as soon as the server holds every answer. That is
 * often before the summary opens (last feedback, retry phase), so the block then has its real
 * height from the start. Kept out of the `useMe` cache: Home and Progress read plain `/me/daily`.
 */
export function useRoundGain(game: Game, student: boolean): RoundGainState {
  const [state, setState] = useState<{ id: string; data: MeDaily | null } | null>(null);
  const asked = useRef<string | null>(null);
  const saved =
    game.questions.length > 0 && game.questions.every((q) => q.result && !q.result.provisional);
  const id = student && saved ? game.id : null;
  useEffect(() => {
    if (id === null || asked.current === id) return;
    asked.current = id;
    api<MeDaily>(`/me/daily?session=${id}`)
      .then((data) => setState({ id, data: data.round ? data : null }))
      .catch(() => setState({ id, data: null }));
  }, [id]);
  if (id === null) return null;
  return state?.id === id ? state.data : 'loading';
}
