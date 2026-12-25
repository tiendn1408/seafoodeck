import { createHash } from 'node:crypto';
import { nameKey } from './distinct';
import { hsFormsOf } from './trade';

interface Labeled {
  label: string;
  correct: boolean;
}

function norm(s: string): string {
  return s.normalize('NFC').trim();
}

function sha256(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeChoices(choices: Labeled[] | undefined): [string, boolean][] {
  return (choices ?? [])
    .map((c): [string, boolean] => [norm(c.label), c.correct === true])
    .sort((a, b) => compare(a[0], b[0]) || Number(a[1]) - Number(b[1]));
}

export function itemFingerprint(names: { kind: string; label: string }[]): string {
  const normalized = names
    .map((n): [string, string] => [norm(n.kind), norm(n.label)])
    .sort((a, b) => compare(a[0], b[0]) || compare(a[1], b[1]));
  return sha256(normalized);
}

/** What a learner knows of a code: the species and the product forms that have it. */
export function codeFingerprint(scientific: string, hs6: string, forms: string[]): string {
  // Compared the way rounds compare them, so a change of case or spacing keeps the progress.
  const normalized = [...new Set(forms.map(nameKey))].sort(compare);
  return sha256({ scientific: nameKey(scientific), hs6, forms: normalized });
}

/** Fingerprint of a code in a revision; undefined when its rows do not have the code. */
export function codeVersion(
  revision: { data: unknown; names: { kind: string; label: string }[] },
  hs6: string,
): string | undefined {
  const forms = hsFormsOf(revision.data).filter((row) => row.hs6 === hs6);
  if (!forms.length) return undefined;
  const scientific = revision.names.find((n) => n.kind === 'scientific')?.label ?? '';
  return codeFingerprint(
    scientific,
    hs6,
    forms.map((row) => row.form),
  );
}

export function scenarioFingerprint(data: {
  prompt?: string;
  options?: Labeled[];
  followUps?: Labeled[];
  guideSteps?: { prompt?: string; options?: Labeled[]; trap?: string }[];
}): string {
  return sha256({
    prompt: norm(data.prompt ?? ''),
    options: normalizeChoices(data.options),
    followUps: normalizeChoices(data.followUps),
    // Only present when the case has guide steps, so older fingerprints keep their value. The
    // legacy `steps` key of older content is ignored.
    ...(data.guideSteps?.length
      ? {
          guideSteps: data.guideSteps.map((s) => ({
            prompt: norm(s.prompt ?? ''),
            options: normalizeChoices(s.options),
            trap: norm(s.trap ?? ''),
          })),
        }
      : {}),
  });
}
