import {isToolName} from './deps/chat.js';

/**
 * A workflow is the user's data: roles, steps, checks and limits. Nothing here names a model or a role; this file only
 * knows the shape of the objects and says what is wrong with one.
 */

/** A model by its provider; without `model` the one the provider uses by itself. */
export type Model = {provider: string; model?: string};

export type Role = {
	about: string;
	instructions?: string;
	/** Names from `models`, in the order to try them; none: any model that can do the work. */
	use?: string[];
	tools?: string[];
	/** The roles it may give work to: it leads. */
	gives?: string[];
	/** Agents of the model's own that it may call, by name; none: it calls nobody. */
	agents?: string[];
	/** A file of the user's guides that it gets besides the one for leaders or workers. */
	guide?: string;
	/** About how many tokens one piece of its work may take, the work it gives included. */
	tokens?: number;
};

export type Rule = {when: Outcome | 'any'; has?: string; to: string};
export type Outcome = 'done' | 'failed' | 'needs';

export type Step = {
	/** Exactly one of `role`, `run`, `ask` and `all` says what the step is. */
	role?: string;
	/** What the role is to do. `{{input}}` and `{{step}}` stand for the request and the result of a step. */
	task?: string;
	tools?: string[];
	/** The work goes on in a worktree of the run's project. */
	project?: boolean;
	/** Projects, or folders in them, and folders of knowledge in the hub that it sees besides the run's project. */
	read?: string[];
	know?: string[];
	checks?: string[];
	run?: string;
	ask?: string;
	all?: string[];
	/** The next step, or rules for it: the first that fits. None: the run ends. */
	next?: string | Rule[];
};

/** Looks at the result of a step: a script, a role, or the user. */
export type Check = {run?: string; role?: string; ask?: string};

export type RunLimits = {depth?: number; live?: number; tokens?: number; minutes?: number; retries?: number; steps?: number};

export type Workflow = {
	about: string;
	/** The roles the user's chat gives work to by itself (`team lead`). A workflow has these, or steps, or both. */
	gives?: string[];
	start?: string;
	models?: Record<string, Model>;
	roles: Record<string, Role>;
	steps?: Record<string, Step>;
	checks?: Record<string, Check>;
	limits?: RunLimits;
};

export const NAME = /^[a-z][a-z0-9-]{0,31}$/;
export const isName = (v: unknown): boolean => typeof v === 'string' && NAME.test(v) && !(v in Object.prototype);
/** Ends of a run that a rule can name besides a step. */
export const ENDS = ['end', 'fail'] as const;
const OUTCOMES = ['done', 'failed', 'needs', 'any'];
const TEXT_MAX = 8000;
const MANY = 64;

/** The most a run may take, whatever the workflow says; the user's own limits are below them. */
export const LIMIT_RANGE: Readonly<Record<keyof RunLimits, readonly [number, number]>> = {
	depth: [1, 16],
	live: [1, 64],
	tokens: [1000, 100_000_000],
	minutes: [1, 30 * 24 * 60],
	retries: [0, 10],
	steps: [1, 500],
};

type Rec = Record<string, unknown>;
export const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
export const own = <T>(o: Readonly<Record<string, T>> | undefined, key: string): T | undefined => (o && Object.hasOwn(o, key) ? o[key] : undefined);

const KEYS = {
	workflow: ['about', 'gives', 'start', 'models', 'roles', 'steps', 'checks', 'limits'],
	model: ['provider', 'model'],
	role: ['about', 'instructions', 'use', 'tools', 'gives', 'agents', 'guide', 'tokens'],
	step: ['role', 'task', 'tools', 'project', 'read', 'know', 'checks', 'run', 'ask', 'all', 'next'],
	check: ['run', 'role', 'ask'],
	rule: ['when', 'has', 'to'],
};

