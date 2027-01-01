import {createHash} from 'node:crypto';
import {mkdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import type {Logger} from '../../../src/api.js';
import type {Grants} from './deps/chat.js';
import {sanitizeText} from './deps/core.js';
import {writeFileAtomic} from './deps/host.js';
import {isRec} from './workflow.js';

/** What one piece of work was given, and how it ended: who gives work next looks here before they think of a new set. */
export type Given = {
	/** Tells one piece of work from another: work that was opened again counts once, as it ended last. */
	key: string;
	at: number;
	role: string;
	title: string;
	project?: string;
	tools: readonly string[];
	read: readonly string[];
	know: readonly string[];
	outcome: 'accepted' | 'failed';
	/** Times it was sent back. */
	back: number;
};

/** The same role with the same tools, folders and knowledge. */
export type AccessSet = Pick<Given, 'role' | 'tools' | 'read' | 'know'> & {id: string; projects: string[]; titles: string[]; accepted: number; atOnce: number; failed: number; at: number};

const KEPT = 1000;
const TITLES = 3;
const TITLE_MAX = 80;
const NAMES_MAX = 50;

const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length <= NAMES_MAX * 2 && v.every(s => typeof s === 'string');
const isGiven = (v: unknown): v is Given =>
	isRec(v) &&
	[v['key'], v['role'], v['title']].every(s => typeof s === 'string') &&
	[v['at'], v['back']].every(n => typeof n === 'number') &&
	(v['project'] === undefined || typeof v['project'] === 'string') &&
	[v['tools'], v['read'], v['know']].every(strings) &&
	(v['outcome'] === 'accepted' || v['outcome'] === 'failed');

/** Folders as they were named, one spelling for each. */
export function cleanNames(names: readonly string[]): string[] {
	if (names.length > NAMES_MAX) throw new Error(`At most ${NAMES_MAX} folders at once`);
	return [...new Set(names.map(n => path.posix.normalize(n.trim()).replace(/(.)\/$/, '$1')))].sort();
}

/** Both together, without what is there twice. */
export const joinGrants = (...all: (Grants | undefined)[]): Required<Grants> => ({read: cleanNames(all.flatMap(g => g?.read ?? [])), know: cleanNames(all.flatMap(g => g?.know ?? []))});

const idOf = (g: Pick<Given, 'role' | 'tools' | 'read' | 'know'>): string =>
	`a${createHash('sha256').update(JSON.stringify([g.role, [...g.tools].sort(), [...g.read].sort(), [...g.know].sort()])).digest('hex').slice(0, 6)}`;

/** The sets that work was accepted with, the ones that served most often first. */
export function setsOf(all: readonly Given[]): AccessSet[] {
	const sets = new Map<string, AccessSet>();
	for (const g of [...all].reverse().sort((a, b) => b.at - a.at)) {
		const id = idOf(g);
		const s = sets.get(id) ?? {id, role: g.role, tools: g.tools, read: g.read, know: g.know, projects: [], titles: [], accepted: 0, atOnce: 0, failed: 0, at: g.at};
		if (g.outcome === 'accepted') {
			s.accepted++;
			if (g.back === 0) s.atOnce++;
			if (s.titles.length < TITLES && !s.titles.includes(g.title)) s.titles.push(g.title);
		} else s.failed++;
		if (g.project !== undefined && !s.projects.includes(g.project)) s.projects.push(g.project);
		sets.set(id, s);
	}
	return [...sets.values()].filter(s => s.accepted > 0).sort((a, b) => b.accepted - b.failed - (a.accepted - a.failed) || b.at - a.at);
}

const list = (names: readonly string[]): string => names.join(',');
/** As the options of `team give`. */
export const grantText = (g: Required<Grants>): string => [...(g.read.length > 0 ? [`--read ${list(g.read)}`] : []), ...(g.know.length > 0 ? [`--know ${list(g.know)}`] : [])].join(' ');

export function setLines(s: AccessSet): string[] {
	const quoted = s.titles.map(t => `"${sanitizeText(t, TITLE_MAX)}"`).join(', ');
	return [
		`${s.id} ${s.role} ${[`--tools ${list(s.tools) || 'none'}`, grantText({read: [...s.read], know: [...s.know]})].filter(t => t !== '').join(' ')}`,
		`accepted ${s.accepted}, ${s.atOnce} of them at once${s.failed > 0 ? `; failed ${s.failed}` : ''}${s.projects.length > 0 ? `; in ${s.projects.join(', ')}` : ''}; for ${quoted}`,
	];
}

export type AccessLog = ReturnType<typeof createAccessLog>;

export function createAccessLog(file: string, log: Logger) {
	let last: Promise<unknown> = Promise.resolve();
	const read = async (): Promise<Given[]> => {
		let text: string;
		try {
			text = await readFile(file, 'utf8');
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
			throw err;
		}
		try {
			const v: unknown = JSON.parse(text);
			return Array.isArray(v) ? v.filter(isGiven) : [];
		} catch (err) {
			// Only hints are lost: what a chat may do is never read from here without being checked again.
			log.warn('access sets not readable', {err});
			return [];
		}
	};
	return {
		add(g: Given): void {
			last = last
				.then(async () => {
					await mkdir(path.dirname(file), {recursive: true, mode: 0o700});
					const all = [...(await read()).filter(x => x.key !== g.key), {...g, title: g.title.slice(0, TITLE_MAX)}].slice(-KEPT);
					await writeFileAtomic(file, `${JSON.stringify(all)}\n`);
				})
				.catch((err: unknown) => log.warn('access set not kept', {err}));
		},
		async read(): Promise<Given[]> {
			await last;
			return read();
		},
		flushed: (): Promise<unknown> => last,
	};
}
