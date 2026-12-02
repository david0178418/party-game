import type { DataConnection, Peer } from 'peerjs';
import { coerceMessage, controlsRounds, type PlayerMessage } from './game.ts';
import { readLatencyCommand, type InputAction, type LatencyReport } from './latency-protocol.ts';
import {
	applyHostMessage,
	createPlayerState,
	markClosed,
	markConnectFailed,
	playerGuess,
	type PlayerState,
} from './player-state.ts';
import { describePeerError, loadIceConfig } from './signaling.ts';
import { isRecord } from './validation.ts';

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
	const credentialRequest = new AbortController();
	let closed = false;
	let peer: Peer | null = null;
	let conn: DataConnection | null = null;
	let state = createPlayerState(code, name);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let latencyRun: number | null = null;
	let input: { action: InputAction; round: number; startedAt: number } | null = null;

	const trackInput = function (action: InputAction, round: number, eventAt: number | undefined) {
		if (latencyRun === null || (input?.action === action && input.round === round)) return;
		const now = performance.now();
		const startedAt = eventAt !== undefined && eventAt >= 0 && eventAt <= now ? eventAt : now;
		input = { action, round, startedAt };
	};

	const sendReport = function (channel: DataConnection, report: LatencyReport) {
		if (!channel.open) return;
		try {
			channel.send(report);
		} catch {
			// Ignore debug reports if the channel closes.
		}
	};

	const reportInput = function (channel: DataConnection, raw: unknown) {
		if (!input || latencyRun === null || !isRecord(raw)) return;
		const { action, round, startedAt } = input;
		const { type } = raw;
		const isGuessResponse = state.round === round && ((type === 'feedback' && state.feedback !== 'correct') ||
			(type === 'winner' && state.winner?.playerId === state.playerId));
		const received = action === 'guess' ? isGuessResponse : type === 'roundStart' && state.round === round + 1;
		if (received) {
			input = null;
			sendReport(channel, { type: 'inputTiming', run: latencyRun, action, ms: performance.now() - startedAt });
		} else if (state.round !== round || (action === 'guess' && state.phase !== 'playing')) {
			input = null;
		}
	};

	const publish = function () {
		onView(snapshot(state));
	};

	const close = function () {
		if (closed) return;
		closed = true;
		credentialRequest.abort();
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

	const openPeer = function (config: RTCConfiguration) {
		if (closed) return;
		let activePeer: Peer;
		try {
			activePeer = new Peer({ config });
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
				const payload = coerceMessage(raw);
				const command = readLatencyCommand(payload);
				if (command) {
					if (command.type === 'latencyStop') {
						latencyRun = null;
						input = null;
					} else if (state.status === 'in-room') {
						if (latencyRun !== command.run) input = null;
						latencyRun = command.run;
						sendReport(channel, { ...command, type: 'latencyPong' });
					}
					return;
				}
				const next = applyHostMessage(state, payload);
				if (next === state) return;
				state = next;
				if (state.status === 'in-room') clearTimeout(timer);
				publish();
				reportInput(channel, payload);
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

	void loadIceConfig(credentialRequest).then(openPeer);

	return {
		startRound(eventAt?: number) {
			if (closed || !conn?.open || state.status !== 'in-room' || state.phase === 'playing') return;
			if (!controlsRounds(state.players, state.playerId)) return;
			try {
				conn.send({ type: 'startRound', round: state.round } satisfies PlayerMessage);
				trackInput('startRound', state.round, eventAt);
			} catch {
				// The channel closed between the check and the send.
			}
		},
		guess(value: number, eventAt?: number) {
			if (closed) return false;
			const result = playerGuess(state, value);
			if (!result.send || !conn?.open) return false;
			try {
				conn.send({ type: 'guess', value, round: result.state.round } satisfies PlayerMessage);
			} catch {
				return false;
			}
			trackInput('guess', result.state.round, eventAt);
			state = result.state;
			publish();
			return true;
		},
		close,
	};
};
