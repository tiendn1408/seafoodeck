import { useEffect, useId, useState } from 'react';
import { api } from '@web/pilot/api';
import { ErrorNote } from '@web/learner/ErrorNote';
import type { FeedbackItem, FeedbackPage } from '../api';
import './users.css';
import './manager.css';

const LIMIT = 20;
type Status = 'new' | 'seen' | 'all';
const FILTERS: { id: Status; label: string }[] = [
  { id: 'new', label: 'Mới' },
  { id: 'seen', label: 'Đã xem' },
  { id: 'all', label: 'Tất cả' },
];
const KIND: Record<FeedbackItem['kind'], string> = {
  bug: 'Lỗi',
  content: 'Nội dung sai',
  idea: 'Ý kiến',
};

const sentAt = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** A short device name from the user agent ("iPhone · Safari"); the full string is the title. */
export function deviceOf(ua: string): string {
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /CrOS/.test(ua)
          ? 'Chromebook'
          : /Windows/.test(ua)
            ? 'Windows'
            : /Macintosh|Mac OS X/.test(ua)
              ? 'Mac'
              : /Linux/.test(ua)
                ? 'Linux'
                : '';
  const browser = /Edg(A|iOS)?\//.test(ua)
    ? 'Edge'
    : /Firefox\/|FxiOS\//.test(ua)
      ? 'Firefox'
      : /Chrome\/|CriOS\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : '';
  return [os, browser].filter(Boolean).join(' · ') || 'Không rõ';
}

function Sender({ sender }: { sender: FeedbackItem['sender'] }) {
  if (sender.type === 'trial') return <span className="manager-feedback-sender">Khách thử</span>;
  const name = sender.displayName || sender.username;
  return (
    <span className="manager-feedback-sender">
      {name ?? 'Học viên (tài khoản đã xóa)'}
      {sender.displayName && sender.username && (
        <span className="manager-user">{sender.username}</span>
      )}
    </span>
  );
}

function When({ at }: { at: string }) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return <span className="users-muted">—</span>;
  return <time dateTime={at}>{sentAt.format(d)}</time>;
}

