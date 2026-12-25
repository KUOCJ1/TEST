/* global process, Buffer */
// 給少數測試用的「第二個後端」：共用的 E2E 後端沒有設定寄信與預約連結，走不到「信裡的連結」「通知信」「預約按鈕」。
// 這裡另外啟動一個真的伺服器程式，接上只存在記憶體裡的收信伺服器；瀏覽器的 /api 請求改送到它。
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const listen = (srv) => new Promise((resolve) => { srv.listen(0, '127.0.0.1', () => resolve(srv.address().port)); });

function decodeBody(raw) {
  const cut = raw.indexOf('\r\n\r\n');
  const head = raw.slice(0, cut);
  const body = raw.slice(cut + 4);
  if (/^content-transfer-encoding:\s*base64/im.test(head)) return Buffer.from(body, 'base64').toString('utf8');
  if (/^content-transfer-encoding:\s*quoted-printable/im.test(head)) {
    return Buffer.from(body.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
  }
  return Buffer.from(body, 'latin1').toString('utf8');
}

/** 最小的收信伺服器：只收、不轉寄。mails 是 [{ to, text }]。 */
async function startMailbox() {
  const mails = [];
  const srv = createServer((sock) => {
    let buf = ''; let to = null; let inData = false;
    const say = (s) => sock.write(`${s}\r\n`);
    sock.on('error', () => {});
    sock.setEncoding('latin1');
    say('220 e2e');
    sock.on('data', (chunk) => {
      buf += chunk;
      for (;;) {
        const end = buf.indexOf(inData ? '\r\n.\r\n' : '\r\n');
        if (end < 0) return;
        const part = buf.slice(0, end);
        buf = buf.slice(end + (inData ? 5 : 2));
        if (inData) { mails.push({ to, text: decodeBody(part) }); inData = false; say('250 ok'); continue; }
        const cmd = part.slice(0, 4).toUpperCase();
        if (cmd === 'EHLO') { say('250-e2e'); say('250 AUTH PLAIN'); }
        else if (cmd === 'AUTH') say('235 ok');
        else if (cmd === 'RCPT') { to = part.match(/<([^>]+)>/)?.[1] ?? null; say('250 ok'); }
        else if (cmd === 'DATA') { inData = true; say('354 go'); }
        else if (cmd === 'QUIT') { say('221 bye'); sock.end(); }
        else say('250 ok');
      }
    });
  });
  const port = await listen(srv);
  return { mails, port, close: () => srv.close() };
}

export async function startBackend(extraEnv = {}) {
  const mailbox = await startMailbox();
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((r) => { probe.close(r); });
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: fileURLToPath(new URL('../server', import.meta.url)),
    env: {
      PATH: process.env.PATH, DB_PATH: ':memory:', JWT_SECRET: 'e2e-test-secret-key-at-least-32-characters-long',
      ADMIN_EMAIL: 'admin@e2e.test', ADMIN_PASSWORD: 'E2eTest1234', PORT: String(port), NODE_ENV: 'production',
      HEALTH_CHECK_INTERVAL_MINUTES: '0', NOTIFY_INTERVAL_MINUTES: '0', AUTH_RATE_LIMIT: '1000',
      SMTP_HOST: '127.0.0.1', SMTP_PORT: String(mailbox.port), SMTP_USER: 'e2e', SMTP_PASS: 'e2e', ...extraEnv,
    },
    stdio: 'ignore',
  });
  const url = `http://localhost:${port}`;
  const stop = () => { child.kill(); mailbox.close(); };
  for (let i = 0; ; i += 1) {
    const up = await fetch(`${url}/api/health`).then((r) => r.ok, () => false);
    if (up) break;
    if (i > 100 || child.exitCode !== null) { stop(); throw new Error('第二個後端沒有啟動'); }
    await new Promise((r) => { setTimeout(r, 100); });
  }
  return {
    url, mails: mailbox.mails, stop,
    /** 這個瀏覽器情境的 /api 都送到第二個後端。 */
    use: (context) => context.route((u) => u.pathname.startsWith('/api/'), async (route) => {
      const u = new URL(route.request().url());
      u.port = String(port);
      await route.fulfill({ response: await route.fetch({ url: u.href }) });
    }),
  };
}
