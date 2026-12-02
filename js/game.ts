import { isRecord } from './validation.ts';

export const MIN_NUMBER = 1;
export const MAX_NUMBER = 100;

// A Symbol so a player whose peer id is the string "all" is not treated as every peer.
export const EVERYONE = Symbol('everyone');

export type Phase = 'lobby' | 'playing' | 'ended';
export type Feedback = 'higher' | 'lower' | 'correct';
export type PublicPlayer = Readonly<{ id: string; name: string }>;
export type Winner = Readonly<{ playerId: string; name: string }>;

export type PlayerMessage =
	| { type: 'join'; name: string }
	| { type: 'startRound'; round: number }
	| { type: 'guess'; value: number; round: number };

type GameStateMessage = {
	type: 'gameState';
	round: number;
	phase: Phase;
	players: readonly PublicPlayer[];
	winner: Winner | null;
};

export type HostMessage =
	| { type: 'joined'; playerId: string }
	| { type: 'roomCode'; code: string }
	| { type: 'players'; list: readonly PublicPlayer[] }
	| { type: 'roundStart'; round: number }
	| { type: 'feedback'; result: Feedback; round: number }
	| { type: 'guessSubmitted'; playerId: string }
	| ({ type: 'winner'; round: number } & Winner)
	| GameStateMessage;

export type Room = Readonly<{
	code: string;
	secret: number;
	round: number;
	phase: Phase;
	players: readonly PublicPlayer[];
	winner: Winner | null;
}>;

export type RoomEvent = Readonly<{ to: string | typeof EVERYONE; message: HostMessage }>;

export type RoomUpdate = Readonly<{
	state: Room;
	events: readonly RoomEvent[];
	// Only beginning a round can fail with an explicit error.
	error?: 'need-players' | 'bad-secret';
}>;

export const sanitizeName = function (input: unknown): string {
	if (typeof input !== 'string') return '';
	const cleaned = input.replace(/[\u0000-\u001F\u007F]/g, '').trim().replace(/\s+/g, ' ');
	return Array.from(cleaned).slice(0, 16).join('');
};

export const parseGuessInput = function (raw: unknown): number | null {
	if (typeof raw !== 'string') return null;
	const text = raw.trim();
	if (!/^\d{1,3}$/.test(text)) return null;
	const value = Number(text);
	if (!Number.isInteger(value) || value < MIN_NUMBER || value > MAX_NUMBER) return null;
	return value;
};

export const createRoom = function (code: string, secret: number): Room {
	return {
		code,
		secret,
		round: 0,
		phase: 'lobby',
		players: [],
		winner: null,
	};
};

// The roster is in join order. A local host is always its first member.
export const controlsRounds = function (players: readonly PublicPlayer[], playerId: string | null): boolean {
	return players[0]?.id === playerId;
};

export const drawSecret = function (random = Math.random) {
	const unit = Math.min(0.999999, Math.max(0, random()));
	return MIN_NUMBER + Math.floor(unit * (MAX_NUMBER - MIN_NUMBER + 1));
};

const publicPlayers = function (players: readonly PublicPlayer[]) {
	return players.map((player) => ({ id: player.id, name: player.name }));
};

const gameStateMessage = function (state: Room): GameStateMessage {
	return {
		type: 'gameState',
		round: state.round,
		phase: state.phase,
		players: publicPlayers(state.players),
		winner: state.winner,
	};
};

const snapshotEvents = function (state: Room, playerId: string): RoomEvent[] {
	return [
		{ to: playerId, message: { type: 'joined', playerId } },
		{ to: playerId, message: { type: 'roomCode', code: state.code } },
		{ to: playerId, message: { type: 'players', list: publicPlayers(state.players) } },
		{ to: playerId, message: gameStateMessage(state) },
	];
};

export const coerceMessage = function (raw: unknown): unknown {
	if (typeof raw === 'string') {
		try {
			return JSON.parse(raw);
		} catch {
			return null;
		}
	}
	return raw;
};

