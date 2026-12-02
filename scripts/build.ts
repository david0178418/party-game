import { rm } from 'node:fs/promises';

await rm('./dist', { recursive: true, force: true });

const result = await Bun.build({
	entrypoints: ['./index.html', './display.html'],
	outdir: './dist',
	target: 'browser',
	minify: true,
	define: { TURN_CREDENTIALS_URL: JSON.stringify(process.env['PUBLIC_TURN_CREDENTIALS_URL'] ?? '') },
});

if (!result.success) throw new AggregateError(result.logs, 'Static site build failed');

// The minified PeerJS bundle also contains code from these runtime dependencies.
const licenses = {
	peerjs: './vendor/PEERJS.LICENSE',
	'@msgpack/msgpack': './node_modules/@msgpack/msgpack/LICENSE',
	eventemitter3: './node_modules/eventemitter3/LICENSE',
	'peerjs-js-binarypack': './node_modules/peerjs-js-binarypack/LICENSE',
	sdp: './node_modules/sdp/LICENSE',
	'webrtc-adapter': './node_modules/webrtc-adapter/LICENSE.md',
};
const notices = await Promise.all(Object.entries(licenses).map(async ([name, path]) => {
	return `${name}\n${(await Bun.file(path).text()).trimEnd()}`;
}));
await Bun.write('./dist/THIRD-PARTY-NOTICES.txt', notices.join('\n\n') + '\n');
