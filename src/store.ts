import {mkdir, readdir, readFile, rm} from 'node:fs/promises';
import path from 'node:path';
import type {Logger} from '../../../src/api.js';
import {writeFileAtomic} from './deps/host.js';
import type {WorkTook} from './deps/chat.js';
import {limitsProblems, withDefaults, type Limits} from './limits.js';
import {isName, isRec, workflowProblems, type Outcome, type Workflow} from './workflow.js';

export type StepRecord = {outcome: Outcome; text: string; times: number};
export type WorkRecord = {name: string; role: string; title: string; model: string; status: string; tokens: number; /** Itself, without the work it gave. */ took?: WorkTook; text: string; /** By the user's chat, or by the checks of its run. */ accepted?: true};
/** What was decided below the user, by whom and on what ground. */
export type JournalEntry = {at: number; kind: 'answer' | 'remark' | 'accepted' | 'opened'; by: string; work: string; role: string; question?: string; text: string; ground?: string};
export type RunState = 'working' | 'waiting' | 'done' | 'failed' | 'stopped';
export type Folder = {project: string; dir: string; branch?: string; write: readonly string[]};

/** A run as it is kept: enough to read it later and to go on after a restart. */
export type RunRecord = {
	id: string;
	name: string;
	workflow: Workflow;
	input: string;
	/** Ids of files that go with the request. */
	files?: readonly string[];
	project?: string;
	/** Opened to every chat of a run with steps. */
	read?: readonly string[];
	know?: readonly string[];
	folder?: Folder;
	/** The step it is at, or how it ended; `lead`: the user's chat gives the work itself. */
	at: string;
	state: RunState;
	/** Why it ended, when it did not end well. */
	why?: string;
	steps: Record<string, StepRecord>;
	works: WorkRecord[];
	journal?: JournalEntry[];
	/** Steps done so far, the repeated ones each time. */
	count: number;
	tokens: number;
	startedAt: number;
	endedAt?: number;
};

const RUNS_KEPT = 50;
const VERSIONS_KEPT = 50;
const RUN_ID = /^r\d{1,9}$/;

const gone = (err: unknown): boolean => (err as NodeJS.ErrnoException).code === 'ENOENT';
const pretty = (v: unknown): string => `${JSON.stringify(v, null, '\t')}\n`;

export type Store = ReturnType<typeof createStore>;

/** The files of the module: workflows with their earlier versions, drafts, the user's limits and the runs. */
export function createStore(dir: string, log: Logger) {
	const file = (...parts: string[]): string => path.join(dir, ...parts);
	const read = async (at: string): Promise<unknown> => {
		let text: string;
		try {
			text = await readFile(at, 'utf8');
		} catch (err) {
			if (gone(err)) return undefined;
			throw err;
		}
		try {
			return JSON.parse(text);
		} catch {
			throw new Error(`${path.relative(dir, at)} is damaged: it is not JSON`);
		}
	};
	const write = async (at: string, v: unknown): Promise<void> => {
		await mkdir(path.dirname(at), {recursive: true, mode: 0o700});
		await writeFileAtomic(at, pretty(v));
	};
	const names = async (at: string): Promise<string[]> => {
		try {
			return (await readdir(at)).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5));
		} catch (err) {
			if (gone(err)) return [];
			throw err;
		}
	};
	const checked = (name: string): string => {
		if (!isName(name)) throw new Error(`"${name.slice(0, 40)}" is no name of a workflow: small letters, digits and dashes, 32 at most`);
		return name;
	};
	const versions = async (name: string): Promise<number[]> => (await names(file('history', checked(name)))).map(Number).filter(Number.isInteger).sort((a, b) => a - b);
	const runs = async (): Promise<string[]> => (await names(file('runs'))).filter(n => RUN_ID.test(n)).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));

	const get = async (name: string): Promise<Workflow | undefined> => {
		const v = await read(file('workflows', `${checked(name)}.json`));
		if (v === undefined) return undefined;
		const problems = workflowProblems(v);
		if (problems.length > 0) throw new Error(`The workflow ${name} cannot run:\n${problems.map(p => `  ${p}`).join('\n')}`);
		return v as Workflow;
	};
	// One after the other: two new runs must not take the same number.
	let last: Promise<unknown> = Promise.resolve();
	const serial = <T>(fn: () => Promise<T>): Promise<T> => {
		const run = last.then(fn, fn);
		// quiet: only the order matters here; the caller gets the failure
		last = run.catch(() => undefined);
		return run;
	};
	const save = async (name: string, workflow: Workflow): Promise<number> => {
		const problems = workflowProblems(workflow);
		if (problems.length > 0) throw new Error(problems.join('\n'));
		const all = await versions(name);
		const next = (all.at(-1) ?? 0) + 1;
		await write(file('history', name, `${next}.json`), workflow);
		await write(file('workflows', `${name}.json`), workflow);
		for (const old of all.slice(0, Math.max(0, all.length + 1 - VERSIONS_KEPT))) await rm(file('history', name, `${old}.json`), {force: true});
		return next;
	};

	return {
		list: async () => (await names(file('workflows'))).filter(isName).sort(),
		get,
		save: (name: string, workflow: Workflow) => serial(() => save(checked(name), workflow)),
		remove: async (name: string) => rm(file('workflows', `${checked(name)}.json`), {force: true}),
		versions,
		version: async (name: string, n: number): Promise<Workflow> => {
			const v = await read(file('history', checked(name), `${n}.json`));
			if (v === undefined) throw new Error(`${name} has no version ${n}`);
			return v as Workflow;
		},
		drafts: async () => (await names(file('drafts'))).filter(isName).sort(),
		draft: async (name: string) => read(file('drafts', `${checked(name)}.json`)),
		setDraft: async (name: string, v: unknown) => write(file('drafts', `${checked(name)}.json`), v),
		dropDraft: async (name: string) => rm(file('drafts', `${checked(name)}.json`), {force: true}),
		limits: async (): Promise<Limits> => {
			const v = (await read(file('limits.json'))) ?? {};
			const problems = limitsProblems(v);
			// Limits that cannot be read must not become wider ones.
			if (problems.length > 0) throw new Error(`limits.json is wrong, so no team works until you mend it (team limits set):\n${problems.join('\n')}`);
			return withDefaults(v as Partial<Limits>);
		},
		rawLimits: async (): Promise<Record<string, unknown>> => {
			const v = await read(file('limits.json'));
			return isRec(v) ? v : {};
		},
		setLimits: async (v: unknown) => {
			const problems = limitsProblems(v);
			if (problems.length > 0) throw new Error(problems.join('\n'));
			await write(file('limits.json'), v);
		},
		newRun: (make: (id: string) => RunRecord) =>
			serial(async () => {
				const all = await runs();
				const record = make(`r${Number(all.at(-1)?.slice(1) ?? 0) + 1}`);
				await write(file('runs', `${record.id}.json`), record);
				for (const old of all.slice(0, Math.max(0, all.length + 1 - RUNS_KEPT))) await rm(file('runs', `${old}.json`), {force: true}).catch(err => log.warn('old team run not removed', {err}));
				return record;
			}),
		putRun: (record: RunRecord) => serial(() => write(file('runs', `${record.id}.json`), record)),
		// After what is being written.
		run: async (id: string): Promise<RunRecord | undefined> => (RUN_ID.test(id) ? serial(async () => (await read(file('runs', `${id}.json`))) as RunRecord | undefined) : undefined),
		runs,
	};
}