export const parsePlayerMessage = function (raw: unknown): PlayerMessage | null {
	const message = coerceMessage(raw);
	if (!isRecord(message)) return null;
	if (message['type'] === 'join') {
		const name = sanitizeName(message['name']);
		if (!name) return null;
		return { type: 'join', name };
	}
	if (message['type'] === 'startRound') {
		const { round } = message;
		if (typeof round !== 'number' || !Number.isSafeInteger(round) || round < 0) return null;
		return { type: 'startRound', round };
	}
	if (message['type'] === 'guess') {
		const { value, round } = message;
		if (typeof value !== 'number' || !Number.isInteger(value)) return null;
		if (typeof round !== 'number' || !Number.isInteger(round)) return null;
		return { type: 'guess', value, round };
	}
	return null;
};

export const joinPlayer = function (state: Room, player: PublicPlayer): RoomUpdate {
	if (state.players.some((existing) => existing.id === player.id)) {
		return { state, events: [] };
	}
	const next = {
		...state,
		players: [...state.players, { id: player.id, name: player.name }],
	};
	return {
		state: next,
		events: [
			{ to: EVERYONE, message: { type: 'players', list: publicPlayers(next.players) } },
			...snapshotEvents(next, player.id),
		],
	};
};

export const refreshPlayer = function (state: Room, playerId: string): RoomUpdate {
	if (!state.players.some((player) => player.id === playerId)) {
		return { state, events: [] };
	}
	return { state, events: snapshotEvents(state, playerId) };
};

export const beginRound = function (state: Room, secret: number): RoomUpdate {
	if (state.players.length === 0) return { state, events: [], error: 'need-players' };
	if (!Number.isInteger(secret) || secret < MIN_NUMBER || secret > MAX_NUMBER) {
		return { state, events: [], error: 'bad-secret' };
	}
	const next: Room = {
		...state,
		secret,
		round: state.round + 1,
		phase: 'playing',
		winner: null,
	};
	const events: RoomEvent[] = [{ to: EVERYONE, message: { type: 'roundStart', round: next.round } }];
	for (const player of next.players) {
		events.push({ to: player.id, message: gameStateMessage(next) });
	}
	return { state: next, events };
};

export const startControlledRound = function (state: Room, playerId: string, round: number, secret: number): RoomUpdate {
	if (state.phase === 'playing' || round !== state.round || !controlsRounds(state.players, playerId)) {
		return { state, events: [] };
	}
	return beginRound(state, secret);
};

// "higher" means the secret is higher than the guess.
export const submitGuess = function (state: Room, playerId: string, value: number, round: number): RoomUpdate {
	if (state.phase !== 'playing') return { state, events: [] };
	if (round !== state.round) return { state, events: [] };
	const player = state.players.find((candidate) => candidate.id === playerId);
	if (!player) return { state, events: [] };
	if (!Number.isInteger(value) || value < MIN_NUMBER || value > MAX_NUMBER) {
		return { state, events: [] };
	}
	const result = value === state.secret ? 'correct' : value < state.secret ? 'higher' : 'lower';
	const events: RoomEvent[] = [
		{ to: playerId, message: { type: 'feedback', result, round: state.round } },
		{ to: EVERYONE, message: { type: 'guessSubmitted', playerId } },
	];
	if (result !== 'correct') return { state, events };
	const next: Room = {
		...state,
		phase: 'ended',
		winner: { playerId, name: player.name },
	};
	events.push({ to: EVERYONE, message: { type: 'winner', playerId, name: player.name, round: state.round } });
	for (const member of next.players) {
		events.push({ to: member.id, message: gameStateMessage(next) });
	}
	return { state: next, events };
};

export const removePlayer = function (state: Room, playerId: string): RoomUpdate {
	if (!state.players.some((player) => player.id === playerId)) {
		return { state, events: [] };
	}
	const next = {
		...state,
		players: state.players.filter((player) => player.id !== playerId),
	};
	return {
		state: next,
		events: [{ to: EVERYONE, message: { type: 'players', list: publicPlayers(next.players) } }],
	};
};

export const nextActivity = function (activity: readonly string[], events: readonly RoomEvent[], players: readonly PublicPlayer[]): readonly string[] {
	let cleared = false;
	const added = [];
	for (const event of events) {
		if (event.message.type === 'roundStart') cleared = true;
		if (event.message.type !== 'guessSubmitted') continue;
		const { playerId } = event.message;
		const name = players.find((player) => player.id === playerId)?.name ?? 'Someone';
		added.push(`${name} guessed`);
	}
	if (!cleared && added.length === 0) return activity;
	return (cleared ? added : [...activity, ...added]).slice(-12);
};
