// Learner app on the learner origin (projects `desktop` and `mobile`). Staff, manager and admin
// flows live in studio.spec.ts and run against the Studio origin.
import { test, expect, type BrowserContextOptions, type Page } from '@playwright/test';
import type { Game, MeDaily } from '../src/pilot/api';
import {
  LEARNER,
  STUDIO,
  cell,
  createQaUsers,
  flip,
  flipButton,
  isDesktop,
  learnerLogin,
  matchAll,
  nameOf,
  newProjectPage,
  next,
  onLeg,
  pack,
  pastGuard,
  rate,
  rateAll,
  rightOf,
  secret,
  secrets,
  solve,
  start,
  type QaUser,
} from './support';

// QA learner accounts, created once per worker (per project) through the admin API on the Studio
// origin. Passwords are random, kept in memory only and never printed.
const QA_ACCOUNTS = {
  student: { role: 'student' },
  second: { role: 'student' },
  persist: { role: 'student' },
  // Has learned nothing yet: a round of all modes may finish every species of today's haul.
  haul: { role: 'student' },
  gain: { role: 'student' },
  board: { role: 'student' },
  replay: { role: 'student' },
  must: { role: 'student', must: true },
};
let users: Record<keyof typeof QA_ACCOUNTS, QaUser>;
test.beforeAll(async ({ playwright }, info) => {
  users = await createQaUsers(
    playwright,
    Date.now().toString(36) + info.project.name.slice(0, 1),
    QA_ACCOUNTS,
  );
});
/** Account login through the learner form (a QA student unless another user is given). */
const login = (page: Page, user: QaUser = users.student) => learnerLogin(page, user);
type MeProgress = {
  sessions: { sessionId: string; mode: string; answered: number; selfRated: number }[];
  figures: { answered: number; selfRated: number };
};
type MeReview = { due: unknown[]; scheduled: unknown[] };
/** Server progress of the signed-in student (the page's session cookie). */
const me = async <T>(page: Page, path: string): Promise<T> => {
  const response = await page.request.get('/api/v1/me/' + path);
  expect(response.status()).toBe(200);
  return (await response.json()) as T;
};
const sessionRow = async (page: Page, id: string) =>
  (await me<MeProgress>(page, 'progress')).sessions.find((s) => s.sessionId === id);

