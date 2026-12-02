import type { HostView } from './js/host-session.ts';

type BoardView = Pick<HostView, 'code' | 'phase' | 'players' | 'activity' | 'guessCount' | 'winner'>;

// The Cast transport and shared screen both use this public projection.
export const publicBoard = function (view: BoardView) {
	return {
		code: view.code,
		phase: view.phase,
		players: view.players.map(player => player.name),
		activity: view.activity.slice(-3),
		guessCount: view.guessCount,
		winner: view.winner?.name ?? null,
	};
};

export type PublicBoard = ReturnType<typeof publicBoard>;

type BoardElements = Readonly<{
	code: HTMLElement;
	status: HTMLElement;
	roster: HTMLElement;
	count: HTMLElement;
	activity: HTMLOListElement;
}>;

export const renderBoard = function (ui: BoardElements, board: PublicBoard) {
	const { code, phase, players, activity, guessCount, winner } = board;
	ui.code.textContent = code ? 'Room ' + code : 'Opening room…';
	ui.status.textContent = phase === 'ended' && winner ? winner + ' wins!' : phase === 'playing' ? 'Round in progress' : 'Waiting for the round';
	ui.roster.textContent = players.length ? 'Players: ' + players.join(', ') : 'No players yet';
	ui.count.textContent = 'Guesses: ' + guessCount;
	ui.activity.replaceChildren(...activity.map(text => {
		const item = document.createElement('li');
		item.textContent = text;
		return item;
	}));
};
