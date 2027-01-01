import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import type {CommandContext} from '../../../src/api.js';
import {createTeamCommand} from '../src/commands.js';
import {createAccessLog} from '../src/access.js';
import {createGuides} from '../src/guides.js';
import type {Grants, WorkItem, WorkPlace, WorkReport, WorkRequest, WorkTook} from '../src/deps/chat.js';
import {noopLog} from '../src/deps/host.js';
import type {RunScript} from '../src/deps/monitor.js';
import type {Known} from '../src/fit.js';
import {Runs} from '../src/runs.js';
import {createStats} from '../src/stats.js';
import {createStore} from '../src/store.js';
import type {Workflow} from '../src/workflow.js';

export const known: Known[] = [
	{id: 'one', tools: true, workspaces: true, valid: m => m === 'big'},
	{id: 'two', tools: true, workspaces: true, valid: () => true},
	{id: 'words', tools: false, workspaces: true, valid: () => true},
];

export async function until(check: () => boolean, ms = 3000): Promise<void> {
	const end = Date.now() + ms;
	while (!check()) {
		if (Date.now() > end) throw new Error('Timed out waiting');
		await new Promise(r => setTimeout(r, 2));
	}
}

export type Chat = {id: string; name: string; req: WorkRequest; got: string[]; granted: Grants[]; tokens: number; agentTokens: number; ms: WorkTook['ms']; stopped: boolean; accepted: number; marks: string[]; place: WorkPlace; says(text: string, status?: string, open?: true): void};
type Report = Parameters<WorkPlace['report']>[0];

/** The user's chat with chats of models that say what the test tells them. */
export function setup(o: {scripts?: RunScript; known?: Known[]; provider?: string} = {}) {
	const dir = mkdtempSync(path.join(tmpdir(), 'yena-team-test-'));
	const chats: Chat[] = [];
	const reports: Report[] = [];
	const asked: string[] = [];
	const refuses = new Set<string>();
	const state = {asked: true, yes: true, close: () => undefined as void, now: 1_000_000, trees: 0, followUps: true};
	const placeOf = (self: string | undefined, name: string): WorkPlace => {
		let count = 0;
		return {
			chat: 'main',
			self,
			assistant: true,
			get asked() {
				return self !== undefined || state.asked;
			},
			provider: o.provider ?? 'one',
			session: 'main',
			write: undefined,
			places: async () => ({read: ['app', 'shop'], know: ['guides', 'projects', 'projects/app']}),
			show: async () => undefined,
			start: async (req): Promise<WorkItem> => {
				if (refuses.has(req.provider)) throw new Error(`Today's limit of ${req.provider} is used up`);
				const me = name === '' ? `s${++count}` : `${name}.${++count}`;
				const folder = req.folder ?? (req.project === undefined ? undefined : {project: req.project, dir: `/work/${req.project}-${++state.trees}`, branch: `b${state.trees}`, write: ['/x']});
				const chat: Chat = {
					id: `id-${me}`,
					name: me,
					req,
					got: [],
					granted: [],
					tokens: 0,
					agentTokens: 0,
					ms: {work: 0, people: 0, answer: 0, queue: 0},
					stopped: false,
					accepted: 0,
					marks: [],
					place: placeOf(`id-${me}`, me),
					says: (text, status = 'done', open) => req.onReport?.({status, text, ...(open && {open}), tokens: chat.tokens, ...(folder && {folder})} satisfies WorkReport),
				};
				chats.push(chat);
				return {
					id: chat.id,
					name: me,
					get tokens() {
						return chat.tokens;
					},
					get took() {
						return {tokens: chat.tokens, agentTokens: chat.agentTokens, ms: {...chat.ms}};
					},
					folder,
					followUps: state.followUps,
					send: text => void chat.got.push(text),
					grant: async more => {
						chat.granted.push(more);
						return [...(more.read ?? []), ...(more.know ?? [])];
					},
					mark: m => void chat.marks.push(m),
					accept: async () => void chat.accepted++,
					stop: async () => void (chat.stopped = true),
				};
			},
			report: r => void reports.push(r),
			onClosed: cb => ((state.close = cb), () => undefined),
		};
	};
	const place = placeOf(undefined, '');
	const store = createStore(dir, noopLog);
	const stats = createStats(path.join(dir, 'stats'), noopLog);
	const access = createAccessLog(path.join(dir, 'runs', 'access.json'), noopLog);
	const root = path.join(import.meta.dirname, '..');
	const guides = createGuides(path.join(dir, 'guides'), path.join(root, 'guides'));
	const runs = new Runs({store, stats, access, guides, known: () => o.known ?? known, scripts: async () => o.scripts, log: noopLog, now: () => state.now, watchMs: 5});
	const command = createTeamCommand({store, runs, stats, access, now: () => state.now, guides, known: () => o.known ?? known, place: ctx => (ctx as {place?: WorkPlace}).place ?? place, examplesDir: path.join(import.meta.dirname, '..', 'examples'), log: noopLog});
	const run = async (args: string[], from?: WorkPlace, user = false): Promise<string> => {
		const out: string[] = [];
		const ctx = {print: (t: string) => void out.push(t), clear: () => undefined, exit: () => undefined, place: from, ...(!user && {caller: 'yena', confirm: async (q: string) => (asked.push(q), state.yes)})} as unknown as CommandContext;
		await command.run(args, ctx);
		return out.join('\n');
	};
	return {dir, guides, stats, refuses, chats, reports, asked, state, place, store, runs, run, command, done: async () => {
		await runs.close();
		// After what is being written.
		await store.run('r1');
		await stats.flushed();
		await access.flushed();
		rmSync(dir, {recursive: true, force: true});
	}};
}

export const simple = (over: Partial<Workflow> = {}): Workflow => ({
	about: 'test',
	start: 'work',
	roles: {doer: {about: 'does', tools: ['read', 'write']}, judge: {about: 'judges', tools: ['read']}},
	steps: {work: {role: 'doer', task: 'Do: {{input}}'}},
	...over,
});
