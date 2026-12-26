import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { extraRows } from './itemExtras';
import { api, ApiError, type CatalogItem } from '@web/pilot/api';
import { useLeaveGuard } from '@web/pilot/leaveGuard';
import { SignedImage, Pronunciation } from '@web/pilot/Media';
import { HsAdmin, type AdminTariff } from './HsAdmin';
import { TradeApproval } from './TradeApproval';
import { TradeFields } from './TradeFields';
import { sameData, saveReport, settleTrade, tradeForms, type SavedItem } from './trade';
import { LEAVE, useUnsaved } from './useUnsaved';
import './admin.css';
interface Revision {
  id: string;
  version: number;
  status: string;
  data: Record<string, unknown>;
  names: CatalogItem['names'];
  media: {
    asset: {
      id: string;
      role: string;
      nameKind: string | null;
      status: string;
      aiGenerated: boolean;
      metadata: Record<string, unknown>;
      revokedAt: string | null;
    };
  }[];
}
interface Overview {
  revisionTotal: number;
  tariffs: AdminTariff[];
  revisions: Revision[];
  /** `current`: the release learners are served now (always listed, even if older than 20). */
  releases: { id: string; internal: boolean; current: boolean; items: { revisionId: string }[] }[];
  scenarios: {
    id: string;
    revisionId: string;
    status: string;
    data: Record<string, unknown>;
    tariffId: string | null;
  }[];
  audit: { id: string; action: string; at: string; targetId: string }[];
}
/** The overview for a query, always with the revision on screen, which the query may not find. */
async function fetchOverview(query: string, open?: Revision): Promise<Overview> {
  const read = (q: string) => api<Overview>('/admin/overview?q=' + encodeURIComponent(q));
  const found = await read(query);
  if (!open || found.revisions.some((r) => r.id === open.id)) return found;
  const own = await read(String(open.data.externalId)).catch(() => null);
  const fresh = own?.revisions.find((r) => r.id === open.id) ?? open;
  return { ...found, revisions: [fresh, ...found.revisions] };
}
/** Where an action on the open revision says how it went: beside its button. */
type Place = 'save' | 'review' | 'clone';
interface Result {
  at: Place;
  error?: string;
  lines?: string[];
}
function ActionNote({
  at,
  result,
  unsaved = false,
}: {
  at: Place;
  result: Result | null;
  unsaved?: boolean;
}) {
  const { error, lines = [] } = result?.at === at ? result : {};
  // "Đã lưu." is not true of what was typed since; what the save dropped still is.
  const said = unsaved ? ['Có thay đổi chưa lưu.', ...lines.slice(1)] : lines;
  return (
    <>
      {error && (
        <div role="alert" className="notice action-error">
          {error}
        </div>
      )}
      <div role="status" className={`action-note ${at}-note`}>
        {said.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    </>
  );
}
export function Admin() {
  const [data, setData] = useState<Overview | null>(null),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [csv, setCsv] = useState(''),
    // As loaded from a file or the template, or as imported: only typing on top can be lost.
    [keptCsv, setKeptCsv] = useState(''),
    [preview, setPreview] = useState<{
      count: number;
      errors: { row: number; message: string }[];
    } | null>(null),
    [revisionQuery, setRevisionQuery] = useState(''),
    [selected, setSelected] = useState(''),
    [edit, setEdit] = useState(''),
    [busy, setBusy] = useState(false),
    [checked, setChecked] = useState<string[]>([]),
    [result, setResult] = useState<Result | null>(null);
  const running = useRef(false);
  const revision = data?.revisions.find((r) => r.id === selected);
  // What is on screen now, for requests that end after the render that sent them.
  const now = useRef({ revision, revisionQuery });
  useEffect(() => {
    now.current = { revision, revisionQuery };
  });
  const load = useCallback(async (query: string, open?: Revision) => {
    const next = await fetchOverview(query, open);
    const shown = now.current.revision;
    // Another revision may have been opened while this was loading.
    const lost = shown && !next.revisions.some((r) => r.id === shown.id);
    setData(lost ? { ...next, revisions: [shown, ...next.revisions] } : next);
    return next;
  }, []);
  // Later refreshes use the search box as it stands; the first load has no query yet.
  const refresh = (open = now.current.revision) =>
    load(now.current.revisionQuery, open).catch((e) => setError(e.message));
  useEffect(() => {
    load('').catch((e) => setError(e.message));
  }, [load]);
  function clearMessages() {
    setError('');
    setMessage('');
    setResult(null);
  }
  async function act(path: string, body: unknown = {}) {
    setBusy(true);
    clearMessages();
    try {
      await api(path, body);
      setMessage('Đã lưu.');
      await refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const typed: Record<string, unknown> = JSON.parse(edit || '{}');
  // Same as "saving would make a new revision": an empty row is nothing to lose.
  const unsaved = !!revision && !sameData(settleTrade(typed, revision.data), revision.data);
  // The upload form goes when no revision is open; another one keeps its text.
  const uploadUnsaved = useRef(false);
  const mayLeave = (closing = false) =>
    !(unsaved || (closing && uploadUnsaved.current)) || confirm(LEAVE);
  useLeaveGuard(unsaved || (!!csv && csv !== keptCsv), LEAVE);
  function open(next: Revision | undefined) {
    setResult(null);
    setSelected(next?.id ?? '');
    setEdit(next ? JSON.stringify(next.data) : '');
  }
  /** Runs one action on the open revision; how it went is said beside its button. */
  async function run(at: Place, action: () => Promise<string[]>) {
    // A second click can come before the button is disabled, and the API refuses a repeat.
    if (running.current) return;
    running.current = true;
    setBusy(true);
    clearMessages();
    try {
      setResult({ at, lines: await action() });
    } catch (e) {
      setResult({ at, error: (e as Error).message });
      // Someone was faster, for example with a newer revision: list it, so that it can be opened.
      if (e instanceof ApiError && e.status === 409)
        await load(revisionQuery, now.current.revision).catch(() => {});
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  /** Opens the revision just made. `text`: the form as it was sent; what was typed since stays. */
  async function openNew(next: Revision, text: string) {
    // `next` stands in until the list is loaded again, or if it cannot be.
    setData((d) => d && { ...d, revisions: [next, ...d.revisions] });
    setSelected(next.id);
    const list = await refresh(next);
    const stored = (list?.revisions.find((r) => r.id === next.id) ?? next).data;
    setEdit((current) => (current === text ? JSON.stringify(stored) : current));
  }
  const save = (from: Revision) =>
    run('save', async () => {
      const item = settleTrade(typed, from.data);
      const text = JSON.stringify(item);
      // On screen too, so that a row number in the answer is the one the editor sees.
      setEdit(text);
      const saved = await api<SavedItem>('/admin/items', { item, fromRevisionId: from.id });
      const hasCases = !!data?.scenarios.some((s) => s.revisionId === from.id);
      const lines = saveReport(saved, item, from.data, hasCases);
      if (!saved.id || saved.id === from.id) {
        await refresh();
        return lines;
      }
      const gone = (a: Revision['media'][number]['asset']) =>
        saved.dropped?.some((d) =>
          d.kind === 'photo'
            ? a.role === 'identification'
            : a.role === 'pronunciation' && a.nameKind === d.nameKind,
        );
      await openNew(
        {
          ...from,
          id: saved.id,
          version: from.version + 1,
          status: 'draft',
          data: item,
          media: from.media.filter((m) => !gone(m.asset)),
        },
        text,
      );
      return lines;
    });
  const review = (from: Revision, step: 'submit' | 'approve', body: object = {}) =>
    run('review', async () => {
      await api(`/admin/revisions/${from.id}/${step}`, body);
      await refresh();
      return [step === 'submit' ? 'Đã gửi duyệt.' : 'Đã duyệt nội dung.'];
    });
  const clone = (from: Revision) =>
    run('clone', async () => {
      const made = await api<{ id: string }>(`/admin/revisions/${from.id}/clone`, {});
      await openNew({ ...from, id: made.id, version: from.version + 1, status: 'draft' }, edit);
      return ['Đã tạo và mở bản nháp mới.'];
    });
  const extras = extraRows(revision?.data);
  const forms = useMemo(() => tradeForms((data?.revisions ?? []).map((r) => r.data)), [data]);
  return (
    <div className="pilot-admin">
      <h1>Biên tập và xuất bản</h1>
      <p>
        Nội dung nháp không tự xuất hiện cho người học. Duyệt nội dung và quyền media là hai việc
        riêng.
      </p>
      {error && (
        <div role="alert" className="notice">
          {error}
        </div>
      )}
      {message && <p role="status">{message}</p>}
      <section>
        <h2>Nhập danh mục CSV</h2>
        <p>
          UTF-8, tối đa 2 MiB / 2.000 dòng. Xem lỗi trước khi nhập; có lỗi thì không ghi dòng nào.
        </p>
        <button
          className="btn secondary"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void api<{ csv: string }>('/admin/csv-template')
              .then((d) => {
                setCsv(d.csv);
                setKeptCsv(d.csv);
                setPreview(null);
              })
              .catch((e) => setError(e.message))
              .finally(() => setBusy(false));
          }}
        >
          Lấy mẫu CSV
        </button>
        <label>
          Chọn file CSV
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > 2097152) {
                setError('CSV tối đa 2 MiB.');
                return;
              }
              void file.text().then((read) => {
                // As the text box gives it back.
                const text = read.replace(/\r\n?/g, '\n');
                setCsv(text);
                setKeptCsv(text);
                setPreview(null);
              });
            }}
          />
        </label>
        <label>
          Nội dung CSV
          <textarea
            rows={7}
            disabled={busy}
            value={csv}
            onChange={(e) => {
              setCsv(e.target.value);
              setPreview(null);
            }}
          />
        </label>
        <div className="pilot-actions">
          <button
            className="btn secondary"
            disabled={busy || !csv}
            onClick={() => {
              setError('');
              setBusy(true);
              void api<{ count: number; errors: { row: number; message: string }[] }>(
                '/admin/import/preview',
                { csv },
              )
                .then(setPreview)
                .catch((e) => setError(e.message))
                .finally(() => setBusy(false));
            }}
          >
            Xem trước lỗi
          </button>
          <button
            className="btn primary"
            disabled={busy || !preview || preview.errors.length > 0}
            onClick={() => void act('/admin/import', { csv }).then((ok) => ok && setKeptCsv(csv))}
          >
            Nhập nháp
          </button>
        </div>
        {preview && (
          <div role="status">
            <p>
              {preview.count} dòng · {preview.errors.length} lỗi
            </p>
            <ul>
              {preview.errors.map((e) => (
                <li key={e.row}>
                  Dòng {e.row}: {e.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      <section>
        <h2>Revision và media</h2>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!mayLeave(true)) return;
            open(undefined);
            setBusy(true);
            void load(revisionQuery)
              .catch((e) => setError(e.message))
              .finally(() => setBusy(false));
          }}
        >
          <label>
            Tìm revision theo ID hoặc tên
            <input
              type="search"
              maxLength={100}
              value={revisionQuery}
              disabled={busy}
              onChange={(event) => setRevisionQuery(event.target.value)}
            />
          </label>
          <button className="btn secondary" disabled={busy}>
            Tìm revision
          </button>
        </form>
        <p>
          {data?.revisionTotal ?? 0} revision · Hiện tối đa 100 bản mới nhất, dùng tìm kiếm để mở
          bản cũ.
        </p>
        <label className="select-label">
          Chọn revision
          <select
            value={selected}
            disabled={busy}
            onChange={(e) => {
              if (mayLeave(!e.target.value))
                open(data?.revisions.find((r) => r.id === e.target.value));
            }}
          >
            <option value="">Chọn mục</option>
            {data?.revisions.map((r) => (
              <option key={r.id} value={r.id}>
                {String(r.data.vi)} · v{r.version} · {r.status}
              </option>
            ))}
          </select>
        </label>
        {revision && (
          <>
            <div className="pilot-edit-fields">
              {(
                [
                  ['vi', 'Tên Việt'],
                  ['en', 'Tên Anh'],
                  ['ja', 'Tên Nhật'],
                  ['scientific', 'Tên khoa học (để trống nếu chưa rõ)'],
                  ['sku', 'Mã SKU'],
                  ['group', 'Nhóm thương mại'],
                  ['source', 'Nguồn tên gọi'],
                  ['identification', 'Dấu hiệu nhận biết'],
                  ['note', 'Lưu ý thương mại'],
                ] as const
              ).map(([field, label]) => (
                <label key={field}>
                  {label}
                  <input
                    value={String((edit ? JSON.parse(edit) : {})[field] ?? '')}
                    onChange={(e) =>
                      setEdit(JSON.stringify({ ...JSON.parse(edit), [field]: e.target.value }))
                    }
                  />
                </label>
              ))}
              <label>
                Bí danh tìm kiếm, cách nhau bằng dấu |
                <input
                  value={(JSON.parse(edit || '{}').aliases ?? []).join(' | ')}
                  onChange={(e) =>
                    setEdit(
                      JSON.stringify({
                        ...JSON.parse(edit),
                        aliases: e.target.value
                          .split('|')
                          .map((v) => v.trim())
                          .filter(Boolean),
                      }),
                    )
                  }
                />
              </label>
              <label>
                Dạng hàng, cách nhau bằng dấu |
                <input
                  value={(JSON.parse(edit || '{}').forms ?? []).join(' | ')}
                  onChange={(e) =>
                    setEdit(
                      JSON.stringify({
                        ...JSON.parse(edit),
                        forms: e.target.value
                          .split('|')
                          .map((v) => v.trim())
                          .filter(Boolean),
                      }),
                    )
                  }
                />
              </label>
              {(
                [
                  ['en', 'Hướng dẫn đọc Anh / IPA theo giọng'],
                  ['ja', 'Kana / romaji Nhật'],
                  ['scientific', 'Quy ước đọc tên khoa học'],
                ] as const
              ).map(([field, label]) => (
                <label key={field}>
                  {label}
                  <input
                    value={String(JSON.parse(edit || '{}').pronunciation?.[field] ?? '')}
                    onChange={(e) => {
                      const data = JSON.parse(edit);
                      setEdit(
                        JSON.stringify({
                          ...data,
                          pronunciation: { ...data.pronunciation, [field]: e.target.value },
                        }),
                      );
                    }}
                  />
                </label>
              ))}
            </div>
            <TradeFields
              data={typed}
              forms={forms}
              revisionId={revision.id}
              onChange={(next) => setEdit(JSON.stringify(next))}
            />
            {extras.length > 0 && (
              <dl className="pilot-extra-fields">
                {extras.map((row) => (
                  <div key={row.label}>
                    <dt>{row.label}</dt>
                    <dd>
                      {row.value}
                      {row.unsourced && (
                        <small className="pilot-unsourced">
                          {' '}
                          Chưa có nguồn — không hiển thị cho người học
                        </small>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <button className="btn secondary" disabled={busy} onClick={() => void save(revision)}>
              Lưu revision nháp mới
            </button>
            <ActionNote at="save" result={result} unsaved={unsaved} />
            <div className="pilot-actions">
              <button
                className="btn secondary"
                disabled={busy || unsaved || revision.status !== 'draft'}
                onClick={() => void review(revision, 'submit')}
              >
                Gửi duyệt
              </button>
              <TradeApproval
                key={revision.id}
                data={revision.data}
                inReview={revision.status === 'review'}
                busy={busy}
                unsaved={unsaved}
                onApprove={(body) => void review(revision, 'approve', body)}
              />
            </div>
            <ActionNote at="review" result={result} />
            <button
              className="btn secondary"
              disabled={busy}
              onClick={() => {
                if (mayLeave()) void clone(revision);
              }}
            >
              Tạo nháp mới để thay ảnh/audio
            </button>
            <ActionNote at="clone" result={result} />
            <Upload
              revisionId={revision.id}
              disabled={revision.status !== 'draft'}
              refresh={() => refresh()}
              unsavedRef={uploadUnsaved}
            />
            <div className="pilot-admin-media">
              {revision.media.map(({ asset: a }) => (
                <article key={a.id}>
                  {a.role === 'pronunciation' ? (
                    <Pronunciation id={a.id} />
                  ) : (
                    <SignedImage id={a.id} thumbnail />
                  )}
                  <p>
                    {a.role} · {a.nameKind} · {a.status}
                    {a.revokedAt ? ' · Đã thu hồi' : ''}
                  </p>
                  <p>
                    {String(a.metadata.credit ?? '')} · {String(a.metadata.rights ?? '')}
                  </p>
                  <details>
                    <summary>Nguồn</summary>
                    {String(a.metadata.source ?? '')}
                  </details>
                  <button
                    className="btn secondary"
                    disabled={busy || !!a.revokedAt || a.status === 'approved'}
                    onClick={() => {
                      if (
                        confirm(
                          a.role === 'identification'
                            ? 'Xác nhận đã đối chiếu đúng loài, đủ dấu hiệu nhận diện và quyền sử dụng cho bài chấm điểm?'
                            : 'Xác nhận đã kiểm nội dung và quyền sử dụng media?',
                        )
                      )
                        void act(`/admin/media/${a.id}/approve`, {
                          confirmIdentification: a.role === 'identification',
                        });
                    }}
                  >
                    Duyệt media
                  </button>
                  <button
                    className="btn secondary"
                    disabled={busy || !!a.revokedAt}
                    onClick={() => {
                      if (
                        confirm(
                          'Thu hồi media này? Phiên cũ sẽ bỏ qua không phạt, URL đã ký còn sống đến khi hết TTL.',
                        )
                      )
                        void act(`/admin/media/${a.id}/revoke`);
                    }}
                  >
                    Thu hồi
                  </button>
                </article>
              ))}
            </div>
          </>
        )}
      </section>
      <section>
        <h2>Xuất bản một bộ revision</h2>
        <p>
          Chọn tối đa một revision mỗi mục. Bộ public phải qua cổng tên, ảnh identification và HS;
          không tự coi seed nội bộ là đã duyệt.
        </p>
        <div className="pilot-release-items">
          {data?.revisions.map((r) => (
            <label key={r.id}>
              <input
                type="checkbox"
                checked={checked.includes(r.id)}
                onChange={(e) =>
                  setChecked(
                    e.target.checked ? [...checked, r.id] : checked.filter((id) => id !== r.id),
                  )
                }
              />
              {String(r.data.vi)} · v{r.version} · {r.status}
            </label>
          ))}
        </div>
        <div className="pilot-actions">
          <button
            className="btn primary"
            disabled={busy || !checked.length}
            onClick={() => void act('/admin/releases', { revisionIds: checked, internal: false })}
          >
            Xuất bản bộ đã duyệt
          </button>
          <button
            className="btn secondary"
            disabled={busy || !checked.length}
            onClick={() => {
              if (
                confirm(
                  'Chỉ xuất bản cho phạm vi kỹ thuật nội bộ, không đánh dấu nội dung đã duyệt?',
                )
              )
                void act('/admin/releases', { revisionIds: checked, internal: true });
            }}
          >
            Xuất bản thử nội bộ
          </button>
        </div>
        <h3>Lịch sử release</h3>
        {data?.releases.map((r) => (
          <p key={r.id}>
            {r.id.slice(0, 8)} · {r.internal ? 'Nội bộ' : 'Đã duyệt'} · {r.items.length} mục
            {r.current && ' · Hiện hành'}{' '}
            <button
              className="pilot-text-button"
              disabled={busy}
              onClick={() => {
                if (confirm('Đổi bộ hiện hành về release này? Phiên đang chơi vẫn pin đề cũ.'))
                  void act(`/admin/releases/${r.id}/rollback`);
              }}
            >
              Quay về bộ này
            </button>
          </p>
        ))}
      </section>
      <HsAdmin
        revisionId={revision?.id}
        tariffs={data?.tariffs ?? []}
        scenarios={data?.scenarios ?? []}
        refresh={() => refresh()}
      />
      <section>
        <h2>Nhật ký thay đổi</h2>
        {data?.audit.map((a) => (
          <p key={a.id}>
            {new Date(a.at).toLocaleString('vi-VN')} · {a.action} · {a.targetId.slice(0, 8)}
          </p>
        ))}
      </section>
    </div>
  );
}
function Upload({
  revisionId,
  disabled,
  refresh,
  unsavedRef,
}: {
  revisionId: string;
  disabled: boolean;
  refresh: () => Promise<unknown>;
  unsavedRef: RefObject<boolean>;
}) {
  const [file, setFile] = useState<File | null>(null),
    [role, setRole] = useState('profile'),
    [kind, setKind] = useState('en'),
    [source, setSource] = useState(''),
    [credit, setCredit] = useState(''),
    [rights, setRights] = useState(''),
    [ai, setAi] = useState(false),
    [originalId, setOriginalId] = useState(''),
    [locale, setLocale] = useState(''),
    [voice, setVoice] = useState(''),
    [spokenLabel, setSpokenLabel] = useState(''),
    [readingConvention, setReadingConvention] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const [unsaved, stored] = useUnsaved([
    source,
    credit,
    rights,
    originalId,
    locale,
    voice,
    spokenLabel,
    readingConvention,
  ]);
  useEffect(() => {
    unsavedRef.current = unsaved;
    return () => {
      unsavedRef.current = false;
    };
  }, [unsaved, unsavedRef]);
  return (
    <form
      className="pilot-upload"
      onSubmit={(e) => {
        e.preventDefault();
        if (!file) return;
        setBusy(true);
        setMessage('');
        const body = new FormData();
        body.append('file', file);
        body.append('source', source);
        body.append('credit', credit);
        body.append('rights', rights);
        body.append('role', role);
        body.append('aiGenerated', String(ai));
        if (originalId) body.append('originalImageId', originalId);
        if (role === 'pronunciation') {
          body.append('nameKind', kind);
          body.append('locale', locale);
          body.append('voice', voice);
          body.append('spokenLabel', spokenLabel);
          body.append('readingConvention', readingConvention);
        }
        void api(`/admin/revisions/${revisionId}/media`, body)
          .then(() => {
            setMessage('Đã upload nháp, chưa duyệt.');
            stored();
            return refresh();
          })
          .catch((e) => {
            setMessage(e.message);
            // There is a newer revision: list it, so that it can be opened.
            if (e instanceof ApiError && e.status === 409) return refresh();
          })
          .finally(() => setBusy(false));
      }}
    >
      <h3>Thêm ảnh / bản thu vào nháp</h3>
      <fieldset disabled={disabled || busy}>
        <label>
          File
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,audio/mpeg"
            required
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <label className="select-label">
          Vai trò
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="profile">Ảnh hồ sơ</option>
            <option value="identification">Ảnh nhận diện chấm điểm</option>
            <option value="product">Ảnh dạng hàng</option>
            <option value="pronunciation">Bản thu phát âm</option>
            <option value="illustration">Minh họa</option>
          </select>
        </label>
        {role === 'pronunciation' && (
          <label className="select-label">
            Ngôn ngữ
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="en">Anh</option>
              <option value="ja">Nhật</option>
              <option value="scientific">Khoa học</option>
            </select>
          </label>
        )}
        {role === 'identification' && (
          <label>
            ID ảnh gốc (giữ cùng ID cho các crop của cùng ảnh)
            <input required value={originalId} onChange={(e) => setOriginalId(e.target.value)} />
          </label>
        )}
        {role === 'pronunciation' && (
          <>
            <label>
              Tên được đọc trong bản thu
              <input
                value={spokenLabel}
                onChange={(e) => setSpokenLabel(e.target.value)}
                required
              />
            </label>
            <label>
              Ngôn ngữ / vùng giọng (ví dụ en-US, ja-JP)
              <input value={locale} onChange={(e) => setLocale(e.target.value)} required />
            </label>
            <label>
              Người đọc / giọng đọc
              <input value={voice} onChange={(e) => setVoice(e.target.value)} required />
            </label>
            {kind === 'scientific' && (
              <label>
                Quy ước đọc tên khoa học của bộ
                <textarea
                  value={readingConvention}
                  onChange={(e) => setReadingConvention(e.target.value)}
                  required
                />
              </label>
            )}
          </>
        )}
        <label>
          Nguồn / bằng chứng
          <input required value={source} onChange={(e) => setSource(e.target.value)} />
        </label>
        <label>
          Tác giả / credit
          <input required value={credit} onChange={(e) => setCredit(e.target.value)} />
        </label>
        <label>
          Quyền sử dụng
          <input required value={rights} onChange={(e) => setRights(e.target.value)} />
        </label>
        <label>
          <input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} />
          Do AI tạo
        </label>
        <button className="btn secondary" type="submit">
          Upload nháp
        </button>
      </fieldset>
      <p role="status">{message}</p>
    </form>
  );
}