/** Every problem of a workflow, each with the place it is at; none: it can run. */
export function workflowProblems(v: unknown): string[] {
	const out: string[] = [];
	const bad = (at: string, what: string): void => void out.push(`${at}: ${what}`);
	const known = (at: string, o: Rec, keys: readonly string[]): void => {
		for (const k of Object.keys(o)) if (!keys.includes(k)) bad(at, `unknown property "${k.slice(0, 40)}"; it has ${keys.join(', ')}`);
	};
	const text = (at: string, x: unknown, must: boolean): void => {
		if (x === undefined) {
			if (must) bad(at, 'is missing');
		} else if (typeof x !== 'string' || x.trim() === '') bad(at, 'must be a text');
		else if (x.length > TEXT_MAX) bad(at, `is longer than ${TEXT_MAX} characters`);
	};
	const tools = (at: string, x: unknown): void => {
		if (x === undefined) return;
		if (!Array.isArray(x)) return bad(at, 'must be a list');
		for (const t of x) if (!isToolName(t)) bad(at, `unknown tool ${JSON.stringify(t)?.slice(0, 40)}; a tool is read, write, bash, web, yena or yena:<command>`);
	};
	const table = (key: string, must: boolean): [string, Rec][] => {
		const x = (v as Rec)[key];
		if (x === undefined && !must) return [];
		if (!isRec(x)) return bad(key, must ? 'is missing' : 'must be an object'), [];
		const all = Object.entries(x);
		if (all.length > MANY) bad(key, `has more than ${MANY}`);
		return all.flatMap(([name, o]): [string, Rec][] => {
			if (!isName(name)) return bad(`${key}.${name.slice(0, 40)}`, 'a name is small letters, digits and dashes, 32 at most'), [];
			if (!isRec(o)) return bad(`${key}.${name}`, 'must be an object'), [];
			return [[name, o]];
		});
	};
	if (!isRec(v)) return ['workflow: must be an object'];
	known('workflow', v, KEYS.workflow);
	text('about', v['about'], true);
	const models = table('models', false);
	const roles = table('roles', false);
	const steps = table('steps', v['gives'] === undefined);
	const checks = table('checks', false);
	const has = (list: [string, Rec][], name: unknown): boolean => list.some(([n]) => n === name);
	const names = (at: string, x: unknown, list: [string, Rec][], what: string): void => {
		if (x === undefined) return;
		if (!Array.isArray(x)) return bad(at, 'must be a list');
		for (const n of x) if (!has(list, n)) bad(at, `there is no ${what} ${JSON.stringify(n)?.slice(0, 40)}`);
	};

	names('gives', v['gives'], roles, 'role');
	if (Array.isArray(v['gives']) && v['gives'].length === 0) bad('gives', 'is empty');
	for (const [name, m] of models) {
		const at = `models.${name}`;
		known(at, m, KEYS.model);
		if (!isName(m['provider'])) bad(`${at}.provider`, 'must be the id of a provider (team models)');
		if (m['model'] !== undefined && (typeof m['model'] !== 'string' || !/^[\w.:/@[\]-]{1,200}$/.test(m['model']))) bad(`${at}.model`, 'must be the name of a model');
	}
	for (const [name, r] of roles) {
		const at = `roles.${name}`;
		known(at, r, KEYS.role);
		text(`${at}.about`, r['about'], true);
		text(`${at}.instructions`, r['instructions'], false);
		names(`${at}.use`, r['use'], models, 'model');
		tools(`${at}.tools`, r['tools']);
		names(`${at}.gives`, r['gives'], roles, 'role');
		const agents = r['agents'];
		if (agents !== undefined && (!Array.isArray(agents) || !agents.every(a => typeof a === 'string' && /^[\w:.-]{1,64}$/.test(a)))) bad(`${at}.agents`, 'must be a list of names of agents');
		if (r['guide'] !== undefined && !isName(r['guide'])) bad(`${at}.guide`, 'must be the name of a guide (team guides)');
		if (r['tokens'] !== undefined) number(`${at}.tokens`, r['tokens'], LIMIT_RANGE.tokens);
	}
	for (const [name, c] of checks) {
		const at = `checks.${name}`;
		known(at, c, KEYS.check);
		if (['run', 'role', 'ask'].filter(k => c[k] !== undefined).length === 0 || (c['run'] !== undefined && (c['role'] !== undefined || c['ask'] !== undefined))) bad(at, 'must be a script (run), a role with a question (role, ask) or a question to the user (ask)');
		text(`${at}.run`, c['run'], false);
		text(`${at}.ask`, c['ask'], c['role'] !== undefined);
		if (c['role'] !== undefined && !has(roles, c['role'])) bad(`${at}.role`, `there is no role ${JSON.stringify(c['role']).slice(0, 40)}`);
	}
	const parts = new Set(steps.flatMap(([, s]) => (Array.isArray(s['all']) ? s['all'] : [])));
	for (const [name, s] of steps) {
		const at = `steps.${name}`;
		known(at, s, KEYS.step);
		if ((ENDS as readonly string[]).includes(name) || name === 'input') bad(at, 'this name has a meaning of its own; take another');
		const kinds = ['role', 'run', 'ask', 'all'].filter(k => s[k] !== undefined);
		if (kinds.length !== 1) bad(at, 'must have exactly one of role, run, ask and all');
		if (s['role'] !== undefined) {
			if (!has(roles, s['role'])) bad(`${at}.role`, `there is no role ${JSON.stringify(s['role']).slice(0, 40)}`);
			text(`${at}.task`, s['task'], true);
		} else {
			for (const k of ['task', 'tools', 'read', 'know']) if (s[k] !== undefined) bad(`${at}.${k}`, 'only a step with a role has it');
		}
		text(`${at}.run`, s['run'], false);
		text(`${at}.ask`, s['ask'], false);
		tools(`${at}.tools`, s['tools']);
		for (const k of ['read', 'know']) {
			const x = s[k];
			if (x !== undefined && (!Array.isArray(x) || x.length > 50 || !x.every(n => typeof n === 'string' && n.trim() !== '' && n.length <= 300))) bad(`${at}.${k}`, 'must be a list of folders, 50 at most');
		}
		if (s['project'] !== undefined && typeof s['project'] !== 'boolean') bad(`${at}.project`, 'must be true or false');
		names(`${at}.checks`, s['checks'], checks, 'check');
		names(`${at}.all`, s['all'], steps, 'step');
		if (Array.isArray(s['all'])) {
			if (s['all'].length === 0) bad(`${at}.all`, 'is empty');
			for (const [n, o] of steps) if (s['all'].includes(n) && (o['all'] !== undefined || o['ask'] !== undefined)) bad(`${at}.all`, `${n} must be a step with a role or a script`);
		}
		for (const m of [s['task'], s['run'], s['ask']]) {
			for (const [, ref] of typeof m === 'string' ? m.matchAll(/\{\{\s*([^{}]*?)\s*\}\}/g) : []) if (ref !== 'input' && !has(steps, ref)) bad(at, `{{${ref!.slice(0, 40)}}} is neither input nor a step`);
		}
		if (typeof s['run'] === 'string' && s['run'].includes('{{')) bad(`${at}.run`, 'a script takes no {{…}}: what a model wrote must not become a command');
		const next = s['next'];
		if (parts.has(name) && next !== undefined) bad(`${at}.next`, 'a step of an `all` has no next; the `all` has');
		const target = (where: string, to: unknown): void => {
			if (!(ENDS as readonly unknown[]).includes(to) && !has(steps, to)) bad(where, `there is no step ${JSON.stringify(to)?.slice(0, 40)}`);
		};
		if (typeof next === 'string') target(`${at}.next`, next);
		else if (Array.isArray(next)) {
			next.forEach((r: unknown, i) => {
				const where = `${at}.next.${i}`;
				if (!isRec(r)) return bad(where, 'must be an object');
				known(where, r, KEYS.rule);
				if (!OUTCOMES.includes(r['when'] as string)) bad(`${where}.when`, `must be one of ${OUTCOMES.join(', ')}`);
				text(`${where}.has`, r['has'], false);
				target(`${where}.to`, r['to']);
			});
		} else if (next !== undefined) bad(`${at}.next`, 'must be the name of a step or a list of rules');
	}
	if ((steps.length > 0 || v['start'] !== undefined) && !has(steps, v['start'])) bad('start', 'must be the name of a step');
	const limits = v['limits'];
	if (limits !== undefined) out.push(...limitProblems('limits', limits));
	for (const name of unreachable(v)) bad(`steps.${name}`, 'no step leads here');
	return out;

	function number(at: string, x: unknown, [min, max]: readonly [number, number]): void {
		if (!Number.isInteger(x) || (x as number) < min || (x as number) > max) bad(at, `must be a whole number from ${min} to ${max}`);
	}
}

