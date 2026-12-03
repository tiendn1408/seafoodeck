import { useEffect, useId, useState } from 'react';
import { api } from '@web/pilot/api';
import { ErrorNote } from '@web/learner/ErrorNote';
import { modeLabel } from '@web/learner/Achievements';
import type { ClientEvent, LearnerSession } from '../api';
import './users.css';
import './manager.css';

const stamp = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});
function At({ at }: { at: string | null }) {
  const t = at ? new Date(at) : null;
  if (!at || !t || Number.isNaN(t.getTime())) return <>—</>;
  return <time dateTime={at}>{stamp.format(t)}</time>;
}

/** "4 phút 12 giây"; zero parts are left out (but 0 ms reads "0 giây"). */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const parts = [h && `${h} giờ`, m && `${m} phút`, s && `${s} giây`].filter(Boolean);
  return parts.length ? parts.join(' ') : '0 giây';
}
function duration(r: LearnerSession) {
  if (!r.endedAt) return '—';
  const ms = Date.parse(r.endedAt) - Date.parse(r.startedAt);
  return Number.isNaN(ms) ? '—' : formatDuration(ms);
}

const STATUS: Record<LearnerSession['status'], string> = {
  completed: 'Hoàn thành',
  timeout: 'Hết giờ',
  active: 'Đang học',
  abandoned: 'Bỏ dở',
};

const KIND: Record<ClientEvent['kind'], string> = {
  error: 'Lỗi chưa bắt',
  unhandledrejection: 'Từ chối chưa xử lý',
  api: 'Lỗi gọi API',
};

/**
 * Browser errors of one session: those carrying its id, plus those without a session id whose
 * time falls between its start and its last activity (both included). An event that names
 * another session never counts here.
 */
export function sessionErrorCount(r: LearnerSession, events: ClientEvent[]): number {
  const from = Date.parse(r.startedAt);
  const to = Date.parse(r.lastActivityAt);
  return events.filter((e) => {
    if (e.sessionId) return e.sessionId === r.id;
    const at = Date.parse(e.at);
    return at >= from && at <= to;
  }).length;
}

type Load<T> = { rows: T[] } | { error: string } | null;

/** One read of `url`, taking the array under `key`, into `{ rows }` or `{ error }`. */
function useRows<T>(url: string, key: 'sessions' | 'events') {
  const [state, setState] = useState<Load<T>>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    api<Record<string, unknown>>(url, undefined, ctrl.signal)
      .then((body) => {
        const rows = body[key];
        setState(
          Array.isArray(rows)
            ? { rows: rows as T[] }
            : { error: 'Phản hồi không hợp lệ; tải lại trang.' },
        );
      })
      .catch((e: Error) => {
        if (e.name !== 'AbortError') setState({ error: e.message });
      });
    return () => ctrl.abort();
  }, [url, key, reload]);
  const retry = () => {
    setState(null);
    setReload((n) => n + 1);
  };
  return [state, retry] as const;
}

/**
 * "Phiên gần đây" (`<base>/sessions`) with a "Lỗi" column, and "Lỗi trình duyệt gần đây"
 * (`<base>/client-events`), read-only. Each list loads and fails on its own.
 */
export function SessionLogTable({ base }: { base: string }) {
  const [state, retry] = useRows<LearnerSession>(`${base}/sessions`, 'sessions');
  const [events, retryEvents] = useRows<ClientEvent>(`${base}/client-events`, 'events');
  const title = useId();
  const known = events && 'rows' in events ? events.rows : null;

  return (
    <>
      <section className="manager-sessions" aria-labelledby={title}>
        <h2 className="manager-report-title" id={title}>
          Phiên gần đây
        </h2>
        {!state ? (
          <p role="status" className="users-muted">
            Đang tải…
          </p>
        ) : 'error' in state ? (
          <ErrorNote message={state.error} retry={retry} />
        ) : state.rows.length === 0 ? (
          <p className="users-empty">Chưa có phiên nào.</p>
        ) : (
          <div className="manager-scroll" role="region" aria-labelledby={title} tabIndex={0}>
            <table className="manager-table manager-report-table">
              <caption className="users-sr">
                Các phiên học gần đây, mới nhất trước (giờ Việt Nam)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Chế độ</th>
                  <th scope="col">Bắt đầu</th>
                  <th scope="col">Hoạt động cuối</th>
                  <th scope="col">Kết thúc</th>
                  <th scope="col">Thời lượng</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col">Câu</th>
                  <th scope="col">Thiết bị</th>
                  <th scope="col">Lỗi</th>
                </tr>
              </thead>
              <tbody>
                {state.rows.map((r) => (
                  <tr key={r.id}>
                    <th scope="row">{modeLabel(r.mode)}</th>
                    <td>
                      <At at={r.startedAt} />
                    </td>
                    <td>
                      <At at={r.lastActivityAt} />
                    </td>
                    <td>
                      <At at={r.endedAt} />
                    </td>
                    <td>{duration(r)}</td>
                    <td>
                      <span className="users-badge manager-session-status" data-status={r.status}>
                        {STATUS[r.status]}
                      </span>
                    </td>
                    <td>
                      {r.answered}/{r.total}
                      {r.timedOut > 0 && (
                        <span className="users-muted"> · {r.timedOut} hết giờ</span>
                      )}
                    </td>
                    <td>{r.device}</td>
                    <td>{known ? sessionErrorCount(r, known) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <ClientEventList state={events} retry={retryEvents} />
    </>
  );
}

/** "Lỗi trình duyệt gần đây": the learner's last browser errors, messages shown as plain text. */
function ClientEventList({ state, retry }: { state: Load<ClientEvent>; retry: () => void }) {
  const title = useId();
  return (
    <section className="manager-sessions" aria-labelledby={title}>
      <h2 className="manager-report-title" id={title}>
        Lỗi trình duyệt gần đây
      </h2>
      {!state ? (
        <p role="status" className="users-muted">
          Đang tải…
        </p>
      ) : 'error' in state ? (
        <ErrorNote message={state.error} retry={retry} />
      ) : state.rows.length === 0 ? (
        <p className="users-empty">Chưa ghi nhận lỗi trình duyệt nào.</p>
      ) : (
        <div className="manager-scroll" role="region" aria-labelledby={title} tabIndex={0}>
          <table className="manager-table manager-report-table">
            <caption className="users-sr">
              Lỗi trình duyệt gần đây của học viên, mới nhất trước (giờ Việt Nam)
            </caption>
            <thead>
              <tr>
                <th scope="col">Giờ</th>
                <th scope="col">Loại</th>
                <th scope="col">Thông điệp</th>
                <th scope="col">Trang</th>
              </tr>
            </thead>
            <tbody>
              {state.rows.map((e) => (
                <tr key={e.id}>
                  <th scope="row">
                    <At at={e.at} />
                  </th>
                  <td>{KIND[e.kind] ?? e.kind}</td>
                  <td className="manager-event-message">{e.message}</td>
                  <td>{e.page ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
