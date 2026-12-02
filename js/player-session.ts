import type { DataConnection, Peer } from 'peerjs';
import { coerceMessage, controlsRounds, type PlayerMessage } from './game.ts';
import {
	applyHostMessage,
	createPlayerState,
	markClosed,
	markConnectFailed,
	playerGuess,
	type PlayerState,
} from './player-state.ts';
import { describePeerError, peerOptions } from './signaling.ts';

export type PlayerView = Omit<PlayerState, 'round'>;

type PlayerOptions = {
	Peer: typeof Peer;
	code: string;
	name: string;
	onView: (view: PlayerView) => void;
};

const snapshot = function (state: PlayerState): PlayerView {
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

export const startPlayer = function ({ Peer, code, name, onView }: PlayerOptions) {
	let closed = false;
	let peer: Peer | null = null;
	let conn: DataConnection | null = null;
	let state = createPlayerState(code, name);
	let timer: ReturnType<typeof setTimeout> | undefined;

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

	const fail = function (message: string) {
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
		let activePeer: Peer;
		try {
			activePeer = new Peer(peerOptions());
		} catch (err) {
			queueMicrotask(() => fail(describePeerError(err)));
			return;
		}
		peer = activePeer;
		armTimeout();
		activePeer.on('open', () => {
			if (closed) return;
			const channel = activePeer.connect(code, { reliable: true, serialization: 'json' });
			conn = channel;
			channel.on('open', () => {
				if (closed) return;
				try {
					channel.send({ type: 'join', name } satisfies PlayerMessage);
				} catch {
					fail("Couldn't join the room.");
				}
			});
			channel.on('data', (raw) => {
				if (closed) return;
				const next = applyHostMessage(state, coerceMessage(raw));
				if (next === state) return;
				state = next;
				if (state.status === 'in-room') clearTimeout(timer);
				publish();
			});
			channel.on('close', () => {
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
			channel.on('error', () => {
				if (closed || state.status === 'in-room') return;
				fail("Couldn't open a peer connection to the host.");
			});
		});
		activePeer.on('error', (err) => {
			if (closed || state.status === 'in-room') return;
			fail(describePeerError(err));
		});
	};

	queueMicrotask(() => {
		if (closed) return;
		openPeer();
	});

	return {
		startRound() {
			if (closed || !conn?.open || state.status !== 'in-room' || state.phase === 'playing') return;
			if (!controlsRounds(state.players, state.playerId)) return;
			try {
				conn.send({ type: 'startRound', round: state.round } satisfies PlayerMessage);
			} catch {
				// The channel closed between the check and the send.
			}
		},
		guess(value: number) {
			if (closed) return false;
			const result = playerGuess(state, value);
			if (!result.send || !conn?.open) return false;
			try {
				conn.send({ type: 'guess', value, round: result.state.round } satisfies PlayerMessage);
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