export function limitProblems(at: string, v: unknown): string[] {
	if (!isRec(v)) return [`${at}: must be an object`];
	return Object.entries(v).flatMap(([k, x]) => {
		const range = own(LIMIT_RANGE, k);
		if (!range) return [`${at}: unknown property "${k.slice(0, 40)}"; it has ${Object.keys(LIMIT_RANGE).join(', ')}`];
		return Number.isInteger(x) && (x as number) >= range[0] && (x as number) <= range[1] ? [] : [`${at}.${k}: must be a whole number from ${range[0]} to ${range[1]}`];
	});
}

function unreachable(v: Rec): string[] {
	const steps = isRec(v['steps']) ? v['steps'] : {};
	const seen = new Set<string>();
	const visit = (name: unknown): void => {
		if (typeof name !== 'string' || seen.has(name)) return;
		const s = own(steps, name);
		if (!isRec(s)) return;
		seen.add(name);
		if (Array.isArray(s['all'])) s['all'].forEach(visit);
		if (Array.isArray(s['next'])) s['next'].forEach(r => visit(isRec(r) ? r['to'] : undefined));
		else visit(s['next']);
	};
	visit(v['start']);
	return seen.size === 0 ? [] : Object.keys(steps).filter(n => !seen.has(n));
}

/** Where a run goes after a step. A failure or an open question that no rule names does not go on as if all were well. */
export function nextOf(step: Step, outcome: Outcome, text: string): string {
	const {next} = step;
	if (Array.isArray(next)) {
		const rule = next.find(r => (r.when === 'any' || r.when === outcome) && (r.has === undefined || text.toLowerCase().includes(r.has.toLowerCase())));
		if (rule) return rule.to;
		return outcome === 'done' ? 'end' : 'fail';
	}
	return outcome === 'done' ? (next ?? 'end') : 'fail';
}

