import type { OtherNames as Names } from '../../../pilot/api';
import { htmlLang } from './quickRound';

/** Names in the other languages, sent by the server with a graded answer only. */
export function OtherNames({ names }: { names: Names | undefined }) {
  const parts = (['vi', 'en', 'ja', 'scientific'] as const).flatMap((kind) =>
    names?.[kind] ? [{ kind, text: names[kind] }] : [],
  );
  if (!parts.length) return null;
  return (
    <small className="quick-names">
      {parts.map(({ kind, text }, i) => (
        <span key={kind}>
          {i > 0 && ' · '}
          <span lang={htmlLang(kind)}>{text}</span>
        </span>
      ))}
    </small>
  );
}
