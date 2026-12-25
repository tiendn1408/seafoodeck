import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { Check, Hand, LockKeyhole } from 'lucide-react';
import type { ApiQuestion, Game } from '../../../pilot/api';
import { MachineVoice } from '../../../pilot/MachineVoice';
import { Pronunciation } from '../../../pilot/Media';
import { ErrorNote } from '../../ErrorNote';
import type { GroupKey } from '../../groups';
import { coverPhoto, SpeciesCover } from '../../SpeciesCover';
import { TAP_GUARD_MS } from '../quick/quickRound';
import { lightItem, type ItemState } from '../species';
import { FrontPicker } from './FrontPicker';
import { useFront } from './frontSetting';
import { answerLanguage } from './languages';
import { loadReveal, useReveal } from './useReveal';
import './flash.css';

/** These answer a click themselves; one anywhere else on the card flips it. */
const CONTROLS = 'a, button, input, select, label, summary, audio, video';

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

/** The learner just dragged over text of the card: that click is no tap. */
function selectedIn(card: Node): boolean {
  const s = getSelection();
  return !!s && !s.isCollapsed && !!s.anchorNode && card.contains(s.anchorNode);
}

/**
 * One self-rated card. The front is the learner's choice; the back is always the same: both
 * names, the photo, how to read the asked name and its sound. Until the card is flipped, what
 * the front leaves out is nowhere in the page. Must be keyed per question.
 */
