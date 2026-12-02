const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export const ROOM_CODE_LENGTH = 4;

const alphabetChars = function (input) {
	return Array.from(input.toUpperCase()).filter((character) => ALPHABET.includes(character)).join('');
};

export const normalizeCode = function (input) {
	if (typeof input !== 'string') return '';
	return alphabetChars(input);
};

export const isRoomCode = function (code) {
	return typeof code === 'string' && alphabetChars(code) === code && code.length === ROOM_CODE_LENGTH;
};

export const generateRoomCode = function (random = Math.random) {
	let code = '';
	for (let index = 0; index < ROOM_CODE_LENGTH; index += 1) {
		const unit = Math.min(0.999999, Math.max(0, random()));
		code += ALPHABET[Math.floor(unit * ALPHABET.length)];
	}
	return code;
};
