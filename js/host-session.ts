import type { DataConnection, Peer } from 'peerjs';
import {
	coerceMessage,
	createRoom,
	drawSecret,
	EVERYONE,
	joinPlayer,
	nextActivity,
	parsePlayerMessage,
	refreshPlayer,
	removePlayer,
	startControlledRound,
	submitGuess,
	type HostMessage,
	type Phase,
	type PublicPlayer,
	type Room,
	type RoomEvent,
	type RoomUpdate,
	type Winner,
} from './game.ts';
import { createHostLatency, type ClientLatency } from './host-latency.ts';
import { generateRoomCode } from './room-code.ts';
import { describePeerError, isSignalingError, loadIceConfig } from './signaling.ts';

export type HostView = Readonly<{
	status: 'connecting' | 'ready' | 'failed';
	error: string | null;
	warning: string | null;
	code: string | null;
	phase: Phase;
	players: readonly PublicPlayer[];
	winner: Winner | null;
	activity: readonly string[];
	guessCount: number;
}>;

type HostOptions = {
	Peer: typeof Peer;
	onView: (view: HostView) => void;
	onLatency: (clients: readonly ClientLatency[]) => void;
	localPlayer?: PublicPlayer & { receive: (message: HostMessage) => void };
};

type Timer = ReturnType<typeof setTimeout>;

const dropPeer = function (peer: Peer | null) {
	if (!peer || peer.destroyed) return;
	try {
		peer.destroy();
	} catch {
		// Already gone.
	}
};

