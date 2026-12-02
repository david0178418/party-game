import { expect, spyOn, test } from 'bun:test';
import { loadIceConfig } from '../js/signaling.ts';
import worker from '../worker/index.ts';

const endpoint = 'https://party-game-turn.example.workers.dev/ice-servers';
const origin = 'https://example.github.io';
const bindings = {
	GAME_ORIGIN: origin,
	TURN_KEY_ID: 'test-key-id',
	TURN_KEY_API_TOKEN: 'server-only-test-token',
	ISSUANCE_LIMIT: { async limit() { return { success: true }; } },
};
const stun = { urls: 'stun:stun.cloudflare.com:3478' };
const relay = {
	urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'],
	username: 'temporary-user', credential: 'temporary-password',
};
const request = function (site = origin) {
	return new Request(endpoint, { method: 'POST', headers: { Origin: site } });
};

test('only temporary relay credentials cross from the Worker to the peer configuration', async () => {
	const upstream = spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
		iceServers: [stun, { ...relay, extra: bindings.TURN_KEY_API_TOKEN }], private: bindings.TURN_KEY_ID,
	}));
	try {
		const response = await worker.fetch(request(), bindings);
		expect(upstream).toHaveBeenCalledTimes(1);
		const [url, init] = upstream.mock.calls[0] ?? [];
		expect(url).toBe('https://rtc.live.cloudflare.com/v1/turn/keys/test-key-id/credentials/generate-ice-servers');
		expect(init?.method).toBe('POST');
		expect(init?.redirect).toBe('manual');
		expect(await new Response(init?.body).json()).toEqual({ ttl: 86400 });
		expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer ' + bindings.TURN_KEY_API_TOKEN);
		expect(response.status).toBe(200);
		expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin);
		expect(response.headers.get('Cache-Control')).toBe('no-store');
		expect(await response.clone().json()).toEqual({ iceServers: [relay] });

		upstream.mockResolvedValue(response);
		expect(await loadIceConfig(new AbortController(), endpoint)).toEqual({ iceServers: [stun, relay] });
	} finally {
		upstream.mockRestore();
	}
});

test('foreign origins and rate-limited requests cannot mint credentials', async () => {
	const upstream = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 500 }));
	try {
		const forbidden = await worker.fetch(request('https://elsewhere.example'), bindings);
		expect(forbidden.status).toBe(403);
		expect(forbidden.headers.has('Access-Control-Allow-Origin')).toBe(false);
		const limited = { ...bindings, ISSUANCE_LIMIT: { async limit() { return { success: false }; } } };
		expect((await worker.fetch(request(), limited)).status).toBe(429);
		expect(upstream).not.toHaveBeenCalled();
	} finally {
		upstream.mockRestore();
	}
});

test('an unconfigured or unavailable relay leaves direct connections usable', async () => {
	const upstream = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(bindings.TURN_KEY_API_TOKEN, { status: 401 }));
	try {
		const direct = { iceServers: [stun] };
		expect(await loadIceConfig(new AbortController(), '')).toEqual(direct);
		expect(upstream).not.toHaveBeenCalled();

		const failure = await worker.fetch(request(), bindings);
		expect(failure.status).toBe(502);
		expect(await failure.text()).toBe('');
		upstream.mockResolvedValue(failure);
		expect(await loadIceConfig(new AbortController(), endpoint)).toEqual(direct);
		upstream.mockResolvedValue(Response.json({ iceServers: [{ urls: relay.urls }] }));
		expect(await loadIceConfig(new AbortController(), endpoint)).toEqual(direct);
		upstream.mockRejectedValue(new TypeError('Network unavailable'));
		expect(await loadIceConfig(new AbortController(), endpoint)).toEqual(direct);
	} finally {
		upstream.mockRestore();
	}
});