/** The context lines that were sent; absent fields are left out. All plain text. */
function Context({ item }: { item: FeedbackItem }) {
  const c = item.context ?? {};
  const lines: [string, string, string?, string?][] = [['Trang', item.page || '—']];
  if (c.userAgent) lines.push(['Thiết bị', deviceOf(c.userAgent), c.userAgent]);
  if (c.viewport) lines.push(['Màn hình', c.viewport]);
  if (c.sessionId) lines.push(['Phiên', c.sessionId]);
  if (c.questionId) lines.push(['Câu hỏi', c.questionId]);
  // The server names the item when the question was still there; the client's line is the
  // prompt (generic for most question types), kept as "Đề bài" when it says something else.
  if (c.itemLabel) {
    lines.push(['Mục', c.itemLabel, undefined, c.targetId]);
    if (c.targetLabel && c.targetLabel !== c.itemLabel) lines.push(['Đề bài', c.targetLabel]);
  } else if (c.targetLabel) lines.push(['Mục', c.targetLabel]);
  return (
    <dl className="manager-feedback-context">
      {lines.map(([label, value, title, id]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd title={title}>
            {value}
            {id && <small className="users-muted manager-feedback-id">{id}</small>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Studio inbox of the learner site's "Góp ý" messages: newest first, filtered by new / seen /
 * all, each marked seen or back to new. Messages are shown as plain text only.
 */
export function FeedbackInbox() {
  const [status, setStatus] = useState<Status>('new'),
    [page, setPage] = useState(1),
    [reload, setReload] = useState(0);
  const [data, setData] = useState<FeedbackPage | null>(null),
    [settled, setSettled] = useState<{ key: string; error: string } | null>(null),
    [busy, setBusy] = useState<string[]>([]),
    [actionError, setActionError] = useState(''),
    [live, setLive] = useState('');
  const ids = useId();

  const path =
    '/manager/feedback?' +
    new URLSearchParams({ status, page: String(page), limit: String(LIMIT) });
  const key = `${path}#${reload}`;
  const loading = settled?.key !== key;
  const loadError = settled?.key === key ? settled.error : '';
  useEffect(() => {
    const ctrl = new AbortController();
    let current = true;
    api<FeedbackPage>(path, undefined, ctrl.signal)
      .then((d) => {
        if (!current) return;
        const last = Math.max(1, Math.ceil(d.total / d.limit));
        if (!d.items.length && d.page > last) {
          setPage(last);
          return;
        }
        setData(d);
        setSettled({ key, error: '' });
      })
      .catch((e: Error) => {
        if (current && e.name !== 'AbortError') setSettled({ key, error: e.message });
      });
    return () => {
      current = false;
      ctrl.abort();
    };
  }, [path, key]);

  async function mark(item: FeedbackItem, seen: boolean) {
    if (busy.includes(item.id)) return;
    setBusy((b) => [...b, item.id]);
    setActionError('');
    setLive('');
    try {
      await api(`/manager/feedback/${encodeURIComponent(item.id)}/seen`, { seen });
      // The row leaves a list it no longer matches at once; the reload then refills the page.
      setData((d) => {
        if (!d) return d;
        const fits = status === 'all' || (status === 'seen') === seen;
        return fits
          ? {
              ...d,
              items: d.items.map((i) =>
                i.id === item.id
                  ? { ...i, seen, seenAt: seen ? new Date().toISOString() : null }
                  : i,
              ),
            }
          : { ...d, items: d.items.filter((i) => i.id !== item.id), total: d.total - 1 };
      });
      setLive(seen ? 'Đã đánh dấu đã xem.' : 'Đã chuyển lại thành mới.');
      setReload((n) => n + 1);
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy((b) => b.filter((x) => x !== item.id));
    }
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  return (
    <div className="users-admin manager-feedback">
      <header className="users-head">
        <div>
          <h1>Góp ý</h1>
          <p>Lỗi, nội dung sai và ý kiến gửi từ app học viên, mới nhất trước.</p>
        </div>
      </header>

      <div className="manager-filters" role="group" aria-labelledby={ids + 'filters'}>
        <span className="manager-filters-label" id={ids + 'filters'}>
          Hiện
        </span>
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className="manager-chip"
            aria-pressed={status === f.id}
            onClick={() => {
              setStatus(f.id);
              setPage(1);
              setActionError('');
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      <p className="users-live" aria-live="polite">
        {live}
      </p>
      {actionError && <ErrorNote message={actionError} />}

      {loadError ? (
        <ErrorNote message={loadError} retry={() => setReload((n) => n + 1)} />
      ) : !data ? (
        <p role="status" className="users-muted">
          Đang tải góp ý…
        </p>
      ) : (
        <>
          <p className="users-count" id={ids + 'count'}>
            {data.total} góp ý{loading && <span role="status"> · Đang tải…</span>}
          </p>
          {data.items.length === 0 ? (
            <p className="users-empty">Chưa có góp ý.</p>
          ) : (
            <ul className="manager-cards manager-feedback-list" aria-describedby={ids + 'count'}>
              {data.items.map((item) => (
                <li
                  key={item.id}
                  className="manager-card manager-feedback-item"
                  data-feedback={item.id}
                  data-seen={item.seen || undefined}
                >
                  <div className="manager-feedback-top">
                    <span className="users-badge" data-kind={item.kind}>
                      {KIND[item.kind] ?? item.kind}
                    </span>
                    <Sender sender={item.sender} />
                    <When at={item.createdAt} />
                    {item.seen && (
                      <span
                        className="users-badge"
                        data-state="off"
                        role="note"
                        aria-label="Trạng thái: Đã xem"
                      >
                        Đã xem
                      </span>
                    )}
                  </div>
                  <p className="manager-feedback-message">{item.message}</p>
                  <Context item={item} />
                  <div className="manager-feedback-actions">
                    <button
                      type="button"
                      className="users-secondary"
                      disabled={busy.includes(item.id)}
                      onClick={() => void mark(item, !item.seen)}
                    >
                      {item.seen ? 'Bỏ đánh dấu' : 'Đã xem'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {pages > 1 && (
            <nav className="users-pages" aria-label="Phân trang">
              <button
                type="button"
                className="users-secondary"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => p - 1)}
              >
                Trang trước
              </button>
              <span>
                Trang {page}/{pages}
              </span>
              <button
                type="button"
                className="users-secondary"
                disabled={page >= pages || loading}
                onClick={() => setPage((p) => p + 1)}
              >
                Trang sau
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
