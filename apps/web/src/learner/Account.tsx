import { useEffect, useRef, useState } from 'react';
import { KeyRound, LogOut } from 'lucide-react';
import { api, csrfToken, type AuthView, type DailyGoal, type MeDaily } from '../pilot/api';
import { ChangePassword } from './ChangePassword';
import { ErrorNote } from './ErrorNote';
import { refreshMe, useMe } from './meStore';
import './account.css';

export const DISPLAY_NAME_MAX = 80;

/** GET/PATCH /me (no trailing segment): the signed-in account itself. */
export interface MeAccount {
  username: string;
  displayName: string | null;
  role: string;
  mustChangePassword: boolean;
  /** Students only. */
  dailyGoal?: DailyGoal;
}

const GOALS: DailyGoal[] = [10, 20, 30];

type Props = {
  /** The signed-in role, which sets the minimum password length (students 8, others 16). */
  role: string;
  userId: string | undefined;
  onLogout: () => void;
  /** Called with the saved display name (null when cleared) so the shell can update. */
  onSaved: (displayName: string | null) => void;
  /** Called with the new session after a password change, so the shell adopts its fields. */
  onPasswordChanged?: (session: AuthView) => void;
};

/** The student's daily goal, saved as soon as it is chosen; apart from the name form in every way. */
function GoalSetting({
  account,
}: {
  /** The latest `/me` answer; null while it loads. */
  account: MeAccount | null;
}) {
  // Shown over the server's goal. After a failure only until `/me` is read again (`until` is the
  // answer it stands over), because a save whose response was lost may still have gone through.
  const [choice, setChoice] = useState<{
      goal: DailyGoal | undefined;
      until?: MeAccount | null;
    } | null>(null),
    [error, setError] = useState(''),
    [status, setStatus] = useState('');
  const wanted = useRef<DailyGoal | null>(null),
    saving = useRef(false),
    mounted = useRef(false),
    latest = useRef(account);
  const pinned = choice && (choice.until === undefined || choice.until === account);
  const shown = pinned ? choice.goal : account?.dailyGoal;
  useEffect(() => {
    latest.current = account;
  }, [account]);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);

  async function choose(goal: DailyGoal) {
    setChoice({ goal });
    setError('');
    setStatus('');
    wanted.current = goal;
    // One request at a time, so an older choice can never land after a newer one.
    if (saving.current) return;
    saving.current = true;
    const session = csrfToken();
    let saved = shown;
    for (let sent: DailyGoal | null = null; sent !== wanted.current;) {
      // Signed out meanwhile: a choice still waiting must not reach the next user's account.
      if (!mounted.current && csrfToken() !== session) break;
      sent = wanted.current;
      try {
        await api<MeAccount>('/me', { dailyGoal: sent }, undefined, 'PATCH');
        saved = sent;
        if (sent !== wanted.current) continue;
        setStatus('Đã lưu mục tiêu.');
      } catch (e) {
        if (sent !== wanted.current) continue;
        setChoice({ goal: saved, until: latest.current });
        setError((e as Error).message);
      }
    }
    saving.current = false;
    // By path, not through this page's own hooks: the student may be back on Home by now.
    refreshMe('/me');
    refreshMe('/me/daily');
  }

  return (
    <div className="account-goal">
      <fieldset disabled={!account}>
        <legend>Mục tiêu mỗi ngày</legend>
        {GOALS.map((goal) => (
          <label key={goal}>
            <input
              type="radio"
              name="daily-goal"
              value={goal}
              checked={shown === goal}
              onChange={() => void choose(goal)}
            />
            {goal} câu
          </label>
        ))}
      </fieldset>
      {error && <ErrorNote message={error} />}
      <p className="account-status" role="status">
        {status}
      </p>
    </div>
  );
}

/** The signed-in account's own settings: display name, daily goal (students), password change and sign-out. Deep, photo-less, short. */
export function Account({ role, userId, onLogout, onSaved, onPasswordChanged }: Props) {
  const me = useMe<MeAccount>('/me', userId);
  const student = role === 'student';
  // Unused here: a refresh reaches mounted hooks only, so without this one a goal saved on this
  // page would leave the old goal in the cache, and Home would flash it on return.
  useMe<MeDaily>('/me/daily', student ? userId : undefined);
  const [draft, setDraft] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [status, setStatus] = useState(''),
    [changing, setChanging] = useState(false);
  const value = draft ?? me.data?.displayName ?? '';

  function save() {
    const name = value.trim();
    if (name.length > DISPLAY_NAME_MAX)
      return setError(`Tên hiển thị tối đa ${DISPLAY_NAME_MAX} ký tự.`);
    const displayName = name || null;
    setBusy(true);
    setError('');
    setStatus('');
    api<MeAccount>('/me', { displayName }, undefined, 'PATCH')
      .then(() => {
        setDraft(name);
        setStatus('Đã lưu tên hiển thị.');
        onSaved(displayName);
        me.refresh();
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  }

  if (changing)
    return (
      <ChangePassword
        forced={false}
        role={role}
        onCancel={() => setChanging(false)}
        onDone={(session) => {
          onPasswordChanged?.(session);
          setChanging(false);
          setStatus('Đã đổi mật khẩu.');
        }}
        onLogout={onLogout}
      />
    );

  return (
    <section className="account" aria-labelledby="account-title">
      <h1 id="account-title">Tài khoản</h1>
      {me.error && <ErrorNote message={me.error} retry={me.refresh} />}
      <dl className="account-id">
        <dt>Tên đăng nhập</dt>
        <dd>{me.data ? me.data.username : '…'}</dd>
      </dl>
      <form
        className="account-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label>
          Tên hiển thị
          <input
            type="text"
            autoComplete="nickname"
            aria-describedby="account-name-hint"
            maxLength={DISPLAY_NAME_MAX}
            value={value}
            onChange={(e) => {
              setDraft(e.target.value);
              setStatus('');
            }}
          />
          <small id="account-name-hint">
            Tối đa {DISPLAY_NAME_MAX} ký tự. Để trống nếu chỉ muốn dùng tên đăng nhập.
          </small>
        </label>
        {error && <ErrorNote message={error} />}
        <button className="account-save" disabled={busy || !me.data}>
          {busy ? 'Đang lưu…' : 'Lưu tên'}
        </button>
      </form>
      <p className="account-status" role="status">
        {status}
      </p>
      {student && (!me.data || me.data.dailyGoal !== undefined) && (
        <GoalSetting account={me.data} />
      )}
      <div className="account-actions">
        <button type="button" className="account-link" onClick={() => setChanging(true)}>
          <KeyRound size={18} aria-hidden="true" /> Đổi mật khẩu
        </button>
        <button type="button" className="account-link" onClick={onLogout}>
          <LogOut size={18} aria-hidden="true" /> Đăng xuất
        </button>
      </div>
    </section>
  );
}
