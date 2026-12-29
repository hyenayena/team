import {isRec} from './workflow.js';

const VALUE_MAX = 160;
const shown = (v: unknown): string => {
	const text = JSON.stringify(v) ?? '';
	return text.length > VALUE_MAX ? `${text.slice(0, VALUE_MAX)}…` : text;
};

/** What differs between two versions, a line a place, for the user to read before it is saved. */
export function changes(before: unknown, after: unknown, at = ''): string[] {
	if (isRec(before) && isRec(after)) {
		return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(k => changes(Object.hasOwn(before, k) ? before[k] : undefined, Object.hasOwn(after, k) ? after[k] : undefined, at === '' ? k : `${at}.${k}`));
	}
	if (JSON.stringify(before) === JSON.stringify(after)) return [];
	if (before === undefined) return [`+ ${at}: ${shown(after)}`];
	if (after === undefined) return [`- ${at}: ${shown(before)}`];
	return [`~ ${at}: ${shown(before)} is now ${shown(after)}`];
}