/** A question goes to the user unless a rule of the step takes it. */
export const takesNeeds = (step: Step): boolean => Array.isArray(step.next) && step.next.some(r => r.when === 'needs' || r.when === 'any');

export const fill = (text: string, values: (name: string) => string | undefined): string => text.replace(/\{\{\s*([^{}]*?)\s*\}\}/g, (_all, name: string) => values(name) ?? `(${name} has no result)`);

/** Changes one place of a workflow, named with dots: `roles.coder.tools`. `value` undefined takes it away. */
export function change(draft: unknown, at: string, value: unknown): Rec {
	const path = at.split('.');
	if (path.length > 6 || !path.every(p => isName(p) || /^\d{1,2}$/.test(p))) throw new Error(`"${at.slice(0, 80)}" is no place in a workflow; it looks like roles.coder.tools`);
	const root = structuredClone(isRec(draft) ? draft : {});
	let node: Rec | unknown[] = root;
	path.slice(0, -1).forEach((key, i) => {
		const now: unknown = Array.isArray(node) ? node[Number(key)] : own(node, key);
		if (isRec(now) || Array.isArray(now)) return void (node = now);
		if (now !== undefined || Array.isArray(node)) throw new Error(`${path.slice(0, i + 1).join('.')} has nothing inside`);
		if (value === undefined) throw new Error(`There is no ${at}`);
		const made: Rec = {};
		node[key] = made;
		node = made;
	});
	const last = path.at(-1)!;
	if (Array.isArray(node)) {
		const i = Number(last);
		if (!Number.isInteger(i) || i > node.length) throw new Error(`${path.slice(0, -1).join('.')} is a list; its places are 0 to ${node.length}`);
		if (value === undefined) node.splice(i, 1);
		else node[i] = value;
	} else if (value === undefined) {
		if (!Object.hasOwn(node, last)) throw new Error(`There is no ${at}`);
		delete node[last];
	} else node[last] = value;
	return root;
}

export function at(v: unknown, where: string): unknown {
	let node: unknown = v;
	for (const key of where.split('.')) node = Array.isArray(node) ? node[Number(key)] : isRec(node) ? own(node, key) : undefined;
	return node;
}
