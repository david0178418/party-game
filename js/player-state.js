import { MAX_NUMBER, MIN_NUMBER, sanitizeName } from './game.js';
import { normalizeCode } from './room-code.js';

export const createPlayerState = function (code, name) {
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

const readPlayers = function (list) {
	if (!Array.isArray(list)) return null;
	const players = [];
	for (const item of list) {
		if (!item || typeof item !== 'object') return null;
		if (typeof item.id !== 'string' || item.id.length === 0 || item.id.length > 64) return null;
		const name = sanitizeName(item.name);
		if (!name) return null;
		players.push({ id: item.id, name });
	}
	return players;
};

const readWinner = function (value) {
	if (!value || typeof value !== 'object') return null;
	if (typeof value.playerId !== 'string' || value.playerId.length === 0) return null;
	const name = sanitizeName(value.name);
	if (!name) return null;
	return { playerId: value.playerId, name };
};

const readRound = function (value) {
	if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return null;
	return value;
};

export const playerGuess = function (state, value) {
	if (state.status !== 'in-room' || state.phase !== 'playing' || state.waiting) {
		return { state, send: false };
	}
	if (!Number.isInteger(value) || value < MIN_NUMBER || value > MAX_NUMBER) return { state, send: false };
	return {
		state: { ...state, waiting: true, lastGuess: value },
		send: true,
	};
};

export const markClosed = function (state) {
	if (state.status === 'error') return state;
	return {
		...state,
		status: 'closed',
		waiting: false,
		error: 'The host disconnected. The game is over.',
	};
};

export const markConnectFailed = function (state, error) {
	if (state.status === 'in-room' || state.status === 'closed') return state;
	return { ...state, status: 'error', error, waiting: false };
};

export const applyHostMessage = function (state, raw) {
	if (!raw || typeof raw !== 'object') return state;
	if (state.status === 'closed' || state.status === 'error') return state;

	if (raw.type === 'joined' && typeof raw.playerId === 'string' && raw.playerId.length > 0) {
		if (state.playerId !== null && state.playerId !== raw.playerId) return state;
		return { ...state, status: 'in-room', playerId: raw.playerId, error: null };
	}

	if (raw.type === 'roomCode' && typeof raw.code === 'string') {
		const code = normalizeCode(raw.code);
		if (!code) return state;
		return { ...state, code };
	}

	if (raw.type === 'players') {
		const players = readPlayers(raw.list);
		if (!players) return state;
		return { ...state, players };
	}

	if (raw.type === 'roundStart') {
		const round = readRound(raw.round);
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

	if (raw.type === 'feedback') {
		if (raw.result !== 'higher' && raw.result !== 'lower' && raw.result !== 'correct') return state;
		if (readRound(raw.round) !== state.round) return state;
		return { ...state, feedback: raw.result, waiting: false };
	}

	if (raw.type === 'winner') {
		if (readRound(raw.round) !== state.round) return state;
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

	if (raw.type === 'gameState') {
		const round = readRound(raw.round);
		if (round === null || round < state.round) return state;
		if (raw.phase !== 'lobby' && raw.phase !== 'playing' && raw.phase !== 'ended') return state;
		const players = readPlayers(raw.players);
		if (!players) return state;
		const winner = raw.phase === 'ended' ? readWinner(raw.winner) : null;
		if (raw.phase === 'ended' && !winner) return state;
		const youWon = winner !== null && winner.playerId === state.playerId;
		if (round === state.round && raw.phase === 'playing') {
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
		if (round === state.round && raw.phase === 'lobby') {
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
			phase: raw.phase,
			round,
			players,
			winner,
			waiting: false,
			feedback: raw.phase === 'ended' && youWon ? 'correct' : null,
			lastGuess: null,
			error: null,
		};
	}

	return state;
};
