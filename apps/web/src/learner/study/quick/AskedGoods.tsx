import { useId } from 'react';
import type { Goods } from '../../../pilot/api';
import { DRAFT_NOTE } from '../../draftNote';

/** Shown with every code question once it is answered. */
export const CODE_NOTICE = 'Mã để học, không dùng khai báo.';

/**
 * What a code question asks about: the species, then its product form in the heading. The heading
 * takes the focus in place of the question's region, and is described by the species and the
 * draft note, so a screen reader says them all.
 */
export function AskedGoods({ goods }: { goods: Goods }) {
  const id = useId();
  const draftId = id + 'draft';
  return (
    <div className="quick-goods">
      <p id={id} className="quick-goods-species">
        <strong>{goods.vi}</strong> · <i lang="la">{goods.scientific}</i>
      </p>
      <h1
        data-focus-target=""
        tabIndex={-1}
        aria-describedby={goods.reviewed ? id : `${id} ${draftId}`}
      >
        {goods.form} vào mã nào?
      </h1>
      {!goods.reviewed && (
        <p id={draftId} className="quick-draft">
          {DRAFT_NOTE}
        </p>
      )}
    </div>
  );
}
