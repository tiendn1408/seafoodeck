import { useState } from 'react';
import { plainDay } from '@web/learner/TradeFacts';
import { codeRows, hasTrade, isRecord, rowOf, shown, type Data } from './trade';

const STATUS: Record<string, string> = {
  listed: 'Có trong danh mục',
  not_listed: 'Không có trong danh mục',
};
const day = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? plainDay(v) : v);

function CitesRow({ cites }: { cites: unknown }) {
  if (!isRecord(cites)) return <p>CITES: Chưa kiểm</p>;
  const { status, appendix, checkedAt, source, note } = cites;
  return (
    <>
      <p>
        <strong>
          CITES: {STATUS[shown(status)] ?? shown(status)}
          {shown(appendix) && `, Phụ lục ${shown(appendix)}`}
        </strong>
        , đối chiếu ngày {day(shown(checkedAt))}
      </p>
      <p>Nguồn: {shown(source)}</p>
      {shown(note) && <p>Ghi chú: {shown(note)}</p>}
    </>
  );
}

/**
 * "Duyệt nội dung". With codes or a CITES record it lists the stored rows and needs a tick. Give
 * it the revision as `key`: the tick is for one revision only.
 */
export function TradeApproval({
  data,
  inReview,
  busy,
  unsaved,
  onApprove,
}: {
  data: Data;
  inReview: boolean;
  busy: boolean;
  /** The form holds changes that this approval would not cover. */
  unsaved: boolean;
  onApprove: (body: { tradeConfirmed?: true }) => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const trade = hasTrade(data);
  return (
    <>
      {trade && inReview && (
        <div className="trade-approval">
          <h3>Mã HS và CITES đã lưu trong bản này</h3>
          <ul>
            {codeRows(data)
              .map(rowOf)
              .map((row, i) => (
                <li key={i}>
                  <p>
                    <strong>
                      {shown(row.form)}: {shown(row.hs6)}
                    </strong>
                  </p>
                  <p>Nguồn: {shown(row.source)}</p>
                </li>
              ))}
            <li>
              <CitesRow cites={data.cites} />
            </li>
          </ul>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              disabled={unsaved}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Tôi đã đối chiếu mã HS và CITES với nguồn
          </label>
        </div>
      )}
      <button
        className="btn secondary"
        disabled={busy || unsaved || !inReview || (trade && !confirmed)}
        onClick={() => onApprove(trade ? { tradeConfirmed: true } : {})}
      >
        Duyệt nội dung
      </button>
    </>
  );
}
