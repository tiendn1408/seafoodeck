import { useEffect, useId, useState } from 'react';
import { api } from '@web/pilot/api';
import { ErrorNote } from '@web/learner/ErrorNote';
import { modeLabel } from '@web/learner/Achievements';
import type { LearnerSession } from '../api';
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

type State = { rows: LearnerSession[] } | { error: string } | null;

/** "Phiên gần đây": the learner's last sessions from `<base>/sessions`, read-only. */
export function SessionLogTable({ base }: { base: string }) {
  const [state, setState] = useState<State>(null);
  const [reload, setReload] = useState(0);
  const title = useId();
  useEffect(() => {
    const ctrl = new AbortController();
    api<{ sessions: LearnerSession[] }>(`${base}/sessions`, undefined, ctrl.signal)
      .then((r) => setState({ rows: r.sessions }))
      .catch((e: Error) => {
        if (e.name !== 'AbortError') setState({ error: e.message });
      });
    return () => ctrl.abort();
  }, [base, reload]);

  return (
    <section className="manager-sessions" aria-labelledby={title}>
      <h2 className="manager-report-title" id={title}>
        Phiên gần đây
      </h2>
      {!state ? (
        <p role="status" className="users-muted">
          Đang tải…
        </p>
      ) : 'error' in state ? (
        <ErrorNote
          message={state.error}
          retry={() => {
            setState(null);
            setReload((n) => n + 1);
          }}
        />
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
                    {r.timedOut > 0 && <span className="users-muted"> · {r.timedOut} hết giờ</span>}
                  </td>
                  <td>{r.device}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
