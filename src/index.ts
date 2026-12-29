import path from 'node:path';
import {fileURLToPath} from 'node:url';
import type {ModulePlugin} from '../../../src/api.js';
import {createTeamCommand} from './commands.js';
import {bindToChat, chatProvider, chatProviders, workFrom} from './deps/chat.js';
import {noopLog} from './deps/host.js';
import {loadScripts} from './deps/monitor.js';
import type {Known} from './fit.js';
import {Runs} from './runs.js';
import {createStore} from './store.js';

/** Every provider that is installed now, told apart only by what it can do. */
const known = (): Known[] =>
	chatProviders().flatMap(({id}): Known[] => {
		const p = chatProvider(id);
		return p ? [{id, tools: p.abilities?.tools !== false, workspaces: p.workspaces === true, valid: model => p.validModel(model)}] : [];
	});

const plugin: ModulePlugin = host => {
	const log = host.log ?? noopLog;
	const store = createStore(host.dataDir, log);
	const projectDir = host.build?.root?.path ?? process.cwd();
	// The line must know which chat it comes from: a leader gives only its own work.
	bindToChat('team');
	const runs = new Runs({store, known, scripts: () => loadScripts({dataDir: host.dataDir, projectDir, log}), log});
	host.onDispose?.(() => runs.close());
	return [createTeamCommand({store, runs, known, place: ctx => workFrom(ctx), examplesDir: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples'), log})];
};

export default plugin;
