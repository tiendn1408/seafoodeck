import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { AppShell, tabFor } from './AppShell';
import type { Kind } from './role';
import { act } from 'react';
import { mount, unmountAll } from './testDom';

function shell(tone: 'deep' | 'ice', kind: Kind = 'student', route = 'home') {
  const host = document.createElement('div');
  host.innerHTML = renderToString(
    <AppShell route={route} tone={tone} kind={kind} internal={false} onLogout={() => {}}>
      <p>nội dung</p>
    </AppShell>,
  );
  return host;
}
const toggle = (host: HTMLElement) => host.querySelector('[aria-label^="Chuyển sang giao diện"]');
const navLabels = (host: HTMLElement) =>
  [...host.querySelectorAll('nav a')].map((a) => a.textContent?.trim());

function desktop(kind: Kind, route = 'home', userName?: string) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q === '(min-width: 900px)',
    media: q,
    addEventListener() {},
    removeEventListener() {},
  }));
  return mount(
    <AppShell
      route={route}
      tone="ice"
      kind={kind}
      userName={userName}
      internal={false}
      signedIn={kind !== 'guest'}
      onLogout={() => {}}
    >
      <p>nội dung</p>
    </AppShell>,
  );
}
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});

describe('AppShell theme toggle', () => {
  it('shows on ice screens, where the theme applies', () => {
    expect(toggle(shell('ice'))).not.toBeNull();
  });
  it('is hidden on deep screens, which never change with the theme', () => {
    const host = shell('deep');
    expect(toggle(host)).toBeNull();
    expect(host.querySelector('[aria-label="Đăng xuất"]')).not.toBeNull();
  });
});

describe('AppShell navigation by kind (phone)', () => {
  it('student: four tabs in the bottom bar, account as a header icon, not a fifth tab', () => {
    const host = shell('deep', 'student');
    expect(host.querySelectorAll('nav')).toHaveLength(1);
    expect(navLabels(host)).toEqual(['Học', 'Thư viện', 'Ôn tập', 'Tiến độ']);
    const account = host.querySelector('.shell-actions a[href="#account"]');
    expect(account?.getAttribute('aria-label')).toBe('Tài khoản');
    expect(host.querySelector('nav a[href="#account"]')).toBeNull();
  });
  it('student on #account: account as a header icon (not a tab) with a 44px-capable icon button', () => {
    const host = shell('ice', 'student', 'account');
    expect(host.querySelectorAll('nav')).toHaveLength(1);
    expect(navLabels(host)).toEqual(['Học', 'Thư viện', 'Ôn tập', 'Tiến độ']);
    const account = host.querySelector('.shell-actions a[href="#account"]');
    expect(account?.getAttribute('aria-label')).toBe('Tài khoản');
    expect(account?.className).toBe('shell-icon-button');
    expect(account?.getAttribute('aria-current')).toBe('page');
    expect(host.querySelector('nav a[href="#account"]')).toBeNull();
    expect(host.querySelector('nav [aria-current]')).toBeNull();
  });
  it('trial: Học and Thư viện only, no account entry', () => {
    const host = shell('deep', 'trial');
    expect(host.querySelectorAll('nav')).toHaveLength(1);
    expect(navLabels(host)).toEqual(['Học', 'Thư viện']);
    expect(host.querySelector('a[href="#account"]')).toBeNull();
  });
  it('guest: no navigation and no logout', () => {
    const host = document.createElement('div');
    host.innerHTML = renderToString(
      <AppShell route="home" tone="deep" kind="guest" internal={false} onLogout={() => {}}>
        <p />
      </AppShell>,
    );
    expect(host.querySelectorAll('nav')).toHaveLength(0);
    expect(host.querySelector('[aria-label="Đăng xuất"]')).toBeNull();
  });
});

describe('AppShell navigation by kind (desktop)', () => {
  it('student: one top nav, account shown as icon + name beside logout', () => {
    const host = desktop('student', 'home', 'Lan');
    expect(host.querySelectorAll('nav')).toHaveLength(1);
    expect(host.querySelector('.shell-tabbar')).toBeNull();
    expect(navLabels(host)).toEqual(['Học', 'Thư viện', 'Ôn tập', 'Tiến độ']);
    const account = host.querySelector('.shell-actions a[href="#account"]');
    expect(account?.textContent).toContain('Lan');
    expect(account?.nextElementSibling?.getAttribute('aria-label')).toBe('Đăng xuất');
  });
  it('student without a display name falls back to "Tài khoản"', () => {
    const host = desktop('student');
    expect(host.querySelector('a[href="#account"]')?.textContent).toContain('Tài khoản');
  });
  it('trial: Học and Thư viện', () => {
    expect(navLabels(desktop('trial'))).toEqual(['Học', 'Thư viện']);
  });
  it('on #account no tab is current; the account entry is', () => {
    expect(tabFor('account')).toBe('account');
    const host = desktop('student', 'account', 'Lan');
    expect(host.querySelectorAll('nav [aria-current]')).toHaveLength(0);
    expect(host.querySelector('a[href="#account"]')?.getAttribute('aria-current')).toBe('page');
  });
});