test('catalogue uses API paging, Japanese search, signed thumbnails and stable deep links', async ({
  page,
}) => {
  await login(page);
  const species = page.getByLabel('Học loài nào?');
  await expect(species.locator('option')).toHaveCount(7);
  await expect(species.locator('option:checked')).toHaveText('Để app chọn');
  await expect(page.getByLabel('Bài Nghe đọc tiếng gì?').locator('option')).toHaveText([
    'Tiếng Anh',
    'Tiếng Nhật',
    'Tên khoa học',
  ]);
  await page.getByRole('link', { name: 'Thư viện', exact: true }).click();
  await expect(page.locator('.library-card')).toHaveCount(12);
  await expect(page.getByText(/1000 mục/)).toBeVisible();
  await page.getByRole('button', { name: 'Trang sau' }).click();
  await expect(page.getByText('1000 mục · Trang 2')).toBeVisible();
  await page.getByLabel('Tìm loài theo bốn tên gọi').fill('ミドリ');
  await expect(page.locator('.library-card')).toHaveCount(1);
  await page.locator('.library-card').click();
  await expect(page).toHaveURL(/#profile\/green-mussel$/);
  await page.reload();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Vẹm xanh', exact: true }),
  ).toBeVisible();
  const image = page.locator('.cover-photo img');
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((i) => (i as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await expect(page.getByText('Chưa có bản thu đã duyệt.', { exact: true })).toHaveCount(3);
  await page.route('**/api/v1/catalog/items?**', (r) => r.abort());
  await page.goto('/#library');
  await expect(page.getByRole('alert')).toContainText('Không kết nối');
  await expect(page.locator('.library-card')).toHaveCount(0);
});
test('all four modes: reload, double submit, keyboard match, skipped media, HS and review', async ({
  page,
}) => {
  await login(page);
  const reviewsBefore = await me<MeReview>(page, 'review');
  const flash = await start(page, 'Flashcard tên loài');
  const cards = flash.questions.length;
  expect(cards).toBe(9);
  await flip(page);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Đã nhớ', exact: true })).toBeVisible();
  await pastGuard(page);
  await page.getByRole('button', { name: 'Đã nhớ', exact: true }).dblclick();
  // The second click of a double click never flips the card that just came up.
  await expect(page.getByText(`Câu 2 / ${cards}`, { exact: true })).toBeVisible();
  await pastGuard(page);
  await expect(flipButton(page)).toBeVisible();
  await rateAll(page);
  // The double click and the reload logged each self-rating once on the server.
  expect(await sessionRow(page, flash.id)).toMatchObject({ mode: 'flashcard', selfRated: cards });
  const match = await start(page, 'Ghép tên thương mại');
  expect(match.questions.map((q) => q.board?.kind)).toEqual(['en', 'ja', 'scientific']);
  const pairs = match.questions.flatMap((q) => q.left!).length;
  expect(pairs).toBe(15);
  // The first leg by keyboard alone; it moves on by itself, and so do the others.
  await onLeg(page, 1);
  const [english] = match.questions;
  for (const left of english.left!)
    for (const id of [left.id, rightOf(english, left.label).id]) {
      await cell(page, id).focus();
      await page.keyboard.press('Enter');
    }
  await expect(page.getByText('Xong chặng Anh · 5/5')).toBeVisible();
  for (const [i, leg] of match.questions.slice(1).entries()) {
    await onLeg(page, (i + 2) as 2 | 3);
    for (const left of leg.left!) await solve(page, leg, left);
  }
  await expect(page.getByRole('heading', { name: 'Tổng kết lượt học' })).toBeVisible();
  expect(await sessionRow(page, match.id)).toMatchObject({ mode: 'match', answered: pairs });
  await page.route('**/seafoodeck-private/**', (r) => r.abort());
  // A quick round: with its photo blocked a question is never timed, and "Bỏ qua" moves on by
  // itself. Nothing was missed, so there is no retry phase before the summary.
  const quiz = await start(page, 'Đoán hình nguyên liệu');
  const total = quiz.questions.length;
  expect(total).toBeGreaterThanOrEqual(3);
  expect(total).toBeLessThanOrEqual(10);
  for (let i = 0; i < total; i++) {
    await expect(page.getByText(`Câu ${i + 1} / ${total}`, { exact: true })).toBeVisible();
    await pastGuard(page);
    await page.getByRole('button', { name: 'Bỏ qua', exact: true }).click();
    await expect(page.getByText('Đã bỏ qua', { exact: true })).toBeVisible();
  }
  await expect(page.getByText('Chưa có câu chấm tự động được trả lời.')).toBeVisible();
  await expect(page.getByText('0 điểm', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Xem lại từng câu' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Chơi lại', exact: true })).toBeEnabled();
  await expect(page.locator('.pilot-summary')).not.toContainText('0%');
  await page.unroute('**/seafoodeck-private/**');
  const hs = await start(page, 'HS theo dạng hàng');
  for (let i = 0; i < 3; i++) {
    const question = hs.questions[i],
      sample = pack.scenarios.find((s) => question.prompt.startsWith(s.title))!,
      code = pack.tariffs.find((t) => t.id === sample.tariffId)!.code;
    const label = sample.answerType === 'insufficient' ? 'Chưa đủ thông tin' : code;
    await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible();
    await pastGuard(page);
    await page.getByRole('button', { name: label, exact: true }).click();
    if (sample.answerType === 'insufficient')
      await page
        .getByLabel('Dữ kiện cần hỏi thêm')
        .selectOption({ label: sample.followUps.find((f) => f.id === sample.missingFact)!.label });
    if (i === 0) {
      await page.reload();
      await expect(page.locator('.pilot-option.selected')).toHaveText(label);
    }
    await page.getByRole('button', { name: 'Nộp câu trả lời' }).dblclick();
    await expect(page.getByText('Chính xác', { exact: true })).toBeVisible();
    await next(page, i === 2);
  }
  await expect(page.getByRole('heading', { name: 'Tổng kết lượt học' })).toBeVisible();
  expect(await sessionRow(page, hs.id)).toMatchObject({ mode: 'hs', answered: 3 });
  const reviews = await me<MeReview>(page, 'review');
  const rows = (r: MeReview) => r.due.length + r.scheduled.length;
  expect(rows(reviewsBefore)).toBe(0);
  // Every flashcard and matched pair and three HS cases; skipped photos schedule nothing.
  const scheduled = cards + pairs + 3;
  expect(rows(reviews)).toBe(scheduled);
  await page.goto('/#review');
  await expect(page.getByRole('heading', { name: 'Góc ôn tập của bạn.' })).toBeVisible();
  await expect(page.locator('.review-skill')).toHaveCount(scheduled);
  expect(await page.locator('main').innerText()).not.toMatch(/name:en|match:en/);
});
test('Thả lưới mở được một phiên và về được trang chủ', async ({ page }) => {
  await login(page, users.haul);
  await expect(
    page.getByRole('heading', { level: 1, name: /Mẻ lưới hôm nay: \d+ loài đang chờ/ }),
  ).toBeVisible();
  await expect(page.getByRole('img', { name: 'Tiến độ mẻ lưới: 0 / 5' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tiếp tục phiên học' })).toHaveCount(0);
  const response = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/learning/sessions') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Thả lưới', exact: true }).click();
  const game = (await (await response).json()) as Game;
  expect(game.mode).toBe('flashcard');
  await expect(page.locator('.pilot-question')).toBeVisible();
  await flip(page);
  await rate(page);
  await expect(page.getByText(`Câu 2 / ${game.questions.length}`, { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Tạm dừng' }).click();
  await expect(page).toHaveURL(/#home$/);
  await expect(page.getByRole('heading', { name: 'Luyện nghiệp vụ' })).toBeVisible();
  await expect(
    page.getByRole('img', { name: `Tiến độ mẻ lưới: 1 / ${game.questions.length}` }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tiếp tục phiên học' })).toBeVisible();
});
test('profile thumbnail retries one failed signed request and then loads', async ({ page }) => {
  await login(page);
  let requests = 0;
  await page.route('**/seafoodeck-private/**', async (route) => {
    requests++;
    if (requests === 1) await route.fulfill({ status: 403, body: 'Expired test URL' });
    else await route.continue();
  });
  await page.goto('/#profile/atlantic-cod');
  const image = page.locator('.cover-photo img');
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((i) => (i as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  expect(requests).toBe(2);
});
test('blocked localStorage does not block the learning session', async ({ page }) => {
  // Every Web Storage call throws: drafts and the tab's session token may be lost, but the
  // account session (cookie) and the server-side progress keep the game working.
  await page.addInitScript(() => {
    for (const name of ['getItem', 'setItem', 'removeItem', 'clear'] as const)
      Object.defineProperty(Storage.prototype, name, {
        value: () => {
          throw new Error('blocked');
        },
      });
  });
  await login(page);
  const game = await start(page, 'Flashcard tên loài');
  await flip(page);
  await rate(page);
  await expect(page.getByText(`Câu 2 / ${game.questions.length}`, { exact: true })).toBeVisible();
  await rateAll(page);
  expect(await sessionRow(page, game.id)).toMatchObject({ selfRated: game.questions.length });
});
for (const viewport of [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 390, height: 740 },
])
  test(`flashcard fits ${viewport.width}×${viewport.height} with all six species`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'mobile', 'Phone-only viewport check');
    await page.setViewportSize(viewport);
    await login(page);
    const species = [...new Set(pack.names.map((n) => n.speciesId))];
    expect(species).toHaveLength(6);
    const fits = async () => {
      const dims = await page.evaluate(() => ({
        h: document.documentElement.scrollHeight,
        v: innerHeight,
        w: document.documentElement.scrollWidth,
        vw: innerWidth,
        body: document.querySelector('.pilot-question-body')!.scrollHeight,
        client: document.querySelector('.pilot-question-body')!.clientHeight,
      }));
      expect(dims.h).toBeLessThanOrEqual(dims.v);
      expect(dims.w).toBeLessThanOrEqual(dims.vw);
      expect(dims.body).toBeLessThanOrEqual(dims.client);
    };
    // The profile's round is the three cards of that species.
    for (const id of species) {
      await page.goto('/#profile/' + id);
      await page.getByRole('button', { name: 'Chỉ học flashcard · 3 thẻ' }).click();
      for (let i = 1; i <= 3; i++) {
        await expect(page.getByText(`Câu ${i} / 3`, { exact: true })).toBeVisible();
        await expect(flipButton(page)).toBeVisible();
        await fits();
        await flip(page);
        await fits();
        await rate(page);
      }
      await expect(page.getByRole('heading', { name: 'Tổng kết lượt học' })).toBeVisible();
    }
  });
async function checkLayout(page: Page) {
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const contained = async (selector: string) => {
    await expect.poll(() => page.locator(selector).count()).toBeGreaterThan(0);
    const values = await page
      .locator(selector)
      .evaluateAll((imgs) => imgs.map((i) => getComputedStyle(i).objectFit));
    expect(values.every((v) => v === 'contain')).toBe(true);
  };
  await page.goto('/#home');
  await expect(page.locator('.home-catch')).toBeVisible();
  await contained('.home-catch .species-card-photo img');
  expect(await fits()).toBe(true);
  await page.goto('/#library');
  await expect(page.locator('.library-card').first()).toBeVisible();
  await contained('.library-card .species-card-photo img');
  expect(await fits()).toBe(true);
  // The first species on the page whose photo is published, so the cover has an <img>.
  const href = await page
    .locator('.library-card:has(.species-card-photo img) a')
    .first()
    .getAttribute('href');
  expect(href).toMatch(/^#profile\/.+/);
  await page.goto('/' + href);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await contained('.cover-photo img');
  expect(await fits()).toBe(true);
}
// One login covers every viewport of a project: the login limiter allows 20 attempts per 10 minutes.
test('home, library and profile never scroll sideways and show whole photos', async ({
  page,
}, info) => {
  // The second student has learned nothing yet, so Home still shows today's haul with photos
  // (the first student may have finished every species in the phone flashcard checks).
  await login(page, users.second);
  await test.step(`project viewport (${info.project.name})`, () => checkLayout(page));
  if (info.project.name === 'mobile')
    await test.step('320×640 phone', async () => {
      await page.setViewportSize({ width: 320, height: 640 });
      await checkLayout(page);
    });
  else
    await test.step('1280×800 laptop', async () => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await checkLayout(page);
    });
});
test('invite code through "Học thử bằng mã mời" opens the reduced trial Home without /me/*', async ({
  page,
}) => {
  const meRequests: string[] = [];
  page.on('request', (r) => {
    if (/^\/api\/v1\/me(\/|$)/.test(new URL(r.url()).pathname)) meRequests.push(r.url());
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Học thử bằng mã mời', exact: true }).click();
  await page.getByLabel('Mã mời', { exact: true }).fill(secrets.LEARNER_INVITE_CODE);
  await page.getByRole('button', { name: 'Vào bộ học', exact: true }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Học thử: chọn loài và chế độ luyện' }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Luyện nghiệp vụ' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Đăng nhập để lưu tiến độ' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Thả lưới' })).toHaveCount(0);
  await expect(page.locator('.home-rope, .home-catch')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Bốn kỹ năng của bạn' })).toHaveCount(0);
  const nav = page.getByRole('navigation', { name: 'Điều hướng chính' });
  await expect(nav.getByRole('link')).toHaveText(['Học', 'Thư viện']);
  await expect(page.getByRole('link', { name: /Tài khoản/ })).toHaveCount(0);
  // Account-only routes fall back to Home.
  await page.goto('/#progress');
  await expect(page).toHaveURL(/#home$/);
  // The trial still learns, and its summary has no points total, level or goal.
  await start(page, 'Flashcard tên loài');
  await rateAll(page);
  await expect(page.locator('.haul-figures')).toBeVisible();
  await expect(page.locator('.round-gain, .goal-bar')).toHaveCount(0);
  await matchAll(page, await start(page, 'Ghép tên thương mại'));
  await expect(page.getByRole('heading', { name: '5 / 5 loài vào lưới' })).toBeVisible();
  await expect(page.locator('.round-gain, .goal-bar')).toHaveCount(0);
  await page.goto('/#library');
  await expect(page.locator('.library-card').first()).toBeVisible();
  expect(meRequests).toEqual([]);
});
test('progress survives cleared browser storage and a fresh login (server-side)', async ({
  page,
  browser,
}, info) => {
  await login(page, users.persist);
  await page.goto('/#progress');
  await expect(page.getByText('Chưa có phiên nào.', { exact: false })).toBeVisible();
  await page.goto('/#home');
  const response = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/learning/sessions') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Thả lưới', exact: true }).click();
  const game = (await (await response).json()) as Game;
  expect(game.mode).toBe('flashcard');
  await rateAll(page);
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.context().clearCookies();
  await page.close();
  const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, baseURL } = info.project
    .use as BrowserContextOptions;
  const fresh = await browser.newContext({
    viewport,
    userAgent,
    isMobile,
    hasTouch,
    deviceScaleFactor,
    baseURL,
  });
  try {
    const again = await fresh.newPage();
    await login(again, users.persist);
    await again.getByRole('link', { name: 'Tiến độ', exact: true }).click();
    await expect(again.getByRole('heading', { name: 'Tiến độ học của bạn' })).toBeVisible();
    const figure = (label: string) =>
      again
        .locator('.progress-figures div')
        .filter({ has: again.getByText(label, { exact: true }) });
    await expect(figure('Thẻ tự đánh giá').locator('dd')).toHaveText(String(game.questions.length));
    await expect(again.locator('.progress-sessions-list li')).toHaveCount(1);
    await expect(again.getByText('Chưa có phiên nào.', { exact: false })).toHaveCount(0);
  } finally {
    await fresh.close();
  }
});
test('a must-change account only reaches the password screen until it changes', async ({
  page,
}) => {
  const user = users.must;
  await page.goto('/');
  await page.getByLabel(/^(Email hoặc )?tên đăng nhập$/i).fill(user.username);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  const heading = page.getByRole('heading', { level: 1, name: 'Đổi mật khẩu' });
  await expect(heading).toBeVisible();
  for (const route of ['#home', '#progress', '#review', '#library', '#account', '#study']) {
    await page.goto('/' + route);
    await expect(heading).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Luyện nghiệp vụ' })).toHaveCount(0);
  }
  const next = secret();
  await page.getByLabel('Mật khẩu hiện tại', { exact: true }).fill(user.password);
  await page.getByLabel(/^Mật khẩu mới/).fill(next);
  await page.getByLabel('Nhập lại mật khẩu mới', { exact: true }).fill(next);
  await page.getByRole('button', { name: 'Đổi mật khẩu', exact: true }).click();
  user.password = next;
  await page.goto('/#home');
  await expect(page.getByRole('heading', { name: 'Luyện nghiệp vụ' })).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 1, name: /Mẻ lưới hôm nay: \d+ loài đang chờ/ }),
  ).toBeVisible();
  await expect(heading).toHaveCount(0);
});
test('logging out and in as another student never shows the first student’s data', async ({
  page,
}, info) => {
  await login(page);
  // Straight after the form login (no reload) the shell knows who is signed in: desktop shows
  // the display name in the account entry, phones an icon-only "Tài khoản" link.
  await expect(
    page.getByRole('link', {
      name: isDesktop(info) ? 'Tài khoản: QA e2e' : 'Tài khoản',
      exact: true,
    }),
  ).toBeVisible();
  await start(page, 'Flashcard tên loài');
  await rateAll(page);
  const figure = (label: string) =>
    page
      .locator('.progress-figures div')
      .filter({ has: page.getByText(label, { exact: true }) })
      .locator('dd');
  await page.getByRole('link', { name: 'Tiến độ', exact: true }).click();
  await expect(page.locator('.progress-sessions-list li').first()).toBeVisible();
  await expect(page.getByText('Chưa có phiên nào.', { exact: false })).toHaveCount(0);
  // The first student's own figures are non-zero, so the zeros below can only come from isolation.
  await expect(figure('Thẻ tự đánh giá')).not.toHaveText('0');
  await expect(figure('Loài đã vào lịch')).not.toHaveText(/^0 \//);
  await page.getByRole('button', { name: 'Đăng xuất' }).click();
  await expect(page.getByLabel(/^(Email hoặc )?tên đăng nhập$/i)).toBeVisible();
  await login(page, users.second);
  await expect(page.locator('.home-skills')).toBeVisible();
  await page.getByRole('link', { name: 'Tiến độ', exact: true }).click();
  await expect(page.getByText('Chưa có phiên nào.', { exact: false })).toBeVisible();
  await expect(page.locator('.progress-sessions-list')).toHaveCount(0);
  await expect(figure('Thẻ tự đánh giá')).toHaveText('0');
  await expect(figure('Câu được chấm')).toHaveText('0');
  await expect(figure('Loài đã vào lịch')).toHaveText(/^0 \//);
  await page.goto('/#review');
  await expect(page.getByRole('heading', { name: 'Chưa có mục ôn tập' })).toBeVisible();
});

test('a round shows what it earned; Home and Progress then agree with it', async ({ page }) => {
  await login(page, users.gain);
  await expect(page.locator('.goal-bar')).toContainText('Hôm nay 0/10 câu');
  const game = await start(page, 'Flashcard tên loài');
  await rateAll(page);
  // 5 points per rated card, whatever the rating; this is the account's first round.
  const cards = game.questions.length,
    points = 5 * cards;
  const gain = page.locator('.round-gain');
  await expect(gain.locator('.round-gain-points')).toBeVisible();
  await expect(gain.locator('.round-gain-points')).toHaveText(`+${points} điểm · tổng ${points}`);
  await expect(gain.locator('.goal-bar')).toContainText(`Hôm nay ${cards}/10 câu`);
  await page.reload();
  await expect(gain.locator('.round-gain-points')).toHaveText(`+${points} điểm · tổng ${points}`);
  expect(await me<MeDaily>(page, 'daily')).toMatchObject({ points, answeredToday: cards });
  await page.getByRole('link', { name: 'Về học tập', exact: true }).click();
  await expect(page.locator('.today-level')).toHaveText(`Tập sự · ${points} điểm`);
  await expect(page.locator('.goal-bar')).toContainText(`Hôm nay ${cards}/10 câu`);
  await page.getByRole('link', { name: 'Tiến độ', exact: true }).click();
  await expect(page.locator('.level-card')).toContainText(`còn ${500 - points} điểm`);
  await expect(page.locator('.week-bars li').last()).toContainText(`${cards} câu`);
});

test('a match round: a miss, a reload mid-leg, three legs, the table and the points agree with Home', async ({
  page,
}, info) => {
  await login(page, users.board);
  const game = await start(page, 'Ghép tên thương mại');
  const [en, ja, scientific] = game.questions;
  // Five species and one name too many; nothing in the game says which.
  expect(en.left).toHaveLength(5);
  expect(en.right).toHaveLength(6);
  expect(JSON.stringify(game)).not.toMatch(/"(pairs|targets|decoys?|correctOption|explanation)":/);
  const points = (n: number) =>
    expect(page.locator('.board-points')).toHaveText(`${n} điểm`, { useInnerText: true });
  /** No sideways scroll, cells a finger can hit, and no name broken inside a word. */
  const checkBoard = async (sizes: { width: number; height: number }[]) => {
    const own = page.viewportSize()!;
    for (const size of sizes) {
      await page.setViewportSize(size);
      const board = await page.evaluate(() => {
        const range = document.createRange();
        const broken: string[] = [];
        for (const name of document.querySelectorAll(
          '.board-name [lang="en"], .board-name [lang="la"]',
        )) {
          const text = name.firstChild!;
          for (const word of text.textContent!.matchAll(/[^\s-]+/g)) {
            range.setStart(text, word.index);
            range.setEnd(text, word.index + word[0].length);
            if (range.getClientRects().length > 1) broken.push(word[0]);
          }
        }
        const buttons = [...document.querySelectorAll('.board-cell')];
        const cells = buttons.map((c) => c.getBoundingClientRect());
        return {
          sideways: document.documentElement.scrollWidth - innerWidth,
          smallest: Math.min(...cells.flatMap((c) => [c.width, c.height])),
          broken,
          // Covered by nothing (the phone's bottom bar) and not below the fold.
          hidden: buttons.filter((b, i) => {
            const { left, width, bottom } = cells[i];
            return !b.contains(document.elementFromPoint(left + width / 2, bottom - 3));
          }).length,
        };
      });
      const at = `${size.width}×${size.height}`;
      expect(board.sideways, at).toBeLessThanOrEqual(0);
      expect(board.smallest, at).toBeGreaterThanOrEqual(44);
      expect(board.broken, at).toEqual([]);
      // The English leg shows every name on a phone without scrolling.
      if (size.width === 390 && (await page.getByText('Chặng 1/3').isVisible()))
        expect(board.hidden, at).toBe(0);
    }
    await page.setViewportSize(own);
  };
  const sizes = isDesktop(info)
    ? [{ width: 1280, height: 800 }]
    : [
        { width: 320, height: 568 },
        { width: 390, height: 844 },
      ];

  // English: the first species meets a wrong name first.
  await onLeg(page, 1);
  await checkBoard(sizes);
  const [first, ...others] = en.left!;
  const right = rightOf(en, first.label);
  const wrong = en.right!.find((o) => o.id !== right.id)!;
  const reply = page.waitForResponse((r) => r.url().endsWith(`/questions/${en.id}/pairs`));
  await cell(page, first.id).click();
  await cell(page, wrong.id).click();
  const verdict = await (await reply).text();
  expect(JSON.parse(verdict)).toMatchObject({ correct: false, allSolved: false });
  expect(verdict).not.toContain(right.id);
  await expect(cell(page, first.id)).toHaveAttribute('data-state', 'wrong');
  await expect(page.locator('.board-said')).toContainText('Chưa đúng.');
  // The species stays chosen, so only the name is picked again; that earns nothing.
  await expect(cell(page, first.id)).toHaveAttribute('aria-pressed', 'true');
  await cell(page, right.id).click();
  await expect(cell(page, first.id)).toHaveAttribute('data-state', 'solved');
  await points(0);
  for (const left of others) await solve(page, en, left);
  await points(40);
  const sheet = page.locator('.quick-sheet');
  await expect(sheet).toContainText('Xong chặng Anh · 4/5');
  await expect(sheet.getByRole('list', { name: 'Các cặp cần nhớ lại' })).toHaveText(
    `${first.label}: ${right.label}`,
  );
  // A leg without a miss would have moved on by now.
  await page.waitForTimeout(1800);
  await expect(sheet).toContainText('Xong chặng Anh · 4/5');
  await sheet.getByRole('button', { name: 'Tiếp', exact: true }).click();

  // Japanese: three pairs, a reload, the other two.
  await onLeg(page, 2);
  await checkBoard(sizes);
  for (const left of ja.left!.slice(0, 3)) await solve(page, ja, left);
  await points(70);
  await expect(page.locator('.combo-chip')).toHaveText('Combo ×7');
  await page.reload();
  await onLeg(page, 2);
  await points(70);
  await expect(page.locator('.combo-chip')).toHaveText('Combo ×7');
  await expect(page.locator('.board-col').first().locator('[data-state="solved"]')).toHaveCount(3);
  await expect(cell(page, first.id)).toContainText(nameOf(first.label, 'en'));
  await expect(cell(page, first.id)).toContainText(nameOf(first.label, 'ja'));
  for (const left of ja.left!.slice(3)) await solve(page, ja, left);
  await expect(sheet).toContainText('Xong chặng Nhật · 5/5');

  await onLeg(page, 3);
  await checkBoard(sizes);
  for (const left of scientific.left!) await solve(page, scientific, left);

  // Summary: figures count pairs, the table has the four names of all five species.
  const checkSummary = async () => {
    await expect(page.getByRole('heading', { name: '4 / 5 loài vào lưới' })).toBeVisible();
    const figures = page.locator('.haul-figures div');
    await expect(figures).toHaveCount(2);
    await expect(figures.nth(0)).toHaveText('Cặp được chấm15');
    await expect(figures.nth(1)).toHaveText('Đúng lần đầu93%');
    await expect(page.locator('.haul-points')).toHaveText('140 điểm');
    await expect(page.getByText('Combo cao nhất: ×14', { exact: true })).toBeVisible();
    const rows = page.locator(isDesktop(info) ? '.name-table tbody tr' : '.name-blocks > li');
    await expect(rows).toHaveCount(5);
    for (const [i, left] of en.left!.entries()) {
      await expect(rows.nth(i)).toContainText(left.label);
      for (const kind of ['en', 'ja', 'scientific'] as const)
        await expect(rows.nth(i)).toContainText(nameOf(left.label, kind));
    }
    await expect(page.locator('.name-cell')).toHaveCount(15);
    await expect(page.locator('.name-cell[data-missed]')).toHaveText(
      `${right.label}, chưa đúng lần đầu`,
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
  };
  await checkSummary();
  await expect(page.getByRole('button', { name: 'Chơi lại', exact: true })).toBeEnabled();

  // Fifteen answers reach the day's goal of ten; quests of the day may add to the total.
  const daily = await me<MeDaily>(page, 'daily');
  expect(daily.answeredToday).toBe(15);
  const quests = daily.quests.filter((q) => q.completed).reduce((sum, q) => sum + q.points, 0);
  expect(daily.points).toBe(140 + quests);
  expect(await sessionRow(page, game.id)).toMatchObject({ mode: 'match', answered: 15 });
  const gain = page.locator('.round-gain');
  await expect(gain).toContainText(`tổng ${daily.points}`);
  await expect(gain).toContainText('Đạt mục tiêu hôm nay');
  await page.reload();
  await checkSummary();
  await page.getByRole('link', { name: 'Về học tập', exact: true }).click();
  await expect(page.locator('.today-level')).toHaveText(`Tập sự · ${daily.points} điểm`);
  await expect(page.locator('.goal-bar')).toContainText('15/10 câu');

  // Home still holds the finished round; "Ôn lỗi" there asks only the pair that was missed.
  await page.goto('/#study');
  await checkSummary();
  const opened = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/learning/sessions') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Ôn lỗi', exact: true }).click();
  const retry = (await (await opened).json()) as Game;
  expect(retry.questions).toHaveLength(1);
  const [again] = retry.questions;
  expect(again.left!.map((o) => o.label)).toEqual([first.label]);
  expect(again.right).toHaveLength(4);
  await expect(cell(page, again.left![0].id)).toBeVisible();
  await pastGuard(page);
  await solve(page, again, again.left![0]);
  await expect(page.getByText('Ghép xong · 1/1')).toBeVisible();
  await next(page, true);
  await expect(page.getByRole('heading', { name: 'Tổng kết lượt học' })).toBeVisible();
  await expect(page.locator('.name-table, .name-blocks')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Chơi lại', exact: true })).toHaveCount(0);
});

test('a pair the network lost is kept and sent again; "Chơi lại" opens a new match round', async ({
  page,
}) => {
  await login(page, users.replay);
  const game = await start(page, 'Ghép tên thương mại');
  const [en, ...rest] = game.questions;
  await onLeg(page, 1);
  const [first, ...others] = en.left!;
  let blocked = 0;
  await page.route('**/questions/*/pairs', (r) => {
    blocked++;
    return r.abort();
  });
  await cell(page, first.id).click();
  await cell(page, rightOf(en, first.label).id).click();
  await expect(page.getByRole('alert')).toContainText('Không kết nối được máy chủ');
  // One quiet resend came first; the pair stays where the learner put it.
  expect(blocked).toBe(2);
  await expect(cell(page, first.id)).toHaveAttribute('data-state', 'pending');
  await page.unroute('**/questions/*/pairs');
  await page.getByRole('button', { name: 'Gửi lại', exact: true }).click();
  await expect(cell(page, first.id)).toHaveAttribute('data-state', 'solved');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('.board-points')).toHaveText('10 điểm');
  for (const left of others) await solve(page, en, left);
  for (const [i, leg] of rest.entries()) {
    await onLeg(page, (i + 2) as 2 | 3);
    for (const left of leg.left!) await solve(page, leg, left);
  }
  await expect(page.getByRole('heading', { name: '5 / 5 loài vào lưới' })).toBeVisible();
  await expect(page.locator('.haul-points')).toHaveText('150 điểm');

  const opened = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/learning/sessions') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Chơi lại', exact: true }).click();
  const response = await opened;
  // No species is sent: the server picks new ones.
  expect(response.request().postDataJSON()).toEqual({ mode: 'match', board: true });
  const again = (await response.json()) as Game;
  expect(again.id).not.toBe(game.id);
  await onLeg(page, 1);
  await expect(page.locator('.board-points')).toHaveText('0 điểm');
  await expect(page.locator('.board-cell[data-state]')).toHaveCount(0);
  await solve(page, again.questions[0], again.questions[0].left![0]);
});

test('three flashcard fronts: a tap anywhere flips, the hidden name is nowhere, the choice stays', async ({
  page,
}) => {
  await login(page);
  await page.getByLabel('Học loài nào?').selectOption({ label: 'Vẹm xanh' });
  const game = await start(page, 'Flashcard tên loài');
  const cards = game.questions;
  expect(cards).toHaveLength(9);
  expect(cards[0].front).toBe('Vẹm xanh');
  expect(new Set(cards.map((q) => q.front)).size).toBe(3);
  const asked = (i: number) =>
    nameOf(
      cards[i].front!,
      ({ 'Tên tiếng Anh': 'en', 'Tên tiếng Nhật': 'ja', 'Tên khoa học': 'scientific' } as const)[
        cards[i].prompt
      ]!,
    );
  const count = (i: number) => page.getByText(`Câu ${i + 1} / 9`, { exact: true });
  const photo = page.locator('.flash-card img').first();
  /** Alt texts, labels, headings, the page title: everything the browser holds. */
  const everything = async () => (await page.title()) + (await page.content());
  /** The back always has both names. */
  const checkBack = async (i: number) => {
    await expect(page.getByRole('button', { name: 'Đã nhớ', exact: true })).toBeVisible();
    await expect(page.locator('.flash-card')).toContainText(cards[i].front!);
    await expect(page.locator('.flash-card')).toContainText(asked(i));
  };

  await expect(count(0)).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Tên Việt và ảnh' })).toBeChecked();
  await expect(page.locator('.flash-card')).toContainText(cards[0].front!);
  await expect(photo).toBeVisible();
  expect(await everything()).not.toContain(asked(0));
  await pastGuard(page);
  await photo.click();
  await checkBack(0);
  await rate(page, 'Chưa nhớ');

  await expect(count(1)).toBeVisible();
  await page.getByRole('radio', { name: 'Tên nước ngoài' }).check();
  const foreign = (i: number) => page.getByRole('heading', { name: asked(i), exact: true });
  await expect(foreign(1)).toBeVisible();
  // The choice and the card survive a reload.
  await page.reload();
  await expect(count(1)).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Tên nước ngoài' })).toBeChecked();
  await expect(foreign(1)).toBeVisible();
  await expect(page.getByText('Tên tiếng Việt?', { exact: true })).toBeVisible();
  await expect(page.locator('.flash-card img')).toHaveCount(0);
  expect(await everything()).not.toContain(cards[1].front!);
  await pastGuard(page);
  await foreign(1).click();
  await checkBack(1);
  await rate(page);
  await expect(count(2)).toBeVisible();
  await expect(foreign(2)).toBeVisible();
  await flip(page);
  await rate(page);

  // The first species again, which has a photo (one species of the test deck has none).
  await expect(count(3)).toBeVisible();
  expect(cards[3].front).toBe('Vẹm xanh');
  await page.getByRole('radio', { name: 'Chỉ ảnh' }).check();
  await expect(
    page.getByRole('heading', { name: `${cards[3].prompt}?`, exact: true }),
  ).toBeVisible();
  await expect(photo).toBeVisible();
  const html = await everything();
  expect(html).not.toContain(cards[3].front!);
  expect(html).not.toContain(asked(3));
  await pastGuard(page);
  await photo.click();
  await checkBack(3);
  await rate(page);

  await expect(count(4)).toBeVisible();
  await page.getByRole('radio', { name: 'Tên Việt và ảnh' }).check();
  await expect(page.locator('.flash-card')).toContainText(cards[4].front!);
  await rateAll(page);
  expect(await sessionRow(page, game.id)).toMatchObject({ mode: 'flashcard', selfRated: 9 });
});

// ---------------------------------------------------------------------------------------------
// Phase 2.5e: the learner host carries no trace of the Studio app.
// ---------------------------------------------------------------------------------------------

/** Studio screen/chunk file names and staff API paths: none may ever be requested by a learner page. */
const STUDIO_FILE =
  /\/(Admin|HsAdmin|UsersAdmin|BulkUsers|AdminTabs|ManagerLearners|ManagerLearnerDetail|StudioApp|StaffLogin|admin|users)-[\w-]+\.\w+$/;
const STAFF_API = /^\/api\/v1\/(admin|manager|docs|openapi)/i;
/** Every request a page makes that points at the Studio origin, a studio file or a staff endpoint. */
function studioRequests(page: Page) {
  const seen: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.origin === STUDIO || STUDIO_FILE.test(url.pathname) || STAFF_API.test(url.pathname))
      seen.push(r.url());
  });
  return seen;
}

