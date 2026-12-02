import type { PeerOptions } from 'peerjs';
import { isRecord } from './validation.ts';

// PeerJS uses its public signaling service. Same-network players connect directly over WebRTC.
export const peerOptions = function (): PeerOptions {
	return {
		config: {
			iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
		},
	};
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