describe('AppShell saving status on phones', () => {
  it('the status is capped and truncated at phone widths so the header does not crowd', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const css = readFileSync(resolve(__dirname, 'shell.css'), 'utf8');
    const rule = css.match(/\.shell\[data-layout='phone'\] \.shell-saving \{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toMatch(/max-width:\s*[\d.]+rem/);
    expect(rule).toMatch(/text-overflow:\s*ellipsis/);
    expect(rule).toMatch(/overflow:\s*hidden/);
    // 360px minus gutters, mark, theme/account/logout buttons: well under the 7.5rem cap needs.
    expect(parseFloat(rule.match(/max-width:\s*([\d.]+)rem/)![1])).toBeLessThanOrEqual(8);
  });
});

describe('AppShell feedback button', () => {
  const feedback = (host: HTMLElement) =>
    [...host.querySelectorAll('.shell-actions button')].find(
      (b) => b.textContent?.trim() === 'Góp ý',
    );
  it.each(['student', 'trial'] as const)(
    'a signed-in %s has "Góp ý" in the header, never in the bottom bar',
    (kind) => {
      const host = shell('deep', kind);
      const b = feedback(host);
      expect(b).toBeTruthy();
      expect(b?.classList.contains('shell-icon-button')).toBe(true);
      expect(b?.getAttribute('aria-haspopup')).toBe('dialog');
      expect(host.querySelector('.shell-tabbar button')).toBeNull();
    },
  );
  it('sits before the account entry on desktop, account still beside logout', () => {
    const host = desktop('student', 'home', 'Lan');
    const account = host.querySelector('.shell-actions a[href="#account"]');
    expect(account?.previousElementSibling?.textContent).toBe('Góp ý');
    expect(account?.nextElementSibling?.getAttribute('aria-label')).toBe('Đăng xuất');
  });
  it('is absent for a guest and on the sign-in screens', () => {
    const guest = document.createElement('div');
    guest.innerHTML = renderToString(
      <AppShell route="home" tone="deep" kind="guest" internal={false} onLogout={() => {}}>
        <p />
      </AppShell>,
    );
    expect(feedback(guest)).toBeUndefined();
    const forced = document.createElement('div');
    forced.innerHTML = renderToString(
      <AppShell
        route="home"
        tone="deep"
        kind="student"
        internal={false}
        signedIn={false}
        onLogout={() => {}}
      >
        <p />
      </AppShell>,
    );
    expect(feedback(forced)).toBeUndefined();
  });
});

describe('AppShell live header height', () => {
  const VAR = '--shell-header-live-h';
  let isDesktop = false;
  const listeners = new Set<() => void>();
  const stubMedia = (desk: boolean) => {
    isDesktop = desk;
    listeners.clear();
    vi.stubGlobal('matchMedia', (q: string) => ({
      get matches() {
        return isDesktop && q === '(min-width: 900px)';
      },
      media: q,
      addEventListener: (_: string, l: () => void) => listeners.add(l),
      removeEventListener: (_: string, l: () => void) => listeners.delete(l),
    }));
  };
  const stubRO = () => {
    const cbs: Array<(e: unknown[]) => void> = [];
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: (e: unknown[]) => void) {
          cbs.push(cb);
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    return { cbs, disconnect };
  };
  const el = () => (
    <AppShell route="study" tone="deep" kind="student" internal={false} onLogout={() => {}}>
      <p>x</p>
    </AppShell>
  );
  const shellVar = (host: HTMLElement) =>
    host.querySelector<HTMLElement>('.shell')!.style.getPropertyValue(VAR);
  const rootVar = () => document.documentElement.style.getPropertyValue(VAR);
  afterEach(() => {
    document.documentElement.style.removeProperty(VAR);
    vi.unstubAllGlobals();
  });

  it('writes the measured header height on the phone shell and on html', () => {
    stubMedia(false);
    const { cbs } = stubRO();
    const host = mount(el());
    act(() => cbs.forEach((cb) => cb([{ borderBoxSize: [{ blockSize: 88.4 }] }])));
    expect(shellVar(host)).toBe('88px');
    expect(rootVar()).toBe('88px');
  });
  it('does not set it on desktop', () => {
    stubMedia(true);
    const { cbs } = stubRO();
    const host = mount(el());
    expect(cbs).toHaveLength(0);
    expect(shellVar(host)).toBe('');
    expect(rootVar()).toBe('');
  });
  it('disconnects and clears both on unmount', () => {
    stubMedia(false);
    const { cbs, disconnect } = stubRO();
    const host = mount(el());
    act(() => cbs.forEach((cb) => cb([{ borderBoxSize: [{ blockSize: 70 }] }])));
    expect(rootVar()).toBe('70px');
    const shellEl = host.querySelector<HTMLElement>('.shell')!;
    unmountAll();
    expect(disconnect).toHaveBeenCalled();
    expect(shellEl.style.getPropertyValue(VAR)).toBe('');
    expect(rootVar()).toBe('');
  });
  it('disconnects and clears both when switching phone to desktop', () => {
    stubMedia(false);
    const { cbs, disconnect } = stubRO();
    const host = mount(el());
    act(() => cbs.forEach((cb) => cb([{ borderBoxSize: [{ blockSize: 70 }] }])));
    expect(shellVar(host)).toBe('70px');
    isDesktop = true;
    act(() => listeners.forEach((l) => l()));
    expect(host.querySelector('.shell')!.getAttribute('data-layout')).toBe('desktop');
    expect(disconnect).toHaveBeenCalled();
    expect(shellVar(host)).toBe('');
    expect(rootVar()).toBe('');
  });
  it('is harmless without ResizeObserver and sets nothing', () => {
    stubMedia(false);
    vi.stubGlobal('ResizeObserver', undefined);
    let host!: HTMLElement;
    expect(() => (host = mount(el()))).not.toThrow();
    expect(shellVar(host)).toBe('');
    expect(rootVar()).toBe('');
  });
});
