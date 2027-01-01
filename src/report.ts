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

// What yena reads and which commands there are; how to work is in the guides, which are the user's.
const FORM = `End your last message with one line of its own:
Status: done | failed | needs
"needs" is a question to the one who gave you the work; it stands above the line, and the answer comes as your next message. The text above the line is all they see of your work.`;

const LACKS = (missing: readonly string[]): string => (missing.length === 0 ? '' : `\n\nYou do not have: ${missing.join(', ')}. Do what you can without; if the work cannot be done so, say "needs".`);

export type RoleLine = {name: string; about: string};

/** The commands of who gives work. */
export const leadCommands = (roles: readonly RoleLine[], advisor: boolean): string => `Commands of yena's console:
team fit <role> [--tools <a,b>]: which model would do it, with which tools
team give <role> "<title>" "<task>" [--tools <a,b>]${advisor ? ' [--project <name>]' : ' [--here]'} [--read <a,b>] [--know <a,b>] [--like <set>]: a new chat does it; it sees nothing of this one, so the task says all it needs${advisor ? '' : '. One that writes gets a worktree of its own, which starts from what you have committed'}
--read, --know: it sees its own project only. Other projects (shop, shop/docs) and all knowledge (folders of yena's hub, like projects/app) are closed until you open what the task needs, by name\nteam access [role] [--find <words>]: what you can open, and the sets of tools, folders and knowledge that earlier work went well with. Look here first; --like <set> gives the same again\nteam open <work> [--read <a,b>] [--know <a,b>]: opens more to work that asked for it; then answer it\nteam answer <work> "<text>" [--by "<what settles it>"]: answers its question, or sends a remark about its work, also to work further below and to work that ended
team accept <work>: ${advisor ? 'the work is good; its chat and those of all its people close' : 'notes that the result is good; its chat stays for remarks until the work is accepted at the top'}
team stop <work>, team read ${advisor ? '<run> [work]' : '<run> <work>'}, team journal
The roles: ${roles.map(r => `${r.name} (${r.about})`).join('; ')}.
Reports come as messages by themselves.`;

export type Brief = {
	role: string;
	/** How one who leads or works behaves: the user's file, and the one the role names. */
	guides: readonly string[];
	instructions?: string;
	task: string;
	missing: readonly string[];
	/** With roles to give work to. */
	leads?: {roles: RoleLine[]; tokens?: number};
};

export function briefFor(b: Brief): string {
	const leads = b.leads ? `\n\n${leadCommands(b.leads.roles, false)}${b.leads.tokens === undefined ? '' : ` All of it, yours included, may take about ${b.leads.tokens} tokens.`} Your last word comes when all the work you gave has ended.` : '';
	const how = [...b.guides, ...(b.instructions ? [b.instructions] : [])].map(t => `${t}\n\n`).join('');
	return `${how}Your task as ${b.role}:\n${b.task}${LACKS(b.missing)}${leads}\n\n${FORM}`;
}
