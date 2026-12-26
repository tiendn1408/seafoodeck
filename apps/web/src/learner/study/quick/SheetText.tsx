import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/**
 * The text of a result sheet. A long one scrolls by itself while "Tiếp" keeps the focus, so it
 * becomes a stop of its own: not every browser lets the keyboard into a scroll area otherwise.
 */
export function SheetText({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  // Before the paint, so that the text is announced once, as it stays.
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setScrolls(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, []);
  return (
    <div
      className="quick-sheet-text"
      ref={box}
      {...(scrolls && { tabIndex: 0, role: 'group', 'aria-label': 'Kết quả và giải thích' })}
    >
      {children}
    </div>
  );
}
