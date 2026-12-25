/**
 * "Luyện nghiệp vụ" for an API whose overview has no `practice` yet, as it was before groups.
 * To remove once every API sends it: this file, its use in Home.tsx and the old overview fields.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { BookOpen, Headphones, PackageCheck, ScanLine, Split, Tags } from 'lucide-react';
import {
  api,
  type CatalogItem,
  type CatalogOverview,
  type CatalogPage,
  type StartSession,
} from '../pilot/api';
import { pickVoice, type VoiceKind } from '../pilot/speechVoice';
import { useDeviceVoices } from '../pilot/useDeviceVoices';
import { ModeTile, PracticeHead } from './PracticeTiles';

const MODES = [
  {
    mode: 'flashcard',
    label: 'Flashcard tên loài',
    note: 'Tên Anh, Nhật và khoa học.',
    count: '3 loài, 9 thẻ',
    Icon: BookOpen,
  },
  {
    mode: 'match',
    label: 'Ghép tên thương mại',
    note: 'Nối đủ 4 tên của 5 loài.',
    count: '3 chặng',
    Icon: Tags,
  },
  {
    mode: 'image',
    label: 'Đoán hình nguyên liệu',
    note: 'Ảnh khác gốc. Có thể bỏ qua ảnh lỗi.',
    count: 'Tối đa 10 câu',
    Icon: ScanLine,
  },
  {
    mode: 'lookalike',
    label: 'Dễ nhầm',
    note: 'Đáp án đều là loài họ hàng.',
    count: 'Tối đa 10 câu',
    Icon: Split,
  },
  {
    mode: 'hs',
    label: 'HS theo dạng hàng',
    note: 'Đối chiếu quy cách, nhận biết dữ kiện còn thiếu.',
    count: '3 hồ sơ',
    Icon: PackageCheck,
  },
  {
    mode: 'listening',
    label: 'Nghe và chọn tên',
    note: 'Giọng máy đọc tên, chọn đúng tên.',
    count: 'Tối đa 10 câu',
    Icon: Headphones,
  },
] as const;

export function OldPractice({
  overview,
  pending,
  notice,
  onStart,
}: {
  overview: CatalogOverview;
  pending: boolean;
  notice?: ReactNode;
  onStart: StartSession;
}) {
  const [audioItems, setAudioItems] = useState<CatalogItem[]>([]),
    [revision, setRevision] = useState(''),
    [kind, setKind] = useState('en');
  const voices = useDeviceVoices();

  // Pronunciation media is not part of the overview; only "Nghe và chọn tên" needs it.
  useEffect(() => {
    const c = new AbortController();
    api<CatalogPage>('/catalog/items?learnable=true&limit=50', undefined, c.signal)
      .then((d) => setAudioItems(d.items))
      .catch(() => {});
    return () => c.abort();
  }, []);

  // Mirror the API: recordings with distinct media and distinct names in the chosen direction.
  const recordingMedia = new Set<string>();
  const recordingNames = new Set<string>();
  for (const i of audioItems) {
    const name = i.names
      .find((n) => n.kind === kind)
      ?.label.normalize('NFKC')
      .trim()
      .toLocaleLowerCase();
    const media = i.media.find(
      (m) =>
        m.role === 'pronunciation' &&
        m.nameKind === kind &&
        (overview.internal || m.approved) &&
        !recordingMedia.has(m.id),
    );
    if (!name || !media || recordingNames.has(name)) continue;
    recordingMedia.add(media.id);
    recordingNames.add(name);
  }
  const listening = recordingNames.size >= 3;
  const deviceVoice = !!pickVoice(kind as VoiceKind, voices);

  function start(mode: string) {
    // No species chosen: the server picks. Only listening asks for a language.
    void onStart(mode, {
      revisionId: revision || undefined,
      ...(mode === 'flashcard' ? { speciesCount: 3 } : {}),
      ...(mode === 'listening' ? { kind: kind as VoiceKind } : {}),
    });
  }

  return (
    <>
      <PracticeHead>
        <div className="home-pickers">
          <div className="home-picker">
            <label>
              <span>Học loài nào?</span>
              <select
                value={revision}
                aria-describedby="species-hint"
                onChange={(e) => setRevision(e.target.value)}
              >
                <option value="">Để app chọn</option>
                {overview.items.map((i) => (
                  <option key={i.revisionId} value={i.revisionId}>
                    {i.vi}
                  </option>
                ))}
              </select>
            </label>
            <p id="species-hint">Dùng cho Ghép tên và Flashcard.</p>
          </div>
          <div className="home-picker">
            <label>
              <span>Bài Nghe đọc tiếng gì?</span>
              <select value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="en">Tiếng Anh</option>
                <option value="ja">Tiếng Nhật</option>
                <option value="scientific">Tên khoa học</option>
              </select>
            </label>
          </div>
        </div>
      </PracticeHead>
      {notice}
      <div className="home-modes">
        {MODES.map(({ mode, label, note, count, Icon }) => {
          const unavailable =
            (mode === 'image' || mode === 'lookalike') && overview.imageQuizAvailable === false
              ? 'Cần thêm ảnh nhận diện để mở lượt.'
              : mode === 'lookalike' && overview.lookalikeAvailable === false
                ? 'Cần 3 loài có ảnh nhận diện, mỗi loài có 2 loài cùng họ.'
                : mode === 'hs' && overview.hsCases < 3
                  ? 'Cần thêm hồ sơ HS để mở lượt.'
                  : mode === 'listening' && overview.items.length < 3
                    ? 'Cần ít nhất 3 loài để mở lượt.'
                    : mode === 'listening' && !listening && !deviceVoice
                      ? 'Thiết bị chưa có giọng đọc cho ngôn ngữ này.'
                      : null;
          return (
            <ModeTile
              key={mode}
              mode={mode}
              label={label}
              Icon={Icon}
              pending={pending}
              open={!unavailable}
              note={unavailable ?? note}
              count={unavailable ? 'Chưa mở' : count}
              onStart={() => start(mode)}
            />
          );
        })}
      </div>
    </>
  );
}
