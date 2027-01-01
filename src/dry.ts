import {fit, fitLines, type Known} from './fit.js';
import {limitsFor, type Limits} from './limits.js';
import {LEADS} from './runs.js';
import {own, type Step, type Workflow} from './workflow.js';

const ways = (s: Step): string => (Array.isArray(s.next) ? s.next.map(r => `${r.when}${r.has === undefined ? '' : ` with "${r.has}"`}: ${r.to}`).join(', ') : `done: ${s.next ?? 'end'}, else: fail`);

/** What would happen, told without a single model: who does each step, with what, and where it goes from there. */
export function dryRun(workflow: Workflow, user: Limits, known: readonly Known[], near?: string): {lines: string[]; problems: string[]} {
	const limits = limitsFor(user, workflow);
	const lines: string[] = [];
	const problems: string[] = [];
	const who = (role: string, asked?: string[]): string[] => {
		const r = fit({workflow, role, limits, known, leads: LEADS, ...(near !== undefined && {near}), ...(asked && {asked})});
		if (r.fits.length === 0) problems.push(`No model can do the work of ${role}`);
		else if (r.fits[0]!.missing.length > 0) problems.push(`${role} would work without ${r.fits[0]!.missing.map(m => m.tool).join(', ')}`);
		return fitLines(role, r).map(l => `    ${l}`);
	};
	const byChat = workflow.gives ?? [];
	if (byChat.length > 0) lines.push(`Your chat may give work to ${byChat.join(', ')} (team lead)`);
	const told = new Set<string>();
	const roleTree = (role: string): void => {
		if (told.has(role)) return;
		told.add(role);
		lines.push(...who(role));
		for (const g of own(workflow.roles, role)?.gives ?? []) {
			lines.push(`    ${role} may give work to ${g}`);
			roleTree(g);
		}
	};
	byChat.forEach(roleTree);
	const seen = new Set<string>();
	const visit = (name: string, deep: string): void => {
		const step = own(workflow.steps, name);
		if (!step || seen.has(name)) return;
		seen.add(name);
		const kind = step.role !== undefined ? `${step.role} works${step.project ? ' in the project' : ''}` : step.run !== undefined ? `script: ${step.run}` : step.ask !== undefined ? `asks you: ${step.ask}` : `at once: ${step.all!.join(', ')}`;
		lines.push(`${deep}${name}: ${kind}`);
		if (step.role !== undefined) {
			lines.push(...who(step.role, step.tools));
			const sees = [...(step.read ?? []), ...(step.know ?? [])];
			if (sees.length > 0) lines.push(`    sees ${sees.join(', ')}`);
			for (const g of own(workflow.roles, step.role)?.gives ?? []) lines.push(`    may give work to ${g}`);
		}
		for (const c of step.checks ?? []) {
			const check = own(workflow.checks, c)!;
			lines.push(`    checked by ${check.run !== undefined ? `script: ${check.run}` : check.role !== undefined ? `${check.role}: ${check.ask}` : `you: ${check.ask}`}; sent back at most ${limits.retries} times`);
			if (check.role !== undefined) lines.push(...who(check.role));
		}
		for (const part of step.all ?? []) visit(part, `${deep}  `);
		if (deep === '') lines.push(`    then ${ways(step)}`);
		if (Array.isArray(step.next)) step.next.forEach(r => visit(r.to, deep));
		else if (step.next !== undefined) visit(step.next, deep);
	};
	if (workflow.start !== undefined) visit(workflow.start, '');
	const {depth, live, minutes, steps, tokens} = limits;
	const set = [[depth, 'levels'], [live, 'chats at once'], [minutes, 'minutes'], [tokens, 'tokens'], ...(workflow.start === undefined ? [] : [[steps, 'steps']])].flatMap(([n, what]) => (n === undefined ? [] : [`${n} ${what}`]));
	lines.push(`Limits: ${set.join(', ') || 'none'}`);
	return {lines, problems: [...new Set(problems)]};
}
