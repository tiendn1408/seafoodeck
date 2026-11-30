import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { MessageSquareText } from 'lucide-react';
import { api, type FeedbackCreated, type FeedbackKind, type FeedbackRequest } from '../pilot/api';
import { ErrorNote } from './ErrorNote';
import { getFeedbackContext, setFeedbackOpen } from './feedbackContext';
import './feedback.css';

const KINDS: { id: FeedbackKind; label: string }[] = [
  { id: 'bug', label: 'Lỗi' },
  { id: 'content', label: 'Nội dung sai' },
  { id: 'idea', label: 'Ý kiến' },
];
const MESSAGE_MAX = 1000;
/** The server keeps `page` and every context value up to 200 characters. */
const FIELD_MAX = 200;

/** The hash route on screen, `#home` when there is none. */
function currentPage(): string {
  return (location.hash || '#home').slice(0, FIELD_MAX);
}

/** Device and screen, plus the question on screen when there is one. Never options or answers. */
function currentContext(): NonNullable<FeedbackRequest['context']> {
  return {
    userAgent: navigator.userAgent.slice(0, FIELD_MAX),
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    ...getFeedbackContext(),
  };
}

/** Controls Tab can reach inside the dialog; a radio group is one stop (its checked radio). */
function tabStops(root: HTMLElement): HTMLElement[] {
  return [
    ...root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), textarea:not([disabled]), input:not([disabled])',
    ),
  ].filter((el) => !(el instanceof HTMLInputElement && el.type === 'radio' && !el.checked));
}

function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const boxId = useId();
  const countId = useId();
  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const pressedOutside = useRef(false);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    setFeedbackOpen(true);
    return () => setFeedbackOpen(false);
  }, []);

  // Focus moves in on open (the chosen kind, first in reading order).
  useEffect(() => {
    sheet.current?.querySelector<HTMLElement>('input:checked')?.focus();
  }, []);
  // Escape and Tab are heard on the document: Safari gives a clicked button no focus, and a click
  // on plain sheet text leaves focus on <body>, so a key event on the dialog might never come.
  // Tab wraps last -> first and Shift+Tab first -> last; from outside it is pulled back in.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      // An IME composition (Vietnamese Telex, Japanese) uses Escape to cancel the candidate: it
      // must not close the dialog and discard the draft. Keys another handler took are left alone.
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
      if (e.key === 'Escape') {
        close.current();
        return;
      }
      const root = sheet.current;
      if (e.key !== 'Tab' || !root) return;
      const stops = tabStops(root);
      if (!stops.length) return;
      const first = stops[0];
      const last = stops[stops.length - 1];
      const at = document.activeElement;
      const outside = !root.contains(at);
      if (e.shiftKey && (outside || at === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (outside || at === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  // The form is gone after sending: "Đóng" takes the focus.
  useEffect(() => {
    if (sent) done.current?.focus();
  }, [sent]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const message = text.trim();
    if (!message || sending) return;
    setSending(true);
    setError('');
    try {
      const body: FeedbackRequest = {
        kind,
        message,
        page: currentPage(),
        context: currentContext(),
      };
      await api<FeedbackCreated>('/feedback', body);
      setText('');
      setSent(true);
    } catch (err) {
      setError((err as Error).message || 'Không gửi được góp ý.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      className="feedback-backdrop"
      // Closes only for a press that both starts and ends on the backdrop: selecting text in the
      // box and releasing outside the sheet must not throw the draft away.
      onPointerDown={(e) => {
        pressedOutside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const outside = pressedOutside.current;
        pressedOutside.current = false;
        if (outside && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="feedback-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={sheet}
      >
        <h2 className="feedback-title" id={titleId}>
          Góp ý
        </h2>
        <p className="feedback-status" role="status">
          {sent ? 'Đã gửi. Cảm ơn bạn!' : ''}
        </p>
        {sent ? (
          <div className="feedback-actions">
            <button type="button" className="btn primary" ref={done} onClick={onClose}>
              Đóng
            </button>
          </div>
        ) : (
          <form className="feedback-form" onSubmit={(e) => void submit(e)}>
            <fieldset className="feedback-kinds">
              <legend className="feedback-label">Loại góp ý</legend>
              {KINDS.map((k) => (
                <label key={k.id} className="feedback-kind">
                  <input
                    type="radio"
                    name="feedback-kind"
                    value={k.id}
                    checked={kind === k.id}
                    onChange={() => setKind(k.id)}
                  />
                  <span>{k.label}</span>
                </label>
              ))}
            </fieldset>
            <div className="feedback-field">
              <label className="feedback-label" htmlFor={boxId}>
                Nội dung góp ý
              </label>
              <textarea
                id={boxId}
                className="feedback-text"
                rows={5}
                maxLength={MESSAGE_MAX}
                value={text}
                aria-describedby={countId}
                onChange={(e) => setText(e.target.value)}
              />
              <span className="feedback-count" id={countId} aria-live="polite">
                {text.length}/{MESSAGE_MAX}
              </span>
            </div>
            {error && <ErrorNote message={error} />}
            <div className="feedback-actions">
              <button type="button" className="btn secondary" onClick={onClose}>
                Hủy
              </button>
              <button className="btn primary" disabled={sending || !text.trim()}>
                Gửi góp ý
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/**
 * The shell's "Góp ý" button: opens a small sheet to send a bug, a content error or an idea,
 * with the page and (while studying) the question on screen attached. Each open starts empty.
 */
export function FeedbackButton() {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    opener.current?.focus();
  };
  return (
    <>
      <button
        type="button"
        ref={opener}
        className="shell-icon-button feedback-button"
        aria-haspopup="dialog"
        title="Góp ý"
        onClick={() => setOpen(true)}
      >
        <MessageSquareText size={20} aria-hidden="true" />
        <span className="feedback-button-text">Góp ý</span>
      </button>
      {open && createPortal(<FeedbackDialog onClose={close} />, document.body)}
    </>
  );
}
