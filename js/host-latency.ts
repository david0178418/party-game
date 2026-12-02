import type { DataConnection } from 'peerjs';
import { readLatencyReport, type LatencyCommand } from './latency-protocol.ts';

const PROBE_INTERVAL_MS = 2_000;
const PROBE_TIMEOUT_MS = 4_000;
const WINDOW_SIZE = 30;

type Sample = Readonly<{ latest: number; p95: number; count: number }>;
export type ClientLatency = Readonly<{
	name: string;
	ping: Sample | null;
	pingTimedOut: boolean;
	pingTimeouts: number;
	guess: Sample | null;
	startRound: Sample | null;
}>;

type Client = {
	name: string;
	pending?: { sequence: number; sentAt: number };
	ping: (number | null)[];
	guess: number[];
	startRound: number[];
};

const record = function <T>(samples: T[], value: T) {
	if (samples.length === WINDOW_SIZE) samples.shift();
	samples.push(value);
};

const summarize = function (samples: readonly number[]): Sample | null {
	const latest = samples.at(-1);
	if (latest === undefined) return null;
	const count = samples.length;
	const p95 = [...samples].sort((a, b) => a - b)[Math.ceil(count * 0.95) - 1] ?? latest;
	return { latest, p95, count };
};

const send = function (channel: DataConnection, message: LatencyCommand) {
	if (!channel.open) return;
	try {
		channel.send(message);
	} catch {
		// A probe must not affect gameplay if the channel closes.
	}
};

export const createHostLatency = function (onView: (clients: readonly ClientLatency[]) => void) {
	const clients = new Map<DataConnection, Client>();
	let timer: ReturnType<typeof setInterval> | undefined;
	let run = 0;
	let sequence = 0;

	const publish = function () {
		onView(Array.from(clients.values(), client => {
			const replies = client.ping.filter(ms => ms !== null);
			return {
				name: client.name,
				ping: summarize(replies),
				pingTimedOut: client.ping.at(-1) === null,
				pingTimeouts: client.ping.length - replies.length,
				guess: summarize(client.guess),
				startRound: summarize(client.startRound),
			};
		}));
	};
	const probe = function (channel: DataConnection, client: Client) {
		const now = performance.now();
		const expired = client.pending !== undefined;
		if (client.pending) {
			if (now - client.pending.sentAt < PROBE_TIMEOUT_MS) return false;
			record(client.ping, null);
		}
		client.pending = { sequence: ++sequence, sentAt: now };
		send(channel, { type: 'latencyPing', run, sequence });
		return expired;
	};

	const stop = function () {
		clearInterval(timer);
		timer = undefined;
	};

	return {
		setEnabled(enabled: boolean) {
			if (enabled === (timer !== undefined)) return;
			if (enabled) {
				run += 1;
				timer = setInterval(() => {
					let changed = false;
					for (const [channel, client] of clients) {
						if (probe(channel, client)) changed = true;
					}
					if (changed) publish();
				}, PROBE_INTERVAL_MS);
				for (const [channel, client] of clients) probe(channel, client);
			} else {
				stop();
				for (const [channel, { name }] of clients) {
					send(channel, { type: 'latencyStop' });
					clients.set(channel, { name, ping: [], guess: [], startRound: [] });
				}
				onView([]);
				return;
			}
			publish();
		},
		join(channel: DataConnection, name: string) {
			const client: Client = { name, ping: [], guess: [], startRound: [] };
			clients.set(channel, client);
			if (timer === undefined) return;
			probe(channel, client);
			publish();
		},
		leave(channel: DataConnection) {
			if (clients.delete(channel) && timer !== undefined) publish();
		},
		receive(channel: DataConnection, raw: unknown) {
			if (timer === undefined) return;
			const client = clients.get(channel);
			if (!client) return;
			const message = readLatencyReport(raw);
			if (!message || message.run !== run) return;
			if (message.type === 'latencyPong') {
				if (client.pending?.sequence !== message.sequence) return;
				const ms = performance.now() - client.pending.sentAt;
				delete client.pending;
				record(client.ping, ms < PROBE_TIMEOUT_MS ? ms : null);
			} else {
				record(client[message.action], message.ms);
			}
			publish();
		},
		close() {
			stop();
			clients.clear();
		},
	};
};
