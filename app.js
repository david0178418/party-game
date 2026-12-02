import { parseGuessInput, sanitizeName } from './js/game.js';
import { startHost } from './js/host-session.js';
import { startPlayer } from './js/player-session.js';
import { applyHostMessage, createPlayerState, playerGuess } from './js/player-state.js';
import { isRoomCode, normalizeCode } from './js/room-code.js';
import { publicBoard } from './board.js';
import { castOutput } from './cast-output.js';

const get = function (id) { return document.getElementById(id); };
const put = function (id, text) { get(id).textContent = text; };
let session = null;
let cast = null;
let controller = null;
let role = '';
get('code').value = normalizeCode(new URL(location.href).searchParams.get('code') ?? '').slice(0, 4);

const reset = function (note = '') {
	const active = session;
	session = null;
	role = '';
	cast?.stop(true);
	active?.close();
	controller = null;
	get('lobby').hidden = false;
	get('room').hidden = true;
	put('notice',note);
};

const renderController = function (state) {
	controller = state;
	put('room-title', 'Room ' + (state.code || '…'));
	put('roster', state.players.length ? 'Players: ' + state.players.map(player => player.name).join(', ') : '');
	const playing = state.status === 'in-room' && state.phase === 'playing';
	get('guess-form').hidden = !playing;
	get('submit').disabled = state.waiting;
	if (state.status === 'closed' || state.status === 'error') {
		put('feedback', 'Disconnected');
		put('hint', state.error ?? 'The room ended.');
	} else if (state.phase === 'ended' && state.winner) {
		put('feedback', state.winner.playerId === state.playerId ? 'You won!' : state.winner.name + ' wins!');
		put('hint', 'Round complete.');
	} else if (playing) {
		put('feedback', state.waiting ? 'Checking…' : state.feedback === 'higher' ? 'Higher' : state.feedback === 'lower' ? 'Lower' : 'Your guess');
		put('hint', state.lastGuess == null ? 'Pick a number from 1 to 100.' : 'Your last guess: ' + state.lastGuess);
	} else {
		put('feedback', state.status === 'connecting' ? 'Connecting…' : 'You are in');
		put('hint', role === 'host' ? 'Cast the public board, then start the round.' : 'Waiting for the host.');
	}
};

const open = function (host) {
	if (role) return;
	const name = sanitizeName(get('name').value);
	const code = normalizeCode(get('code').value);
	if (!name) { put('notice','Enter your name.'); return; }
	if (!host && !isRoomCode(code)) { put('notice','Enter the four-character room code.'); return; }
	put('notice','');
	role = host ? 'host' : 'guest';
	get('room').hidden = false;
	get('lobby').hidden = true;
	get('host-actions').hidden = !host;
	get('start').disabled = true;
	get('cast').disabled = true;
	get('guess').value = '';
	renderController(createPlayerState(host ? '' : code,name));
	if (!host) {
		session = startPlayer({Peer: window.Peer, code, name, onView(view) {
			if (role !== 'guest') return;
			if (view.status === 'error') reset(view.error);
			else renderController(view);
		}});
		return;
	}
	if (!cast) cast = castOutput(text => put('cast-state',text), stopped => { get('stop').hidden = stopped; });
	session = startHost({
		Peer: window.Peer,
		localPlayer: {id: 'local:host', name, receive(message) {
			if (role !== 'host') return;
			const oldRound = controller.round;
			renderController(applyHostMessage(controller, message));
			if (controller.round !== oldRound) get('guess').value = '';
		}},
		onView(view) {
			if (role !== 'host') return;
			if (view.status === 'failed') { reset(view.error); return; }
			if (!view.code) return;
			get('start').disabled = view.phase === 'playing';
			put('start',view.phase === 'ended' ? 'New round' : 'Start round');
			get('cast').disabled = false;
			if (view.warning) put('notice',view.warning);
			cast.send(publicBoard(view));
		},
	});
};

get('host').onclick = function () { open(true); };
get('join').onsubmit = function (event) { event.preventDefault(); open(false); };
get('cast').onclick = function () { return cast?.connect(); };
get('stop').onclick = function () { cast?.stop(); };
get('start').onclick = function () { if (role === 'host') session?.startRound(); };
get('leave').onclick = function () { reset(); };
get('guess-form').onsubmit = function (event) {
	event.preventDefault();
	if (!session || !controller) return;
	const value = parseGuessInput(get('guess').value);
	if (value === null) { put('notice','Enter a whole number from 1 to 100.'); return; }
	put('notice','');
	if (role === 'host') {
		const result = playerGuess(controller, value);
		if (!result.send) return;
		renderController(result.state);
	}
	session.guess(value);
};
window.addEventListener('pagehide', function () { if (session) reset(); });
