import assert from 'node:assert/strict';
import {appendFileSync, mkdtempSync, readFileSync, readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {noopLog} from '../src/deps/host.js';
import {createStats, statLines, type Stat} from '../src/stats.js';
import type {Workflow} from '../src/workflow.js';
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
	const give = async (from: Chat | undefined, role: string, title: string): Promise<Chat> => {
		await t.run(['give', role, title, `do ${title}`], from?.place);
		return t.chats.at(-1)!;
	};
	const read = async (): Promise<Record<string, Stat>> => Object.fromEntries((await t.stats.read(0)).map(s => [s.work, s]));
	return {...t, give, read};
}

test('each piece of work is counted when it ends: what it took itself, remarks, questions and who answered them', async () => {
	const t = await led();
	try {
		const lead = await t.give(undefined, 'manager', 'secret widget');
		const a = await t.give(lead, 'coder', 'tree');
		const b = await t.give(lead, 'coder', 'keys');
		Object.assign(lead, {tokens: 1000, ms: {work: 60_000, people: 120_000, answer: 0, queue: 0}});
		Object.assign(a, {tokens: 5000, agentTokens: 2000, ms: {work: 240_000, people: 0, answer: 180_000, queue: 0}});
		a.says('Tabs?\nStatus: needs');
		await t.run(['answer', 's1.1', 'tabs', '--by', 'the style'], lead.place);
		a.says('Did it\nStatus: done');
		await t.run(['answer', 's1.1', 'a test is missing'], lead.place);
		a.says('Added\nStatus: done');
		b.says('Could not\nStatus: failed');
		lead.says('Which colour?\nStatus: needs');
		await t.run(['answer', 's1', 'blue']);
		assert.deepEqual(await t.read(), {}, 'nothing ended yet');
		assert.match(await t.run(['read', 'r1']), /s1\.1 [^\n]*\n {2}4m at work, 3m waiting for an answer; its agents took about 2\.0k tokens/);
		lead.says('All done\nStatus: done');
		await t.run(['accept', 's1']);
		const s = await t.read();
		assert.deepEqual([s['s1']!.outcome, s['s1']!.back, s['s1']!.asked, s['s1']!.toUser, s['s1']!.leads, s['s1']!.tokens], ['accepted', 0, 1, 1, true, 1000]);
		assert.deepEqual([s['s1.1']!.outcome, s['s1.1']!.back, s['s1.1']!.asked, s['s1.1']!.toUser, s['s1.1']!.agentTokens], ['accepted', 1, 1, 0, 2000]);
		assert.equal(s['s1.2']!.outcome, 'failed', 'accepting the whole does not make a failed part good');
		const said = await t.run(['stats']);
		assert.match(said, /coder \S+ {2}good at once 0 of 2 \(0%, too few to compare\); 1 accepted after remarks, 1 failed/);
		assert.match(said, /manager \S+ {2}good at once 1 of 1/);
		assert.match(said, /Together {2}3 pieces of work, about 6\.0k tokens, 17% of them by those who lead\nQuestions {2}2, 1 of them answered by the user/);
		const dir = path.join(t.dir, 'stats');
		const kept = readdirSync(dir).map(f => readFileSync(path.join(dir, f), 'utf8')).join('');
		assert.doesNotMatch(kept, /secret|Tabs|colour|Did it/, 'numbers and names only');
	} finally {
		await t.done();
	}
});

test('a remark after the work was accepted counts, and the piece stays one', async () => {
	const t = await led();
	try {
		const a = await t.give(undefined, 'coder', 'tree');
		a.says('Did it');
		await t.run(['accept', 's1']);
		assert.equal((await t.read())['s1']!.back, 0);
		await t.run(['answer', 's1', 'it breaks on a phone']);
		assert.deepEqual([(await t.read())['s1']!.back, (await t.stats.read(0)).length], [1, 1]);
		a.says('Mended');
		await t.run(['accept', 's1']);
		assert.deepEqual([(await t.read())['s1']!.back, (await t.stats.read(0)).length], [1, 1]);
		// Said to work that has not reported yet, it is no remark about its result.
		const b = await t.give(undefined, 'coder', 'keys');
		await t.run(['answer', 's2', 'arrows too']);
		b.says('Done');
		await t.run(['accept', 's2']);
		assert.equal((await t.read())['s2']!.back, 0);
		await t.give(undefined, 'coder', 'mouse');
		await t.run(['stop', 's3']);
		assert.equal((await t.read())['s3']!.outcome, 'stopped');
	} finally {
		await t.done();
	}
});

