import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Game, ProgressEntry, SessionSummaryResponse } from '../../pilot/api';
import { SignedImage } from '../../pilot/Media';
import { RoundGain } from '../daily/RoundGain';
import type { RoundGainState } from '../daily/useRoundGain';
import { playSfx } from '../sound/sfx';
import { MissingPhoto } from '../MissingPhoto';
import { coverPhoto } from '../SpeciesCover';
import { groupTone } from '../groups';
import { summarizeHaul, withServerDays, type HaulEntry } from './summary';
import { useCatalogItem, type SpeciesRef } from './species';
import type { UserKind } from './Study';
import { isMatchRound } from './board/board';
import { BoardTable } from './board/BoardTable';
import { DRAFT_NOTE } from './quick/AskedGoods';

/** A skipped matching question: one neutral line, linked to no species. */
function SkippedMatchRow({ entry }: { entry: HaulEntry }) {
  return (
    <li className="haul-row haul-row-plain" data-state="skipped">
      <span className="haul-names">
        <strong>{entry.label}</strong>
      </span>
    </li>
  );
}

function CatchRow({ entry, species }: { entry: HaulEntry; species: SpeciesRef | null }) {
  const { item } = useCatalogItem(species, true);
  const tone = groupTone(species?.group);
  const name = (kind: string) => item?.names.find((n) => n.kind === kind)?.label;
  const en = name('en'),
    ja = name('ja');
  return (
    <li
      className="haul-row"
      data-state={entry.caught ? 'caught' : 'missed'}
      style={{ '--tone': tone.css } as CSSProperties}
    >
      <span className="haul-port" aria-hidden="true">
        {item && coverPhoto(item) ? (
          <SignedImage id={coverPhoto(item)!.id} thumbnail />
        ) : (
          <MissingPhoto />
        )}
      </span>
      <div className="haul-names">
        <strong>{entry.label}</strong>
        {entry.kind === 'hs' ? (
          <span className="haul-sub">
            HS theo dạng hàng
            {entry.goods && !entry.goods.reviewed && ` · ${DRAFT_NOTE}`}
          </span>
        ) : (
          (en || ja) && (
            <span className="haul-sub">
              {en && <span lang="en">{en}</span>}
              {en && ja && ' · '}
              {ja && <span lang="ja">{ja}</span>}
            </span>
          )
        )}
      </div>
      <span className="haul-note">
        <span className="cover-sr">{entry.caught ? 'Vào lưới. ' : ''}</span>
        {entry.note}
      </span>
    </li>
  );
}

/**
 * End of the haul. The deep frame keeps the float rope and the "N / M loài vào lưới" title;
 * a cold ice sheet below lists what was caught (group colour, names, next review) and what
 * slipped the net, with the session figures and the retry action. A match round lists its species
 * in the four-name table instead.
 */
