import { useEffect, useState, type CSSProperties } from 'react';
import { ArrowRight, Library } from 'lucide-react';
import { api, type Game, type MeHome, type StartSession } from '../pilot/api';
import { ErrorNote } from './ErrorNote';
import { FloatRope, type RopeFloat } from './FloatRope';
import { GroupEntry } from './GroupEntry';
import { OldPractice } from './OldPractice';
import { dropMissingTarget } from './practiceChoice';
import { PracticeHead, PracticeTiles } from './PracticeTiles';
import { SpeciesCard } from './SpeciesCard';
import { Today } from './daily/Today';
import { groupTone, type GroupKey } from './groups';
import { SKILL_COUNT_NOTE } from './skillLabel';
import { useMe } from './meStore';
import { isMatchRound } from './study/board/board';
import { TrialNudge } from './TrialNudge';
import { useMedia } from './useMedia';
import { ignoreVersion, useOverview } from './useOverview';
import './home.css';

export type Taxon = Exclude<GroupKey, 'none'>;

const taxa: Taxon[] = ['fish', 'crustacean', 'mollusc', 'other'];
const skillColor: Record<string, string> = {
  en: 'var(--deep-accent)',
  ja: 'var(--group-crustacean)',
  scientific: 'var(--group-mollusc)',
  hs: 'var(--action)',
};

