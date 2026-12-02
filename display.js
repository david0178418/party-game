const put = function (id, text) { document.getElementById(id).textContent = text; };
const render = function () {
	let board;
	try { board = JSON.parse(decodeURIComponent(location.hash.slice(1))); } catch { return; }
	const strings = function (v) { return Array.isArray(v) && v.every(x => typeof x === 'string'); };
	if (!board || typeof board.code !== 'string' || !strings(board.players) || !strings(board.activity)) return;
	if (!Number.isSafeInteger(board.guessCount) || board.guessCount < 0) return;
	const status = board.phase === 'ended' && typeof board.winner === 'string' ? board.winner + ' wins!' : board.phase === 'playing' ? 'Round in progress' : 'Waiting for the round';
	put('code', 'Room ' + board.code);
	put('status', status);
	put('roster', 'Players: ' + board.players.join(', '));
	put('count', 'Guesses: ' + board.guessCount);
	document.getElementById('activity').replaceChildren(...board.activity.map(text => {
		const item = document.createElement('li');
		item.textContent = text;
		return item;
	}));
};
render();
window.addEventListener('hashchange', render);
