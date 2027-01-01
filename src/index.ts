import path from 'node:path';
import {fileURLToPath} from 'node:url';
import type {ModulePlugin} from '../../../src/api.js';
import {createAccessLog} from './access.js';
import {createGuides} from './guides.js';
import {createTeamCommand} from './commands.js';
import {bindToChat, chatProvider, chatProviders, ioChanged, offerWaiting, workFrom, type PermissionDecision, type Waiting} from './deps/chat.js';
import {noopLog} from './deps/host.js';
import {loadScripts} from './deps/monitor.js';
import type {Known} from './fit.js';
import {Runs} from './runs.js';
import {createStats} from './stats.js';
import {createStore} from './store.js';

/** Every provider that is installed now, told apart only by what it can do. */
const known = (): Known[] =>
	chatProviders().flatMap(({id}): Known[] => {
		const p = chatProvider(id);
		return p ? [{id, tools: p.abilities?.tools !== false, workspaces: p.workspaces === true && p.closesReads === true, valid: model => p.validModel(model)}] : [];
	});

const said = (d: PermissionDecision): string | undefined => {
	switch (d.kind) {
		case 'answers':
			return Object.values(d.answers).join('\n').trim() || undefined;
		case 'allow':
			return 'yes';
		case 'deny':
			return d.reason ?? 'no';
		case 'cancel':
			return undefined;
	}
};

/** What only the user can answer in a run, for the outputs they chose. */
const waitingOf = (runs: Runs): Waiting[] =>
	runs.waiting().map(({id, from, text, answer}, seq) => ({
		id: `team:${id}`,
		from,
		request: {kind: 'question', id: `team:${id}`, seq, questions: [{question: text, header: '', multiSelect: false, options: []}]},
		windows: 0,
		answer: d => {
			const words = said(d);
			return words === undefined ? false : answer(words);
		},
	}));

const plugin: ModulePlugin = host => {
	const log = host.log ?? noopLog;
	const store = createStore(host.dataDir, log);
	const stats = createStats(path.join(host.dataDir, 'stats'), log);
	// It holds titles of work: in this folder the rules keep it out of exports.
	const access = createAccessLog(path.join(host.dataDir, 'runs', 'access.json'), log);
	const projectDir = host.build?.root?.path ?? process.cwd();
	// The line must know which chat it comes from: a leader gives only its own work.
	bindToChat('team');
	const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
	const guides = createGuides(path.join(host.dataDir, 'guides'), path.join(root, 'guides'));
	const {events} = host;
	const runs = new Runs({store, stats, access, known, guides, changed: () => ioChanged(events), scripts: () => loadScripts({dataDir: host.dataDir, projectDir, log}), log});
	const offer = events && offerWaiting(events, () => waitingOf(runs));
	host.onDispose?.(async () => {
		offer?.();
		await runs.close();
		await stats.flushed();
		await access.flushed();
	});
	return [createTeamCommand({store, runs, stats, access, guides, known, place: ctx => workFrom(ctx), examplesDir: path.join(root, 'examples'), log})];
};

export default plugin;
