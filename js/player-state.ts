import { MAX_NUMBER, MIN_NUMBER, sanitizeName, type Feedback, type Phase, type PublicPlayer, type Winner } from './game.ts';
import { normalizeCode } from './room-code.ts';
import { isList, isRecord } from './validation.ts';

export type PlayerState = Readonly<{
	status: 'connecting' | 'in-room' | 'closed' | 'error';
	error: string | null;
	code: string;
	name: string;
	playerId: string | null;
	phase: Phase;
	players: readonly PublicPlayer[];
	feedback: Feedback | null;
	winner: Winner | null;
	lastGuess: number | null;
	waiting: boolean;
	round: number;
}>;

export const createPlayerState = function (code: string, name: string): PlayerState {
	return {
		status: 'connecting',
		error: null,
		code,
		name,
		playerId: null,
		phase: 'lobby',
		players: [],
		feedback: null,
		winner: null,
		lastGuess: null,
		waiting: false,
		round: 0,
	};
};

const readPlayers = function (list: unknown): PublicPlayer[] | null {
	if (!isList(list)) return null;
	const players: PublicPlayer[] = [];
	for (const item of list) {
		if (!isRecord(item)) return null;
		const { id } = item;
		if (typeof id !== 'string' || id.length === 0 || id.length > 64) return null;
		const name = sanitizeName(item['name']);
		if (!name) return null;
		players.push({ id, name });
	}
	return players;
};

const readWinner = function (value: unknown): Winner | null {
	if (!isRecord(value)) return null;
	const { playerId } = value;
	if (typeof playerId !== 'string' || playerId.length === 0) return null;
	const name = sanitizeName(value['name']);
	if (!name) return null;
	return { playerId, name };
};

const readRound = function (value: unknown): number | null {
	if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return null;
	return value;
};

export const playerGuess = function (state: PlayerState, value: number): { state: PlayerState; send: boolean } {
	if (state.status !== 'in-room' || state.phase !== 'playing' || state.waiting) {
		return { state, send: false };
	}
	if (!Number.isInteger(value) || value < MIN_NUMBER || value > MAX_NUMBER) return { state, send: false };
	return {
		state: { ...state, waiting: true, lastGuess: value },
		send: true,
	};
};

export const markClosed = function (state: PlayerState): PlayerState {
	if (state.status === 'error') return state;
	return {
		...state,
		status: 'closed',
		waiting: false,
		error: 'The host disconnected. The game is over.',
	};
};

export const markConnectFailed = function (state: PlayerState, error: string): PlayerState {
	if (state.status === 'in-room' || state.status === 'closed') return state;
	return { ...state, status: 'error', error, waiting: false };
};

export const applyHostMessage = function (state: PlayerState, raw: unknown): PlayerState {
	if (!isRecord(raw)) return state;
	if (state.status === 'closed' || state.status === 'error') return state;
	const { type } = raw;

	if (type === 'joined') {
		const { playerId } = raw;
		if (typeof playerId !== 'string' || playerId.length === 0) return state;
		if (state.playerId !== null && state.playerId !== playerId) return state;
		return { ...state, status: 'in-room', playerId, error: null };
	}

	if (type === 'roomCode') {
		const code = normalizeCode(raw['code']);
		if (!code) return state;
		return { ...state, code };
	}

	if (type === 'players') {
		const players = readPlayers(raw['list']);
		if (!players) return state;
		return { ...state, players };
	}

	if (type === 'roundStart') {
		const round = readRound(raw['round']);
		if (round === null || round < state.round) return state;
		if (round === state.round) return state;
		return {
			...state,
			status: 'in-room',
			phase: 'playing',
			round,
			feedback: null,
			winner: null,
			lastGuess: null,
			waiting: false,
			error: null,
		};
	}

	if (type === 'feedback') {
		const { result } = raw;
		if (result !== 'higher' && result !== 'lower' && result !== 'correct') return state;
		if (readRound(raw['round']) !== state.round) return state;
		return { ...state, feedback: result, waiting: false };
	}

	if (type === 'winner') {
		if (readRound(raw['round']) !== state.round) return state;
		const winner = readWinner(raw);
		if (!winner) return state;
		return {
			...state,
			status: 'in-room',
			phase: 'ended',
			winner,
			waiting: false,
			feedback: winner.playerId === state.playerId ? 'correct' : state.feedback,
		};
	}

	if (type === 'gameState') {
		const round = readRound(raw['round']);
		if (round === null || round < state.round) return state;
		const { phase } = raw;
		if (phase !== 'lobby' && phase !== 'playing' && phase !== 'ended') return state;
		const players = readPlayers(raw['players']);
		if (!players) return state;
		const winner = phase === 'ended' ? readWinner(raw['winner']) : null;
		if (phase === 'ended' && !winner) return state;
		const youWon = winner !== null && winner.playerId === state.playerId;
		if (round === state.round && phase === 'playing') {
			if (state.phase === 'ended') return state;
			return {
				...state,
				status: 'in-room',
				phase: 'playing',
				players,
				winner: null,
				error: null,
			};
		}
		if (round === state.round && phase === 'lobby') {
			return {
				...state,
				status: 'in-room',
				phase: 'lobby',
				players,
				winner: null,
				error: null,
			};
		}
		if (round === state.round) {
			return {
				...state,
				status: 'in-room',
				phase: 'ended',
				players,
				winner,
				waiting: false,
				feedback: youWon ? 'correct' : state.feedback,
				error: null,
			};
		}
		return {
			...state,
			status: 'in-room',
			phase,
			round,
			players,
			winner,
			waiting: false,
			feedback: phase === 'ended' && youWon ? 'correct' : null,
			lastGuess: null,
			error: null,
		};
	}

	return state;
};
