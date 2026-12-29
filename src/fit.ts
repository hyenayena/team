import {meetScopes, MODEL_TOOLS, scopeCovers, type ToolScope} from './deps/chat.js';
import {ceiling, type Limits} from './limits.js';
import {own, type Model, type Role, type Workflow} from './workflow.js';

/** A provider that is installed, as far as fitting needs it. */
export type Known = {id: string; tools: boolean; workspaces: boolean; valid(model: string): boolean};

/** One model for the work: what it gets of what was asked, and why not the rest. */
export type Fit = {model: Model; tools: ToolScope; missing: {tool: string; why: string}[]};

export type FitResult = {
	/** The models that may do the work, the best first; the ones with everything asked for come first, in the user's order. */
	fits: Fit[];
	/** Models of the role that cannot be used at all. */
	out: {model: Model; why: string}[];
	/** Other roles that have what the best one lacks. */
	others: {role: string; has: string[]}[];
};

export const modelName = (m: Model): string => (m.model === undefined ? m.provider : `${m.provider}:${m.model}`);

export type Need = {
	workflow: Workflow;
	role: string;
	limits: Limits;
	known: readonly Known[];
	/** The provider to try first where the role names no model: the one of the chat that asks. */
	near?: string;
	/** What the work asks for; none: what the role has. */
	asked?: ToolScope;
	/** The tools of the one who gives the work: nobody gives more than they have. */
	giver?: ToolScope;
	/** The command that lets a role give work. */
	leads: string;
};

const roleTools = (role: Role, leads: string): ToolScope => [...(role.tools ?? []), ...(role.gives?.length ? [leads] : [])];

function fitOne(n: Need, role: Role, model: Model, tools: boolean): Fit {
	const mine = roleTools(role, n.leads);
	const wanted = n.asked ? [...n.asked, ...(role.gives?.length ? [n.leads] : [])] : mine;
	const top = ceiling(n.limits, model.provider);
	const why = (tool: string): string | undefined => {
		if (!tools) return `${model.provider} only writes text`;
		if (!scopeCovers(top, tool)) return scopeCovers(n.limits.tools, tool) ? `your limits close it for ${model.provider} (team limits)` : 'your limits close it (team limits)';
		if (!scopeCovers(mine, tool)) return 'the role does not have it';
		if (!scopeCovers(n.giver, tool) && tool !== n.leads) return 'who gives the work does not have it';
		return undefined;
	};
	const missing: Fit['missing'] = [];
	const got: string[] = [];
	for (const tool of [...new Set(wanted)]) {
		const reason = why(tool);
		if (reason === undefined) got.push(tool);
		else {
			// The whole console against a few commands of it still leaves those.
			const part = tools && tool === 'yena' ? (meetScopes(meetScopes(['yena'], top), meetScopes(mine, n.giver)) ?? []) : [];
			got.push(...part);
			missing.push({tool: part.length > 0 ? `${tool} (it gets ${part.join(', ')})` : tool, why: reason});
		}
	}
	return {model, tools: [...new Set(got)], missing};
}

/** Which model of a role can do the work with which tools: decided here, without asking a model. */
export function fit(n: Need): FitResult {
	const role = own(n.workflow.roles, n.role);
	if (!role) throw new Error(`There is no role "${n.role}"`);
	const near = [...n.known].sort((a, b) => Number(b.id === n.near) - Number(a.id === n.near));
	const models: Model[] = role.use?.length ? role.use.flatMap(name => own(n.workflow.models, name) ?? []) : near.map(k => ({provider: k.id}));
	const fits: Fit[] = [];
	const out: FitResult['out'] = [];
	for (const model of models) {
		const known = n.known.find(k => k.id === model.provider);
		if (!known) out.push({model, why: `${model.provider} is not installed (mod install ${model.provider})`});
		else if (!known.workspaces) out.push({model, why: `${model.provider} cannot keep to the folder it is given; update its module`});
		else if (model.model !== undefined && !known.valid(model.model)) out.push({model, why: `${model.provider} has no model "${model.model}"`});
		else fits.push(fitOne(n, role, model, known.tools));
	}
	fits.sort((a, b) => a.missing.length - b.missing.length);
	const lacks = fits[0]?.missing.map(m => m.tool.split(' ')[0]!) ?? [];
	const others = lacks.length === 0 ? [] : Object.entries(n.workflow.roles).flatMap(([name, r]) => {
		const has = lacks.filter(t => scopeCovers(roleTools(r, n.leads), t) && scopeCovers(n.limits.tools, t) && scopeCovers(n.giver, t));
		return name === n.role || has.length === 0 ? [] : [{role: name, has}];
	});
	return {fits, out, others};
}

const listed = (tools: ToolScope): string => tools.join(', ') || 'none';

export function fitLines(role: string, r: FitResult): string[] {
	const lines = r.fits.flatMap((f, i) => [
		`${i === 0 ? role : 'or'}: ${modelName(f.model)}, tools: ${listed(f.tools)}`,
		...f.missing.map(m => `  without ${m.tool}: ${m.why}`),
	]);
	if (r.fits.length === 0) lines.push(`No model can do the work of ${role}.`);
	return [...lines, ...r.out.map(o => `not ${modelName(o.model)}: ${o.why}`), ...r.others.map(o => `The role ${o.role} has ${listed(o.has)}`)];
}

export const missesModelTools = (f: Fit): boolean => f.missing.some(m => (MODEL_TOOLS as readonly string[]).includes(m.tool));
