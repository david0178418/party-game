// Only this projection enters the Cast transport.
export const publicBoard = function (view) {
	return {
		code: view.code,
		phase: view.phase,
		players: view.players.map(player => player.name),
		activity: view.activity.slice(-3),
		guessCount: view.guessCount,
		winner: view.winner?.name ?? null,
	};
};
