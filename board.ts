import type { HostView } from './js/host-session.ts';

type BoardView = Pick<HostView, 'code' | 'phase' | 'players' | 'activity' | 'guessCount' | 'winner'>;

// Only this projection enters the Cast transport.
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