export function Flashcard({
  game,
  q,
  index,
  group,
  catalog,
  turned,
  onTurned,
  busy,
  onRate,
  outcome,
}: {
  game: Game;
  q: ApiQuestion;
  index: number;
  group?: GroupKey;
  catalog: ItemState;
  /** Flipped, now or before a reload; the back still has to load after a reload. */
  turned: boolean;
  onTurned: () => void;
  busy: boolean;
  onRate: (rating: 'known' | 'again') => void;
  /** Shown instead of the rating buttons once the card has its result. */
  outcome: ReactNode;
}) {
  const chosen = useFront();
  const { reveal, error, load, drop } = useReveal(game.id, q.id, turned || chosen === 'foreign');
  const flipped = turned && !!reveal;
  const looking = catalog.status === 'loading';
  // Without a photo there is nothing to ask about: such a card shows its name.
  const front =
    chosen === 'photo' && !looking && !(catalog.item && coverPhoto(catalog.item)) ? 'vi' : chosen;
  const language = answerLanguage[q.prompt];
  const vi = q.front ?? '';
  const named = flipped || (front === 'foreign' && !!reveal);

  // A side that just came up ignores the first taps: they were meant for what was there before.
  const guarded = useRef(true);
  const side = flipped ? 'back' : front === 'foreign' && !reveal ? 'loading' : 'front';
  useLayoutEffect(() => {
    guarded.current = true;
    const timer = setTimeout(() => (guarded.current = false), TAP_GUARD_MS);
    return () => clearTimeout(timer);
  }, [side]);

  // The flip button is gone after a flip: the back takes the focus, and is read out, once. Not
  // when the learner is somewhere else by then ("Góp ý").
  const root = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const [flips, setFlips] = useState(0);
  useEffect(() => {
    if (!flips) return;
    const at = document.activeElement;
    if (
      !at ||
      at === document.body ||
      root.current?.parentElement?.closest('section')?.contains(at)
    )
      back.current?.focus({ preventScroll: true });
  }, [flips]);

  // Another front, or leaving the screen, gives up on a flip that is still loading.
  const [flipping, setFlipping] = useState(false);
  useEffect(
    () => () => {
      setFlipping(false);
      drop();
    },
    [chosen, drop],
  );
  async function flip() {
    if (flipped || flipping || guarded.current || side === 'loading') return;
    setFlipping(true);
    const ready = await load();
    setFlipping(false);
    if (!ready) return;
    onTurned();
    setFlips((n) => n + 1);
  }
  function onCardClick(e: MouseEvent<HTMLDivElement>) {
    if ((e.target as Element).closest(CONTROLS) || selectedIn(e.currentTarget)) return;
    void flip();
  }
  function rate(rating: 'known' | 'again') {
    if (!guarded.current) onRate(rating);
  }

  const code = language && (
    <span className="cover-code" aria-hidden="true">
      {language.code}
    </span>
  );
  return (
    <div className="flash" data-side={side} data-front={front} ref={root}>
      <FrontPicker />
      {error && (
        <ErrorNote
          message={error}
          retry={() => void (front === 'foreign' || turned ? load() : flip())}
        />
      )}
      <div className="flash-card" aria-busy={flipping || undefined} onClick={onCardClick}>
        <SpeciesCover
          item={catalog.item ?? lightItem(vi, group)}
          reveal={{ names: false, vi: flipped || front === 'vi' }}
          mode="flashcard"
          photo={
            !flipped && front === 'foreign' ? null : looking ? (
              <div className="pilot-media-placeholder">Đang tải ảnh…</div>
            ) : undefined
          }
        >
          <div className="study-answer" data-flipped={flipped ? '' : undefined}>
            {!flipped && front === 'photo' ? (
              <div className="flash-question">
                {code}
                <h1 className="study-prompt">{`${q.prompt}?`}</h1>
              </div>
            ) : (
              <p className="study-answer-label">
                {code}
                {q.prompt}
              </p>
            )}
            {named && reveal && (
              <div
                className="study-answer-face"
                ref={back}
                role={flipped ? 'group' : undefined}
                tabIndex={flipped ? -1 : undefined}
                aria-label={
                  flipped
                    ? [vi, `${q.prompt}: ${reveal.label}`, reveal.pronunciation]
                        .filter(Boolean)
                        .join('. ')
                    : undefined
                }
              >
                {flipped ? (
                  <p className="study-answer-name" lang={language?.lang}>
                    {reveal.label}
                  </p>
                ) : (
                  <h1 className="study-answer-name" lang={language?.lang}>
                    {reveal.label}
                  </h1>
                )}
                <div className="study-answer-meta">
                  {flipped && (
                    <p className="study-answer-reading">
                      {reveal.pronunciation || 'Hướng dẫn đọc đang bổ sung.'}
                    </p>
                  )}
                  {reveal.audio?.url ? (
                    <Pronunciation
                      initialUrl={reveal.audio.url}
                      onRefresh={async () => (await loadReveal(game.id, q.id)).audio?.url}
                    />
                  ) : (
                    <>
                      <span className="study-chip">Chưa có bản thu</span>
                      {language && <MachineVoice kind={language.voice} label={reveal.label} />}
                    </>
                  )}
                </div>
              </div>
            )}
            {side === 'loading' && !error && (
              <p className="flash-loading" role="status">
                Đang tải tên…
              </p>
            )}
            {side === 'front' && (
              <>
                {front === 'foreign' && <p className="flash-ask">Tên tiếng Việt?</p>}
                <button type="button" className="pilot-flip study-flip" onClick={() => void flip()}>
                  <Hand size={20} aria-hidden="true" />
                  {flipping ? 'Đang tải tên…' : 'Chạm để lật thẻ'}
                </button>
                <span className="study-visually-hidden" role="status">
                  {flipping && 'Đang tải tên…'}
                </span>
              </>
            )}
          </div>
          {/* Not beside a foreign name: which cards share its species would give it away. */}
          {side === 'front' && front !== 'foreign' && (
            <LockedCards game={game} q={q} index={index} />
          )}
          {flipped && !outcome && (
            <div className="pilot-actions study-actions study-rate">
              <button className="btn secondary" disabled={busy} onClick={() => rate('again')}>
                Chưa nhớ
              </button>
              <button className="btn primary" disabled={busy} onClick={() => rate('known')}>
                Đã nhớ
              </button>
            </div>
          )}
          {outcome && <div className="study-done">{outcome}</div>}
        </SpeciesCover>
      </div>
    </div>
  );
}
