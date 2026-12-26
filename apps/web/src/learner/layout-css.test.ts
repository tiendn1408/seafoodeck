import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: string) =>
  readFileSync(resolve(__dirname, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Bodies of every `@media <query> { ... }` block with exactly this query (brace-matched). */
function media(css: string, query: string): string {
  const head = `@media ${query} {`;
  let out = '';
  for (let at = css.indexOf(head); at !== -1; at = css.indexOf(head, at + 1)) {
    let depth = 1;
    let i = at + head.length;
    for (; i < css.length && depth > 0; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}') depth--;
    }
    out += css.slice(at + head.length, i - 1) + '\n';
  }
  return out;
}

/** Declarations of the first rule whose selector list is exactly `selector`. */
function rule(css: string, selector: string): string {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return css.match(new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
}

describe('shell skip link', () => {
  const css = read('shell.css');
  it('is hidden robustly, not only pushed off screen by a transform', () => {
    const base = rule(css, '.shell-skip');
    expect(base).toMatch(/clip-path:\s*inset\(50%\)/);
    expect(base).toMatch(/opacity:\s*0/);
    expect(base).toMatch(/pointer-events:\s*none/);
    // visibility: hidden would also take it out of the tab order.
    expect(base).not.toMatch(/visibility:\s*hidden/);
  });
  it('shows only for keyboard focus', () => {
    expect(css).not.toMatch(/\.shell-skip:focus\s*\{/);
    const shown = rule(css, '.shell-skip:focus-visible');
    expect(shown).toMatch(/clip-path:\s*none/);
    expect(shown).toMatch(/opacity:\s*1/);
    expect(shown).toMatch(/pointer-events:\s*auto/);
    expect(shown).toMatch(/transform:\s*translateY\(0\)/);
  });
});

describe('phone header height variable', () => {
  it('leaves --shell-header-h (Home light rays) at its root value on phones', () => {
    for (const f of ['shell.css', 'home.css', 'study/study.css'])
      expect(read(f), f).not.toMatch(/--shell-header-h\s*:/);
    expect(read('tokens.css')).toMatch(/--shell-header-h:\s*64px;/);
    expect(read('tokens.css')).toMatch(/--shell-header-phone-h:\s*56px;/);
    expect(rule(read('home.css'), '.home-rays')).toMatch(
      /top:\s*calc\(-1 \* var\(--shell-header-h\)\)/,
    );
    expect(rule(read('shell.css'), ".shell[data-layout='phone'] .shell-header")).toMatch(
      /min-height:\s*calc\(var\(--shell-header-phone-h\) \+ env\(safe-area-inset-top, 0px\)\)/,
    );
  });
});

describe('phone tab bar scroll padding', () => {
  it('keeps keyboard-focused elements clear of the fixed tab bar', () => {
    const r = rule(read('shell.css'), 'html:has(.shell[data-tabbar])');
    expect(r).toMatch(/scroll-padding-bottom:[^;]*var\(--shell-tab-h\)/);
  });
});

describe('phone image questions (Đoán hình, Dễ nhầm)', () => {
  const css = read('study/study.css');
  const phone = media(css, '(max-width: 899px)');
  // Sticky chrome only where there is height to spare (not landscape phones), like the flashcard.
  const tall = media(css, '(max-width: 899px) and (min-height: 520px)');
  const short = media(css, '(max-width: 899px) and (min-height: 520px) and (max-height: 720px)');

  it('keeps the frame (mode, count, timer, rope) stuck under the header', () => {
    const r = rule(tall, ".study[data-type='image'] .study-frame");
    expect(r).toMatch(/position:\s*sticky/);
    expect(r).toMatch(
      /top:\s*var\(\s*--shell-header-live-h,\s*calc\(var\(--shell-header-phone-h\) \+ env\(safe-area-inset-top, 0px\)\)\s*\)/,
    );
    expect(r).toMatch(/background:\s*var\(--deep-900\)/);
    expect(r).toMatch(/z-index:\s*30/); // below the shell header and tab bar (40)
  });
  it('makes the deep, normally transparent header sticky and solid on that screen', () => {
    const r = rule(
      tall,
      ".shell[data-layout='phone']:has(.study[data-type='image']) .shell-header",
    );
    expect(r).toMatch(/position:\s*sticky/);
    expect(r).toMatch(/background:\s*var\(--deep-900\)/);
    // min-height, not height: a header wrapped by a large font is not clipped.
    expect(r).toMatch(/(^|[\s;])min-height:[^;]*var\(--shell-header-phone-h\)/);
    expect(r).not.toMatch(/(^|[\s;])height:/);
  });
  it('pads scrolling to focus below the sticky header and frame', () => {
    const r = rule(tall, "html:has(.shell[data-layout='phone'] .study[data-type='image'])");
    expect(r).toMatch(
      /scroll-padding-top:[^;]*var\(\s*--shell-header-live-h,[^;]*--shell-header-phone-h/,
    );
    expect(rule(short, "html:has(.shell[data-layout='phone'] .study[data-type='image'])")).toMatch(
      /scroll-padding-top:[^;]*var\(\s*--shell-header-live-h,/,
    );
  });
  it('keeps landscape phones (under 520px tall) free of sticky chrome', () => {
    expect(phone).not.toMatch(/sticky/);
    expect(media(css, '(max-width: 899px) and (max-height: 720px)')).toBe('');
  });
  it('hides the processing note and clamps the credit to two lines', () => {
    expect(rule(phone, ".study[data-type='image'] .pilot-media-credit small")).toMatch(
      /display:\s*none/,
    );
    const p = rule(phone, ".study[data-type='image'] .pilot-media-credit p");
    expect(p).toMatch(/-webkit-line-clamp:\s*2/);
    expect(p).toMatch(/overflow:\s*hidden/);
    // The source link stays.
    expect(phone).not.toMatch(
      /\.study\[data-type='image'\] \.pilot-media-credit a \{[^}]*display:\s*none/,
    );
  });
  it('on short phones shrinks the rope and puts it beside the tools', () => {
    expect(rule(short, ".study[data-type='image'] .study-rope")).toMatch(/--float-size:\s*32px/);
    expect(rule(short, ".study[data-type='image'] .study-frame")).toMatch(
      /grid-template-columns:\s*minmax\(0, 1fr\) auto/,
    );
    expect(rule(short, ".study[data-type='image'] .study-bar")).toMatch(/display:\s*contents/);
    expect(rule(short, ".study[data-type='image'] .study-tools")).toMatch(/grid-row:\s*1/);
    expect(rule(short, ".study[data-type='image'] .study-rope")).toMatch(/grid-row:\s*1/);
    // Unlike the flashcard, the mode line keeps the count and timer visible.
    expect(rule(short, ".study[data-type='image'] .study-mode")).not.toMatch(/clip-path/);
  });
  it('leaves desktop rules without image-question stickiness', () => {
    expect(media(css, '(min-width: 900px)')).not.toMatch(/data-type='image'\][^{]*\{[^}]*sticky/);
  });
});

describe('quick rounds', () => {
  const css = read('study/quick/quick.css');
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const c = parseInt(hex.slice(at, at + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (light + 0.05) / (dark + 0.05);
  };
  it.each([
    ['--s-muted', 4.5], // the message of a failed photo
    ['--s-focus', 3], // the ring of its button
  ])('a photo is dark on the light review card too: %s stands out on it', (name, least) => {
    const photo = rule(css, '.quick-photo');
    const token = photo.match(new RegExp(`${name}:\\s*var\\((--[\\w-]+)\\)`))?.[1];
    const back = photo.match(/background:\s*var\((--[\w-]+)\)/)?.[1];
    const hex = (t?: string) => read('tokens.css').match(new RegExp(`${t}:\\s*(#\\w{6})`))![1];
    expect(token).toBeDefined();
    expect(contrast(hex(token), hex(back))).toBeGreaterThanOrEqual(least);
  });
  it('a long result scrolls beside "Tiếp", not with it', () => {
    const card = rule(css, '.quick-sheet-card');
    expect(card).toMatch(/max-height:\s*45vh/);
    expect(card).not.toMatch(/overflow|flex-wrap/);
    const text = rule(css, '.quick-sheet-text');
    expect(text).toMatch(/overflow-y:\s*auto/);
    expect(text).toMatch(/min-height:\s*0/);
    expect(text).toMatch(/align-self:\s*stretch/);
    expect(rule(css, '.quick-sheet-next')).toMatch(/flex:\s*none/);
  });
});
