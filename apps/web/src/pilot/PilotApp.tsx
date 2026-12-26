import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  setAuthRequiredHandler,
  setCsrf,
  setUnauthorizedHandler,
  ApiError,
  type AuthView,
  type Game,
  type MeHome,
  type StartOptions,
  type StartOutcome,
} from './api';
import { confirmLeave, leaveGuarded, setLeaveGuard } from './leaveGuard';
import { installClientErrors, setClientErrorsEnabled } from './clientErrors';
import { stopAudio } from './Media';
import { ErrorNote } from '../learner/ErrorNote';
import { ChangePassword } from '../learner/ChangePassword';
import { AppShell } from '../learner/AppShell';
import { Login } from '../learner/Login';
import { clearMe, refreshMe } from '../learner/meStore';
import { resetPracticeChoice } from '../learner/practiceChoice';
import { Home } from '../learner/Home';
import { Account } from '../learner/Account';
import { Progress } from '../learner/Progress';
import { Review } from '../learner/Review';
import { kindOf, routeAllowed } from '../learner/role';
import { LIBRARY_START, openGroup, type LibraryView } from '../learner/libraryView';
import { Profile } from '../learner/Profile';
import { Library } from '../learner/Library';
import { useMe } from '../learner/meStore';
import type { MeMastery } from './api';
import { ignoreVersion } from '../learner/useOverview';
import { Study, type GameUpdate } from '../learner/study/Study';
import { keepBoard } from '../learner/study/quick/quickRound';
import { getTimerOn } from '../learner/study/timerSetting';
import { adoptingTotal, disposeAll, flushAll, pendingTotal } from '../learner/study/submitQueues';
/**
 * The session this tab is studying, so a reload on #study reopens it. Tab-scoped and
 * ephemeral, and cleared on every sign-in and sign-out so it never reaches another user.
 * A student whose remembered id no longer opens falls back to `GET /me/home`.
 */
