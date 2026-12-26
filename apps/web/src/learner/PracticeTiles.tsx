import { useId, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  BookOpen,
  Hash,
  Headphones,
  PackageCheck,
  Split,
  Tags,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { CatalogOverview, MatchKind, Scope, StartSession } from '../pilot/api';
import { pickVoice } from '../pilot/speechVoice';
import { useDeviceVoices } from '../pilot/useDeviceVoices';
import { groupName } from './groups';
import { GROUP, setPracticeChoice, usePracticeChoice } from './practiceChoice';
import {
  ASKS,
  asksOffered,
  readAsk,
  rememberAsk,
  shownAsk,
  shownVoice,
  tileState,
  VOICES,
  voicePlayable,
  type PracticeMode,
} from './practice';

export function PracticeHead({ children }: { children?: ReactNode }) {
  return (
    <div className="home-practice-head">
      <h2 id="practice-title">Luyện nghiệp vụ</h2>
      {children}
    </div>
  );
}

export function ModeTile({
  mode,
  label,
  note,
  count,
  open,
  pending,
  Icon,
  onStart,
}: {
  mode: string;
  label: string;
  note: string;
  count: string;
  open: boolean;
  pending: boolean;
  Icon: LucideIcon;
  onStart: () => void;
}) {
  return (
    <button type="button" className="home-mode" disabled={pending || !open} onClick={onStart}>
      <span className="home-mode-port" data-mode={mode}>
        <Icon size={30} aria-hidden="true" />
      </span>
      <span className="home-mode-name">{label}</span>
      <span className="home-mode-note">{note}</span>
      <span className="home-mode-count">
        {count}
        {open && <ArrowRight size={16} aria-hidden="true" />}
      </span>
    </button>
  );
}

/** The setting of the tile right above it. */
function Choices<T extends string>({
  title,
  options,
  value,
  onChange,
}: {
  title: string;
  options: { value: T; label: string; disabled?: boolean }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="home-choices" role="radiogroup" aria-labelledby={id}>
      <span id={id} className="home-choices-title">
        {title}
      </span>
      <div className="home-choices-row">
        {options.map((o) => (
          <label key={o.value}>
            <input
              type="radio"
              name={id}
              value={o.value}
              checked={value === o.value}
              disabled={o.disabled}
              onChange={() => onChange(o.value)}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

const TILES: { mode: PracticeMode; label: string; Icon: LucideIcon }[] = [
  { mode: 'flashcard', label: 'Flashcard tên loài', Icon: BookOpen },
  { mode: 'match', label: 'Ghép tên thương mại', Icon: Tags },
  { mode: 'quiz', label: 'Đố nhanh', Icon: Zap },
  { mode: 'lookalike', label: 'Dễ nhầm', Icon: Split },
  { mode: 'hs', label: 'HS theo dạng hàng', Icon: PackageCheck },
  { mode: 'hsform', label: 'Đoán mã HS', Icon: Hash },
  { mode: 'listening', label: 'Nghe và chọn tên', Icon: Headphones },
];

/** "Luyện nghiệp vụ", driven by the counts of the overview. `deck` is the scope of the whole deck. */
export function PracticeTiles({
  overview,
  deck,
  pending,
  notice,
  onStart,
}: {
  overview: CatalogOverview;
  deck: Scope;
  pending: boolean;
  /** Shown above the tiles. */
  notice?: ReactNode;
  onStart: StartSession;
}) {
  const [wantedAsk, setWantedAsk] = useState(readAsk);
  const { target, kind: wantedKind } = usePracticeChoice();
  const voices = useDeviceVoices();
  const hint = useId();

  const groups = (overview.practice ?? []).filter((s) => s.group !== null);
  const chosenGroup = groups.find((s) => GROUP + s.group === target);
  const species = overview.items.find((i) => i.revisionId === target)?.revisionId;
  const scope = chosenGroup ?? deck;

  const hasVoice = (k: MatchKind) => !!pickVoice(k, voices);
  const ask = shownAsk(scope, wantedAsk);
  const kind = shownVoice(scope, wantedKind, hasVoice);
  // An older API knows no code rounds.
  const tiles = TILES.filter(({ mode }) => mode !== 'hsform' || deck.codes !== undefined);
  const how = { ask, kind, hasVoice: hasVoice(kind) };

  function start(mode: PracticeMode) {
    void onStart(mode, {
      ...(chosenGroup ? { group: chosenGroup.group! } : {}),
      ...(species && (mode === 'flashcard' || mode === 'match') ? { revisionId: species } : {}),
      ...(mode === 'flashcard' ? { speciesCount: 3 } : {}),
      ...(mode === 'quiz' ? { ask } : {}),
      ...(mode === 'listening' ? { kind } : {}),
    });
  }

  return (
    <>
      <PracticeHead>
        <div className="home-pickers">
          <div className="home-picker home-picker--hinted">
            <label>
              <span>Học loài nào?</span>
              <select
                value={chosenGroup || species ? target : ''}
                aria-describedby={species ? hint : undefined}
                onChange={(e) => setPracticeChoice({ target: e.target.value })}
              >
                <option value="">Để app chọn</option>
                {groups.length > 0 && (
                  <optgroup label="Cả nhóm">
                    {groups.map((s) => (
                      <option key={s.group} value={GROUP + s.group}>
                        {`${groupName(s.group)} (${s.species})`}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Từng loài">
                  {overview.items.map((i) => (
                    <option key={i.revisionId} value={i.revisionId}>
                      {i.vi}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
            {species && <p id={hint}>Dùng cho Ghép tên và Flashcard.</p>}
          </div>
        </div>
      </PracticeHead>
      {notice}
      <div className="home-modes">
        {tiles.map(({ mode, label, Icon }) => (
          <div className="home-mode-item" key={mode}>
            <ModeTile
              mode={mode}
              label={label}
              Icon={Icon}
              pending={pending}
              onStart={() => start(mode)}
              {...tileState(mode, scope, how)}
            />
            {mode === 'quiz' && asksOffered(scope) && (
              <Choices
                title="Kiểu câu"
                options={ASKS.map(([value, text]) => ({
                  value,
                  label: text,
                }))}
                value={ask}
                onChange={(next) => {
                  setWantedAsk(next);
                  rememberAsk(next);
                }}
              />
            )}
            {/* Languages are switched off, not left out: device voices can arrive late, and the
                row must not push the page then. */}
            {mode === 'listening' && VOICES.some(([k]) => scope.listening[k].count > 0) && (
              <Choices
                title="Đọc tiếng"
                options={VOICES.map(([value, text]) => ({
                  value,
                  label: text,
                  disabled: !voicePlayable(scope, value, hasVoice),
                }))}
                value={kind}
                onChange={(next) => setPracticeChoice({ kind: next })}
              />
            )}
          </div>
        ))}
      </div>
    </>
  );
}
