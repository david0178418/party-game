import { isList, isRecord } from './validation.ts';

const isTurnUrl = function (value: unknown): value is string {
	return typeof value === 'string' && /^turns?:turn\.cloudflare\.com:(?:3478|5349|443|80)(?:\?transport=(?:tcp|udp))?$/.test(value);
};

// Only pass Cloudflare relay addresses and their temporary credentials to WebRTC.
export const readTurnServers = function (payload: unknown): RTCIceServer[] {
	if (!isRecord(payload) || !isList(payload['iceServers'])) return [];
	return payload['iceServers'].flatMap((server) => {
		if (!isRecord(server)) return [];
		const { urls, username, credential } = server;
		if (typeof username !== 'string' || !username || typeof credential !== 'string' || !credential) return [];
		const relayUrls = (isList(urls) ? urls : [urls]).filter(isTurnUrl);
		return relayUrls.length ? [{ urls: relayUrls, username, credential }] : [];
	});
};
