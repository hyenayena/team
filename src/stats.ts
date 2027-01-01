import {appendFile, mkdir, readdir, readFile, rm} from 'node:fs/promises';
import path from 'node:path';
import type {Logger} from '../../../src/api.js';
import type {WorkTook} from './deps/chat.js';
import {sanitizeText} from './deps/core.js';
import {isRec} from './workflow.js';

/** `left`: it was done, and nobody accepted it before its run ended. */
export const OUTCOMES = ['accepted', 'failed', 'stopped', 'left'] as const;

/** How one piece of work went. Numbers and names only: what was said stays in the run. */
export type Stat = WorkTook & {
	at: number;
	/** When its run began: with the name of the work it tells one piece from another. */
	started: number;
	run: string;
	workflow: string;
	work: string;
	role: string;
	model: string;
	outcome: (typeof OUTCOMES)[number];
	/** Times it was sent back after it had reported. */
	back: number;
	/** Questions it asked, and those of them the user answered. */
	asked: number;
	toUser: number;
	leads: boolean;
};

export const KEEP_MONTHS = 13;
const FILE = /^\d{4}-\d{2}\.jsonl$/;
const monthOf = (at: number): string => {
	const d = new Date(at);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
/** The start of the day, `back` days ago. */
export const dayStart = (at: number, back = 0): number => {
	const d = new Date(at);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
};

const isCount = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isStat = (v: unknown): v is Stat =>
	isRec(v) &&
	[v['at'], v['started'], v['back'], v['asked'], v['toUser'], v['tokens'], v['agentTokens']].every(isCount) &&
	[v['run'], v['workflow'], v['work'], v['role'], v['model']].every(s => typeof s === 'string') &&
	OUTCOMES.includes(v['outcome'] as Stat['outcome']) &&
	isRec(v['ms']) &&
	['work', 'people', 'answer', 'queue'].every(k => isCount((v['ms'] as Record<string, unknown>)[k]));

export type Stats = ReturnType<typeof createStats>;

/** A line for each piece of work that ended, in the file of its month. Runs are kept only for a while; these stay. */
export function createStats(dir: string, log: Logger) {
	let writing: Promise<void> = Promise.resolve();
	const files = async (): Promise<string[]> => {
		try {
			return (await readdir(dir)).filter(f => FILE.test(f)).sort();
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
			throw err;
		}
	};
	const write = async (s: Stat): Promise<void> => {
		await mkdir(dir, {recursive: true, mode: 0o700});
		await appendFile(path.join(dir, `${monthOf(s.at)}.jsonl`), `${JSON.stringify(s)}\n`, {mode: 0o600});
		for (const old of (await files()).slice(0, -KEEP_MONTHS)) await rm(path.join(dir, old), {force: true});
	};
	return {
		add(s: Stat): void {
			writing = writing.then(() => write(s)).catch((err: unknown) => log.warn('numbers of team work not kept', {err}));
		},
		/** Work that ended since then. Work that was opened again and ended once more counts once, as it ended last. */
		async read(from: number): Promise<Stat[]> {
			await writing;
			const last = new Map<string, Stat>();
			for (const f of (await files()).filter(f => f >= `${monthOf(from)}.jsonl`)) {
				for (const line of (await readFile(path.join(dir, f), 'utf8')).split('\n')) {
					if (line === '') continue;
					try {
						const v: unknown = JSON.parse(line);
						if (isStat(v) && v.at >= from) last.set(`${v.started} ${v.run} ${v.work}`, v);
					} catch {
						// quiet: a line cut by a stop; the rest counts
					}
				}
			}
			return [...last.values()];
		},
		flushed: (): Promise<void> => writing,
	};
}

export const BY = {
	model: (s: Stat) => s.model,
	role: (s: Stat) => s.role,
	workflow: (s: Stat) => s.workflow,
} as const;
/** Below this a share says little. */
const FEW = 5;

export const shortTokens = (n: number): string => (n < 1000 ? `${Math.round(n)}` : n < 1e6 ? `${(n / 1e3).toFixed(1)}k` : `${(n / 1e6).toFixed(2)}M`);
export const shortMs = (ms: number): string => (ms < 60_000 ? `${Math.round(ms / 1000)}s` : ms < 3_600_000 ? `${Math.round(ms / 60_000)}m` : `${Math.floor(ms / 3_600_000)}h ${String(Math.floor(ms / 60_000) % 60).padStart(2, '0')}m`);
const sum = (all: readonly Stat[], of: (s: Stat) => number): number => all.reduce((n, s) => n + of(s), 0);
const percent = (a: number, b: number): string => `${Math.round((100 * a) / b)}%`;

/** Where the time went, the parts that are nothing left out. */
export const timesText = (ms: WorkTook['ms']): string =>
	([['work', 'at work'], ['people', 'waiting for its people'], ['answer', 'waiting for an answer'], ['queue', 'waiting for its turn']] as const)
		.filter(([k]) => ms[k] >= 1000)
		.map(([k, words]) => `${shortMs(ms[k])} ${words}`)
		.join(', ');

function row(name: string, all: readonly Stat[]): string[] {
	const of = (o: Stat['outcome']): Stat[] => all.filter(s => s.outcome === o);
	const accepted = of('accepted');
	// Only these were judged: a stop says nothing about who worked.
	const judged = accepted.length + of('failed').length;
	const good = accepted.filter(s => s.back === 0).length;
	const rest = [
		...(accepted.length > good ? [`${accepted.length - good} accepted after remarks`] : []),
		...(['failed', 'stopped', 'left'] as const).flatMap(o => (of(o).length === 0 ? [] : [`${of(o).length} ${o === 'left' ? 'not accepted by anyone' : o}`])),
	];
	const mean = (k: keyof Stat['ms']): number => sum(all, s => s.ms[k]) / all.length;
	const times = timesText({work: mean('work'), people: mean('people'), answer: mean('answer'), queue: mean('queue')});
	const tokens = sum(all, s => s.tokens);
	const byAgents = sum(all, s => s.agentTokens);
	return [
		`${name}  ${judged === 0 ? 'nothing judged yet' : `good at once ${good} of ${judged} (${percent(good, judged)}${judged < FEW ? ', too few to compare' : ''})`}${rest.length === 0 ? '' : `; ${rest.join(', ')}`}`,
		`  about ${accepted.length === 0 ? `${shortTokens(tokens)} tokens` : `${shortTokens(tokens / accepted.length)} tokens for each accepted piece`}${byAgents > 0 ? `, ${percent(byAgents, tokens)} by its agents` : ''}${times === '' ? '' : `; on average ${times}`}`,
	];
}

/** The lines of `team stats`; without `by` each role with each of its models, to compare the models. */
export function statLines(all: readonly Stat[], by?: keyof typeof BY): string[] {
	if (all.length === 0) return ['No work ended in this time.'];
	const key = by === undefined ? (s: Stat): string => `${s.role} ${s.model}` : BY[by];
	const groups = new Map<string, Stat[]>();
	for (const s of all) groups.set(key(s), [...(groups.get(key(s)) ?? []), s]);
	const asked = sum(all, s => s.asked);
	const tokens = sum(all, s => s.tokens);
	const lead = sum(all.filter(s => s.leads), s => s.tokens);
	return [
		...[...groups].sort(([a], [b]) => a.localeCompare(b)).flatMap(([name, stats]) => row(sanitizeText(name, 200), stats)),
		`Together  ${all.length} ${all.length === 1 ? 'piece' : 'pieces'} of work, about ${shortTokens(tokens)} tokens${lead > 0 && tokens > 0 ? `, ${percent(lead, tokens)} of them by those who lead` : ''}`,
		...(asked === 0 ? [] : [`Questions  ${asked}, ${sum(all, s => s.toUser)} of them answered by the user`]),
	];
}
