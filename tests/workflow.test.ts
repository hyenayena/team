import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {changes} from '../src/changes.js';
import {fit, fitLines} from '../src/fit.js';
import {DEFAULTS, limitsFor, limitsProblems} from '../src/limits.js';
import {readResult} from '../src/report.js';
import {at, change, nextOf, workflowProblems, type Workflow} from '../src/workflow.js';
import {known, simple} from './helpers.js';

const LEADS = 'yena:team';

test('every example can run and names no provider', () => {
	const dir = path.join(import.meta.dirname, '..', 'examples');
	for (const f of readdirSync(dir)) {
		const w = JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Workflow;
		assert.deepEqual(workflowProblems(w), [], f);
		assert.equal(w.models, undefined, f);
	}
});

test('a problem names its place', () => {
	const bad = (over: object): string => workflowProblems({...simple(), ...over}).join('\n');
	assert.match(bad({start: 'nope'}), /^start: /m);
	assert.match(bad({steps: {work: {role: 'ghost', task: 'x'}}}), /steps\.work\.role: there is no role "ghost"/);
	assert.match(bad({steps: {work: {role: 'doer', task: '{{gone}}'}}}), /\{\{gone\}\} is neither input nor a step/);
	assert.match(bad({steps: {work: {run: 'echo {{input}}'}}}), /a script takes no/);
	assert.match(bad({steps: {work: {run: 'true', ask: 'x'}}}), /exactly one of/);
	assert.match(bad({roles: {doer: {about: 'x', tools: ['root']}}}), /roles\.doer\.tools: unknown tool "root"/);
	assert.match(bad({steps: {work: {role: 'doer', task: 'x'}, lost: {ask: 'x'}}}), /steps\.lost: no step leads here/);
	assert.match(bad({limits: {depth: 99}}), /limits\.depth/);
	assert.match(bad({extra: 1}), /unknown property "extra"/);
	assert.match(workflowProblems(JSON.parse('{"about":"x","start":"a","steps":{"__proto__":{"ask":"x"},"a":{"ask":"x"}}}')).join('\n'), /a name is small letters/);
	for (const v of [null, 1, [], 'x', {}]) assert.ok(workflowProblems(v).length > 0);
});

test('rules: the first that fits; what no rule names does not go on as if all were well', () => {
	const step = {next: [{when: 'done' as const, has: 'GO', to: 'code'}, {when: 'failed' as const, to: 'plan'}]};
	assert.equal(nextOf(step, 'done', 'ok, go'), 'code');
	assert.equal(nextOf(step, 'failed', ''), 'plan');
	assert.equal(nextOf(step, 'needs', ''), 'fail');
	assert.equal(nextOf({next: 'b'}, 'failed', ''), 'fail');
	assert.equal(nextOf({}, 'done', ''), 'end');
});

test('one place is changed and the rest stays', () => {
	const before = simple();
	const next = change(before, 'roles.judge.tools.1', 'bash');
	assert.deepEqual(at(next, 'roles.judge.tools'), ['read', 'bash']);
	assert.deepEqual(before.roles['judge']!.tools, ['read']);
	assert.deepEqual(changes(before, next), ['~ roles.judge.tools: ["read"] is now ["read","bash"]']);
	assert.equal(at(change(next, 'roles.judge', undefined), 'roles.judge'), undefined);
	assert.throws(() => change(before, 'roles.__proto__.x', 1), /no place/);
	assert.throws(() => change(before, 'about.x', 1), /nothing inside/);
});

test('the status is the last status line; without one a good end is done', () => {
	assert.deepEqual(readResult('done', 'All good.\n**Status: done**'), {outcome: 'done', text: 'All good.'});
	assert.deepEqual(readResult('done', 'Status: done\nBut which colour?\nStatus: needs'), {outcome: 'needs', text: 'Status: done\nBut which colour?'});
	assert.equal(readResult('done', 'words').outcome, 'done');
	assert.equal(readResult('failed', 'Status: done').outcome, 'failed');
});

test('a workflow asks for less than the user allows, never for more', () => {
	const l = limitsFor({...DEFAULTS, depth: 2, tokens: 5000}, simple({limits: {depth: 5, retries: 0, tokens: 9000}}));
	assert.deepEqual([l.depth, l.retries, l.tokens], [2, 0, 5000]);
	assert.ok(limitsProblems({tools: ['all']}).length > 0);
	assert.ok(limitsProblems({providers: {one: 'read'}}).length > 0);
	assert.deepEqual(limitsProblems({providers: {one: ['read']}, helper: {provider: 'two'}}), []);
});

const need = {workflow: simple(), role: 'doer', limits: DEFAULTS, known, leads: LEADS};

test('without named models any that has the tools does it, the one of the chat first', () => {
	assert.equal(fit({...need, near: 'two'}).fits[0]!.model.provider, 'two');
	const r = fit({...need, near: 'words'});
	assert.equal(r.fits[0]!.model.provider, 'one');
	assert.equal(r.fits.at(-1)!.model.provider, 'words');
	assert.match(fitLines('doer', r).join('\n'), /without write: words only writes text/);
	const text = fit({...need, workflow: simple({roles: {doer: {about: 'x', tools: []}}}), near: 'words'});
	assert.deepEqual([text.fits[0]!.model.provider, text.fits[0]!.missing], ['words', []]);
});

test('named models are tried in the order given; what cannot be used says why', () => {
	const workflow = simple({
		models: {a: {provider: 'gone'}, b: {provider: 'one', model: 'small'}, c: {provider: 'two', model: 'x'}},
		roles: {doer: {about: 'x', use: ['a', 'b', 'c'], tools: ['read']}},
	});
	const r = fit({...need, workflow});
	assert.deepEqual(r.fits.map(f => f.model), [{provider: 'two', model: 'x'}]);
	assert.match(r.out.map(o => o.why).join('\n'), /gone is not installed.*\n.*no model "small"/);
});

test('tools: the least of role, leader, wish and limits, each with its reason', () => {
	const limits = {...DEFAULTS, tools: ['read', 'write', 'web'], providers: {one: ['read']}};
	const workflow = simple({roles: {doer: {about: 'x', tools: ['read', 'write', 'bash']}, other: {about: 'y', tools: ['web']}}});
	const r = fit({...need, workflow, limits, giver: ['read'], asked: ['read', 'write', 'bash', 'web']});
	const two = r.fits.find(f => f.model.provider === 'two')!;
	assert.deepEqual(two.tools, ['read']);
	const why = Object.fromEntries(two.missing.map(m => [m.tool, m.why]));
	assert.match(why['write']!, /who gives the work/);
	assert.match(why['bash']!, /your limits close it/);
	assert.match(why['web']!, /the role does not have it/);
	const one = r.fits.find(f => f.model.provider === 'one')!;
	assert.match(one.missing.find(m => m.tool === 'write')!.why, /for one/);
	const sub = fit({...need, workflow: simple({roles: {doer: {about: 'x', tools: ['yena']}}}), limits: {...DEFAULTS, tools: ['yena:web']}});
	assert.deepEqual(sub.fits[0]!.tools, ['yena:web']);
});
