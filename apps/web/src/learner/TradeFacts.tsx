import type { ReactNode } from 'react';
import type { CatalogItem, Cites, HsForm } from '../pilot/api';
import { DRAFT_NOTE } from './draftNote';
import './trade-facts.css';

/** YYYY-MM-DD as d/m/yyyy. Not through a Date, which can land on the day before. */
export function plainDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return `${date}/${month}/${year}`;
}

/** What shows whether a species is listed; its codes and record may still be a draft. */
type TradeItem = Pick<CatalogItem, 'cites' | 'tradeReviewed'>;
const appendixOf = (cites: Cites) => `CITES Phụ lục ${cites.appendix}`;
export const isListed = (item: TradeItem) => item.cites?.status === 'listed';

export function DraftNote({ reviewed }: { reviewed: boolean | undefined }) {
  return reviewed === false ? <span className="trade-draft">{DRAFT_NOTE}</span> : null;
}

/** "CITES Phụ lục II" beside the group. Nothing for a species not listed or not checked. */
export function CitesTag({ item }: { item: TradeItem }) {
  if (!item.cites || !isListed(item)) return null;
  return <span className="cites-tag">{appendixOf(item.cites)}</span>;
}

function Source({ of, children }: { of?: string; children: ReactNode }) {
  return (
    <details className="trade-source">
      <summary>Nguồn{of && <span className="cover-sr"> {of}</span>}</summary>
      <p>{children}</p>
    </details>
  );
}

/** The codes of a species by product form. Rows of one form that disagree are all shown. */
export function HsTable({ rows, reviewed }: { rows: HsForm[]; reviewed?: boolean }) {
  return (
    <div className="trade-codes">
      <table>
        <caption>
          <div className="trade-head">
            <h2>Mã HS theo dạng hàng</h2>
            <DraftNote reviewed={reviewed} />
          </div>
        </caption>
        {rows.map((row, i) => (
          <tbody key={i}>
            <tr>
              <th scope="row">{row.form}</th>
              <td className="trade-code">{row.hs6}</td>
            </tr>
            <tr>
              <td colSpan={2}>
                <Source of={`mã ${row.hs6}`}>{row.source}</Source>
              </td>
            </tr>
          </tbody>
        ))}
      </table>
      <p className="trade-notice">Mã 6 số để học, không dùng khai báo hải quan.</p>
    </div>
  );
}

/** The CITES record. `null` is a species nobody has checked, never one that is not listed. */
export function CitesFacts({ cites, reviewed }: { cites: Cites | null; reviewed?: boolean }) {
  return (
    <div className="trade-cites">
      <div className="trade-head">
        <h2>CITES</h2>
        {cites && <DraftNote reviewed={reviewed} />}
      </div>
      {!cites ? (
        <p>Chưa kiểm CITES cho loài này.</p>
      ) : cites.status === 'listed' ? (
        <>
          <p>
            <strong>{appendixOf(cites)}</strong>
          </p>
          <p>
            {cites.appendix === 'I'
              ? 'Thường bị cấm buôn bán thương mại quốc tế.'
              : 'Buôn bán quốc tế cần giấy phép CITES.'}
          </p>
          <p>Đối chiếu ngày {plainDay(cites.checkedAt)}.</p>
        </>
      ) : (
        <>
          <p>Không có trong danh mục CITES khi đối chiếu ngày {plainDay(cites.checkedAt)}.</p>
          <p>Vẫn cần kiểm quy định của từng nước.</p>
        </>
      )}
      {cites?.note && <p>{cites.note}</p>}
      {cites && <Source of="CITES">{cites.source}</Source>}
    </div>
  );
}
