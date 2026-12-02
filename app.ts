import { Peer } from 'peerjs';
import { getElement } from './dom.ts';
import { parseGuessInput, sanitizeName } from './js/game.ts';
import { startHost } from './js/host-session.ts';
import { startPlayer, type PlayerView } from './js/player-session.ts';
import { applyHostMessage, createPlayerState, playerGuess, type PlayerState } from './js/player-state.ts';
import { isRoomCode, normalizeCode } from './js/room-code.ts';
import { publicBoard } from './board.ts';
import { castOutput } from './cast-output.ts';

const ui = {
	name: getElement('name', HTMLInputElement),
	code: getElement('code', HTMLInputElement),
	guess: getElement('guess', HTMLInputElement),
	host: getElement('host', HTMLButtonElement),
	cast: getElement('cast', HTMLButtonElement),
	stop: getElement('stop', HTMLButtonElement),
	start: getElement('start', HTMLButtonElement),
	leave: getElement('leave', HTMLButtonElement),
	submit: getElement('submit', HTMLButtonElement),
	join: getElement('join', HTMLFormElement),
	guessForm: getElement('guess-form', HTMLFormElement),
	lobby: getElement('lobby', HTMLElement),
	room: getElement('room', HTMLElement),
	hostActions: getElement('host-actions', HTMLElement),
	notice: getElement('notice', HTMLElement),
	roomTitle: getElement('room-title', HTMLElement),
	roster: getElement('roster', HTMLElement),
	feedback: getElement('feedback', HTMLElement),
	hint: getElement('hint', HTMLElement),
	castState: getElement('cast-state', HTMLElement),
};
const put = function (element: HTMLElement, text: string) { element.textContent = text; };
type Session = ReturnType<typeof startHost> | ReturnType<typeof startPlayer>;
let session: Session | null = null;
let cast: ReturnType<typeof castOutput> | null = null;
let localState: PlayerState | null = null;
let role: '' | 'host' | 'guest' = '';
ui.code.value = normalizeCode(new URL(location.href).searchParams.get('code')).slice(0, 4);

const reset = function (note = '') {
	const active = session;
	session = null;
	role = '';
	cast?.stop(true);
	active?.close();
	localState = null;
	ui.lobby.hidden = false;
	ui.room.hidden = true;
	put(ui.notice, note);
};

const renderController = function (state: PlayerView) {
	put(ui.roomTitle, 'Room ' + (state.code || '…'));
	put(ui.roster, state.players.length ? 'Players: ' + state.players.map(player => player.name).join(', ') : '');
	const playing = state.status === 'in-room' && state.phase === 'playing';
	ui.guessForm.hidden = !playing;
	ui.submit.disabled = state.waiting;
	if (state.status === 'closed' || state.status === 'error') {
		put(ui.feedback, 'Disconnected');
		put(ui.hint, state.error ?? 'The room ended.');
	} else if (state.phase === 'ended' && state.winner) {
		put(ui.feedback, state.winner.playerId === state.playerId ? 'You won!' : state.winner.name + ' wins!');
		put(ui.hint, 'Round complete.');
	} else if (playing) {
		put(ui.feedback, state.waiting ? 'Checking…' : state.feedback === 'higher' ? 'Higher' : state.feedback === 'lower' ? 'Lower' : 'Your guess');
		put(ui.hint, state.lastGuess == null ? 'Pick a number from 1 to 100.' : 'Your last guess: ' + state.lastGuess);
	} else {
		put(ui.feedback, state.status === 'connecting' ? 'Connecting…' : 'You are in');
		put(ui.hint, role === 'host' ? 'Cast the public board, then start the round.' : 'Waiting for the host.');
	}
};

const open = function (host: boolean) {
	if (role) return;
	const name = sanitizeName(ui.name.value);
	const code = normalizeCode(ui.code.value);
	if (!name) { put(ui.notice, 'Enter your name.'); return; }
	if (!host && !isRoomCode(code)) { put(ui.notice, 'Enter the four-character room code.'); return; }
	put(ui.notice, '');
	role = host ? 'host' : 'guest';
	ui.room.hidden = false;
	ui.lobby.hidden = true;
	ui.hostActions.hidden = !host;
	ui.start.disabled = true;
	ui.cast.disabled = true;
	ui.guess.value = '';
	const initial = createPlayerState(host ? '' : code, name);
	localState = host ? initial : null;
	renderController(initial);
	if (!host) {
		session = startPlayer({Peer, code, name, onView(view) {
			if (role !== 'guest') return;
			if (view.status === 'error') reset(view.error ?? '');
			else renderController(view);
		}});
		return;
	}
	const output = cast ??= castOutput(text => put(ui.castState, text), stopped => { ui.stop.hidden = stopped; });
	session = startHost({
		Peer,
		localPlayer: {id: 'local:host', name, receive(message) {
			if (role !== 'host' || !localState) return;
			const oldRound = localState.round;
			localState = applyHostMessage(localState, message);
			renderController(localState);
			if (localState.round !== oldRound) ui.guess.value = '';
		}},
		onView(view) {
			if (role !== 'host') return;
			if (view.status === 'failed') { reset(view.error ?? ''); return; }
			if (!view.code) return;
			ui.start.disabled = view.phase === 'playing';
			put(ui.start, view.phase === 'ended' ? 'New round' : 'Start round');
			ui.cast.disabled = false;
			if (view.warning) put(ui.notice, view.warning);
			output.send(publicBoard(view));
		},
	});
};

ui.host.onclick = function () { open(true); };
ui.join.onsubmit = function (event) { event.preventDefault(); open(false); };
ui.cast.onclick = function () { return cast?.connect(); };
ui.stop.onclick = function () { cast?.stop(); };
ui.start.onclick = function () { if (session && 'startRound' in session) session.startRound(); };
ui.leave.onclick = function () { reset(); };
ui.guessForm.onsubmit = function (event) {
	event.preventDefault();
	if (!session) return;
	const value = parseGuessInput(ui.guess.value);
	if (value === null) { put(ui.notice, 'Enter a whole number from 1 to 100.'); return; }
	put(ui.notice, '');
	if (role === 'host') {
		if (!localState) return;
		const result = playerGuess(localState, value);
		if (!result.send) return;
		localState = result.state;
		renderController(localState);
	}
	session.guess(value);
};
window.addEventListener('pagehide', function () { if (session) reset(); });
