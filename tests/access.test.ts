import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {cleanNames, setsOf, type Given} from '../src/access.js';
import {workflowProblems, type Workflow} from '../src/workflow.js';
import {setup, simple, until, type Chat} from './helpers.js';

const org: Workflow = {
	about: 'an advisor with managers',
	gives: ['manager', 'coder'],
	roles: {
		manager: {about: 'leads', tools: ['read', 'write', 'bash'], gives: ['coder']},
		coder: {about: 'codes', tools: ['read', 'write', 'bash']},
	},
};

async function led() {
	const t = setup();
	await t.store.save('org', org);
	await t.run(['lead', 'org', '--project', 'app']);
	const give = async (from: Chat | undefined, role: string, title: string, ...more: string[]): Promise<Chat> => {
		await t.run(['give', role, title, `do ${title}`, ...more], from?.place);
		return t.chats.at(-1)!;
	};
	return {...t, give};
}
const idIn = (text: string): string => /^(a[0-9a-f]{6}) /m.exec(text)![1]!;

test('work is told to see only what was opened to it, and more is opened when it asks', async () => {
	const t = await led();
	try {
		const closed = await t.run(['give', 'coder', 'keys', 'do it']);
		assert.match(closed, /It sees its project; the rest is closed \(team access/);
		assert.deepEqual([t.chats[0]!.req.read, t.chats[0]!.req.know], [[], []]);
		const said = await t.run(['give', 'coder', 'tree', 'do it', '--read', 'shop/docs/, shop/docs', '--know', 'projects/app']);
		assert.match(said, /It sees its project, shop\/docs, projects\/app; the rest is closed/);
		const chat = t.chats[1]!;
		assert.deepEqual([chat.req.read, chat.req.know], [['shop/docs'], ['projects/app']]);
		chat.says('I need the guides\nStatus: needs');
		assert.match(await t.run(['open', 's2', '--know', 'guides']), /Open to s2: guides\. Now tell it: team answer s2/);
		assert.deepEqual(chat.granted, [{read: [], know: ['guides']}]);
		assert.match(await t.run(['journal']), /opened more to/);
		await assert.rejects(t.run(['open', 's2']), /Usage: team open/);
		await assert.rejects(t.run(['open', 's9', '--know', 'guides']), /no work s9/);
	} finally {
		await t.done();
	}
});

test('a set that work was accepted with is listed with how it went, and can be given again', async () => {
	const t = await led();
	try {
		assert.match(await t.run(['access']), /Projects \(--read, or a folder in one\): app, shop\nKnowledge \(--know\): guides, projects, projects\/app\nNo set/);
		const a = await t.give(undefined, 'coder', 'tree', '--tools', 'read,write', '--know', 'guides');
		a.says('Did it');
		await t.run(['answer', 's1', 'a test is missing']);
		a.says('Added');
		await t.run(['accept', 's1']);
		const b = await t.give(undefined, 'coder', 'keys', '--tools', 'write,read', '--know', 'guides');
		b.says('Did it');
		await t.run(['accept', 's2']);
		const c = await t.give(undefined, 'coder', 'bad', '--read', 'shop');
		c.says('Could not\nStatus: failed');
		await t.run(['accept', 's3']);
		const list = await t.run(['access', 'coder']);
		assert.match(list, /a[0-9a-f]{6} coder --tools \S+ --know guides\n {2}accepted 2, 1 of them at once; in app; for "keys", "tree"/);
		assert.equal(list.match(/^a[0-9a-f]{6} /gm)!.length, 1, 'the order of the tools makes no other set, and one that only failed is none');
		assert.match(await t.run(['access', '--find', 'nothing-like-it']), /No set/);
		assert.match(await t.run(['access', '--find', 'KEYS']), /for "keys"/);

		const id = idIn(list);
		const again = await t.give(undefined, 'coder', 'mouse', '--like', id, '--read', 'shop');
		assert.deepEqual([[...again.req.tools!].sort(), again.req.read, again.req.know], [['read', 'write'], ['shop'], ['guides']]);
		await assert.rejects(t.run(['give', 'manager', 'x', 'y', '--like', id]), /a set of coder, not of manager/);
		await assert.rejects(t.run(['give', 'coder', 'x', 'y', '--like', 'a000000']), /no set a000000/);
	} finally {
		await t.done();
	}
});

test('one who leads sees what they can open and the sets of their own project', async () => {
	const t = await led();
	try {
		const a = await t.give(undefined, 'coder', 'tree', '--know', 'guides');
		a.says('Did it');
		await t.run(['accept', 's1']);
		const other = await t.give(undefined, 'coder', 'secret plan', '--project', 'shop', '--know', 'projects');
		other.says('Did it');
		await t.run(['accept', 's2']);
		const lead = await t.give(undefined, 'manager', 'all', '--know', 'guides');
		const list = await t.run(['access'], lead.place);
		assert.match(list, /only|You can open what you see yourself/);
		assert.match(list, /Knowledge: guides\n/);
		assert.match(list, /for "tree"/);
		assert.doesNotMatch(list, /secret plan|shop/);
	} finally {
		await t.done();
	}
});

test('a workflow opens folders to a step and to a whole run; a check sees what the work saw', async () => {
	const t = setup();
	try {
		const flow = simple({steps: {work: {role: 'doer', task: 'x', read: ['shop'], know: ['guides'], checks: ['look']}}, checks: {look: {role: 'judge', ask: 'Good?'}}} as Partial<Workflow>);
		assert.deepEqual(workflowProblems(flow), []);
		await t.store.save('flow', flow);
		assert.match(await t.run(['try', 'flow']), /sees shop, guides/);
		await t.run(['run', 'flow', 'x', '--know', 'projects/app']);
		assert.match(t.asked.at(-1)!, /projects\/app/, 'the user is told');
		await until(() => t.chats.length === 1);
		t.chats[0]!.says('v1');
		await until(() => t.chats.length === 2);
		for (const c of t.chats) assert.deepEqual([c.req.read, c.req.know], [['shop'], ['guides', 'projects/app']]);
	} finally {
		await t.done();
	}
});

test('a workflow with folders that are none is refused', () => {
	const bad = (step: object): string => workflowProblems(simple({steps: {work: {role: 'doer', task: 'x', ...step}}} as Partial<Workflow>)).join('\n');
	assert.match(bad({read: 'shop'}), /steps\.work\.read: must be a list of folders/);
	assert.match(bad({know: ['']}), /steps\.work\.know: must be a list of folders/);
	assert.match(bad({role: undefined, task: undefined, run: 'ls', know: ['a']}), /only a step with a role has it/);
});

test('names have one spelling, and a damaged file is only an empty list', async () => {
	assert.deepEqual(cleanNames([' b/ ', './a', 'b', 'c//d', '/']), ['/', 'a', 'b', 'c/d']);
	assert.throws(() => cleanNames(Array.from({length: 51}, (_, i) => `f${i}`)), /At most 50/);
	const g: Given = {key: '1', at: 1, role: 'coder', title: 'T', tools: ['read'], read: [], know: [], outcome: 'accepted', back: 0};
	assert.deepEqual(setsOf([g, {...g, key: '2', outcome: 'failed'}]).map(s => [s.accepted, s.atOnce, s.failed]), [[1, 1, 1]]);
	const t = await led();
	try {
		mkdirSync(path.join(t.dir, 'runs'), {recursive: true});
		writeFileSync(path.join(t.dir, 'runs', 'access.json'), '{broken');
		assert.match(await t.run(['access']), /No set/);
	} finally {
		await t.done();
	}
});
