# Email accounts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Self-service signup, login and password reset by email with 6-digit codes sent through Resend.

**Architecture:** `username = email` for self-registered students (no change to `User`); new table `EmailCode`; `Mailer` with `ResendMailer` and `CaptureMailer`; new `auth/signup|reset/*` endpoints guarded by `SELF_SIGNUP`; web gains four screens and a login link row.

**Tech Stack:** NestJS 12, Prisma 7, PostgreSQL, Node fetch (no mail library), React 19, vitest/node:test.

**Spec:** docs/superpowers/specs/2026-12-04-email-accounts-design.md

## Global Constraints

- Email normalisation: trim, lower-case, must match a conservative RFC-ish regex, <= 80 chars, no whitespace/control characters; stored as `User.username` of a `student`.
- Endpoints (all under `/api/v1/auth`, learner origin, CSRF + Origin checks exactly like `login`):
  - `POST signup/request {email, displayName, password}` -> 202 `{ ok: true }`; `displayName` 1-80 chars, `password` 8-150 chars.
  - `POST signup/verify {email, code}` -> 200 AuthView like login (creates the student, session rotated, `lastLoginAt` set).
  - `POST reset/request {email}` -> 202 `{ ok: true }`.
  - `POST reset/confirm {email, code, newPassword}` -> 204 (newPassword 8-150; revokes all sessions of that user; does not log in).
  - `GET /auth/me` view gains `signupEnabled: boolean`.
- Code: 6 digits from `crypto.randomInt`, HMAC-SHA256 (server secret + purpose + email) hex; valid 15 min; max 5 wrong attempts then the code is dead; at most one active code per (email, purpose): a new request replaces it, resend cooldown 60 s (a request inside the cooldown still answers 202 but sends nothing).
- Anti-enumeration: request endpoints always 202 with identical body and similar latency; existing account at signup -> send the "đã có tài khoản" mail instead of a code; unknown email at reset -> send nothing. Reset only for role `student`.
- Limits (in-process, generic 429 message `Bạn thao tác quá nhiều lần; thử lại sau.`): 10 requests/hour/IP on the two request endpoints, 5 mails/hour/email, 30 verify+confirm attempts/hour/IP, global `SIGNUP_DAILY_CAP` (default 200) new accounts per day -> 429.
- Flags: `SELF_SIGNUP=on|true` enables the four endpoints and `signupEnabled`; default off. If enabled but the transport is not configured (no `RESEND_API_KEY` and `MAIL_TRANSPORT!=capture`) the request endpoints return 503 `Đăng ký chưa mở.`. `MAIL_FROM` required with Resend. `MAIL_TRANSPORT=capture` prints the mail (to, subject, text) to the API log and sends nothing.
- Resend call: `POST https://api.resend.com/emails`, header `Authorization: Bearer <key>`, JSON `{from,to:[email],subject,text,html}`, 10 s timeout, one retry on network error/5xx, never log the key or the code in production transport; mail failure never reveals itself to the caller (still 202) but is logged without the code.
- Vietnamese UI and mail copy; no emoji; lucide icons; tokens for colour; 320 px safe; one-time-code input (`inputMode="numeric"`, `autoComplete="one-time-code"`, `maxLength={6}`, pattern digits only).
- Additive API/openapi only; one additive migration `202612050001_email_codes`.

## Review Focus

- Same email requested twice, different passwords: only the latest pending signup can verify; the first code is dead.
- Existing username equal to an email (case-insensitive) cannot be taken by signup; enumeration not possible from status/body/timing differences.
- Wrong code 5 times kills the code even if the 6th is right; expired code; reuse of a consumed code.
- Reset for a staff account or unknown email behaves like a normal request (202) and changes nothing.
- Password reset revokes existing sessions; the new password works; old one does not.
- Capture transport never reachable via HTTP; Resend key/code never in logs.

### Task 1: API (migration, mailer, endpoints)

