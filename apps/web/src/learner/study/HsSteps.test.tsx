import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiStep } from '../../pilot/api';
import { HsSteps } from './HsSteps';
import { button, click, mount, unmountAll } from '../testDom';

const committedRight: ApiStep = {
  prompt: 'Hàng ở dạng nào?',
  options: [
    { id: 's0a', label: 'Tươi' },
    { id: 's0b', label: 'Đông lạnh' },
  ],
  picked: 's0b',
  correct: true,
  correctOption: 's0b',
};
const committedWrong: ApiStep = {
  prompt: 'Đã nấu chín chưa?',
  options: [
    { id: 's1a', label: 'Chưa' },
    { id: 's1b', label: 'Đã hấp chín' },
  ],
  picked: 's1a',
  correct: false,
  correctOption: 's1b',
  trap: 'Hấp chín còn vỏ vẫn ở chương 03.',
};
const current: ApiStep = {
  prompt: 'Còn vỏ hay đã bóc?',
  options: [
    { id: 's2a', label: 'Còn vỏ' },
    { id: 's2b', label: 'Đã bóc vỏ' },
  ],
};

function show(
  steps: ApiStep[],
  extra: Partial<Parameters<typeof HsSteps>[0]> = {},
): { host: HTMLElement; onPick: ReturnType<typeof vi.fn>; onSubmitStep: ReturnType<typeof vi.fn> } {
  const onPick = vi.fn();
  const onSubmitStep = vi.fn();
  const host = mount(
    <HsSteps
      steps={steps}
      pending={false}
      error=""
      onPick={onPick}
      onSubmitStep={onSubmitStep}
      {...extra}
    />,
  );
  return { host, onPick, onSubmitStep };
}

const stepEls = (host: HTMLElement) => [...host.querySelectorAll('.hs-step')];

describe('HsSteps', () => {
  afterEach(() => unmountAll());

  it('shows a right committed step read-only with the right marker and no trap note', () => {
    const { host } = show([committedRight, current]);
    const first = stepEls(host)[0];
    expect(first.querySelector('button')).toBeNull();
    expect(first.querySelector('.is-right')?.textContent).toContain('Đông lạnh');
    expect(first.querySelector('.is-wrong')).toBeNull();
    expect(first.textContent).not.toContain('Bẫy:');
    expect(first.querySelector('.hs-trap')).toBeNull();
  });

  it('shows a wrong committed step with the pick marked wrong, the correct option and the trap', () => {
    const { host } = show([committedRight, committedWrong, current]);
    const second = stepEls(host)[1];
    expect(second.querySelector('.is-wrong')?.textContent).toContain('Chưa');
    expect(second.querySelector('.is-right')?.textContent).toContain('Đã hấp chín');
    const trap = second.querySelector('.hs-trap');
    expect(trap?.textContent).toContain('Bẫy:');
    expect(trap?.textContent).toContain('Hấp chín còn vỏ vẫn ở chương 03.');
  });

  it('shows the current step as option buttons without markers or trap', () => {
    const { host } = show([committedRight, current], { current: 's2b' });
    const last = stepEls(host)[1];
    const options = [...last.querySelectorAll('button.pilot-option')];
    expect(options.map((b) => b.textContent)).toEqual(['Còn vỏ', 'Đã bóc vỏ']);
    expect(options.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    expect(last.querySelector('.is-right, .is-wrong, .hs-trap')).toBeNull();
    expect(last.textContent).not.toContain('Bẫy:');
  });

  it('picks an option and submits the step', async () => {
    const { host, onPick, onSubmitStep } = show([current], { current: 's2a' });
    await click(button(host, 'Đã bóc vỏ'));
    expect(onPick).toHaveBeenCalledWith('s2b');
    await click(button(host, 'Nộp bước'));
    expect(onSubmitStep).toHaveBeenCalledTimes(1);
  });

  it('disables Nộp bước before a pick', () => {
    const { host } = show([current]);
    expect(button(host, 'Nộp bước').disabled).toBe(true);
  });

  it('disables Nộp bước when the stored pick belongs to another step', () => {
    const { host } = show([committedRight, current], { current: 's0a' });
    expect(button(host, 'Nộp bước').disabled).toBe(true);
    expect(host.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
  });

  it('marks Nộp bước aria-disabled (still focusable) and disables the options while pending', () => {
    const { host } = show([current], { current: 's2a', pending: true });
    expect(button(host, 'Nộp bước').disabled).toBe(false);
    expect(button(host, 'Nộp bước').getAttribute('aria-disabled')).toBe('true');
    expect(button(host, 'Còn vỏ').disabled).toBe(true);
    const idle = show([current], { current: 's2a' }).host;
    expect(button(idle, 'Nộp bước').hasAttribute('aria-disabled')).toBe(false);
  });

  it('enables Nộp bước once an option of the current step is picked', () => {
    const { host } = show([current], { current: 's2a' });
    expect(button(host, 'Nộp bước').disabled).toBe(false);
  });

  it('shows the step error with the error note', () => {
    const { host } = show([current], { current: 's2a', error: 'Cần nộp bước trước.' });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Cần nộp bước trước.');
  });

  it('renders no current step when every step is committed', () => {
    const { host } = show([committedRight, committedWrong]);
    expect(host.querySelector('button')).toBeNull();
    expect(host.textContent).not.toContain('Nộp bước');
  });
});