export const TRIAL_SESSION_KEY = 'seafood-deck:study-session';
function rememberSession(id: string | null) {
  try {
    if (id) sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify(id));
    else sessionStorage.removeItem(TRIAL_SESSION_KEY);
  } catch {
    // Storage blocked: a reload simply asks to start a new session.
  }
}
function rememberedSession(): string | null {
  try {
    const id = JSON.parse(sessionStorage.getItem(TRIAL_SESSION_KEY) ?? 'null');
    return typeof id === 'string' && id ? id : null;
  } catch {
    return null;
  }
}
/** The modes a new session plays as a quick round, with a clock per question. */
const QUICK_MODES = ['quiz', 'image', 'lookalike', 'listening'];
/** After a session starts or finishes, refetch the learner's /me views that are mounted. */
function refreshProgress() {
  for (const path of ['/me/home', '/me/review', '/me/progress', '/me/mastery', '/me/daily'])
    refreshMe(path);
}
/** Library with server mastery for students; other kinds pass an idle id, so no /me request is made. */
function LibraryRoute({
  userId,
  ...props
}: { userId: string | undefined } & Omit<Parameters<typeof Library>[0], 'mastery'>) {
  const mastery = useMe<MeMastery>('/me/mastery', userId).data;
  return <Library {...props} mastery={userId === undefined ? null : mastery} />;
}
function currentRoute() {
  return window.location.hash.slice(1) || 'home';
}
export default function PilotApp() {
  const [auth, setAuth] = useState<AuthView | null>(null),
    // A refused start is final: its note offers no reload.
    [error, setError] = useState<string | { refused: string }>(''),
    [route, setRoute] = useState(currentRoute),
    [mustChange, setMustChange] = useState(false);
  const [game, setGame] = useState<Game | null>(null),
    [pending, setPending] = useState(false),
    // The session "Chơi lại" opened.
    [replayed, setReplayed] = useState<string | undefined>(),
    [libraryView, setLibraryView] = useState<LibraryView>(LIBRARY_START);
  // The route on screen, and a hash change we undo ourselves (it must not count as navigation).
  const shown = useRef(route);
  useEffect(() => {
    shown.current = route;
  }, [route]);
  // On Home the note of a start that did not open is far above the button that was pressed.
  const note = useRef<HTMLDivElement>(null);
  const bringNote = useRef(false);
  useEffect(() => {
    if (!error || !bringNote.current) return;
    bringNote.current = false;
    note.current?.focus({ preventScroll: true });
    note.current?.scrollIntoView?.({
      block: 'center',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, [error]);
  const undoing = useRef(false);
  useEffect(() => {
    const f = () => {
      const next = currentRoute();
      if (undoing.current) {
        undoing.current = false;
        return;
      }
      // Something that cannot be shown again is on screen.
      if (next !== shown.current && leaveGuarded() && !confirmLeave()) {
        undoing.current = true;
        location.replace('#' + shown.current);
        return;
      }
      setRoute(next);
      window.scrollTo(0, 0);
      setError('');
      stopAudio();
    };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  useEffect(() => {
    void api<AuthView>('/auth/me')
      .then((a) => {
        setCsrf(a.csrf);
        setAuth(a);
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => setAuthRequiredHandler(() => setMustChange(true)), []);
  // The session is gone (for example the account was locked and the server deleted it): back to
  // the sign-in as a guest, quietly. Set below, once the helpers it resets exist.
  const sessionLost = useRef<() => void>(() => {});
  useEffect(() => setUnauthorizedHandler(() => sessionLost.current()), []);
  // `GET /auth/me` says whether signup is open; other session views (logout) may omit it, so the
  // last value seen is kept.
  const [signupEnabled, setSignupEnabled] = useState(false);
  if (typeof auth?.signupEnabled === 'boolean' && auth.signupEnabled !== signupEnabled)
    setSignupEnabled(auth.signupEnabled);
  const kind = kindOf(auth);
  // Any session that is not a learner's is treated exactly like a signed-out visitor.
  const signedIn = kind !== 'guest';
  // Only an authenticated session can be forced; a flag raised while a guest never sticks.
  const forced = !!auth && signedIn && (mustChange || auth.mustChangePassword === true);
  // Browser errors are logged for account students only (the API accepts no one else).
  useEffect(() => installClientErrors(), []);
  const reportErrors = kind === 'student' && !forced;
  useEffect(() => setClientErrorsEnabled(reportErrors), [reportErrors]);
  const loginShown = !!auth && !forced && !signedIn;
  // A route this kind may not open goes back to home (replace, so Back does not bounce).
  const permitted = !auth || forced || routeAllowed(kind, route);
  // Stage wrappers follow the route only once it is signed in, permitted for this kind and not
  // forced: the forced password screen uses the plain content wrapper, like the login screen.
  const staged = signedIn && permitted && !forced;
  const canStudy = routeAllowed(kind, 'study');
  useEffect(() => {
    if (!permitted) location.replace('#home');
  }, [permitted]);
  // Only students have server-side progress. Every kind keeps the tab's session id (see above).
  const student = kind === 'student';
  function opened(g: Game) {
    // Reopening the session this tab already holds keeps answers whose save is still queued,
    // and pairs graded after the server wrote this reply.
    setGame((current) =>
      current?.id === g.id
        ? {
            ...g,
            questions: g.questions.map((q) => {
              const mine = current.questions.find((x) => x.id === q.id);
              const kept = keepBoard(q, mine);
              return !q.result && mine?.result ? { ...kept, result: mine.result } : kept;
            }),
          }
        : g,
    );
    rememberSession(g.id);
    // "Chơi lại" stays on #study, so no hash change resets the scroll.
    window.scrollTo(0, 0);
    location.hash = 'study';
  }
  async function start(
    mode: string,
    {
      revisionId,
      kind = 'en',
      reviewOf,
      reviewTargets,
      limit,
      speciesCount,
      ask,
      group,
      replay = false,
    }: StartOptions = {},
  ): Promise<StartOutcome | void> {
    // Kinds without the study route never open a learning session.
    if (!canStudy) return;
    setPending(true);
    setError('');
    try {
      const next = await api<Game>('/learning/sessions', {
        mode,
        // Name matching and "Đố nhanh" use all three languages.
        ...(mode === 'match' || mode === 'quiz' ? {} : { kind }),
        ...(ask ? { ask } : {}),
        ...(group ? { group } : {}),
        ...(revisionId ? { revisionId } : {}),
        ...(reviewOf ? { reviewOf } : {}),
        ...(reviewTargets ? { reviewTargets } : {}),
        ...(limit !== undefined ? { limit } : {}),
        ...(speciesCount !== undefined ? { speciesCount } : {}),
        // A quick round with "Tính giờ" on: the server keeps the session clock.
        // Only sent when on: an API that predates the server clock rejects unknown fields.
        ...(QUICK_MODES.includes(mode) && getTimerOn() ? { timed: true } : {}),
        // Name matching graded pair by pair; without it the server builds the old question.
        ...(mode === 'match' || mode === 'review' ? { board: true } : {}),
      });
      opened(next);
      if (replay) setReplayed(next.id);
      refreshProgress();
      return 'opened';
    } catch (e) {
      const { message, status } = e as ApiError;
      const refused = status === 400;
      bringNote.current = shown.current === 'home';
      setError(refused ? { refused: message } : message);
      // The note sits above the summary, far from the button that was pressed.
      if (shown.current === 'study') window.scrollTo(0, 0);
      return refused ? 'refused' : 'failed';
    } finally {
      setPending(false);
    }
  }
  async function resume(sessionId: string) {
    setPending(true);
    setError('');
    try {
      opened(await api<Game>(`/learning/sessions/${sessionId}`));
    } catch (e) {
      bringNote.current = shown.current === 'home';
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  // A reload on #study reopens the session being studied: the id this tab remembers first,
  // then (students only) /me/home's activeSessionId. Tried once per sign-in.
  const restoreTried = useRef<string | null>(null);
  // Bumped on logout so a restore still in flight never reopens the previous user's session.
  const signIns = useRef(0);
  const [restoreSettled, setRestoreSettled] = useState<string | null>(null);
  const restoreFor = auth && signedIn ? `${auth.role}:${auth.userId ?? ''}` : null;
  const restoring =
    restoreFor !== null &&
    restoreSettled !== restoreFor &&
    canStudy &&
    (student || rememberedSession() !== null);
  useEffect(() => {
    if (
      !restoreFor ||
      forced ||
      !permitted ||
      !canStudy ||
      route !== 'study' ||
      game ||
      restoreTried.current === restoreFor
    )
      return;
    restoreTried.current = restoreFor;
    const signIn = signIns.current;
    let alive = true;
    const remembered = rememberedSession();
    if (!student && !remembered) return;
    const open = (id: string | null): Promise<Game | null> =>
      id ? api<Game>(`/learning/sessions/${id}`) : Promise.resolve(null);
    const active = () => api<MeHome>('/me/home').then((h) => open(h.activeSessionId));
    // Only this sign-in may touch the remembered id: a late answer must not drop the next user's.
    const forget = () => {
      if (signIn === signIns.current) rememberSession(null);
    };
    const first = remembered
      ? open(remembered).catch((e) => {
          // Gone for good (closed, expired, someone else's): a student falls back quietly.
          const gone = e instanceof ApiError && [403, 404, 410].includes(e.status);
          if (gone) forget();
          if (!student || !gone) throw e;
          return active();
        })
      : active();
    first
      // Applied even if this effect was cleaned up meanwhile (it runs once per sign-in), but
      // never over a session the learner opened in the meantime.
      .then((g) => {
        if (g && signIn === signIns.current) {
          setGame((current) => current ?? g);
          // A session found through /me/home becomes the one this tab remembers, unless the
          // learner already opened another meanwhile.
          if (rememberedSession() === null) rememberSession(g.id);
        }
      })
      .catch((e) => {
        if (!student) forget();
        if (alive) setError(e.message);
      })
      .finally(() => setRestoreSettled(restoreFor));
    return () => {
      alive = false;
    };
  }, [restoreFor, student, forced, permitted, canStudy, route, game]);
  // Stable: Study's background saves apply it even after the study screen has unmounted.
  const changeGame = useCallback<GameUpdate>((update) => setGame((g) => g && update(g)), []);
  // A finished session (every answer confirmed by the server) refreshes the /me views once.
  const refreshed = useRef<string | null>(null);
  useEffect(() => {
    if (
      !game ||
      refreshed.current === game.id ||
      !game.questions.length ||
      !game.questions.every((q) => q.result && !q.result.provisional)
    )
      return;
    refreshed.current = game.id;
    refreshProgress();
  }, [game]);
  // True while logout waits for self-ratings still being saved in the background.
  const [saving, setSaving] = useState(false);
  const leaving = useRef(false);
  function reset(a: AuthView) {
    clearMe();
    resetPracticeChoice();
    setMustChange(false);
    setAuth(a);
    setCsrf(a.csrf);
    signIns.current++;
    disposeAll();
    restoreTried.current = null;
    setGame(null);
    rememberSession(null);
  }
  const recovering = useRef(false);
  // The signed-in view as of the latest render, read when /auth/me answers after a 401.
  const authNow = useRef(auth);
  useEffect(() => {
    authNow.current = auth;
    sessionLost.current = () => {
      if (recovering.current) return;
      recovering.current = true;
      void api<AuthView>('/auth/me')
        .then((a) => {
          const was = authNow.current;
          // A stray 401 (for example a request sent with a session that has since rotated)
          // while the same user is still signed in: keep their queues and screen, adopt the
          // fresh view only.
          if (
            a.role !== 'guest' &&
            a.userId !== undefined &&
            a.role === was?.role &&
            a.userId === was.userId
          ) {
            setCsrf(a.csrf);
            setAuth(a);
            return;
          }
          // Whatever the failed request reports is moot now: the login screen replaces it.
          reset(a);
          setError('');
        })
        .catch(() => {})
        .finally(() => void (recovering.current = false));
    };
  });
  /** The session view a password change answered with (ChangePassword already holds its csrf). */
  function adoptSession(s: AuthView) {
    setAuth(
      (a) =>
        a && {
          ...a,
          csrf: s.csrf ?? a.csrf,
          expiresAt: s.expiresAt ?? a.expiresAt,
          displayName: s.displayName !== undefined ? s.displayName : a.displayName,
          mustChangePassword: false,
        },
    );
  }
  async function logout() {
    // Held until the logout request is over, so a second click never sends a second one.
    if (leaving.current) return;
    if (!confirmLeave()) return;
    leaving.current = true;
    try {
      if (pendingTotal() > 0 || adoptingTotal() > 0) {
        setSaving(true);
        let saved: boolean;
        try {
          saved = await flushAll(5000);
        } finally {
          setSaving(false);
        }
        if (
          !saved &&
          !window.confirm('Còn câu chưa lưu được. Đăng xuất sẽ mất các câu này. Vẫn đăng xuất?')
        )
          return;
      }
      const a = await api<AuthView>('/auth/logout', {});
      setLeaveGuard(null);
      reset(a);
      location.hash = 'home';
    } catch (e) {
      setError((e as Error).message);
    } finally {
      leaving.current = false;
    }
  }
  return (
    <AppShell
      route={route}
      tone={
        forced ||
        loginShown ||
        route === 'home' ||
        route === 'study' ||
        route === 'account' ||
        route.startsWith('profile/')
          ? 'deep'
          : 'ice'
      }
      kind={kind}
      userName={auth?.displayName ?? undefined}
      internal={!!auth?.internal}
      signedIn={signedIn && !forced}
      onLogout={() => void logout()}
      logoutBusy={saving}
    >
      <div
        className={
          staged && route === 'home'
            ? 'home-stage'
            : staged && route.startsWith('profile/')
              ? 'profile-stage'
              : staged && route === 'study'
                ? 'study-stage'
                : staged && route === 'account'
                  ? 'account-stage'
                  : staged && ['library', 'review', 'progress'].includes(route)
                    ? 'ice-stage'
                    : 'content home-content'
        }
      >
        {error &&
          (typeof error === 'string' ? (
            <ErrorNote message={error} retry={() => location.reload()} noteRef={note} />
          ) : (
            <ErrorNote message={error.refused} noteRef={note} />
          ))}
        {!auth ? (
          !error && <p role="status">Đang kết nối bộ học…</p>
        ) : forced ? (
          <ChangePassword
            forced
            role={auth.role}
            onLogout={() => void logout()}
            saving={saving}
            onDone={(session) => {
              clearMe();
              adoptSession(session);
              setMustChange(false);
            }}
          />
        ) : !signedIn ? (
          <Login
            signupEnabled={signupEnabled}
            onLogin={(a) => {
              // Whatever this tab remembered belonged to someone else.
              rememberSession(null);
              setCsrf(a.csrf);
              setMustChange(false);
              setAuth(a);
            }}
          />
        ) : !permitted ? null : (
          <>
            {route === 'home' && (
              <Home
                kind={student ? 'student' : 'trial'}
                userId={auth.userId}
                pending={pending}
                onStart={start}
                onResume={resume}
                onSignIn={() => void logout()}
                onOpenLibrary={(taxon) => {
                  setLibraryView(openGroup(taxon));
                  location.hash = 'library';
                }}
              />
            )}
            {route === 'library' && (
              <LibraryRoute
                userId={kind === 'student' ? auth.userId : undefined}
                view={libraryView}
                onView={setLibraryView}
                onVersion={ignoreVersion}
              />
            )}
            {route.startsWith('profile/') && (
              <Profile
                key={route}
                id={route.split('/')[1]}
                internal={auth.internal}
                canStudy={canStudy}
                onStart={start}
              />
            )}
            {route === 'study' &&
              (game ? (
                <Study
                  key={game.id}
                  game={game}
                  userKind={student ? 'student' : 'trial'}
                  userId={student ? auth.userId : undefined}
                  onChange={changeGame}
                  onRetry={() => start('review', { reviewOf: game.id })}
                  onReplay={(setup) => start(game.mode, { ...setup, replay: true })}
                  replayed={replayed === game.id}
                  pending={pending}
                />
              ) : (
                <p className="study-status" role="status">
                  {pending || restoring ? 'Đang khôi phục phiên…' : 'Mở lượt mới từ trang Học.'}
                </p>
              ))}
            {route === 'review' && auth.userId !== undefined && (
              <Review userId={auth.userId} pending={pending} onStart={start} />
            )}
            {route === 'progress' && auth.userId !== undefined && <Progress userId={auth.userId} />}
            {route === 'account' && (
              <Account
                role={auth.role}
                userId={auth.userId}
                onLogout={() => void logout()}
                onSaved={(displayName) => setAuth((a) => a && { ...a, displayName })}
                onPasswordChanged={adoptSession}
              />
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
