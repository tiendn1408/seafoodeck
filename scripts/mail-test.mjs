// Sends ONE plain test mail through Resend, to check RESEND_API_KEY and MAIL_FROM before SELF_SIGNUP is turned on.
//   RESEND_API_KEY=... MAIL_FROM='Seafood Deck <no-reply@mail.example.com>' node scripts/mail-test.mjs you@example.com --yes
// Refuses without --yes. Prints the HTTP status and the Resend id; never prints the key.
import { pathToFileURL } from 'node:url';

export const ENDPOINT = 'https://api.resend.com/emails';
const EMAIL = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

export function parseArgs(argv) {
  const yes = argv.includes('--yes');
  const rest = argv.filter((a) => a !== '--yes');
  const bad = rest.find((a) => a.startsWith('-'));
  if (bad) throw new Error(`Tham số không hỗ trợ: ${bad}`);
  if (rest.length !== 1) throw new Error('Dùng: node scripts/mail-test.mjs <email-nhan> --yes');
  const to = rest[0].trim();
  if (to.length > 80 || !EMAIL.test(to)) throw new Error('Email nhận không hợp lệ.');
  return { to, yes };
}

export async function run({ argv, env, fetchImpl = fetch, log = console.log }) {
  const { to, yes } = parseArgs(argv);
  if (!yes) throw new Error(`Chưa gửi gì. Thêm --yes để gửi đúng một thư thử tới ${to}.`);
  const key = (env.RESEND_API_KEY || '').trim();
  const from = (env.MAIL_FROM || '').trim();
  if (!key) throw new Error('Thiếu RESEND_API_KEY trong môi trường.');
  if (!from) throw new Error('Thiếu MAIL_FROM trong môi trường.');
  const text =
    'Đây là thư thử từ Seafood Deck. Nếu bạn đọc được thư này, cấu hình gửi thư đã hoạt động.';
  const res = await fetchImpl(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject: 'Seafood Deck: thư thử', text }),
    signal: AbortSignal.timeout(10_000),
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON body */
  }
  log(`HTTP ${res.status}`);
  if (res.ok && body && typeof body.id === 'string') {
    log(`Đã gửi. Resend id: ${body.id}`);
    return 0;
  }
  // Resend error bodies carry a short message; the key is never part of it, but strip it defensively.
  const msg =
    body && typeof body.message === 'string'
      ? body.message.split(key).join('[key]')
      : 'không có nội dung phản hồi';
  log(`Không gửi được: ${msg.slice(0, 300)}`);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run({ argv: process.argv.slice(2), env: process.env }).then(
    (code) => process.exit(code),
    (e) => {
      console.error(e instanceof Error ? e.message : 'Lỗi không rõ.');
      process.exit(2);
    },
  );
}
