import { getElement } from './dom.ts';
import type { ClientLatency } from './js/host-latency.ts';

const formatTime = function (ms: number) {
	return ms < 1 ? '<1 ms' : `${Math.round(ms)} ms`;
};

const metricCell = function (metric: ClientLatency['guess'], label?: string) {
	const cell = document.createElement('td');
	cell.textContent = label ?? (metric ? formatTime(metric.latest) : '—');
	if (metric) {
		const stats = document.createElement('small');
		stats.textContent = `p95 ${formatTime(metric.p95)} · n=${metric.count}`;
		cell.append(stats);
	}
	return cell;
};

const pingCell = function ({ ping, pingTimedOut, pingTimeouts }: ClientLatency) {
	const cell = metricCell(ping, pingTimedOut ? 'Timed out' : ping ? undefined : 'Measuring…');
	if (pingTimeouts > 0) {
		const timeouts = document.createElement('small');
		timeouts.textContent = `${pingTimeouts}/${pingTimeouts + (ping?.count ?? 0)} timed out`;
		cell.append(timeouts);
	}
	return cell;
};

export const latencyPanel = getElement('latency-debug', HTMLDetailsElement);
const empty = getElement('latency-empty', HTMLElement);
const table = getElement('latency-table', HTMLTableElement);
const body = getElement('latency-clients', HTMLTableSectionElement);

export const renderLatency = function (clients: readonly ClientLatency[]) {
	empty.hidden = clients.length > 0;
	table.hidden = clients.length === 0;
	body.replaceChildren(...clients.map(client => {
		const row = document.createElement('tr');
		const name = document.createElement('th');
		name.textContent = client.name;
		row.append(name, pingCell(client), metricCell(client.guess), metricCell(client.startRound));
		return row;
	}));
};