test('learner journeys (visitor, trial, student) never request Studio assets or endpoints', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(150_000);
  const seen = studioRequests(page);
  // Signed-out visitor, including staff-looking hash routes.
  await page.goto('/');
  await expect(page.getByLabel(/^(Email hoặc )?tên đăng nhập$/i)).toBeVisible();
  for (const route of ['#admin', '#admin/users', '#manager', '#study'])
    await page.goto('/' + route);
  await expect(page.getByLabel(/^(Email hoặc )?tên đăng nhập$/i)).toBeVisible();
  // Student: every screen, a profile, a study round; staff routes bounce to Home.
  await login(page);
  for (const [route, ready] of [
    ['#library', '.library-card'],
    ['#progress', 'h1'],
    ['#review', 'h1'],
    ['#account', 'h1'],
    ['#profile/atlantic-cod', '.cover-photo img'],
  ] as const) {
    await page.goto('/' + route);
    await expect(page.locator(ready).first()).toBeVisible();
  }
  await start(page, 'Flashcard tên loài');
  for (const route of ['#admin', '#admin/users', '#manager', '#manager/learner/x']) {
    await page.goto('/' + route);
    await expect(page).toHaveURL(/#home$/);
  }
  // Invite-code trial.
  const trial = await newProjectPage(browser, info, LEARNER);
  try {
    const seenTrial = studioRequests(trial.page);
    await trial.page.goto('/');
    await trial.page.getByRole('button', { name: 'Học thử bằng mã mời', exact: true }).click();
    await trial.page.getByLabel('Mã mời', { exact: true }).fill(secrets.LEARNER_INVITE_CODE);
    await trial.page.getByRole('button', { name: 'Vào bộ học', exact: true }).click();
    await expect(trial.page.getByRole('heading', { name: 'Luyện nghiệp vụ' })).toBeVisible();
    await trial.page.goto('/#library');
    await expect(trial.page.locator('.library-card').first()).toBeVisible();
    await trial.page.goto('/#admin');
    await expect(trial.page).toHaveURL(/#home$/);
    expect(seenTrial).toEqual([]);
  } finally {
    await trial.context.close();
  }
  expect(seen).toEqual([]);
  // No learner page links to the Studio host or names it.
  const html = await page.content();
  expect(html).not.toContain(new URL(STUDIO).host);
  expect(html).not.toMatch(/Seafood Deck Studio|Quản trị/);
});

test('the learner host serves no Studio file and none of its entry assets', async ({ request }) => {
  const studioIndex = await (await request.get(STUDIO + '/')).text();
  expect(studioIndex).toContain('<div id="root">');
  const assets = [...studioIndex.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  expect(assets.length).toBeGreaterThan(0);
  const learnerIndex = await (await request.get(LEARNER + '/')).text();
  // Content-hashed files both builds share byte for byte (the bundler runtime) are not Studio code.
  const studioOnly = assets.filter((path) => !learnerIndex.includes(path));
  expect(studioOnly.some((path) => /\/assets\/index-[\w-]+\.js$/.test(path))).toBe(true);
  for (const path of studioOnly) {
    // The learner host answers 404 for the Studio's own files (hashed assets have no SPA fallback).
    const response = await request.get(LEARNER + path);
    expect(response.status(), path).toBe(404);
  }
});
