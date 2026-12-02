export const MIN_NUMBER = 1;
export const MAX_NUMBER = 100;

// A Symbol so a player whose peer id is the string "all" is not treated as every peer.
export const EVERYONE = Symbol('everyone');

export const sanitizeName = function (input) {
	if (typeof input !== 'string') return '';
	const cleaned = input.replace(/[\u0000-\u001F\u007F]/g, '').trim().replace(/\s+/g, ' ');
	return Array.from(cleaned).slice(0, 16).join('');
};

export const parseGuessInput = function (raw) {
	if (typeof raw !== 'string') return null;
	const text = raw.trim();
	if (!/^\d{1,3}$/.test(text)) return null;
	const value = Number(text);
	if (!Number.isInteger(value) || value < MIN_NUMBER || value > MAX_NUMBER) return null;
	return value;
};

export const createRoom = function (code, secret) {
	return {
		code,
		secret,
		round: 0,
		phase: 'lobby',
		players: [],
		winner: null,
	};
};

export const drawSecret = function (random = Math.random) {
	const unit = Math.min(0.999999, Math.max(0, random()));
	return MIN_NUMBER + Math.floor(unit * (MAX_NUMBER - MIN_NUMBER + 1));
};

const publicPlayers = function (players) {
	return players.map((player) => ({ id: player.id, name: player.name }));
};

const gameStateMessage = function (state) {
	return {
		type: 'gameState',
		round: state.round,
		phase: state.phase,
		players: publicPlayers(state.players),
		winner: state.winner,
	};
};

const snapshotEvents = function (state, playerId) {
	return [
		{ to: playerId, message: { type: 'joined', playerId } },
		{ to: playerId, message: { type: 'roomCode', code: state.code } },
		{ to: playerId, message: { type: 'players', list: publicPlayers(state.players) } },
		{ to: playerId, message: gameStateMessage(state) },
	];
};

export const coerceMessage = function (raw) {
	if (typeof raw === 'string') {
		try {
			return JSON.parse(raw);
		} catch {
			return null;
		}
	}
	return raw;
};

export const parsePlayerMessage = function (raw) {
	const message = coerceMessage(raw);
	if (!message || typeof message !== 'object') return null;
	if (message.type === 'join') {
		const name = sanitizeName(message.name);
		if (!name) return null;
		return { type: 'join', name };
	}
	if (message.type === 'guess') {
		if (typeof message.value !== 'number' || !Number.isInteger(message.value)) return null;
		if (typeof message.round !== 'number' || !Number.isInteger(message.round)) return null;
		return { type: 'guess', value: message.value, round: message.round };
	}
	return null;
};

export const joinPlayer = function (state, player) {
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

export const refreshPlayer = function (state, playerId) {
	if (!state.players.some((player) => player.id === playerId)) {
		return { state, events: [] };
	}
	return { state, events: snapshotEvents(state, playerId) };
};

export const beginRound = function (state, secret) {
	if (state.players.length === 0) return { state, events: [], error: 'need-players' };
	if (!Number.isInteger(secret) || secret < MIN_NUMBER || secret > MAX_NUMBER) {
		return { state, events: [], error: 'bad-secret' };
	}
	const next = {
		...state,
		secret,
		round: state.round + 1,
		phase: 'playing',
		winner: null,
	};
	const events = [{ to: EVERYONE, message: { type: 'roundStart', round: next.round } }];
	for (const player of next.players) {
		events.push({ to: player.id, message: gameStateMessage(next) });
	}
	return { state: next, events };
};

// "higher" means the secret is higher than the guess.
export const submitGuess = function (state, playerId, value, round) {
	if (state.phase !== 'playing') return { state, events: [] };
	if (round !== state.round) return { state, events: [] };
	const player = state.players.find((candidate) => candidate.id === playerId);
	if (!player) return { state, events: [] };
	if (!Number.isInteger(value) || value < MIN_NUMBER || value > MAX_NUMBER) {
		return { state, events: [] };
	}
	const result = value === state.secret ? 'correct' : value < state.secret ? 'higher' : 'lower';
	const events = [
		{ to: playerId, message: { type: 'feedback', result, round: state.round } },
		{ to: EVERYONE, message: { type: 'guessSubmitted', playerId } },
	];
	if (result !== 'correct') return { state, events };
	const next = {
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

export const removePlayer = function (state, playerId) {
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

export const nextActivity = function (activity, events, players) {
	let cleared = false;
	const added = [];
	for (const event of events) {
		if (event.message.type === 'roundStart') cleared = true;
		if (event.message.type !== 'guessSubmitted') continue;
		const name = players.find((player) => player.id === event.message.playerId)?.name ?? 'Someone';
		added.push(`${name} guessed`);
	}
	if (!cleared && added.length === 0) return activity;
	return (cleared ? added : [...activity, ...added]).slice(-12);
};