export function Summary({
  game,
  userKind,
  progress,
  server,
  saving,
  saveError,
  rope,
  lookup,
  onRetry,
  pending,
  bestCombo = 0,
  timedOut = false,
  gain = null,
  round,
}: {
  game: Game;
  /** Trial learners have no review schedule: no text here promises them a date. */
  userKind: UserKind;
  /** Review rows returned with this session's answers (empty for trial learners). */
  progress: ProgressEntry[];
  /** The server's summary, only fetched for a student's session re-opened after a reload. */
  server: SessionSummaryResponse | null;
  /** Self-ratings still on their way to the server. */
  saving: boolean;
  saveError: ReactNode;
  rope: ReactNode;
  lookup: (vi: string | undefined) => SpeciesRef | null;
  onRetry: () => void;
  pending: boolean;
  /** Longest run of correct graded answers in the session; shown from ×2. */
  bestCombo?: number;
  /** The image-mode clock ran out in this session: say why the open questions count as wrong. */
  timedOut?: boolean;
  /** What the round earned (account students only). */
  gain?: RoundGainState;
  /** A quick or match round: its score, "Chơi lại", and for a quick round the question list. */
  round?: { points: number; onReplay: () => void; review?: ReactNode };
}) {
  // When the saving status (the focus target until then) gives way to the title, move focus
  // to the title so keyboard and screen-reader users are not left on a removed element.
  const title = useRef<HTMLHeadingElement>(null);
  // The end-of-session sound, once, when the haul is shown (not while still saving); the ref
  // holds against StrictMode's double-run mount effect.
  const doneSound = useRef(false);
  useEffect(() => {
    if (saving || doneSound.current) return;
    doneSound.current = true;
    playSfx('done');
  }, [saving]);
  const wasSaving = useRef(saving);
  useEffect(() => {
    const lost = !document.activeElement || document.activeElement === document.body;
    if (wasSaving.current && !saving && lost) title.current?.focus({ preventScroll: true });
    wasSaving.current = saving;
  }, [saving]);
  // Until every answer is confirmed the haul is not known: no title, list or retry yet.
  if (saving)
    return (
      <section className="pilot-summary haul" aria-label="Tổng kết mẻ lưới">
        <header className="haul-hero">
          {rope}
          <p className="haul-saving" role="status" tabIndex={-1} data-focus-target="">
            Đang lưu…
          </p>
        </header>
        {saveError && <div className="haul-sheet">{saveError}</div>}
      </section>
    );
  const scheduled = userKind === 'student';
  const haul = withServerDays(summarizeHaul(game, progress, scheduled), server);
  const entries = [...haul.caught, ...haul.missed];
  const match = isMatchRound(game);
  const scores = game.questions.flatMap((q) => (q.result ? [q.result] : [])),
    // Right or wrong at the first try; on a board every pair is an answer of its own.
    graded = game.questions.flatMap(({ board, result }) =>
      !result?.answered || result.selfRated
        ? []
        : ((board && result.items) ?? [result]).map((x) => x.correct),
    ),
    wrong = scores.filter((s) => s.answered && !s.correct),
    skipped = scores.filter((s) => s.skipped);
  const passed = haul.missed.filter((m) => m.skipped).length,
    late = haul.missed.filter((m) => m.timedOut).length,
    slipped = haul.missed.length - passed - late;
  // Two codes of one species are two entries.
  const unit = entries.some((e) => e.goods) ? 'mục' : 'loài';
  const lede = !haul.total
    ? 'Mẻ này chưa có câu nào được chấm.'
    : !haul.missed.length
      ? 'Cả mẻ đã vào lưới.'
      : [
          slipped && `${slipped} ${unit} sổng lưới${scheduled ? ', ôn lại vào ngày mai' : ''}.`,
          late && `${late} ${unit} hết giờ, chưa lên lịch ôn.`,
          passed && `${passed} mục bỏ qua, không lên lịch ôn.`,
        ]
          .filter(Boolean)
          .join(' ');
  // Quick rounds ask their misses again before the summary.
  const retry = (!round || match) && (wrong.length > 0 || skipped.length > 0);
  const list = match ? (
    <div className="haul-catch">
      <BoardTable legs={game.questions} notes={new Map(entries.map((e) => [e.label, e.note]))} />
    </div>
  ) : (
    entries.length > 0 && (
      <div className="haul-catch">
        <ul className="haul-list" aria-label={`Các ${unit} trong mẻ`}>
          {entries.map((e) =>
            e.kind === 'matching' ? (
              <SkippedMatchRow key={e.targetId} entry={e} />
            ) : (
              <CatchRow
                key={e.targetId}
                entry={e}
                species={lookup(e.kind === 'species' ? e.label : e.goods?.vi)}
              />
            ),
          )}
        </ul>
      </div>
    )
  );
  // A round puts its score and "Chơi lại" ahead of the species, also in reading order.
  const session = (
    <div className="haul-session">
      <h2 className="haul-heading">Tổng kết lượt học</h2>
      <dl className="haul-figures">
        <div>
          <dt>{match ? 'Cặp được chấm' : 'Câu được chấm'}</dt>
          <dd>{graded.length}</dd>
        </div>
        <div>
          <dt>Đúng lần đầu</dt>
          <dd>
            {graded.length
              ? Math.round((graded.filter(Boolean).length / graded.length) * 100) + '%'
              : '—'}
          </dd>
        </div>
        {!match && (
          <div>
            <dt>Câu bỏ qua</dt>
            <dd>{skipped.length}</dd>
          </div>
        )}
      </dl>
      <RoundGain gain={gain} />
      {bestCombo >= 2 && <p className="haul-combo">Combo cao nhất: ×{bestCombo}</p>}
      {!round && (
        <p className="haul-fineprint">
          {scores.filter((s) => s.selfRated).length} thẻ tự đánh giá · không cộng vào tỷ lệ chấm tự
          động.
        </p>
      )}
      {!graded.length && <p className="haul-fineprint">Chưa có câu chấm tự động được trả lời.</p>}
      <div className="haul-actions">
        {round && (
          <button type="button" className="btn primary" disabled={pending} onClick={round.onReplay}>
            <RotateCcw size={18} aria-hidden="true" />
            Chơi lại
          </button>
        )}
        {retry && (
          <button
            className={'btn ' + (round ? 'secondary' : 'primary')}
            disabled={pending || !!saveError}
            onClick={onRetry}
          >
            {!round && <RotateCcw size={18} aria-hidden="true" />}
            {match ? 'Ôn lỗi' : 'Ôn lỗi và câu bỏ qua'}
          </button>
        )}
        <a href="#home" className={'btn ' + (retry || round ? 'secondary' : 'primary')}>
          Về học tập
        </a>
      </div>
    </div>
  );
  return (
    <section className="pilot-summary haul" aria-labelledby="haul-title">
      <header className="haul-hero">
        {rope}
        <h1 id="haul-title" ref={title} tabIndex={-1} data-focus-target="">
          {haul.title}
        </h1>
        {round && <p className="haul-points">{round.points} điểm</p>}
        <p className="haul-lede">{lede}</p>
        {timedOut && (
          <p className="haul-timeout">Hết giờ: các câu chưa làm tính là chưa chính xác.</p>
        )}
      </header>
      <div
        className="haul-sheet"
        data-quick={round ? '' : undefined}
        data-match={match ? '' : undefined}
      >
        {saveError}
        {round ? session : list}
        {round ? list : session}
        {round?.review && <div className="haul-review">{round.review}</div>}
      </div>
    </section>
  );
}
