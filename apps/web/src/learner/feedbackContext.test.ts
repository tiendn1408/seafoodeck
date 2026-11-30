import { afterEach, describe, expect, it } from 'vitest';
import { getFeedbackContext, setFeedbackContext } from './feedbackContext';

afterEach(() => setFeedbackContext(null));

describe('feedbackContext', () => {
  it('starts empty', () => {
    expect(getFeedbackContext()).toEqual({});
  });

  it('returns what was set', () => {
    setFeedbackContext({ sessionId: 's1', questionId: 'q1', targetLabel: 'Tên tiếng Anh' });
    expect(getFeedbackContext()).toEqual({
      sessionId: 's1',
      questionId: 'q1',
      targetLabel: 'Tên tiếng Anh',
    });
  });

  it('null clears it', () => {
    setFeedbackContext({ sessionId: 's1', questionId: 'q1' });
    setFeedbackContext(null);
    expect(getFeedbackContext()).toEqual({});
  });

  it('a value set twice keeps the last', () => {
    setFeedbackContext({ sessionId: 's1', questionId: 'q1', targetLabel: 'A' });
    setFeedbackContext({ sessionId: 's1', questionId: 'q2' });
    expect(getFeedbackContext()).toEqual({ sessionId: 's1', questionId: 'q2' });
  });

  it('cuts targetLabel to 100 characters', () => {
    setFeedbackContext({ targetLabel: 'x'.repeat(150) });
    expect(getFeedbackContext().targetLabel).toBe('x'.repeat(100));
  });

  it('hands out a copy that cannot change the stored context', () => {
    setFeedbackContext({ sessionId: 's1' });
    getFeedbackContext().sessionId = 'other';
    expect(getFeedbackContext()).toEqual({ sessionId: 's1' });
  });
});
