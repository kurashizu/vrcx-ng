import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { env } from 'node:process';

/**
 * Access gate for the whole app (pages, API, SSE). One shared password, set in .env:
 *   ACCESS_PASSWORD_HASH=scrypt$<salt hex>$<hash hex>   (recommended; `npm run hash-password -- "<password>"`)
 *   ACCESS_PASSWORD=...                                 (plain, simpler)
 * Neither set = no gate (LAN use as before). A login sets a stateless signed cookie (HMAC, 30 days) that dies when the
 * password or ACCOUNT_ENCRYPTION_KEY changes. Failed logins are rate limited per client address plus a global cap.
 */
const COOKIE = 'vrcx_ng_auth';
const MAX_AGE = 30 * 24 * 3600;

const hash = env.ACCESS_PASSWORD_HASH?.trim() || '';
const plain = env.ACCESS_PASSWORD || '';
export const authEnabled = !!(hash || plain);

const secret = createHmac('sha256', env.ACCOUNT_ENCRYPTION_KEY || 'vrcx-ng')
	.update('access-cookie\0' + (hash || plain))
	.digest();
const sign = (s) => createHmac('sha256', secret).update(s).digest('base64url');
const safeEq = (a, b) => {
	const x = Buffer.from(String(a));
	const y = Buffer.from(String(b));
	return x.length === y.length && timingSafeEqual(x, y);
};

export function checkPassword(pw) {
	pw = String(pw || '');
	if (hash) {
		const [kind, salt, h] = hash.split('$');
		if (kind !== 'scrypt' || !salt || !h) return false;
		const got = scryptSync(pw, Buffer.from(salt, 'hex'), h.length / 2);
		return safeEq(got.toString('hex'), h);
	}
	const mac = (s) => createHmac('sha256', secret).update(s).digest('hex');
	return safeEq(mac(pw), mac(plain));
}

export function makeToken() {
	const body = `${Date.now() + MAX_AGE * 1000}.${randomBytes(8).toString('base64url')}`;
	return `${body}.${sign(body)}`;
}
export function validToken(t) {
	if (!t) return false;
	const i = t.lastIndexOf('.');
	if (i < 0) return false;
	const body = t.slice(0, i);
	return safeEq(t.slice(i + 1), sign(body)) && Number(body.split('.')[0]) > Date.now();
}

export const cookieName = COOKIE;
export const cookieOpts = (secure) => ({ path: '/', httpOnly: true, sameSite: 'lax', secure, maxAge: MAX_AGE });

// --- brute-force limits: 5 failures / 15 min per address, 40 overall ---
const fails = new Map();
let globalFails = [];
const WINDOW = 15 * 60_000;
export function throttled(ip) {
	const now = Date.now();
	const mine = (fails.get(ip) || []).filter((t) => now - t < WINDOW);
	globalFails = globalFails.filter((t) => now - t < WINDOW);
	fails.set(ip, mine);
	return mine.length >= 5 || globalFails.length >= 40;
}
export function noteFail(ip) {
	const now = Date.now();
	fails.set(ip, [...(fails.get(ip) || []), now]);
	globalFails.push(now);
}
export function clearFails(ip) {
	fails.delete(ip);
}

export function loginPage(error = '', next = '/') {
	const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
	return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>vrcx-ng</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1115;color:#e6e6e6;font:15px system-ui,sans-serif}
form{width:min(320px,90vw);display:grid;gap:12px}h1{font-size:20px;margin:0 0 4px}input,button{padding:10px 12px;border-radius:8px;border:1px solid #333;background:#1a1d24;color:inherit;font:inherit}
button{background:#3b82f6;border-color:#3b82f6;cursor:pointer}.e{color:#f87171;min-height:1.2em;font-size:13px}</style></head>
<body><form id="f"><h1>vrcx-ng</h1><input type="password" name="password" placeholder="Password" autofocus autocomplete="current-password" required>
<button>Sign in</button><div class="e" id="e">${esc(error)}</div></form>
<script>
const next = ${JSON.stringify(next).replace(/</g, '\\u003c')};
document.getElementById('f').addEventListener('submit', async (ev) => {
	ev.preventDefault();
	const e = document.getElementById('e');
	e.textContent = '';
	const r = await fetch('/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: ev.target.password.value, next }) }).catch(() => null);
	const j = r ? await r.json().catch(() => ({})) : {};
	if (r && r.ok) location.href = j.next || '/';
	else e.textContent = j.error || 'Login failed';
});
</script></body></html>`;
}
