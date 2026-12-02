import game from '../index.html';
import board from '../display.html';

const server = Bun.serve({
	routes: { '/': game, '/index.html': game, '/display.html': board },
	development: true,
});

console.log(`Guess the Number at ${server.url}`);
