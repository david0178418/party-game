import { coerceMessage } from './game.js';
import {
	applyHostMessage,
	createPlayerState,
	markClosed,
	markConnectFailed,
	playerGuess,
} from './player-state.js';
import { describePeerError, peerOptions } from './signaling.js';

const snapshot = function (state) {
	return {
		status: state.status,
		error: state.error,
		code: state.code,
		name: state.name,
		playerId: state.playerId,
		phase: state.phase,
		players: state.players.map((player) => ({ id: player.id, name: player.name })),
		feedback: state.feedback,
		winner: state.winner,
		lastGuess: state.lastGuess,
		waiting: state.waiting,
	};
};

export const startPlayer = function ({ Peer, code, name, onView }) {
	let closed = false;
	let peer = null;
	let conn = null;
	let state = createPlayerState(code, name);
	let timer = 0;

	const publish = function () {
		onView(snapshot(state));
	};

	const close = function () {
		if (closed) return;
		closed = true;
		clearTimeout(timer);
		try {
			conn?.close();
		} catch {
			// Already closed.
		}
		try {
			peer?.destroy();
		} catch {
			// Already destroyed.
		}
	};

	const fail = function (message) {
		if (closed) return;
		const next = markConnectFailed(state, message);
		if (next !== state) {
			state = next;
			publish();
		}
		close();
	};

	const armTimeout = function () {
		timer = setTimeout(() => {
			if (closed || state.status === 'in-room') return;
			fail("Couldn't connect. Check the code and your network.");
		}, 15000);
	};

	const openPeer = function () {
		try {
			peer = new Peer(peerOptions());
		} catch (err) {
			queueMicrotask(() => fail(describePeerError(err)));
			return;
		}
		armTimeout();
		peer.on('open', () => {
			if (closed) return;
			conn = peer.connect(code, { reliable: true, serialization: 'json' });
			conn.on('open', () => {
				if (closed) return;
				try {
					conn.send({ type: 'join', name });
				} catch {
					fail("Couldn't join the room.");
				}
			});
			conn.on('data', (raw) => {
				if (closed) return;
				const next = applyHostMessage(state, coerceMessage(raw));
				if (next === state) return;
				state = next;
				if (state.status === 'in-room') clearTimeout(timer);
				publish();
			});
			conn.on('close', () => {
				if (closed) return;
				clearTimeout(timer);
				if (state.status === 'in-room') {
					state = markClosed(state);
					publish();
					close();
					return;
				}
				fail("Couldn't connect. Check the code and try again.");
			});
			conn.on('error', () => {
				if (closed || state.status === 'in-room') return;
				fail("Couldn't open a peer connection to the host.");
			});
		});
		peer.on('error', (err) => {
			if (closed || state.status === 'in-room') return;
			fail(describePeerError(err));
		});
	};

	queueMicrotask(() => {
		if (closed) return;
		openPeer();
	});

	return {
		guess(value) {
			if (closed) return false;
			const result = playerGuess(state, value);
			if (!result.send || !conn?.open) return false;
			try {
				conn.send({ type: 'guess', value, round: result.state.round });
			} catch {
				return false;
			}
			state = result.state;
			publish();
			return true;
		},
		close,
	};
};
