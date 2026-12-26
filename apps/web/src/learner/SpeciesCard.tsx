import type { CSSProperties, ReactNode } from 'react';
import type { CatalogItem } from '../pilot/api';
import { SignedImage } from '../pilot/Media';
import { groupTone } from './groups';
import { MissingPhoto } from './MissingPhoto';
import { CitesTag, DraftNote, isListed } from './TradeFacts';
import './species-card.css';

export type SpeciesCardItem = {
  revisionId: string;
  vi: string;
  scientific: string;
  taxonomicGroup: string | null | undefined;
  imageId: string | null;
} & Pick<CatalogItem, 'cites' | 'tradeReviewed'>;

/**
 * A species as a card: photo shown whole (object-fit: contain), Vietnamese name, italic
 * scientific name and a group tag. The name is the link (stretched over the card) so the
 * photo's own retry button never ends up nested inside another control.
 */
export function SpeciesCard({
  item,
  variant,
  style,
  href = '#profile/' + item.revisionId,
  sub,
  aside,
}: {
  item: SpeciesCardItem;
  variant: 'float' | 'row' | 'tile';
  style?: CSSProperties;
  /** Profile link; defaults to the revision id. */
  href?: string;
  /** Extra lines under the scientific name (e.g. "English · 日本語", review schedule). */
  sub?: ReactNode;
  /** Trailing data indicator (e.g. mastery scales). */
  aside?: ReactNode;
}) {
  const tone = groupTone(item.taxonomicGroup);
  const group = <span className="species-card-tag">{tone.label}</span>;
  return (
    <article
      className={`species-card species-card--${variant}`}
      data-group={tone.key}
      style={
        {
          '--tone': tone.css,
          '--tone-ink': `var(--group-${tone.key}-ink)`,
          ...style,
        } as CSSProperties
      }
    >
      <div className="species-card-photo">
        {item.imageId ? <SignedImage id={item.imageId} thumbnail /> : <MissingPhoto />}
      </div>
      <div className="species-card-copy">
        {isListed(item) ? (
          <>
            <span className="species-card-tags">
              {group}
              <CitesTag item={item} />
            </span>
            <DraftNote reviewed={item.tradeReviewed} />
          </>
        ) : (
          group
        )}
        <a className="species-card-name" href={href}>
          {item.vi}
        </a>
        <i className="species-card-sci" lang="la">
          {item.scientific}
        </i>
        {sub}
      </div>
      {aside && <div className="species-card-aside">{aside}</div>}
    </article>
  );
}
