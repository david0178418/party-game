import { renderBoard } from './board.ts';
import { getElement } from './dom.ts';
import { isList, isRecord } from './js/validation.ts';

const ui = {
	code: getElement('code', HTMLElement),
	status: getElement('status', HTMLElement),
	roster: getElement('roster', HTMLElement),
	count: getElement('count', HTMLElement),
	activity: getElement('activity', HTMLOListElement),
};

const isStringList = function (value: unknown): value is string[] {
	return isList(value) && value.every(item => typeof item === 'string');
};

const render = function () {
	let board: unknown;
	try { board = JSON.parse(decodeURIComponent(location.hash.slice(1))); } catch { return; }
	if (!isRecord(board)) return;
	const { code, players, activity, guessCount, phase, winner } = board;
	if (typeof code !== 'string' || !isStringList(players) || !isStringList(activity)) return;
	if (typeof guessCount !== 'number' || !Number.isSafeInteger(guessCount) || guessCount < 0) return;
	if (phase !== 'lobby' && phase !== 'playing' && phase !== 'ended') return;
	renderBoard(ui, { code, players, activity, guessCount, phase, winner: typeof winner === 'string' ? winner : null });
};
render();
window.addEventListener('hashchange', render);
