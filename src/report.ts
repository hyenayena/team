import type {Outcome} from './workflow.js';

export type Result = {outcome: Outcome; text: string};

const STATUS = /^[\s*_`>#-]*status[\s*_`]*:[\s*_`]*(done|failed|needs)\b[^\n]*$/gim;

/** What a chat's last words say of its work: the last `Status:` line, taken out of the text. A turn that ended well without one is done. */
export function readResult(ended: string, text: string): Result {
	if (ended !== 'done') return {outcome: 'failed', text: `It ended: ${ended}.\n${text}`.trim()};
	const last = [...text.matchAll(STATUS)].at(-1);
	if (!last) return {outcome: 'done', text: text.trim()};
	const rest = `${text.slice(0, last.index)}${text.slice(last.index + last[0].length)}`.trim();
	return {outcome: last[1]!.toLowerCase() as Outcome, text: rest};
}

export const SHORT = 2000;
export const short = (text: string, more: string): string => (text.length > SHORT ? `${text.slice(0, SHORT)}\n(cut; all of it: ${more})` : text);

const FORM = `End your last message with one line of its own:
Status: done | failed | needs
"needs" is for what only the one who gave you the work can decide or give; say it above the line as a question. Above the line, in a few lines: what is done, which files, what you checked, what is open. That text goes to who gave you the work, so leave out how you got there.`;

const LACKS = (missing: readonly string[]): string => (missing.length === 0 ? '' : `\n\nYou do not have: ${missing.join(', ')}. Do what you can without; if the work cannot be done so, say "needs".`);

export type Brief = {
	role: string;
	instructions?: string;
	task: string;
	missing: readonly string[];
	/** With roles to give work to. */
	leads?: {roles: {name: string; about: string}[]; tokens?: number};
};

export function briefFor(b: Brief): string {
	const leads = b.leads
		? `\n\nYou lead: give parts of the work to others instead of doing them yourself, when a part is big enough to be worth a chat of its own. Yena's console has:
team fit <role> [--tools <a,b>]: which model would do it, with which tools; ask it when you are not sure
team give <role> "<title>" "<task>" --tools <a,b> [--tokens <n>] [--here]: only the tools the part needs; the one who does it sees nothing of this chat, so the task says all
team answer <work> "<text>": answers a question of theirs, or sends the work back
team stop <work>
The roles: ${b.leads.roles.map(r => `${r.name} (${r.about})`).join('; ')}.${b.leads.tokens === undefined ? '' : ` All of it, yours included, may take about ${b.leads.tokens} tokens.`}
After you gave work end your turn; reports come by themselves. Look at each result before you build on it. Your last word comes when all of it has ended.`
		: '';
	return `${b.instructions ? `${b.instructions}\n\n` : ''}Your task as ${b.role}:\n${b.task}${LACKS(b.missing)}${leads}\n\n${FORM}`;
}
