/**
 * "Combo ×N" for a run of correct graded answers; nothing at all below two, so a broken run just
 * vanishes. `burst` marks a milestone just reached (quick rounds: 3 and 5). `silent` for a screen
 * that announces the combo with its own result.
 */
export function ComboChip({
  current,
  burst = false,
  silent = false,
}: {
  current: number;
  burst?: boolean;
  silent?: boolean;
}) {
  // The live region stays mounted so the first appearance is announced; the pill is keyed by the
  // count so its pop replays on each increment.
  return (
    <span className="combo-slot" role={silent ? undefined : 'status'}>
      {current >= 2 && (
        <span key={current} className="combo-chip" data-burst={burst ? '' : undefined}>
          Combo ×{current}
        </span>
      )}
    </span>
  );
}