test('a workflow with steps: work a check sent back is not good at once, and a check that said no did its work', async () => {
	const t = setup();
	try {
		await t.store.save('flow', simple({steps: {work: {role: 'doer', task: 'x', checks: ['look']}}, checks: {look: {role: 'judge', ask: 'Good?'}}} as Partial<Workflow>));
		await t.run(['run', 'flow', 'x']);
		await until(() => t.chats.length === 1);
		t.chats[0]!.says('v1');
		await until(() => t.chats.length === 2);
		t.chats[1]!.says('No\nStatus: failed');
		await until(() => t.chats[0]!.got.length === 1);
		t.chats[0]!.says('v2');
		await until(() => t.chats.length === 3);
		t.chats[2]!.says('Yes\nStatus: done');
		await until(() => t.reports.length === 1);
		const all = await t.stats.read(0);
		assert.deepEqual(all.map(s => [s.role, s.outcome, s.back]).sort(), [['doer', 'accepted', 1], ['judge', 'accepted', 0], ['judge', 'accepted', 0]]);
	} finally {
		await t.done();
	}
});

const stat = (o: Partial<Stat> = {}): Stat => ({at: Date.now(), started: 1, run: 'r1', workflow: 'w', work: 's1', role: 'coder', model: 'one:big', outcome: 'accepted', back: 0, asked: 0, toUser: 0, leads: false, tokens: 1000, agentTokens: 0, ms: {work: 1000, people: 0, answer: 0, queue: 0}, ...o});

test('models are compared by role; stopped work judges nobody, failed work costs the accepted', () => {
	const all = [...Array.from({length: 5}, () => stat()), stat({outcome: 'failed'}), stat({outcome: 'stopped'}), stat({model: 'two', back: 2}), stat({outcome: 'left', role: 'other'})];
	const lines = statLines(all);
	assert.equal(lines[0], 'coder one:big  good at once 5 of 6 (83%); 1 failed, 1 stopped');
	assert.match(lines[1]!, /^ {2}about 1\.4k tokens for each accepted piece; on average 1s at work$/);
	assert.match(lines[2]!, /^coder two {2}good at once 0 of 1 \(0%, too few/);
	assert.match(lines[4]!, /^other one:big {2}nothing judged yet; 1 not accepted by anyone$/);
	assert.match(statLines(all, 'workflow')[0]!, /^w {2}/);
	assert.deepEqual(statLines([]), ['No work ended in this time.']);
});

test('the numbers survive a cut line and a period leaves out what is older; a wrong word is refused', async () => {
	const dir = mkdtempSync(path.join(tmpdir(), 'team-stats-'));
	const stats = createStats(dir, noopLog);
	stats.add(stat({at: Date.now() - 1000}));
	stats.add(stat({work: 's2', at: Date.now()}));
	await stats.flushed();
	appendFileSync(path.join(dir, readdirSync(dir).at(-1)!), '{"at":1');
	assert.equal((await createStats(dir, noopLog).read(0)).length, 2);
	assert.equal((await stats.read(Date.now() - 500)).length, 1);
	const t = setup();
	try {
		assert.equal(await t.run(['stats', 'week', '--by', 'model']), 'No work ended in this time.');
		await assert.rejects(t.run(['stats', 'decade']), /team stats/);
		await assert.rejects(t.run(['stats', '--by', 'colour']), /team stats/);
	} finally {
		await t.done();
	}
});
