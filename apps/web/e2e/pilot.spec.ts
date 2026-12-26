// Learner app on the learner origin (projects `desktop` and `mobile`). Staff, manager and admin
// flows live in studio.spec.ts and run against the Studio origin.
import { test, expect, type BrowserContextOptions, type Page } from '@playwright/test';
import type { ApiQuestion, Game, MeDaily, Score } from '../src/pilot/api';
import { SPECIES } from '../../../scripts/qa-group-deck.mjs';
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
  tile,
  useGroupDeck,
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
  quiz: { role: 'student' },
  group: { role: 'student' },
  code: { role: 'student' },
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
  // The seeded deck has no groups, so the list offers none.
  await expect(species.locator('optgroup')).toHaveCount(1);
  const settings = (title: string) =>
    page.getByRole('radiogroup', { name: title }).locator('label');
  await expect(settings('Kiểu câu')).toHaveText(['Trộn', 'Nhìn hình', 'Nhìn tên']);
  await expect(settings('Đọc tiếng')).toHaveText(['Anh', 'Nhật', 'Khoa học']);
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
  // Photo questions only: with its photo blocked a question is never timed, and "Bỏ qua" moves on
  // by itself. Nothing was missed, so there is no retry phase before the summary.
  await page.getByRole('link', { name: 'Học', exact: true }).click();
  await page.getByRole('radio', { name: 'Nhìn hình', exact: true }).check();
  const quiz = await start(page, 'Đố nhanh');
  expect(quiz.questions.every((q) => q.type === 'image')).toBe(true);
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
// "Đố nhanh" and practice by group, over a small deck that has groups.
// ---------------------------------------------------------------------------------------------
test.describe('Đố nhanh và học theo nhóm', () => {
  let deck: Awaited<ReturnType<typeof useGroupDeck>> | undefined;
  test.beforeAll(async ({ playwright }) => {
    deck = await useGroupDeck(playwright);
  });
  test.afterAll(async () => {
    await deck?.restore();
  });

  const speciesOf = (vi: string) => SPECIES.find((s) => s.vi === vi)!;
  /** The species a name question asks about. */
  const askedSpecies = (q: ApiQuestion) => SPECIES.find((s) => s[q.asked!.lang] === q.asked!.text)!;
  const option = (page: Page, q: ApiQuestion, id: string) =>
    page.locator('.quick-option').nth(q.options!.findIndex((o) => o.id === id));
  const count = (page: Page, i: number, total: number) =>
    page.getByText(`Câu ${i + 1} / ${total}`, { exact: true });
  /** Answers question `i` once it is on screen; `pick` chooses among the ids of its options. */
  async function answer(page: Page, game: Game, i: number, pick?: (q: ApiQuestion) => string) {
    const q = game.questions[i];
    await expect(count(page, i, game.questions.length)).toBeVisible();
    if (q.type === 'image') {
      const photo = page.locator('.quick-question img');
      await expect
        .poll(() => photo.evaluate((img) => (img as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
    }
    await pastGuard(page);
    // Nothing tells which photo is which; a name question is answered right.
    const id =
      pick?.(q) ??
      (q.type === 'image'
        ? q.options![0].id
        : q.options!.find((o) => o.label === askedSpecies(q).vi)!.id);
    const sent = page.waitForResponse((r) => r.url().endsWith(`/questions/${q.id}/attempts`));
    await option(page, q, id).click();
    const response = await sent;
    expect(response.status()).toBe(201);
    return (await response.json()) as Score;
  }
  /** A wrong answer waits for "Tiếp"; a right one moves on by itself. */
  const moveOn = async (page: Page, score: Score) => {
    if (!score.correct) await page.getByRole('button', { name: 'Tiếp', exact: true }).click();
  };
  /** Leaves the retry phase, if there is one, for the summary. */
  async function toSummary(page: Page) {
    const heading = page.getByRole('heading', { name: 'Tổng kết lượt học' });
    const leave = page.getByRole('button', { name: 'Xem tổng kết', exact: true });
    await expect(heading.or(leave).first()).toBeVisible();
    if (await leave.isVisible()) await leave.click();
    await expect(heading).toBeVisible();
  }
  const startRequest = (page: Page) =>
    page.waitForRequest(
      (r) => r.url().endsWith('/api/v1/learning/sessions') && r.method() === 'POST',
    );

  test('a mixed round: photo and name questions, no key before the answer, species in Vietnamese after it', async ({
    page,
  }) => {
    await login(page, users.quiz);
    await expect(page.getByLabel('Học loài nào?').locator('optgroup').first()).toHaveAttribute(
      'label',
      'Cả nhóm',
    );
    await expect(tile(page, 'Đố nhanh')).toContainText('Nhìn hình hoặc nhìn tên, chọn tên đúng.');
    await expect(tile(page, 'Đố nhanh')).toContainText('10 câu');
    const request = startRequest(page);
    const game = await start(page, 'Đố nhanh');
    expect((await request).postDataJSON()).toEqual({ mode: 'quiz', ask: 'mix', timed: true });
    expect(JSON.stringify(game)).not.toMatch(
      /"(correctOption|correct|targetId|targetName|targetLabel|explanation|source|assetId|optionNames)":/,
    );
    const { questions } = game;
    expect(questions).toHaveLength(10);
    // Not every species has a photo, and each species is asked once.
    const photos = questions.filter((q) => q.type === 'image');
    expect(photos.length).toBeGreaterThanOrEqual(1);
    expect(photos.length).toBeLessThanOrEqual(SPECIES.filter((s) => s.photo).length);
    expect(questions.filter((q) => q.type === 'name')).toHaveLength(10 - photos.length);

    const missedName = questions.findIndex((q) => q.type === 'name');
    const species: string[] = [];
    for (const [i, q] of questions.entries()) {
      await expect(count(page, i, 10)).toBeVisible();
      const own = page.locator('.quick-question');
      if (q.asked) {
        const name = own.locator('.quick-asked-name');
        await expect(name).toHaveText(q.asked.text);
        const lang = { en: 'en', ja: 'ja', scientific: 'la' }[q.asked.lang];
        await expect(name).toHaveAttribute('lang', lang);
        await expect(own.locator('img')).toHaveCount(0);
      } else if (q.answerLang !== 'vi') {
        // The options are foreign names: no species is named in Vietnamese anywhere in the page.
        const html = await own.innerHTML();
        for (const s of SPECIES) expect(html).not.toContain(s.vi);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(0);
      const score = await answer(
        page,
        game,
        i,
        i === missedName
          ? (x) => x.options!.find((o) => o.label !== askedSpecies(x).vi)!.id
          : undefined,
      );
      const target = speciesOf(score.targetLabel!);
      species.push(target.vi);
      if (q.asked) {
        expect(target.vi).toBe(askedSpecies(q).vi);
        expect(score.correct).toBe(i !== missedName);
      } else expect(target.photo).not.toBeNull();
      const right = q.options!.find((o) => o.id === score.correctOption)!;
      expect(right.label).toBe(target[q.answerLang ?? 'vi']);
      await expect(option(page, q, right.id)).toHaveClass(/is-right/);
      if (q.answerLang !== 'scientific')
        await expect(option(page, q, right.id)).toContainText(target.scientific);
      await moveOn(page, score);
    }
    expect(new Set(species).size).toBe(10);

    // One name was missed, so the round asks it again first.
    await expect(page.getByRole('button', { name: 'Xem tổng kết', exact: true })).toBeVisible();
    await toSummary(page);
    const names = await page.locator('.quick-review-name strong').allTextContents();
    expect([...names].sort()).toEqual([...species].sort());
    await page.getByRole('link', { name: 'Tiến độ', exact: true }).click();
    await expect(page.locator('.progress-sessions-list li').first()).toContainText('Đố nhanh');
  });

  test('a round over one group: only its species, and "Chơi lại" keeps style and group after a reload', async ({
    page,
  }) => {
    await login(page, users.group);
    const picker = page.getByLabel('Học loài nào?');
    await expect(picker.locator('optgroup[label="Cả nhóm"] option')).toHaveText([
      'Cá (5)',
      'Giáp xác (2)',
      'Nhuyễn thể (2)',
    ]);
    await picker.selectOption({ label: 'Cá (5)' });
    for (const [name, size] of [
      ['Flashcard tên loài', '9 thẻ'],
      ['Ghép tên thương mại', '5 loài'],
      ['Đố nhanh', '5 câu'],
      ['Dễ nhầm', '3 câu'],
      ['HS theo dạng hàng', '3 hồ sơ'],
      ['Đoán mã HS', '4 câu'],
    ])
      await expect(tile(page, name)).toContainText(size);
    await page.getByRole('radio', { name: 'Nhìn hình', exact: true }).check();
    await expect(tile(page, 'Đố nhanh')).toContainText('3 câu');
    await page.getByRole('radio', { name: 'Nhìn tên', exact: true }).check();
    await expect(tile(page, 'Đố nhanh')).toContainText('5 câu');

    const body = { mode: 'quiz', ask: 'name', group: 'fish', timed: true };
    const request = startRequest(page);
    const game = await start(page, 'Đố nhanh');
    expect((await request).postDataJSON()).toEqual(body);
    const onlyFish = (g: Game) => {
      expect(g.questions.map((q) => q.type)).toEqual(Array(5).fill('name'));
      const asked = g.questions.map(askedSpecies);
      expect(new Set(asked.map((s) => s.id)).size).toBe(5);
      expect(asked.every((s) => s.group === 'fish')).toBe(true);
    };
    onlyFish(game);
    await moveOn(page, await answer(page, game, 0));
    await expect(count(page, 1, 5)).toBeVisible();
    await page.reload();
    for (let i = 1; i < 5; i++) await moveOn(page, await answer(page, game, i));
    await expect(page.getByRole('heading', { name: 'Tổng kết lượt học' })).toBeVisible();
    await page.reload();

    const again = startRequest(page);
    const opened = page.waitForResponse(
      (r) => r.url().endsWith('/api/v1/learning/sessions') && r.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Chơi lại', exact: true }).click();
    expect((await again).postDataJSON()).toEqual(body);
    const replay = (await (await opened).json()) as Game;
    expect(replay.id).not.toBe(game.id);
    onlyFish(replay);
    await expect(count(page, 0, 5)).toBeVisible();
  });

  test('a group with two species opens flashcards only and says why the rest is closed', async ({
    page,
  }) => {
    await login(page, users.group);
    await page.getByLabel('Học loài nào?').selectOption({ label: 'Giáp xác (2)' });
    const flashcard = tile(page, 'Flashcard tên loài');
    await expect(flashcard).toBeEnabled();
    await expect(flashcard).toContainText('6 thẻ');
    for (const [name, why] of [
      ['Ghép tên thương mại', 'Nhóm này chưa đủ loài.'],
      ['Đố nhanh', 'Nhóm này chưa đủ loài.'],
      ['Dễ nhầm', 'Nhóm này chưa đủ loài.'],
      ['HS theo dạng hàng', 'Nhóm này chưa đủ hồ sơ HS.'],
      ['Đoán mã HS', 'Nhóm này chưa đủ mã HS.'],
      ['Nghe và chọn tên', 'Nhóm này chưa đủ loài.'],
    ]) {
      await expect(tile(page, name)).toBeDisabled();
      await expect(tile(page, name)).toContainText('Chưa mở');
      await expect(tile(page, name)).toContainText(why);
    }
    // Nothing to set for games that are closed.
    await expect(page.getByRole('radiogroup')).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
    const request = startRequest(page);
    const game = await start(page, 'Flashcard tên loài');
    expect((await request).postDataJSON()).toMatchObject({
      mode: 'flashcard',
      group: 'crustacean',
    });
    expect(game.questions).toHaveLength(6);
    expect(new Set(game.questions.map((q) => q.front))).toEqual(
      new Set(['Tôm sú', 'Tôm thẻ chân trắng']),
    );
    await rateAll(page);
  });

  /** The narrowest phone on the mobile project, the project's own size on desktop. */
  const narrow = async (page: Page, info: { project: { name: string } }) => {
    if (!isDesktop(info)) await page.setViewportSize({ width: 320, height: 568 });
  };
  /** Compared with the device: on phones the layout viewport grows with the page. */
  const sideways = async (page: Page) => {
    const { width } = page.viewportSize()!;
    return page.evaluate(
      (w) => Math.max(document.documentElement.scrollWidth, innerWidth) - w,
      width,
    );
  };

  test('Đoán mã HS: a round to the summary, no code outside the options before the answer, every answer waits for "Tiếp"', async ({
    page,
  }, info) => {
    await narrow(page, info);
    await login(page, users.code);
    const own = tile(page, 'Đoán mã HS');
    await expect(own).toContainText('Biết loài và dạng hàng, chọn mã 6 số.');
    await expect(own).toContainText('7 câu');
    const game = await start(page, 'Đoán mã HS');
    expect(game.mode).toBe('hsform');
    expect(JSON.stringify(game)).not.toMatch(
      /"(correctOption|correct|targetId|targetName|targetLabel|explanation|source|photoSource|assetId|optionUses)":/,
    );
    const { questions } = game;
    expect(questions).toHaveLength(7);
    const codeOf = ({ goods }: ApiQuestion) =>
      speciesOf(goods!.vi).hsForms.find((f) => f.form === goods!.form)!.hs6;
    const sheet = page.locator('.quick-sheet');
    const MISSED = 1;
    for (const [i, q] of questions.entries()) {
      await expect(count(page, i, 7)).toBeVisible();
      if (i === 2) {
        await page.reload();
        await expect(count(page, i, 7)).toBeVisible();
      }
      const { vi, scientific, form } = q.goods!;
      await expect(
        page.getByRole('heading', { level: 1, name: `${form} vào mã nào?`, exact: true }),
      ).toBeVisible();
      await expect(page.locator('.quick-goods')).toContainText(vi);
      await expect(page.locator('.quick-goods [lang="la"]')).toHaveText(scientific);
      await expect(page.locator('.quick-goods')).toContainText('Nháp, chưa duyệt');
      await expect(page.getByRole('button', { name: 'Tính giờ' })).toHaveCount(0);
      const code = codeOf(q);
      const right = q.options!.find((o) => o.label === code)!;
      // The code is one of the options; nothing else on the page holds it or says what one is for.
      const rest = await page.evaluate(() => {
        const copy = document.documentElement.cloneNode(true) as HTMLElement;
        copy.querySelector('.quick-options')!.remove();
        return copy.outerHTML;
      });
      expect(rest).not.toContain(code);
      await expect(page.locator('.quick-option')).toHaveText(q.options!.map((o) => o.label));
      expect(await sideways(page), `question ${i + 1}`).toBeLessThanOrEqual(0);
      const targets = await page
        .locator('.quick-option, .quick-skip')
        .evaluateAll((all) => all.map((b) => b.getBoundingClientRect().height));
      expect(Math.min(...targets)).toBeGreaterThanOrEqual(44);

      const picked = i === MISSED ? q.options!.find((o) => o.id !== right.id)! : right;
      const score = await answer(page, game, i, () => picked.id);
      expect(score.correct).toBe(i !== MISSED);
      expect(score.correctOption).toBe(right.id);
      await expect(option(page, q, right.id)).toHaveClass(/is-right/);
      await expect(option(page, q, right.id)).toContainText(`${vi} · ${form}`);
      await expect(page.locator('.quick-option .quick-names')).toHaveCount(q.options!.length);
      await expect(sheet).toContainText(`Đáp án: ${code}`);
      await expect(sheet).toContainText(score.explanation);
      await expect(sheet).toContainText('Mã để học, không dùng khai báo.');
      expect(await sideways(page), `answer ${i + 1}`).toBeLessThanOrEqual(0);
      if (i === 0) {
        // A right answer of any other quick round would have moved on by now.
        await page.waitForTimeout(1800);
        await expect(count(page, i, 7)).toBeVisible();
        await expect(sheet).toContainText('Mã để học, không dùng khai báo.');
      }
      await page.getByRole('button', { name: 'Tiếp', exact: true }).click();
    }

    // The missed code is asked again first; that changes neither the score nor the list.
    await expect(page.getByRole('heading', { name: 'Làm lại câu sai' })).toBeVisible();
    await toSummary(page);
    await expect(page.getByRole('heading', { name: '6 / 7 mục vào lưới' })).toBeVisible();
    await expect(page.locator('.haul-points')).toHaveText('60 điểm');
    const labels = await page.locator('.quick-review-name strong').allTextContents();
    expect([...labels].sort()).toEqual(
      questions.map((q) => `${q.goods!.vi} · ${codeOf(q)}`).sort(),
    );
    expect(await sideways(page), 'summary').toBeLessThanOrEqual(0);
    expect(await sessionRow(page, game.id)).toMatchObject({ mode: 'hsform', answered: 7 });
    await page.getByRole('link', { name: 'Tiến độ', exact: true }).click();
    await expect(page.locator('.progress-sessions-list li').first()).toContainText('Đoán mã HS');
  });

  test('a profile shows codes by form and CITES: listed, not listed, not checked', async ({
    page,
  }, info) => {
    await narrow(page, info);
    await login(page, users.code);
    const open = async (id: string) => {
      const species = SPECIES.find((s) => s.id === `qa-group-${id}`)!;
      await page.goto('/#profile/' + species.id);
      await expect(
        page.getByRole('heading', { level: 1, name: species.vi, exact: true }),
      ).toBeVisible();
      return species;
    };
    const facts = page.locator('.trade-cites');
    const tag = page.locator('.cover .cites-tag');

    const pink = await open('pink');
    const table = page.getByRole('table', { name: /Mã HS theo dạng hàng/ });
    await expect(table).toContainText('Nháp, chưa duyệt');
    await expect(table.getByRole('rowheader')).toHaveText(pink.hsForms.map((f) => f.form));
    await expect(table.locator('.trade-code')).toHaveText(pink.hsForms.map((f) => f.hs6));
    await expect(
      page.getByText('Mã 6 số để học, không dùng khai báo hải quan.', { exact: true }),
    ).toBeVisible();
    const source = table.getByText(pink.hsForms[0].source, { exact: true });
    await expect(source).toBeHidden();
    await table.locator('summary').first().click();
    await expect(source).toBeVisible();
    await expect(facts).toContainText(
      'Không có trong danh mục CITES khi đối chiếu ngày 26/12/2026.',
    );
    await expect(facts).toContainText('Vẫn cần kiểm quy định của từng nước.');
    await expect(facts).toContainText('Nháp, chưa duyệt');
    await expect(tag).toHaveCount(0);
    expect(await sideways(page), 'not listed').toBeLessThanOrEqual(0);

    const sockeye = await open('sockeye');
    await expect(table.locator('.trade-code')).toHaveText(sockeye.hsForms.map((f) => f.hs6));
    await expect(tag).toHaveText('CITES Phụ lục II');
    await expect(facts).toContainText('Buôn bán quốc tế cần giấy phép CITES.');
    await expect(facts).toContainText('Đối chiếu ngày 26/12/2026.');
    expect(await sideways(page), 'listed').toBeLessThanOrEqual(0);

    const chum = await open('chum');
    await expect(page.getByText('Chưa có mã HS cho loài này.', { exact: true })).toBeVisible();
    await expect(table).toHaveCount(0);
    await expect(facts).toContainText('Chưa kiểm CITES cho loài này.');
    await expect(facts).not.toContainText('Không có trong danh mục');
    await expect(tag).toHaveCount(0);
    expect(await sideways(page), 'not checked').toBeLessThanOrEqual(0);

    await page.goto('/#library');
    const card = (vi: string) => page.locator('.library-card').filter({ hasText: vi });
    await expect(card(sockeye.vi).locator('.cites-tag')).toHaveText('CITES Phụ lục II');
    await expect(card(chum.vi)).toBeVisible();
    await expect(page.locator('.library-card .cites-tag')).toHaveCount(1);
    expect(await sideways(page), 'library').toBeLessThanOrEqual(0);
  });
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
