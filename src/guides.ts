import {createHash} from 'node:crypto';
import {mkdir, readdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {writeFileAtomic} from './deps/host.js';
import {isName, isRec} from './workflow.js';

/** How the advisor, a leader and a worker behave is the user's to say: files they edit, begun from what the module recommends. */
export const GUIDES = ['advisor', 'leader', 'worker'] as const;
export type GuideName = (typeof GUIDES)[number];

export type GuideState = {name: string; path: string; /** The user changed it. */ edited: boolean; /** The module now recommends something else than what it began from. */ newer: boolean; own: boolean};
export type Guides = ReturnType<typeof createGuides>;

export const GUIDE_MAX = 20_000;
const KEPT = '.shipped.json';

const gone = (err: unknown): boolean => (err as NodeJS.ErrnoException).code === 'ENOENT';
const textOf = async (file: string): Promise<string | undefined> => {
	try {
		return await readFile(file, 'utf8');
	} catch (err) {
		if (gone(err)) return undefined;
		throw err;
	}
};
const hash = (text: string): string => createHash('sha256').update(text).digest('hex');

export function createGuides(dir: string, shippedDir: string) {
	const file = (name: string): string => path.join(dir, `${name}.md`);
	const shipped = (name: string): Promise<string> => readFile(path.join(shippedDir, `${name}.md`), 'utf8');
	const kept = async (): Promise<Record<string, string>> => {
		try {
			const v: unknown = JSON.parse((await textOf(path.join(dir, KEPT))) ?? '{}');
			return isRec(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};
		} catch (err) {
			// Then every file counts as the user's own and stays.
			if (err instanceof SyntaxError) return {};
			throw err;
		}
	};

	/** Copies what is missing and renews what the user never touched; a file they changed stays as it is. */
	const sync = async (): Promise<GuideState[]> => {
		await mkdir(dir, {recursive: true, mode: 0o700});
		const was = await kept();
		const now = {...was};
		const out: GuideState[] = [];
		for (const name of GUIDES) {
			const [mine, theirs] = await Promise.all([textOf(file(name)), shipped(name)]);
			const fresh = hash(theirs);
			const edited = mine !== undefined && hash(mine) !== was[name] && hash(mine) !== fresh;
			if (!edited) {
				if (mine !== theirs) await writeFileAtomic(file(name), theirs);
				now[name] = fresh;
			}
			out.push({name, path: file(name), edited, newer: edited && was[name] !== fresh, own: false});
		}
		if (JSON.stringify(now) !== JSON.stringify(was)) await writeFileAtomic(path.join(dir, KEPT), `${JSON.stringify(now, null, '\t')}\n`);
		return out;
	};
	let last: Promise<unknown> = Promise.resolve();
	const synced = (): Promise<GuideState[]> => {
		const run = last.then(sync, sync);
		// quiet: only the order matters here; the caller gets the failure
		last = run.catch(() => undefined);
		return run;
	};

	return {
		list: async (): Promise<GuideState[]> => {
			const known = await synced();
			const more = (await readdir(dir)).filter(f => f.endsWith('.md')).map(f => f.slice(0, -3)).filter(n => isName(n) && !known.some(k => k.name === n));
			return [...known, ...more.sort().map(name => ({name, path: file(name), edited: true, newer: false, own: true}))];
		},
		read: async (name: string): Promise<string> => {
			if (!isName(name)) throw new Error(`"${name.slice(0, 40)}" is no name of a guide`);
			await synced();
			const text = await textOf(file(name));
			if (text === undefined) throw new Error(`There is no guide ${name}; make the file ${file(name)}`);
			return text.trim().slice(0, GUIDE_MAX);
		},
		shipped: async (name: string): Promise<string> => {
			if (!(GUIDES as readonly string[]).includes(name)) throw new Error(`The module has no guide ${name.slice(0, 40)}; it has ${GUIDES.join(', ')}`);
			return (await shipped(name)).trim();
		},
	};
}
