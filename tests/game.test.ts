import { expect, test } from 'bun:test';
import { publicBoard } from '../board.ts';
import { EVERYONE, beginRound, createRoom, joinPlayer, parsePlayerMessage, submitGuess } from '../js/game.ts';
import { applyHostMessage, createPlayerState, playerGuess } from '../js/player-state.ts';

test('public room events and the Cast board never expose a private guess or hint', () => {
	const lobby = joinPlayer(createRoom('ABCD', 65), { id: 'all', name: 'Ada' }).state;
	const { state: round } = beginRound(lobby, 65);
	const { state, events } = submitGuess(round, 'all', 42, round.round);

	expect(events).toEqual([
		{ to: 'all', message: { type: 'feedback', result: 'higher', round: 1 } },
		{ to: EVERYONE, message: { type: 'guessSubmitted', playerId: 'all' } },
	]);
	const view = { ...state, activity: ['Ada guessed'], guessCount: 1, lastGuess: 42, feedback: 'higher' };
	expect(publicBoard(view)).toEqual({
		code: 'ABCD', phase: 'playing', players: ['Ada'], activity: ['Ada guessed'], guessCount: 1, winner: null,
	});
	const won = submitGuess(state, 'all', 65, state.round);
	expect(won.events.filter(event => event.to === EVERYONE).map(event => event.message)).toEqual([
		{ type: 'guessSubmitted', playerId: 'all' },
		{ type: 'winner', playerId: 'all', name: 'Ada', round: 1 },
	]);
	expect(publicBoard({ ...view, ...won.state }).winner).toBe('Ada');
});

test('a delayed or malformed hint cannot clear a player’s current pending guess', () => {
	const connecting = createPlayerState('ABCD', 'Ada');
	const joined = applyHostMessage(connecting, { type: 'joined', playerId: 'player' });
	const round = applyHostMessage(joined, { type: 'roundStart', round: 2 });
	const { state, send } = playerGuess(round, 42);
	expect(send).toBe(true);
	expect(applyHostMessage(state, { type: 'feedback', result: 'higher', round: 1 })).toBe(state);
	expect(applyHostMessage(state, { type: 'feedback', result: ['higher'], round: 2 })).toBe(state);
	expect(applyHostMessage(state, { type: 'feedback', result: 'lower', round: 2 })).toMatchObject({
		lastGuess: 42, waiting: false, feedback: 'lower',
	});
});

test('the host accepts the existing wire format but rejects malformed player requests', () => {
	expect(parsePlayerMessage('{"type":"join","name":"  Ada  "}')).toEqual({ type: 'join', name: 'Ada' });
	expect(parsePlayerMessage({ type: 'guess', value: 42, round: 2 })).toEqual({ type: 'guess', value: 42, round: 2 });
	expect(parsePlayerMessage('{"type":"guess"')).toBeNull();
	expect(parsePlayerMessage({ type: 'join', name: { name: 'Ada' } })).toBeNull();
	expect(parsePlayerMessage({ type: 'guess', value: '42', round: 2 })).toBeNull();
	expect(parsePlayerMessage({ type: 'guess', value: 42, round: 2.5 })).toBeNull();
});
