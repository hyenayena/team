import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {checkCommandDocs} from '../src/deps/core.js';
import {setup, simple, until} from './helpers.js';

test('a draft is made, tried and saved; the user sees the change, and a no changes nothing', async () => {
	const t = setup();
	try {
		await t.run(['example', 'research', 'ask']);
		assert.match(await t.run(['try', 'ask']), /look: at once: for, against[^]*writer: one, tools: none[^]*Limits: 50 steps/);
		t.state.yes = false;
		await assert.rejects(t.run(['save', 'ask']), /did not agree/);
		assert.deepEqual(await t.store.list(), []);
		t.state.yes = true;
		assert.match(await t.run(['save', 'ask']), /version 1/);
		assert.match(await t.run(['set', 'ask', 'roles.writer.tools', '["root"]']), /unknown tool "root"/);
		await assert.rejects(t.run(['save', 'ask']), /cannot be saved yet/);
		await t.run(['set', 'ask', 'roles.writer.tools', '["read"]']);
		await t.run(['save', 'ask']);
		assert.match(t.asked.at(-1)!, /Save the workflow ask\?\n~ roles\.writer\.tools: \[\] is now \["read"\]/);
		await t.run(['back', 'ask', '1']);
		assert.deepEqual((await t.store.get('ask'))!.roles['writer']!.tools, []);
		assert.match(await t.run(['versions', 'ask']), /1, 2, 3/);
		assert.equal(t.chats.length, 0, 'no model was asked');
	} finally {
		await t.done();
	}
});

test('an assistant that cannot ask changes nothing; the user is not asked twice', async () => {
	const t = setup();
	try {
		await t.run(['example', 'research', 'ask'], undefined, true);
		await t.run(['save', 'ask'], undefined, true);
		assert.equal(t.asked.length, 0);
		const noAsk = {print: () => undefined, caller: 'yena'} as never;
		await assert.rejects(async () => t.command.run(['remove', 'ask'], noAsk), /nobody can be asked/);
		assert.deepEqual(await t.store.list(), ['ask']);
	} finally {
		await t.done();
	}
});

test('a chat at work changes no workflow and no limits and starts nothing', async () => {
	const t = setup();
	try {
		await t.store.save('w', simple());
		await t.run(['run', 'w', 'do it']);
		assert.match(t.asked[0]!, /Start the workflow w\? Request: do it\nwork: doer works/);
		await until(() => t.chats.length === 1);
		const {place} = t.chats[0]!;
		for (const line of [['set', 'w', 'about', 'x'], ['save', 'w'], ['remove', 'w'], ['limits', 'set', 'depth', '6'], ['run', 'w', 'x'], ['edit', 'x']]) await assert.rejects(t.run(line, place), /You do work of r1 as doer/, line[0]);
		assert.equal(t.asked.length, 1);
	} finally {
		await t.done();
	}
});

test('a turn the user did not begin starts no run and no helper', async () => {
	const t = setup();
	try {
		await t.store.save('w', simple());
		t.state.asked = false;
		await assert.rejects(t.run(['run', 'w', 'x']), /ask them first/);
		await assert.rejects(t.run(['edit', 'x']), /ask them first/);
		assert.equal(t.chats.length, 0);
	} finally {
		await t.done();
	}
});

test('the helper is any model with tools, gets only this command, and knows the format', async () => {
	const t = setup();
	try {
		await assert.rejects(t.run(['edit', 'x', '--with', 'words']), /only writes text/);
		await t.run(['limits', 'set', 'helper', '{"provider":"two"}']);
		await t.run(['edit', 'add a check']);
		assert.equal(t.chats[0]!.req.provider, 'two');
		assert.deepEqual(t.chats[0]!.req.tools, ['yena:team']);
		assert.match(t.chats[0]!.req.task, /# Workflows[^]*in their words:\nadd a check$/);
	} finally {
		await t.done();
	}
});

test('limits that cannot be read stop teams instead of widening them', async () => {
	const t = setup();
	try {
		await assert.rejects(t.run(['limits', 'set', 'depth', '99']), /from 1 to 16/);
		await t.run(['limits', 'set', 'tools', '["read"]']);
		assert.match(await t.run(['limits']), /"tools": \[\s*"read"\s*\]/);
		const {writeFileSync} = await import('node:fs');
		writeFileSync(path.join(t.dir, 'limits.json'), '{"tools": "all"}');
		await assert.rejects(t.runs.start(t.place, {name: 'w', input: 'x', workflow: simple()}), /limits\.json is wrong/);
		await t.run(['limits', 'set', 'tools', '["read"]']);
	} finally {
		await t.done();
	}
});

test('every subcommand is described, and the skills name only what exists', () => {
	const t = setup();
	assert.deepEqual(checkCommandDocs(t.command), []);
	const names = new Set(t.command.subcommands!.map(s => s.name));
	for (const skill of ['team', 'workflow']) {
		const text = readFileSync(path.join(import.meta.dirname, '..', 'skills', skill, 'SKILL.md'), 'utf8');
		for (const [, name] of text.matchAll(/`team ([a-z]+)/g)) if (name !== 'r') assert.ok(names.has(name!), `${skill}: team ${name}`);
	}
});
