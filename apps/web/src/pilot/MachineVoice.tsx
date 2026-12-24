import { useEffect, useId, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { stopAudio } from './Media';
import { useDeviceVoices } from './useDeviceVoices';
import {
  cancelSpeech,
  pickVoice,
  speak,
  speechAvailable,
  speechText,
  warmUpVoice,
  type VoiceKind,
} from './speechVoice';

export function MachineVoice({
  kind,
  label,
  autoPlay,
  onStarted,
}: {
  kind: VoiceKind;
  label: string;
  /** Try once to speak by itself, as soon as the voice is available; a refusal stays silent. */
  autoPlay?: boolean;
  /** Called once per label when speech really starts (not on press); never after unmount. */
  onStarted?: () => void;
}) {
  const voices = useDeviceVoices();
  const [slow, setSlow] = useState(false);
  const key = `${kind}|${label}`;
  const [shown, setShown] = useState({ key, text: '' });
  const status = shown.key === key ? shown.text : '';
  const setStatus = (text: string) => setShown({ key, text });
  const run = useRef(0);
  const labelId = useId();
  const onStartedRef = useRef(onStarted);
  // The key whose automatic attempt was made / whose start was reported.
  const tried = useRef('');
  const started = useRef('');
  const available = speechAvailable() && !!speechText(kind, label) && !!pickVoice(kind, voices);
  const playRef = useRef<(auto: boolean) => void>(() => {});
  useEffect(() => {
    if (!speechAvailable()) return;
    const warm = () => warmUpVoice(kind);
    document.addEventListener('pointerdown', warm, { once: true });
    return () => document.removeEventListener('pointerdown', warm);
  }, [kind]);
  useEffect(
    () => () => {
      run.current++;
      cancelSpeech();
    },
    [kind, label],
  );
  // Keep the latest callbacks for the deferred attempt and the speech events.
  useEffect(() => {
    onStartedRef.current = onStarted;
    playRef.current = (auto) => play(slow, auto);
  });
  // Deferred one tick so a StrictMode mount-unmount-mount makes a single attempt.
  useEffect(() => {
    if (!autoPlay || !available) return;
    const timer = setTimeout(() => {
      if (tried.current === key) return;
      tried.current = key;
      playRef.current(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [autoPlay, available, key]);
  if (!available) return null;
  function play(useSlow: boolean, auto = false) {
    stopAudio();
    const mine = ++run.current;
    const live = () => mine === run.current;
    const ok = speak(kind, label, useSlow, {
      start: () => {
        if (!live()) return;
        setStatus('Đang đọc');
        if (started.current !== key) {
          started.current = key;
          onStartedRef.current?.();
        }
      },
      // A late `end` after the 15 s watchdog reset intentionally shows this: the utterance did finish.
      end: () => live() && setStatus('Đã đọc xong'),
      reset: () => live() && setStatus(''),
      // An automatic attempt may be refused without a gesture: no error text for it.
      error: (fatal) => live() && setStatus(fatal && !auto ? 'Không đọc được. Hãy thử lại.' : ''),
    });
    setStatus(ok ? 'Đang tải giọng…' : auto ? '' : 'Không đọc được. Hãy thử lại.');
  }
  return (
    <div className="pilot-audio">
      <span id={labelId}>Giọng máy, tham khảo</span>
      <button className="btn secondary" aria-describedby={labelId} onClick={() => play(slow)}>
        <Volume2 size={17} />
        Nghe
      </button>
      <button
        className="btn secondary"
        aria-pressed={slow}
        onClick={() => {
          run.current++;
          cancelSpeech();
          setSlow(!slow);
          setStatus('');
        }}
      >
        {slow ? 'Chậm' : 'Thường'}
      </button>
      <span role="status">{status}</span>
    </div>
  );
}
