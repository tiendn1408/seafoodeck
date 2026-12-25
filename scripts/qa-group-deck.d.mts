export interface QaSpecies {
  id: string;
  group: 'fish' | 'crustacean' | 'mollusc' | null;
  photo: string | null;
  vi: string;
  en: string;
  ja: string;
  scientific: string;
  family: string;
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
