import { bootstrapAll, disconnectPipeline } from '$lib/server/pipeline.js';
import { loadFriends } from '$lib/server/friends.js';
import { listAccounts, listSessions } from '$lib/server/accounts.js';
import { bus } from '$lib/server/bus.js';
import { authEnabled, checkPassword, makeToken, validToken, cookieName, cookieOpts, loginPage, throttled, noteFail, clearFails } from '$lib/server/auth.js';


let bootstrapped = false;

/**
 * adapter-node only starts closing once all HTTP connections have ended (SSE
 * streams never do) and it never calls process.exit() itself — the open
 * pipeline sockets keep the event loop alive. Left alone a restart hangs until
 * systemd SIGKILLs the service (90 s). So on SIGTERM / SIGINT: end the SSE
 * streams, close the pipelines, and exit.
 */
let shuttingDown = false;
function fastShutdown() {
	if (shuttingDown) return;
	shuttingDown = true;
	try {
		bus.emit('shutdown');
		for (const a of listAccounts()) disconnectPipeline(a.id);
	} catch (err) {
		console.error('shutdown cleanup failed', err);
	}
	setTimeout(() => process.exit(0), 1500);
}

export async function init() {
	if (bootstrapped) return;
	bootstrapped = true;
	process.once('SIGTERM', fastShutdown);
	process.once('SIGINT', fastShutdown);
	setTimeout(async () => {
		try {
			await bootstrapAll();
			// After pipelines connect, pull friend lists for each account
			const sessions = listSessions();
			for (const acc of listAccounts()) {
				const sess = sessions[acc.id];
				if (sess?.cookie) {
					loadFriends(acc.id).catch((err) =>
						console.error(`friends initial load failed for ${acc.id}`, err.message)
					);
				}
			}
		} catch (err) {
			console.error('bootstrap error', err);
		}
	}, 1000);
}

const html = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
const secureReq = (event) => event.url.protocol === 'https:' || event.request.headers.get('x-forwarded-proto') === 'https';
const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') ? n : '/');

/** Password gate in front of everything (see lib/server/auth.js); no-op when no password is configured. */
export async function handle({ event, resolve }) {
	if (!authEnabled) return resolve(event);
	const { pathname } = event.url;
	let ip = '?';
	try {
		ip = event.getClientAddress();
	} catch {}
	if (pathname === '/login') {
		if (event.request.method === 'POST') {
			const body = await event.request.json().catch(() => null);
			const json = (o, status, headers = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
			if (throttled(ip)) return json({ ok: false, error: 'Too many attempts, try again in 15 minutes' }, 429);
			if (!body || !checkPassword(body.password)) {
				noteFail(ip);
				await new Promise((r) => setTimeout(r, 800));
				return json({ ok: false, error: 'Wrong password' }, 401);
			}
			clearFails(ip);
			return json({ ok: true, next: safeNext(body.next) }, 200, { 'set-cookie': event.cookies.serialize(cookieName, makeToken(), cookieOpts(secureReq(event))) });
		}
		return html(loginPage('', safeNext(event.url.searchParams.get('next'))));
	}
	if (pathname === '/logout' && event.request.method === 'POST') {
		return new Response(null, { status: 303, headers: { location: '/login', 'set-cookie': event.cookies.serialize(cookieName, '', { ...cookieOpts(secureReq(event)), maxAge: 0 }) } });
	}
	if (validToken(event.cookies.get(cookieName))) {
		const res = await resolve(event);
		res.headers.set('cache-control', res.headers.get('cache-control') || 'private, no-cache');
		return res;
	}
	if (pathname.startsWith('/api/')) return new Response(JSON.stringify({ ok: false, error: 'unauthorized' }), { status: 401, headers: { 'content-type': 'application/json' } });
	return new Response(null, { status: 303, headers: { location: '/login?next=' + encodeURIComponent(pathname + event.url.search) } });
}
