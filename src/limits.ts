import {isToolName, meetScopes, type ToolScope} from './deps/chat.js';
import {isName, isRec, LIMIT_RANGE, limitProblems, own, type Model, type RunLimits, type Workflow} from './workflow.js';

/** What the user lets a team do, whatever a workflow or a model asks for. */
export type Limits = RunLimits & {
	/** These two only end a loop that would never end by itself. */
	retries: number;
	steps: number;
	/** The most any chat of a team gets. */
	tools: string[];
	/** Less than that for the models of one provider. */
	providers: Record<string, string[]>;
	/** The model that writes workflows (`team edit`); none: the one of the chat. */
	helper?: Model;
};

export const DEFAULTS: Limits = {retries: 2, steps: 50, tools: ['read', 'write', 'bash', 'web', 'yena'], providers: {}};

export function limitsProblems(v: unknown): string[] {
	if (!isRec(v)) return ['limits: must be an object'];
	const {tools, providers, helper, ...numbers} = v;
	const list = (at: string, x: unknown): string[] => (Array.isArray(x) && x.every(isToolName) ? [] : [`${at}: must be a list of tools (read, write, bash, web, yena, yena:<command>)`]);
	return [
		...limitProblems('limits', numbers),
		...(tools === undefined ? [] : list('tools', tools)),
		...(providers === undefined ? [] : !isRec(providers) ? ['providers: must be an object'] : Object.entries(providers).flatMap(([id, x]) => [...(isName(id) ? [] : [`providers: "${id.slice(0, 40)}" is no provider`]), ...list(`providers.${id.slice(0, 40)}`, x)])),
		...(helper === undefined || (isRec(helper) && isName(helper['provider']) && (helper['model'] === undefined || typeof helper['model'] === 'string')) ? [] : ['helper: must be {"provider": "<id>", "model": "<name>"}']),
	];
}

export const withDefaults = (v: Partial<Limits>): Limits => ({...DEFAULTS, ...v});

/** A workflow may ask for less than the user allows, never for more. */
export function limitsFor(user: Limits, workflow: Workflow): Limits {
	const out = {...user};
	for (const key of Object.keys(LIMIT_RANGE) as (keyof RunLimits)[]) {
		const asked = workflow.limits?.[key];
		if (asked !== undefined) out[key] = Math.min(asked, user[key] ?? asked);
	}
	return out;
}

/** The tools a model of this provider may have at the most. */
export const ceiling = (limits: Limits, provider: string): ToolScope => meetScopes(limits.tools, own(limits.providers, provider)) ?? [];
