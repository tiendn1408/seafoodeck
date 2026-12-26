import { useState } from 'react';
import type { ApiQuestion } from '../../../pilot/api';
import { SourceCredit } from '../SourceCredit';

/**
 * The photo of a quick question. An expired URL is refreshed once by itself; after that a
 * placeholder offers another try. `onLoaded` fires only for a photo that is really on screen, so
 * a broken one never starts the clock. In a code question the photo is an extra: its species is
 * named, and `source` is that of the code.
 */
export function QuickPhoto({
  q,
  onLoaded,
  onRefresh,
}: {
  q: ApiQuestion;
  onLoaded?: () => void;
  onRefresh: () => Promise<ApiQuestion | undefined>;
}) {
  const [url, setUrl] = useState(q.unavailable ? undefined : q.image?.url);
  const [generation, setGeneration] = useState(0);
  const [refreshed, setRefreshed] = useState(false);
  function reload(again: boolean) {
    setRefreshed(again);
    onRefresh()
      .then((fresh) => {
        setUrl(fresh?.unavailable ? undefined : fresh?.image?.url);
        setGeneration((n) => n + 1);
      })
      .catch(() => setUrl(undefined));
  }
  const source = q.type === 'code' ? q.result?.photoSource : q.result?.source;
  return (
    <figure className="quick-photo">
      {url ? (
        <img
          key={generation}
          src={url}
          alt={q.goods?.vi ?? 'Mẫu nguyên liệu cần nhận diện'}
          width="640"
          height="420"
          onLoad={onLoaded}
          onError={() => (refreshed ? setUrl(undefined) : reload(true))}
        />
      ) : (
        <div className="pilot-media-placeholder">
          <p>Ảnh chưa tải được hoặc đã thu hồi.</p>
          <button type="button" className="btn secondary" onClick={() => reload(false)}>
            Thử tải lại
          </button>
        </div>
      )}
      {url && source && (
        <figcaption>
          <SourceCredit source={source} />
        </figcaption>
      )}
    </figure>
  );
}
