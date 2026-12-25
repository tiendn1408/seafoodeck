import type { AskedName as Asked } from '../../../pilot/api';
import { KINDS } from '../board/board';

/** The name a question asks about, as its one heading: the language, the name, the question. */
export function AskedName({ asked }: { asked: Asked }) {
  const { name, lang } = KINDS[asked.lang];
  return (
    <h1 className="quick-asked">
      <span className="quick-asked-kind">{name}</span>{' '}
      <span className="quick-asked-name" lang={lang}>
        {asked.text}
      </span>{' '}
      <span>Đây là loài nào?</span>
    </h1>
  );
}
