import { Check, Flag } from 'lucide-react';
import type { ApiQuestion } from '../../../pilot/api';
import { useMedia } from '../../useMedia';
import { KINDS, missedPairs, solvedName } from './board';

type Cell = { kind: keyof typeof KINDS; name: string; missed: boolean };

/** A name with how its first try went: an icon to see, words to hear. */
function Name({ kind, name, missed }: Cell) {
  const Mark = missed ? Flag : Check;
  return (
    <span className="name-cell" data-missed={missed ? '' : undefined}>
      <Mark size={18} aria-hidden="true" />
      <span>
        <span lang={KINDS[kind].lang}>{name}</span>
        <span className="study-visually-hidden">
          {missed ? ', chưa đúng lần đầu' : ', đúng lần đầu'}
        </span>
      </span>
    </span>
  );
}

/**
 * The four names of every species of a finished match round: a table from 900px, below that one
 * block per species. `notes` says when each species (by Vietnamese name) comes back.
 */
export function BoardTable({ legs, notes }: { legs: ApiQuestion[]; notes: Map<string, string> }) {
  const wide = useMedia('(min-width: 900px)');
  const missed = legs.map((leg) => new Set(missedPairs(leg).map((m) => m.left)));
  // Every leg lists the same species in the same order.
  const rows = (legs[0].left ?? []).map((o) => ({
    id: o.id,
    // Notes are joined by the Vietnamese label: it is unique within a round, and left ids are not item ids.
    head: (
      <>
        <strong>{o.label}</strong> <small className="name-note">{notes.get(o.label)}</small>
      </>
    ),
    cells: legs.map((leg, i): Cell => {
      const { kind } = leg.board!;
      return { kind, name: solvedName(leg, o.id), missed: missed[i].has(o.id) };
    }),
  }));
  return (
    <>
      <h2 className="haul-heading" id="name-table-title">
        Bảng 4 tên
      </h2>
      {wide ? (
        <table className="name-table" aria-labelledby="name-table-title">
          <thead>
            <tr>
              <th scope="col">Tên Việt</th>
              {legs.map((leg) => (
                <th key={leg.id} scope="col">
                  {KINDS[leg.board!.kind].name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row">{r.head}</th>
                {r.cells.map((c) => (
                  <td key={c.kind}>
                    <Name {...c} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <ul className="name-blocks" aria-labelledby="name-table-title">
          {rows.map((r) => (
            <li key={r.id}>
              <p>{r.head}</p>
              <dl>
                {r.cells.map((c) => (
                  <div key={c.kind}>
                    <dt>{KINDS[c.kind].short}</dt>
                    <dd>
                      <Name {...c} />
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      )}
      {missed.some((m) => m.size > 0) && (
        <p className="name-legend" aria-hidden="true">
          <Flag size={16} /> Chưa đúng lần đầu
        </p>
      )}
    </>
  );
}
