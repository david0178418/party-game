import { readTurnServers } from './turn-servers.ts';
import { isRecord } from './validation.ts';

// The static build supplies the public Worker endpoint. Local development defaults to STUN.
declare const TURN_CREDENTIALS_URL: string;
const credentialsUrl = typeof TURN_CREDENTIALS_URL === 'string' ? TURN_CREDENTIALS_URL : '';

export const loadIceConfig = async function (request: AbortController, endpoint = credentialsUrl): Promise<RTCConfiguration> {
	const stun = { urls: 'stun:stun.cloudflare.com:3478' };
	if (!endpoint || request.signal.aborted) return { iceServers: [stun] };

	const timeout = setTimeout(() => request.abort(), 4000);
	try {
		const response = await fetch(endpoint, {
			method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: request.signal,
		});
		if (response.ok) {
			const relays = readTurnServers(await response.json());
			if (relays.length) return { iceServers: [stun, ...relays] };
		}
	} catch {
		// A credential service outage must still allow direct connections.
	} finally {
		clearTimeout(timeout);
	}
	return { iceServers: [stun] };
};

export const describePeerError = function (err: unknown): string {
	const type = isRecord(err) ? err['type'] : undefined;
	if (type === 'peer-unavailable') return "That room isn't open. Check the code and try again.";
	if (type === 'unavailable-id') return 'Could not claim a room code. Try again.';
	if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
		return "Couldn't reach the signaling server. Check the network and try again.";
	}
	if (type === 'browser-incompatible') return "This browser can't open a WebRTC data channel.";
	if (type === 'ssl-unavailable') return 'The signaling server refused a secure connection.';
	if (type === 'invalid-id' || type === 'invalid-key') return 'The signaling server rejected the room.';
	return "Couldn't open the connection.";
};

export const isSignalingError = function (type: unknown): boolean {
	return type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed';
};