export const startHost = function ({ Peer, onView, onLatency, localPlayer }: HostOptions) {
	const credentialRequest = new AbortController();
	let generation = 0;
	let closed = false;
	let attempts = 0;
	let pendingPeer: Peer | null = null;
	let livePeer: Peer | null = null;
	let room: Room | null = null;
	let activity: readonly string[] = [];
	let guessCount = 0;
	let status: HostView['status'] = 'connecting';
	let error: string | null = null;
	let warning: string | null = null;
	let claimTimer: Timer | undefined;
	const connections = new Map<string, DataConnection>();
	const outbound = new Map<DataConnection, HostMessage[]>();
	const handshakes = new Set<Timer>();
	const latency = createHostLatency(onLatency);

	const clearClaimTimer = function () {
		clearTimeout(claimTimer);
		claimTimer = undefined;
	};

	const publish = function () {
		onView({
			status,
			error,
			warning,
			code: room ? room.code : null,
			phase: room ? room.phase : 'lobby',
			players: room ? room.players.map((player) => ({ id: player.id, name: player.name })) : [],
			winner: room ? room.winner : null,
			activity,
			guessCount,
		});
	};

	const close = function () {
		if (closed) return;
		closed = true;
		credentialRequest.abort();
		generation += 1;
		clearClaimTimer();
		for (const timer of handshakes) clearTimeout(timer);
		handshakes.clear();
		connections.clear();
		outbound.clear();
		latency.close();
		dropPeer(pendingPeer);
		if (livePeer !== pendingPeer) dropPeer(livePeer);
	};

	const fail = function (message: string) {
		if (closed) return;
		status = 'failed';
		error = message;
		publish();
		close();
	};

	const flush = function (conn: DataConnection) {
		const queued = outbound.get(conn);
		if (!queued || !conn.open) return;
		outbound.delete(conn);
		for (const message of queued) {
			try {
				conn.send(message);
			} catch {
				return;
			}
		}
	};

	const sendTo = function (id: string, message: HostMessage) {
		if (localPlayer && id === localPlayer.id) {
			localPlayer.receive(message);
			return;
		}
		const conn = connections.get(id);
		if (!conn) return;
		if (!conn.open) {
			const queued = outbound.get(conn);
			if (queued) queued.push(message);
			else outbound.set(conn, [message]);
			return;
		}
		try {
			conn.send(message);
		} catch {
			// The channel closed between the check and the send.
		}
	};

	const deliver = function (event: RoomEvent) {
		if (!room) return;
		if (event.to === EVERYONE) {
			for (const player of room.players) sendTo(player.id, event.message);
			return;
		}
		sendTo(event.to, event.message);
	};

	const apply = function (result: RoomUpdate) {
		if (closed || !room) return;
		const previous = room;
		room = result.state;
		for (const event of result.events) {
			if (event.message.type === 'roundStart') guessCount = 0;
			if (event.message.type === 'guessSubmitted') guessCount += 1;
			deliver(event);
		}
		const activityNext = nextActivity(activity, result.events, room.players);
		const changed = previous !== room || activityNext !== activity;
		activity = activityNext;
		if (changed) publish();
	};

	const startRound = function (playerId: string, round: number) {
		if (closed || !room || status !== 'ready') return;
		apply(startControlledRound(room, playerId, round, drawSecret()));
	};

	const bindConnections = function (peer: Peer, token: number) {
		peer.on('connection', (conn) => {
			if (closed || token !== generation || !room) {
				try {
					conn.close();
				} catch {
					// The channel is already closed.
				}
				return;
			}
			const id = conn.peer;
			if (typeof id !== 'string' || id.length === 0) {
				try {
					conn.close();
				} catch {
					// The channel is already closed.
				}
				return;
			}
			let adopted = false;
			let announced = false;
			const adopt = function () {
				if (closed || token !== generation) return;
				if (!adopted) {
					adopted = true;
					clearTimeout(handshake);
					handshakes.delete(handshake);
					const previous = connections.get(id);
					connections.set(id, conn);
					if (previous && previous !== conn) {
						latency.leave(previous);
						try {
							previous.close();
						} catch {
							// The old channel is already closed.
						}
					}
				}
				flush(conn);
			};
			const dropIfCurrent = function () {
				outbound.delete(conn);
				latency.leave(conn);
				if (closed || token !== generation || !room) return;
				if (connections.get(id) !== conn) return;
				connections.delete(id);
				apply(removePlayer(room, id));
			};
			// PeerJS emits no close event for a channel that never opens.
			const handshake = setTimeout(() => {
				handshakes.delete(handshake);
				if (adopted || closed || token !== generation) return;
				try {
					conn.close();
				} catch {
					// The channel is already closed.
				}
			}, 15000);
			handshakes.add(handshake);
			conn.on('open', () => {
				adopt();
			});
			conn.on('data', (raw) => {
				if (closed || token !== generation || !room) return;
				adopt();
				const payload = coerceMessage(raw);
				latency.receive(conn, payload);
				const message = parsePlayerMessage(payload);
				if (!message) return;
				if (message.type === 'join') {
					if (announced) return;
					announced = true;
					const existing = room.players.find((player) => player.id === id);
					if (existing) apply(refreshPlayer(room, id));
					else apply(joinPlayer(room, { id, name: message.name }));
					if (!closed && connections.get(id) === conn) latency.join(conn, existing?.name ?? message.name);
					return;
				}
				if (message.type === 'startRound') {
					if (!localPlayer && announced && connections.get(id) === conn) startRound(id, message.round);
					return;
				}
				apply(submitGuess(room, id, message.value, message.round));
			});
			conn.on('close', () => {
				clearTimeout(handshake);
				handshakes.delete(handshake);
				dropIfCurrent();
			});
			conn.on('error', () => {
				clearTimeout(handshake);
				handshakes.delete(handshake);
				if (adopted) return;
				try {
					conn.close();
				} catch {
					// The channel is already closed.
				}
			});
			if (conn.open) adopt();
		});
	};

	const claim = function (config: RTCConfiguration) {
		if (closed) return;
		const token = ++generation;
		const code = generateRoomCode();
		let peer: Peer;
		try {
			peer = new Peer(code, { config });
		} catch (err) {
			queueMicrotask(() => {
				if (closed || token !== generation) return;
				fail(describePeerError(err));
			});
			return;
		}
		pendingPeer = peer;
		let opened = false;
		let retired = false;
		const retire = function () {
			if (retired) return;
			retired = true;
			clearClaimTimer();
			if (pendingPeer === peer) pendingPeer = null;
			dropPeer(peer);
		};
		clearClaimTimer();
		claimTimer = setTimeout(() => {
			if (closed || token !== generation || opened || retired) return;
			retire();
			fail("Couldn't reach the signaling server. Check the network and try again.");
		}, 15000);
		peer.on('open', (openedId) => {
			if (closed || token !== generation || retired) return;
			opened = true;
			clearClaimTimer();
			livePeer = peer;
			status = 'ready';
			error = null;
			warning = null;
			if (!room) {
				room = createRoom(openedId, drawSecret());
				bindConnections(peer, token);
				if (localPlayer) apply(joinPlayer(room, { id: localPlayer.id, name: localPlayer.name }));
			}
			publish();
		});
		peer.on('error', (err) => {
			if (closed || token !== generation || retired) return;
			const { type } = err;
			if (!opened && type === 'unavailable-id') {
				retire();
				attempts += 1;
				if (attempts >= 8) {
					fail('Could not claim a room code. Try again.');
					return;
				}
				claim(config);
				return;
			}
			if (!opened) {
				retire();
				fail(describePeerError(err));
				return;
			}
			if (isSignalingError(type)) {
				warning = 'Signaling blipped. Players already in can keep playing.';
				publish();
			}
		});
		peer.on('disconnected', () => {
			if (closed || token !== generation || retired || !opened || peer.destroyed) return;
			warning = 'Reconnecting signaling so new players can join.';
			publish();
			try {
				peer.reconnect();
			} catch {
				// A reconnect is already running.
			}
		});
	};

	void loadIceConfig(credentialRequest).then(claim);

	return {
		guess(value: number) {
			if (closed || !localPlayer || !room || room.phase !== 'playing') return;
			apply(submitGuess(room, localPlayer.id, value, room.round));
		},
		startRound() {
			if (localPlayer && room) startRound(localPlayer.id, room.round);
		},
		setLatencyDebug(enabled: boolean) {
			if (!closed && status === 'ready') latency.setEnabled(enabled);
		},
		close,
	};
};
