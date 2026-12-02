export const isRecord = function (value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object';
};

export const isList = function (value: unknown): value is unknown[] {
	return Array.isArray(value);
};