**Files:** `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/202612050001_email_codes/migration.sql` (table `EmailCode`: `id`, `email`, `purpose`, `codeHash`, `attempts`, `expiresAt`, `consumedAt?`, `createdAt`, `passwordHash?`, `displayName?`; index `(email, purpose)`), new `apps/api/src/mailer.ts`, `email-accounts.ts` (+ controller or extend `auth.controller.ts`), `security.ts` limiter additions, `contract.ts`, `openapi.json`, tests, `role-matrix` test. Reuse `passwordHashAsync`, the login rotation code and `Db`/`Auth` patterns from `auth.controller.ts`; sessions revoked as the password-reset path of `users.service.ts` does.

- [ ] Tests first (pure helpers: normalisation, code generation/HMAC compare in constant time, expiry/attempt rules; service: all Review Focus items with an injectable clock and an in-memory `Mailer`; Resend mailer with a stubbed `fetch`: headers, body, retry, no key in logs; controller: DTO validation, flags, 503, CSRF/Origin, rate limits).
- [ ] Implement; verify migration on a throwaway Postgres (`prisma migrate diff --exit-code` empty; remove the container). `npm test -w apps/api`, `npm run lint`, prettier, openapi regenerated. Commits: API, then docs of env in `deploy/pilot.env.example` is Task 3.

### Task 2: Web screens

**Files:** `apps/web/src/learner/Login.tsx` (and the place the learner app routes to login), new `Signup.tsx`, `VerifyCode.tsx`, `ForgotPassword.tsx`, `ResetPassword.tsx` (or one `EmailAuth.tsx` with steps), `apps/web/src/pilot/api.ts`, css, tests.
**Interfaces:** Consumes Task 1 contract above. Login label becomes "Email hoặc tên đăng nhập"; links "Tạo tài khoản" (only when `signupEnabled`) and "Quên mật khẩu?" (always shown when `signupEnabled`, since reset needs the same mail setup). Flow: signup form -> code screen ("Mã đã gửi tới <email>", resend button with 60 s countdown, "Đổi email") -> logged in. Reset: email -> code + new password (two fields) -> back to login with a success note. Errors in Vietnamese; 429 and 503 messages from the API shown as returned; focus management and `aria-live` for errors; show/hide password button.

- [ ] Tests for each screen (validation, the resend countdown with fake timers, error mapping, focus, trial invite link still present); `npm test -w apps/web`, lint, tsc, build, check:bundle.
- [ ] Commit.

### Task 3: Ops docs and mail test script

**Files:** `deploy/pilot.env.example`, `deploy/compose.pilot.ghcr.yaml` and `compose.yaml` if the API env is whitelisted there (check), `scripts/mail-test.mjs` (+test), `docs/DEPLOY_PILOT.md`, `docs/DEPLOY_RELEASE_20261130.md`, `README` privacy line if a section exists.

- [ ] `scripts/mail-test.mjs <to>`: reads `RESEND_API_KEY` and `MAIL_FROM` from env, sends one plain test mail, prints the HTTP status and Resend response id, never prints the key; refuses without `--yes` to avoid accidental sends; test with a stubbed fetch.
- [ ] Docs (Vietnamese, step by step): create a Resend account, add the sending domain (suggest a subdomain such as `mail.<domain>`), add SPF and DKIM DNS records as Resend shows, verify, create an API key with "sending access" only, set `RESEND_API_KEY`, `MAIL_FROM`, `SELF_SIGNUP=on`, `SIGNUP_DAILY_CAP`; run `mail-test.mjs` before turning signup on; how to turn signup off; migration `202612050001_email_codes` and rollback SQL (drop table); privacy note (email stored as username; deleting an account deletes it); known limits (spam folder, no link, staff accounts cannot reset by email); add the release-note checklist items for phones (receive code, resend, wrong code, reset, login after reset). Prettier. Commit.
