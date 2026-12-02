import {
	beginRound,
	coerceMessage,
	createRoom,
	drawSecret,
	EVERYONE,
	joinPlayer,
	nextActivity,
	parsePlayerMessage,
	refreshPlayer,
	removePlayer,
	submitGuess,
} from './game.js';
import { generateRoomCode } from './room-code.js';
import { describePeerError, isSignalingError, peerOptions } from './signaling.js';

const dropPeer = function (peer) {
	if (!peer || peer.destroyed) return;
	try {
		peer.destroy();
	} catch {
		// Already gone.
	}
};

export const startHost = function ({ Peer, onView, localPlayer }) {
	let generation = 0;
	let closed = false;
	let attempts = 0;
	let pendingPeer = null;
	let livePeer = null;
	let room = null;
	let activity = [];
	let guessCount = 0;
	let status = 'connecting';
	let error = null;
	let warning = null;
	let claimTimer = 0;
	const connections = new Map();
	const outbound = new Map();
	const handshakes = new Set();

	const clearClaimTimer = function () {
		clearTimeout(claimTimer);
		claimTimer = 0;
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
		generation += 1;
		clearClaimTimer();
		for (const timer of handshakes) clearTimeout(timer);
		handshakes.clear();
		connections.clear();
		outbound.clear();
		dropPeer(pendingPeer);
		if (livePeer !== pendingPeer) dropPeer(livePeer);
	};

	const fail = function (message) {
		if (closed) return;
		status = 'failed';
		error = message;
		publish();
		close();
	};

	const flush = function (conn) {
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

	const sendTo = function (id, message) {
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

	const deliver = function (event) {
		if (!room) return;
		if (event.to === EVERYONE) {
			for (const player of room.players) sendTo(player.id, event.message);
			return;
		}
		sendTo(event.to, event.message);
	};

	const apply = function (result) {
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

	const bindConnections = function (peer, token) {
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
				const message = parsePlayerMessage(coerceMessage(raw));
				if (!message) return;
				if (message.type === 'join') {
					if (announced) return;
					announced = true;
					if (room.players.some((player) => player.id === id)) apply(refreshPlayer(room, id));
					else apply(joinPlayer(room, { id, name: message.name }));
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

	const claim = function () {
		if (closed) return;
		const token = ++generation;
		const code = generateRoomCode();
		let peer;
		try {
			peer = new Peer(code, peerOptions());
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
			const type = err && typeof err.type === 'string' ? err.type : '';
			if (!opened && type === 'unavailable-id') {
				retire();
				attempts += 1;
				if (attempts >= 8) {
					fail('Could not claim a room code. Try again.');
					return;
				}
				claim();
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

	queueMicrotask(() => {
		if (closed) return;
		claim();
	});

	return {
		guess(value) {
			if (closed || !localPlayer || !room || room.phase !== 'playing') return;
			apply(submitGuess(room, localPlayer.id, value, room.round));
		},
		startRound() {
			if (closed || !room || status !== 'ready') return;
			const result = beginRound(room, drawSecret());
			if (result.error) return;
			apply(result);
		},
		close,
	};
};
