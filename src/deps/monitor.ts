import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import type {Logger} from '../../../../src/api.js';

const ENTRY = new URL('../../../monitor/src/public.ts', import.meta.url);
const MANIFEST = new URL('../../../monitor/yena.json', import.meta.url);

export type ScriptResult = {code: number; output: string};
export type RunScript = (script: string, o: {cwd: string; timeoutMs: number; signal?: AbortSignal}) => Promise<ScriptResult>;

type Monitor = {scriptRunner?: (deps: {dataDir: string; projectDir: string; log: Logger}) => RunScript};

/** Scripts in the monitor module's sandbox. Not installed, or too old: a step that needs one says so. */
export async function loadScripts(deps: {dataDir: string; projectDir: string; log: Logger}): Promise<RunScript | undefined> {
	if (!existsSync(fileURLToPath(MANIFEST))) return undefined;
	try {
		const mod = (await import(ENTRY.href)) as Monitor;
		return mod.scriptRunner?.(deps);
	} catch (err) {
		deps.log.warn('monitor module not loaded; workflows cannot run scripts', {err});
		return undefined;
	}
}
