export interface QaSpecies {
  id: string;
  group: 'fish' | 'crustacean' | 'mollusc' | null;
  photo: string | null;
  vi: string;
  en: string;
  ja: string;
  scientific: string;
  family: string;
  /** Empty: no codes. */
  hsForms: { form: string; hs6: string; source: string }[];
  /** Null: not checked. */
  cites: {
    status: 'listed' | 'not_listed';
    appendix?: 'I' | 'II' | 'III';
    source: string;
    checkedAt: string;
  } | null;
}
export const SPECIES: QaSpecies[];
export function publishGroupDeck(
  api: {
    get(path: string): Promise<unknown>;
    post(path: string, body: object): Promise<unknown>;
    upload(path: string, form: FormData): Promise<unknown>;
  },
  origin: string,
  argv?: string[],
): Promise<{ releaseId: string; restore: () => Promise<unknown> }>;
