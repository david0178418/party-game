export const getElement = function <T extends HTMLElement>(id: string, kind: new () => T): T {
	const element = document.getElementById(id);
	if (!(element instanceof kind)) throw new Error(`Missing or incorrect element: #${id}`);
	return element;
};
