import { readTurnServers } from '../js/turn-servers.ts';

type Bindings = {
	GAME_ORIGIN: string;
	TURN_KEY_ID: string;
	TURN_KEY_API_TOKEN: string;
	ISSUANCE_LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };
};

export default {
	async fetch(request: Request, env: Bindings): Promise<Response> {
		if (new URL(request.url).pathname !== '/ice-servers') return new Response(null, { status: 404 });
		const origin = request.headers.get('Origin');
		if (!origin || origin !== env.GAME_ORIGIN) return new Response(null, { status: 403 });

		const headers = {
			'Access-Control-Allow-Origin': origin,
			'Access-Control-Allow-Methods': 'POST, OPTIONS',
			'Cache-Control': 'no-store',
			'Vary': 'Origin',
		};
		if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
		if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST, OPTIONS' } });
		if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return new Response(null, { status: 503, headers });

		const client = request.headers.get('CF-Connecting-IP') ?? 'unknown';
		const { success } = await env.ISSUANCE_LIMIT.limit({ key: client });
		if (!success) return new Response(null, { status: 429, headers });

		const url = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.TURN_KEY_ID)}/credentials/generate-ice-servers`;
		try {
			const response = await fetch(url, {
				method: 'POST',
				headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
				body: JSON.stringify({ ttl: 86400 }),
				// Workers supports manual redirect handling. Keep the bearer token on the issuer.
				redirect: 'manual',
				signal: AbortSignal.timeout(3500),
			});
			if (response.ok) {
				const iceServers = readTurnServers(await response.json());
				if (iceServers.length) return Response.json({ iceServers }, { headers });
			}
		} catch {
			// Upstream error bodies and tokens must stay out of the public response.
		}
		return new Response(null, { status: 502, headers });
	},
};
