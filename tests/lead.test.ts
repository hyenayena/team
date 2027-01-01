import assert from 'node:assert/strict';
import {readFileSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {workflowProblems, type Workflow} from '../src/workflow.js';
import {setup, simple, until, type Chat} from './helpers.js';

const org: Workflow = {
	about: 'an advisor with managers',
	gives: ['manager', 'coder'],
	roles: {
		manager: {about: 'leads', tools: ['read', 'write', 'bash'], gives: ['coder']},
		coder: {about: 'codes', tools: ['read', 'write', 'bash'], agents: ['Explore']},
	},
};

async function led() {
	const t = setup();
	await t.store.save('org', org);
	const said = await t.run(['lead', 'org', '--project', 'app']);
	const give = async (from: Chat | undefined, role: string, title: string): Promise<Chat> => {
		await t.run(['give', role, title, `do ${title}`], from?.place);
		return t.chats.at(-1)!;
	};
	return {...t, said, give};
}

test('the user\'s chat leads after one yes: it gives work itself, without limits, and gets the reports', async () => {
	const t = await led();
	try {
		assert.equal(t.asked.length, 1);
		assert.match(t.asked[0]!, /Let this chat give work by the workflow org in app\?[^]*manager may give work to coder[^]*Limits: none/);
		assert.match(t.said, /# The advisor[^]*this chat leads now[^]*team give <role>[^]*manager \(leads\); coder \(codes\)/);
		t.state.asked = false;
		for (let i = 1; i <= 9; i++) await t.give(undefined, 'coder', `part ${i}`);
		assert.equal(t.asked.length, 1, 'giving asks nobody');
		const {req} = t.chats[0]!;
		assert.deepEqual([req.project, req.context, req.agents, req.asksUp, req.nested], ['app', 'do part 1', ['Explore'], true, undefined]);
		assert.match(req.task, /^# One who does the work/);
		await assert.rejects(t.run(['give', 'reviewer', 'x', 'y']), /This chat gives work to manager, coder/);
		t.chats[0]!.says('Did it\nStatus: done');
		assert.match(t.reports[0]!.text, /^Did it[^]*branch b1[^]*team accept s1/);
		await assert.rejects(t.run(['lead', 'org'], t.chats[1]!.place), /You do work of r1/);
		assert.match(await t.run(['runs']), /led by its chat/);
	} finally {
		await t.done();
	}
});

test('a question goes up one level at a time, also while the leader\'s other people work; each answer is in the journal', async () => {
	const t = await led();
	try {
		const lead = await t.give(undefined, 'manager', 'widget');
		assert.deepEqual([lead.req.nested, lead.req.open, lead.req.agents], [true, true, []]);
		const a = await t.give(lead, 'coder', 'tree');
		assert.equal((a.req as {from?: string}).from, 'b1', 'it starts from what its leader has');
		const b = await t.give(lead, 'coder', 'keys');
		a.says('Tabs or spaces?\nStatus: needs');
		assert.match(lead.got[0]!, /Tabs or spaces\?/);
		assert.equal(t.reports.length, 0, 'the user\'s chat does not see it');
		await t.run(['answer', 's1.1', 'tabs', '--by', 'the style of the project'], lead.place);
		b.says('Remove the old widget?\nStatus: needs');
		// The first coder works still, and the question goes up all the same.
		lead.says('Remove the old widget? I would.\nStatus: needs', 'done', true);
		assert.match(t.reports[0]!.text, /I would\.[^]*team answer s1 "<text>" --by/);
		assert.deepEqual([b.marks.at(-1), lead.marks.at(-1)], ['asks', 'asks']);
		lead.says('Waiting for the tree', 'done', true);
		assert.equal(t.reports.length, 1);
		t.state.asked = false;
		await assert.rejects(t.run(['answer', 's1', 'yes']), /Say what settles it/);
		await t.run(['answer', 's1', 'yes', '--by', 'the user said so at the start']);
		assert.match(lead.got.at(-1)!, /yes/);
		const journal = await t.run(['journal']);
		assert.match(journal, /s1 manager answered s1\.1 coder\n {2}asked: Tabs or spaces\?\n {2}said: tabs\n {2}ground: the style of the project/);
		assert.match(journal, /advisor answered s1 manager[^]*ground: the user said so/);
	} finally {
		await t.done();
	}
});

test('a leader is not done while its people wait for an answer', async () => {
	const t = await led();
	try {
		const lead = await t.give(undefined, 'manager', 'widget');
		const a = await t.give(lead, 'coder', 'tree');
		a.says('Which?\nStatus: needs');
		lead.says('All done');
		assert.match(lead.got.at(-1)!, /Not done yet: s1\.1 waits for your answer/);
		assert.equal(t.reports.length, 0);
		await assert.rejects(t.run(['accept', 's1']), /s1 still works/);
		lead.says('It does not matter\nStatus: done');
		assert.equal(t.reports.length, 1, 'told once');
	} finally {
		await t.done();
	}
});

test('chats close only when the work is accepted at the top; a remark from anyone above opens the same chat again', async () => {
	const t = await led();
	try {
		const lead = await t.give(undefined, 'manager', 'widget');
		const a = await t.give(lead, 'coder', 'tree');
		a.says('Drawn');
		assert.match(await t.run(['accept', 's1.1'], lead.place), /stays for remarks/);
		assert.equal(a.accepted, 0);
		await assert.rejects(t.run(['accept', 's1.1']), /a part of s1/);
		lead.says('Merged');
		// The advisor asks the coder itself; the reply is the advisor's.
		await t.run(['answer', 's1.1', 'why so wide?']);
		assert.match(a.got.at(-1)!, /From the chat of the user:\nwhy so wide\?/);
		await assert.rejects(t.run(['accept', 's1']), /s1\.1 still works/);
		const before = lead.got.length;
		a.says('For long names');
		assert.equal(lead.got.length, before);
		assert.match(t.reports.at(-1)!.text, /For long names/);
		assert.match(await t.run(['accept', 's1']), /closed[^]*branch b1: it stays[^]*branch b2/);
		assert.equal(lead.accepted, 1);
		assert.ok(t.chats.every(c => !c.stopped));
		await t.run(['answer', 's1', 'one more thing']);
		lead.says('Mended');
		assert.match(t.reports.at(-1)!.text, /Mended/);
		assert.match(await t.run(['journal']), /advisor accepted s1 manager[^]*advisor sent a remark to s1 manager/);
	} finally {
		await t.done();
	}
});

test('work of a run that ended takes remarks; what the workflow asks the user is answered by nobody else, on any output', async () => {
	const t = setup();
	try {
		await t.runs.start(t.place, {name: 'w', input: 'x', workflow: simple({steps: {work: {role: 'doer', task: 'x', next: 'ok'}, ok: {ask: 'Ship it?'}}})});
		await until(() => t.chats.length === 1);
		t.chats[0]!.says('v1');
		await until(() => t.reports.length === 1);
		await assert.rejects(t.run(['answer', 'r1.1', 'yes', '--by', 'I think so']), /The question is the user's/);
		const [only] = t.runs.waiting();
		assert.equal(only!.text, 'Ship it?');
		assert.equal(only!.answer('yes'), true);
		assert.equal(only!.answer('yes'), false);
		await until(() => t.reports.length === 2);
		assert.equal(t.chats[0]!.accepted, 1);
		await t.run(['answer', 's1', 'a typo in line 2']);
		t.chats[0]!.says('v2');
		assert.match(t.reports[2]!.text, /v2/);
	} finally {
		await t.done();
	}
});

test('guides are files of the user: renewed while untouched, never written over once changed', async () => {
	const t = setup();
	try {
		const file = path.join(t.dir, 'guides', 'worker.md');
		assert.match(await t.run(['guides']), /worker {2}.*worker\.md {2}as the module recommends/);
		// An older version the user never touched.
		const {createHash} = await import('node:crypto');
		const shippedAt = path.join(t.dir, 'guides', '.shipped.json');
		const older = (text: string): void => writeFileSync(shippedAt, JSON.stringify({...JSON.parse(readFileSync(shippedAt, 'utf8')), worker: createHash('sha256').update(text).digest('hex')}));
		writeFileSync(file, 'old');
		older('old');
		assert.match(await t.guides.read('worker'), /# One who does the work/);
		writeFileSync(file, 'My way');
		assert.equal(await t.guides.read('worker'), 'My way');
		assert.match(await t.run(['guides']), /worker .*changed by you$/m);
		older('old');
		assert.match(await t.run(['guides']), /worker .*recommends something new/);
		assert.equal(readFileSync(file, 'utf8'), 'My way');
		assert.match(await t.run(['guide', 'worker', '--shipped']), /One who does the work/);
		rmSync(file);
		assert.match(await t.guides.read('worker'), /One who does the work/);
		writeFileSync(path.join(t.dir, 'guides', 'house.md'), 'Our house rules');
		await t.runs.start(t.place, {name: 'w', input: 'x', workflow: simple({roles: {doer: {about: 'does', tools: ['read'], guide: 'house', instructions: 'Be kind.'}, judge: {about: 'x'}}})});
		await until(() => t.chats.length === 1);
		assert.match(t.chats[0]!.req.task, /One who does the work[^]*Our house rules\n\nBe kind\.\n\nYour task as doer/);
	} finally {
		await t.done();
	}
});

test('a workflow has steps, or roles the chat gives work to; the examples are whole', () => {
	assert.deepEqual(workflowProblems(org), []);
	assert.deepEqual(workflowProblems({about: 'x', roles: {}}), ['steps: is missing']);
	assert.deepEqual(workflowProblems({...org, gives: ['nobody'], roles: {coder: {about: 'x', agents: ['a b'], guide: '../x'}}}).map(p => p.split(':')[0]), ['gives', 'roles.coder.agents', 'roles.coder.guide']);
	for (const name of ['build', 'company', 'research']) assert.deepEqual(workflowProblems(JSON.parse(readFileSync(path.join(import.meta.dirname, '..', 'examples', `${name}.json`), 'utf8'))), [], name);
});
