import { getElement } from './dom.ts';
import { isList, isRecord } from './js/validation.ts';

const codeHeading = getElement('code', HTMLElement);
const statusHeading = getElement('status', HTMLElement);
const roster = getElement('roster', HTMLElement);
const count = getElement('count', HTMLElement);
const activityList = getElement('activity', HTMLOListElement);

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
	const status = phase === 'ended' && typeof winner === 'string' ? winner + ' wins!' : phase === 'playing' ? 'Round in progress' : 'Waiting for the round';
	codeHeading.textContent = 'Room ' + code;
	statusHeading.textContent = status;
	roster.textContent = 'Players: ' + players.join(', ');
	count.textContent = 'Guesses: ' + guessCount;
	activityList.replaceChildren(...activity.map(text => {
		const item = document.createElement('li');
		item.textContent = text;
		return item;
	}));
};
render();
window.addEventListener('hashchange', render);
