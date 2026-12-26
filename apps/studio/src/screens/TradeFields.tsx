import { useEffect, useId, useRef } from 'react';
import { vnToday } from '@web/learner/daily/day';
import { codeRows, isRecord, rowOf, shown, type Data } from './trade';

/**
 * HS codes by product form, the CITES record and the Japanese trade name of one species. A
 * half-filled row stays as typed; only saving tidies (`settleTrade`).
 */
export function TradeFields({
  data,
  forms,
  revisionId,
  onChange,
}: {
  data: Data;
  /** Product forms to suggest. */
  forms: string[];
  /** The revision being edited. */
  revisionId: string;
  onChange: (next: Data) => void;
}) {
  const id = useId();
  const addRef = useRef<HTMLButtonElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const added = useRef(false);
  // The record as last typed, for an editor who comes back from "Chưa kiểm".
  const typed = useRef<Data>({});
  useEffect(() => {
    typed.current = {};
  }, [revisionId]);
  const rows = codeRows(data);
  const cites = isRecord(data.cites) ? data.cites : null;
  const status = cites ? shown(cites.status) : '';
  useEffect(() => {
    if (!added.current) return;
    added.current = false;
    rowsRef.current?.querySelector<HTMLInputElement>('.trade-row:last-child input')?.focus();
  }, [rows.length]);

  const set = (key: string, value: unknown) => onChange({ ...data, [key]: value });
  const setRow = (at: number, field: string, value: string) =>
    set(
      'hsForms',
      rows.map((row, i) => (i === at ? { ...rowOf(row), [field]: value } : row)),
    );
  const setCites = (field: string, value: string) => set('cites', { ...cites, [field]: value });
  function setStatus(next: string) {
    typed.current = { ...typed.current, ...cites };
    if (!next) {
      const rest = { ...data };
      delete rest.cites;
      return onChange(rest);
    }
    const { appendix, ...kept } = typed.current;
    set('cites', {
      ...kept,
      status: next,
      ...(next === 'listed' && appendix !== undefined ? { appendix } : {}),
      source: shown(kept.source),
      checkedAt: shown(kept.checkedAt) || vnToday(),
    });
  }

  return (
    <div className="trade-fields">
      <fieldset>
        <legend>Mã HS theo dạng hàng</legend>
        <p>
          Mỗi dòng là một dạng hàng và mã 6 số của dạng đó. Người học thấy bảng này trong hồ sơ
          loài, và mã được dùng để ra câu hỏi.
        </p>
        <datalist id={id + 'forms'}>
          {forms.map((form) => (
            <option key={form} value={form} />
          ))}
        </datalist>
        <div ref={rowsRef}>
          {rows.map(rowOf).map((row, i) => (
            <div key={i} className="trade-row" role="group" aria-label={`Dòng ${i + 1}`}>
              <strong aria-hidden="true">Dòng {i + 1}</strong>
              <label>
                Dạng hàng (ví dụ Phi lê đông lạnh)
                <input
                  list={id + 'forms'}
                  value={shown(row.form)}
                  onChange={(e) => setRow(i, 'form', e.target.value)}
                />
              </label>
              <label>
                Mã HS 6 số (ví dụ 0304.87)
                <input
                  autoComplete="off"
                  value={shown(row.hs6)}
                  onChange={(e) => setRow(i, 'hs6', e.target.value)}
                />
              </label>
              <label className="trade-wide">
                Nguồn: danh mục nào, mã đó ghi gì (ví dụ HS 2022, 0304.87: Tunas)
                <textarea
                  rows={2}
                  value={shown(row.source)}
                  onChange={(e) => setRow(i, 'source', e.target.value)}
                />
              </label>
              <button
                type="button"
                className="btn secondary"
                aria-label={`Xóa dòng ${i + 1}`}
                onClick={() => {
                  set(
                    'hsForms',
                    rows.filter((_, at) => at !== i),
                  );
                  addRef.current?.focus();
                }}
              >
                Xóa dòng
              </button>
            </div>
          ))}
        </div>
        <button
          ref={addRef}
          type="button"
          className="btn secondary"
          onClick={() => {
            added.current = true;
            set('hsForms', [...rows, { form: '', hs6: '', source: '' }]);
          }}
        >
          Thêm dạng hàng
        </button>
      </fieldset>
      <fieldset>
        <legend>CITES</legend>
        <div className="pilot-edit-fields">
          <label className="select-label">
            Tình trạng CITES
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Chưa kiểm</option>
              <option value="not_listed">Không có trong danh mục</option>
              <option value="listed">Có trong danh mục</option>
            </select>
          </label>
          {cites && status === 'listed' && (
            <label className="select-label">
              Phụ lục
              <select
                value={shown(cites.appendix)}
                onChange={(e) => setCites('appendix', e.target.value)}
              >
                <option value="">Chọn phụ lục</option>
                <option value="I">Phụ lục I</option>
                <option value="II">Phụ lục II</option>
                <option value="III">Phụ lục III</option>
              </select>
            </label>
          )}
          {cites && status && (
            <>
              <label>
                Ngày đối chiếu
                <input
                  type="date"
                  value={shown(cites.checkedAt)}
                  onChange={(e) => setCites('checkedAt', e.target.value)}
                />
              </label>
              <label className="trade-wide">
                Nguồn đối chiếu (ví dụ Quy định (EU) 2026/1383)
                <textarea
                  rows={2}
                  value={shown(cites.source)}
                  onChange={(e) => setCites('source', e.target.value)}
                />
              </label>
              <label className="trade-wide">
                Ghi chú cho người học (không bắt buộc)
                <textarea
                  rows={2}
                  value={shown(cites.note)}
                  onChange={(e) => setCites('note', e.target.value)}
                />
              </label>
            </>
          )}
        </div>
      </fieldset>
      <label>
        Tên thương mại Nhật (tên dùng khi mua bán, nếu khác tên Nhật ở trên)
        <input
          lang="ja"
          value={shown(data.jaTrade)}
          onChange={(e) => set('jaTrade', e.target.value)}
        />
      </label>
    </div>
  );
}
