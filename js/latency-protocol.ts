import { isRecord } from './validation.ts';

export type InputAction = 'guess' | 'startRound';

export type LatencyCommand =
	| { type: 'latencyPing'; run: number; sequence: number }
	| { type: 'latencyStop' };

export type LatencyReport =
	| { type: 'latencyPong'; run: number; sequence: number }
	| { type: 'inputTiming'; run: number; action: InputAction; ms: number };

const isSequence = function (value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
};

export const readLatencyCommand = function (value: unknown): LatencyCommand | null {
	if (!isRecord(value)) return null;
	const { type, run, sequence } = value;
	if (type === 'latencyStop') return { type };
	if (type === 'latencyPing' && isSequence(run) && isSequence(sequence)) return { type, run, sequence };
	return null;
};

export const readLatencyReport = function (value: unknown): LatencyReport | null {
	if (!isRecord(value)) return null;
	const { type, run, sequence, ms, action } = value;
	if (!isSequence(run)) return null;
	if (type === 'latencyPong' && isSequence(sequence)) return { type, run, sequence };
	if (type === 'inputTiming' && (action === 'guess' || action === 'startRound') &&
		typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 && ms <= Number.MAX_SAFE_INTEGER) {
		return { type, run, action, ms };
	}
	return null;
};
