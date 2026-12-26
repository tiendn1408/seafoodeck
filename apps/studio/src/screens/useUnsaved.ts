import { useState } from 'react';
import { useLeaveGuard } from '@web/pilot/leaveGuard';

export const LEAVE = 'Bạn có thay đổi chưa lưu. Bỏ các thay đổi này?';

/**
 * Guards what is typed in a form: `fields` differ from the empty form, or from what was last sent.
 * Returns whether something is unsaved, and what to call once the fields of this render are stored; later typing stays guarded.
 */
export function useUnsaved(fields: unknown): [unsaved: boolean, stored: () => void] {
  const text = JSON.stringify(fields);
  const [empty] = useState(text);
  const [stored, setStored] = useState(text);
  const unsaved = text !== empty && text !== stored;
  useLeaveGuard(unsaved, LEAVE);
  return [unsaved, () => setStored(text)];
}