// Students get the release from /me/home; the catalogue overview only feeds the pickers here.
/** True while the tab is hidden, so ambient motion can stop. */
function usePageHidden() {
  const [hidden, setHidden] = useState(
    () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
  );
  useEffect(() => {
    const update = () => setHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return hidden;
}

export function Home({
  kind: learner,
  userId,
  pending,
  onStart,
  onResume,
  onSignIn,
  onOpenLibrary,
}: {
  kind: 'student' | 'trial';
  userId?: string;
  pending: boolean;
  onStart: StartSession;
  onResume?: (sessionId: string) => Promise<void>;
  onSignIn: () => void;
  onOpenLibrary: (taxon: Taxon | '') => void;
}) {
  const trial = learner !== 'student';
  // Only account students read /me/*: an undefined user id keeps the hook idle.
  const me = useMe<MeHome>('/me/home', trial ? undefined : userId);
  const home = trial ? null : me.data;
  const { overview, error: overviewError, retry: retryOverview } = useOverview(ignoreVersion);
  useEffect(() => {
    if (overview) dropMissingTarget(overview);
  }, [overview]);
  const [game, setGame] = useState<Game | null>(null);
  const hidden = usePageHidden();
  const wide = useMedia('(min-width: 900px)');
  const roomy = useMedia('(min-width: 600px)');

  // Draw the rope from the server's unfinished session, fetched once per session id.
  const sessionId = home?.activeSessionId ?? null;
  useEffect(() => {
    if (!sessionId) return;
    let alive = true;
    api<Game>(`/learning/sessions/${sessionId}`)
      .then((g) => {
        if (alive) setGame(g);
      })
      .catch(() => {
        if (alive) setGame(null);
      });
    return () => {
      alive = false;
    };
  }, [sessionId]);

  const loading = !trial && !home && !me.error;
  const haul = home?.haul ?? [];
  const plan = home?.cast ?? null;
  const shown = wide ? 5 : roomy ? 3 : 2;
  const groupOf = new Map<string, GroupKey>(
    [...(overview?.items ?? []), ...haul].map((i) => [i.itemId, groupTone(i.taxonomicGroup).key]),
  );
  const session = sessionId && game?.id === sessionId ? game : null;
  const rope: { total: number; done: RopeFloat[] } = session
    ? {
        total: session.questions.length,
        done: session.questions.flatMap((q, index) =>
          q.result
            ? [
                {
                  index,
                  // A code target is `<itemId>/hs/<code>`.
                  group: groupOf.get(q.result.targetId.split('/hs/')[0]) ?? 'none',
                  correct: q.result.correct && !q.result.skipped,
                },
              ]
            : [],
        ),
      }
    : { total: 5, done: [] };
  const answered = rope.done.length;
  const unit = session && isMatchRound(session) ? 'chặng' : 'câu';
  const ropeCaption = !session
    ? 'Mẻ chờ thả · Thả lưới để bắt đầu'
    : answered < rope.total
      ? `Mẻ đang kéo · đã làm ${answered} / ${rope.total} ${unit}`
      : `Mẻ vừa kéo · đúng ${rope.done.filter((d) => d.correct).length} / ${rope.total} ${unit}`;

  /** Every start of this page: a refusal means the content changed since it was read. */
  const begin: StartSession = async (...args) => {
    const outcome = await onStart(...args);
    if (outcome === 'refused') retryOverview();
    return outcome;
  };
  function cast() {
    // The server picks the due targets itself; the client never sends reviewTargets.
    if (plan?.kind === 'review') void begin('review');
    else if (plan?.kind === 'flashcard')
      void begin('flashcard', { revisionId: plan.revisionId, speciesCount: 3 });
  }
  const nextName =
    plan?.kind === 'flashcard'
      ? (haul.find((i) => i.revisionId === plan.revisionId)?.vi ??
        overview?.items.find((i) => i.revisionId === plan.revisionId)?.vi)
      : undefined;
  const minutes = plan?.kind === 'review' ? Math.max(2, Math.ceil(plan.targets.length / 2)) : 2;

  const deck = overview?.practice?.find((s) => s.group === null);
  // The tiles on screen could not be read again.
  const stale = overviewError && <ErrorNote message={overviewError} retry={retryOverview} />;
  const grouped = !!overview && taxa.some((t) => overview.groups[t] > 0);
  return (
    <div className={`home${hidden ? ' paused' : ''}`}>
      <div className="home-rays" aria-hidden="true">
        <div />
      </div>

      {/* Trial renders only the title (and nudge): a single-row hero without the
          student's empty catch, rope and action rows. */}
      <section
        className={trial ? 'home-hero home-hero--plain' : 'home-hero'}
        aria-labelledby="home-title"
      >
        {trial ? (
          <div className="home-title">
            <h1 id="home-title">Học thử: chọn loài và chế độ luyện</h1>
            <p className="home-sub">Mỗi lượt khoảng 2 phút.</p>
            <TrialNudge onSignIn={onSignIn} />
          </div>
        ) : loading ? (
          <>
            <div className="home-title">
              <h1 id="home-title" className="home-sr">
                Mẻ lưới hôm nay
              </h1>
              <p role="status" className="home-sr">
                Đang tải mẻ lưới hôm nay…
              </p>
              <div className="home-ghost home-ghost-title" aria-hidden="true" />
              <div className="home-ghost home-ghost-line" aria-hidden="true" />
            </div>
            <div className="home-action" aria-hidden="true">
              <div className="home-ghost home-ghost-button" />
            </div>
            <div className="home-catch" data-count={shown} aria-hidden="true">
              {Array.from({ length: shown }, (_, i) => (
                <div
                  key={i}
                  className="home-catch-slot home-ghost home-ghost-card"
                  style={{ '--i': i } as CSSProperties}
                />
              ))}
            </div>
          </>
        ) : !home ? (
          <div className="home-title">
            <h1 id="home-title">Chưa kéo được mẻ lưới hôm nay.</h1>
            <ErrorNote message={me.error} retry={me.refresh} />
          </div>
        ) : !home.learnable ? (
          <div className="home-title home-empty">
            <h1 id="home-title">Bộ nội dung này chưa có loài để học.</h1>
            <p className="home-sub">
              Khi loài đủ bốn tên gọi được xuất bản, mẻ lưới hôm nay sẽ hiện ở đây.
            </p>
          </div>
        ) : plan?.kind === 'done' ? (
          <>
            <div className="home-title">
              <h1 id="home-title">Mẻ hôm nay đã xong.</h1>
              <p className="home-sub">
                Mọi loài đã vào lịch ôn. Quay lại khi có mục đến hạn, hoặc luyện thêm ngay.
              </p>
            </div>
            <div className="home-action home-done">
              <button
                type="button"
                className="home-cast"
                disabled={pending}
                onClick={() => void begin('match')}
              >
                Luyện ghép tên
                <ArrowRight size={20} aria-hidden="true" />
              </button>
              <a className="home-secondary" href="#library">
                <Library size={18} aria-hidden="true" />
                Mở thư viện
              </a>
            </div>
          </>
        ) : (
          <>
            <div className="home-title">
              <h1 id="home-title">
                Mẻ lưới hôm nay:{' '}
                <span className="home-count">
                  {haul.length || (plan?.kind === 'review' ? plan.targets.length : 0)}{' '}
                  {haul.length ? 'loài' : 'mục'}
                </span>{' '}
                đang chờ
              </h1>
              <p className="home-sub">Tên Việt · Anh · Nhật · khoa học, khoảng {minutes} phút.</p>
            </div>
            <div className="home-action">
              <button type="button" className="home-cast" disabled={pending} onClick={cast}>
                Thả lưới
                <ArrowRight size={22} aria-hidden="true" />
              </button>
              <p className="home-hint">
                {plan?.kind === 'review'
                  ? `Ôn ${plan.targets.length} mục đến hạn trước`
                  : nextName
                    ? `Bắt đầu với ${nextName}`
                    : null}
              </p>
            </div>
          </>
        )}
        {home && me.error && (
          <div className="home-resume">
            <ErrorNote message={me.error} retry={me.refresh} />
          </div>
        )}
        {onResume && sessionId && (
          <div className="home-resume">
            <button
              type="button"
              className="home-secondary"
              disabled={pending}
              onClick={() => void onResume(sessionId)}
            >
              Tiếp tục phiên học
            </button>
          </div>
        )}
        {!loading && haul.length > 0 && (
          <div className="home-catch" data-count={Math.min(shown, haul.length)}>
            {haul.slice(0, shown).map((item, i) => (
              <SpeciesCard
                key={item.revisionId}
                item={item}
                variant="float"
                style={{ '--i': i } as CSSProperties}
              />
            ))}
          </div>
        )}
        {!trial && (!home || home.learnable > 0) && (
          <div className="home-rope">
            <p className="home-rope-caption">{ropeCaption}</p>
            <FloatRope
              total={rope.total}
              done={rope.done}
              current={session ? session.questions.findIndex((q) => !q.result) : undefined}
            />
          </div>
        )}
      </section>

      {!trial && <Today userId={userId} />}

      <div className="home-split">
        {home && home.learnable > 0 && (
          <section className="home-band home-skills" aria-labelledby="skills-title">
            <h2 id="skills-title">Bốn kỹ năng của bạn</h2>
            <p className="home-muted home-skills-note">{SKILL_COUNT_NOTE}</p>
            <ul>
              {home.skills.map((s) => (
                <li
                  key={s.key}
                  style={
                    {
                      '--fill': s.total ? s.done / s.total : 0,
                      '--bar': skillColor[s.key],
                    } as CSSProperties
                  }
                >
                  <span className="home-skill-name">{s.label}</span>
                  <span className="home-skill-count">
                    {s.done} / {s.total} {s.key === 'hs' ? 'mục' : 'loài'}
                  </span>
                  {/* A short rope: the hauled-in part is coloured, the buoy marks how far. */}
                  <span className="home-gauge" aria-hidden="true">
                    <i />
                    <b />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="home-band home-practice" aria-labelledby="practice-title">
          {overview && overview.items.length > 0 ? (
            deck ? (
              <PracticeTiles
                overview={overview}
                deck={deck}
                pending={pending}
                notice={stale}
                onStart={begin}
              />
            ) : (
              <OldPractice overview={overview} pending={pending} notice={stale} onStart={begin} />
            )
          ) : (
            <>
              <PracticeHead />
              {overview ? (
                <p className="home-muted">Chưa có mục học trong bộ đã xuất bản.</p>
              ) : overviewError ? (
                <ErrorNote message={overviewError} retry={retryOverview} />
              ) : (
                <p role="status" className="home-muted">
                  Đang tải danh mục từ máy chủ…
                </p>
              )}
            </>
          )}
        </section>
      </div>

      {overview && overview.items.length > 0 && (
        <section className="home-band home-groups" aria-labelledby="groups-title">
          <h2 id="groups-title">Thư viện theo nhóm</h2>
          {grouped && (
            <div className="home-group-chips">
              {taxa.map((t) => (
                <GroupEntry key={t} group={t} count={overview.groups[t]} onOpen={onOpenLibrary} />
              ))}
            </div>
          )}
          <p className="home-muted">
            {overview.groups.none > 0 &&
              (grouped
                ? `${overview.groups.none} loài học được chưa gắn nhóm. `
                : `Loài chưa gắn nhóm: ${overview.groups.none}. `)}
            <a href="#library" onClick={() => onOpenLibrary('')}>
              Xem cả thư viện
            </a>
          </p>
        </section>
      )}
      <div className="home-floor" aria-hidden="true" />
    </div>
  );
}
