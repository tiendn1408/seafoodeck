import type { CSSProperties } from 'react';

/** A share as a short rope: the hauled-in length in its colour, a buoy marks how far. Decorative. */
export function Gauge({ value, color }: { value: number; color: string }) {
  return (
    <span
      className="ice-gauge"
      aria-hidden="true"
      style={{ '--fill': value, '--bar': color } as CSSProperties}
    >
      <i />
      <b />
    </span>
  );
}
