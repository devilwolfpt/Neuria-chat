/**
 * gguf-engine.mjs
 *
 * Motor local para ficheiros .gguf, sem Ollama. Usa o pacote `node-llama-cpp`
 * (llama.cpp para Node.js). Instala-o uma vez com:
 *
 *   npm install node-llama-cpp
 *
 * Os modelos escolhidos ficam registados em ~/.officify/gguf.json.
 * Os ficheiros .gguf colocados na pasta ./modelos tambem sao detetados.
 */

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REGISTRY_DIR = path.join(os.homedir(), '.officify');
const REGISTRY = path.join(REGISTRY_DIR, 'gguf.json');
const MODELS_DIRS = [path.join(__dirname, 'modelos'), path.join(REGISTRY_DIR, 'modelos')];
const MAX_CTX = Number(process.env.GGUF_CONTEXT || 8192);
const INSTALL_HINT = 'O motor GGUF nao esta instalado. Corre "npm install node-llama-cpp" na pasta do projeto e reinicia o servidor.';

let lib = null;
let libError = '';

async function getLib() {
	if (lib) return lib;

	try {
		lib = await import('node-llama-cpp');

		return lib;
	} catch (error) {
		libError = error?.code === 'ERR_MODULE_NOT_FOUND' ? INSTALL_HINT : String(error?.message || error);

		return null;
	}
}

function readRegistry() {
	try {
		const list = JSON.parse(fs.readFileSync(REGISTRY, 'utf8'));

		return Array.isArray(list) ? list.filter((p) => typeof p === 'string') : [];
	} catch {
		return [];
	}
}

function writeRegistry(list) {
	fs.mkdirSync(REGISTRY_DIR, { recursive: true });
	fs.writeFileSync(REGISTRY, JSON.stringify(list, null, 2));
}

function scanFolders() {
	const found = [];

	for (const dir of MODELS_DIRS) {
		try {
			for (const name of fs.readdirSync(dir)) {
				if (name.toLowerCase().endsWith('.gguf')) found.push(path.join(dir, name));
			}
		} catch {
			/* pasta inexistente */
		}
	}

	return found;
}

/** Um ficheiro GGUF real começa pelos 4 bytes "GGUF". */
function isGguf(file) {
	try {
		const fd = fs.openSync(file, 'r');
		const buf = Buffer.alloc(4);

		fs.readSync(fd, buf, 0, 4, 0);
		fs.closeSync(fd);

		return buf.toString('latin1') === 'GGUF';
	} catch {
		return false;
	}
}

class GgufEngine {
	llama = null;
	model = null;
	context = null;
	loadedId = '';
	queue = Promise.resolve();

	/** Modelos conhecidos: registados + pasta ./modelos. O id e o nome do ficheiro. */
	list() {
		const seen = new Map();

		for (const file of [...readRegistry(), ...scanFolders()]) {
			try {
				const stat = fs.statSync(file);

				if (!stat.isFile() || !isGguf(file)) continue;

				const id = path.basename(file);

				if (!seen.has(id)) {
					seen.set(id, { added: stat.mtimeMs, id, managed: readRegistry().includes(file), path: file, size: stat.size });
				}
			} catch {
				/* ficheiro removido */
			}
		}

		return [...seen.values()];
	}

	find(id) {
		return this.list().find((m) => m.id === id);
	}

	has(id) {
		return Boolean(id) && Boolean(this.find(id));
	}

	isLoaded(id) {
		return this.loadedId === id && Boolean(this.model);
	}

	add(file) {
		const resolved = path.resolve(String(file).replace(/^"|"$/g, ''));

		if (!resolved.toLowerCase().endsWith('.gguf')) throw new Error('O ficheiro tem de terminar em .gguf');

		if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) throw new Error('Ficheiro nao encontrado: ' + resolved);

		if (!isGguf(resolved)) throw new Error('Este ficheiro nao e um modelo GGUF valido (esta corrompido ou incompleto): ' + resolved);

		const registry = readRegistry();

		if (!registry.includes(resolved)) writeRegistry([...registry, resolved]);

		return path.basename(resolved);
	}

	remove(id) {
		const file = this.find(id)?.path;

		if (file) writeRegistry(readRegistry().filter((p) => p !== file));

		if (this.loadedId === id) void this.unload();
	}

	async status() {
		const mod = await getLib();

		return { engine: Boolean(mod), error: mod ? '' : libError, loaded: this.loadedId, models: this.list() };
	}

	async load(id) {
		const entry = this.find(id);

		if (!entry) throw new Error('Modelo GGUF nao encontrado: ' + id);

		if (this.isLoaded(id)) return;

		const mod = await getLib();

		if (!mod) throw new Error(libError);

		await this.unload();
		this.llama ??= await mod.getLlama();
		this.model = await this.llama.loadModel({ modelPath: entry.path });
		this.context = await this.model.createContext({ contextSize: { max: MAX_CTX } });
		this.loadedId = id;
	}

	async unload() {
		try {
			await this.context?.dispose();
			await this.model?.dispose();
		} catch {
			/* ignorar */
		}

		this.context = null;
		this.model = null;
		this.loadedId = '';
	}

	/** Executa tarefas uma a uma (o contexto tem uma sequencia). */
	enqueue(task) {
		const run = this.queue.then(task, task);

		this.queue = run.catch(() => {});

		return run;
	}

	nCtx() {
		return this.context?.contextSize ?? MAX_CTX;
	}

	/** Chat compativel com OpenAI, em streaming ou nao. */
	async chat(body, request, response, sendJson) {
		const id = body.model;
		const stream = body.stream !== false;
		const abort = new AbortController();

		response.on('close', () => abort.abort());

		const text = (content) =>
			Array.isArray(content) ? content.map((p) => (typeof p === 'string' ? p : p?.text ?? '')).join('') : String(content ?? '');
		const messages = (body.messages ?? []).map((m) => ({ role: m.role, text: text(m.content) }));
		const last = messages.pop();

		if (!last || last.role !== 'user') {
			return sendJson(response, 400, { error: { message: 'A ultima mensagem tem de ser do utilizador' } });
		}

		const completionId = 'chatcmpl-' + Math.random().toString(36).slice(2);
		const created = Math.floor(Date.now() / 1000);
		const chunk = (delta, finish = null) =>
			`data: ${JSON.stringify({ choices: [{ delta, finish_reason: finish, index: 0 }], created, id: completionId, model: id, object: 'chat.completion.chunk' })}\n\n`;

		return this.enqueue(async () => {
			if (abort.signal.aborted) return;

			let sequence;
			let session;
			let full = '';

			try {
				await this.load(id);

				const mod = await getLib();

				sequence = this.context.getSequence();
				session = new mod.LlamaChatSession({ contextSequence: sequence });

				session.setChatHistory(
					messages.map((m) =>
						m.role === 'system'
							? { text: m.text, type: 'system' }
							: m.role === 'assistant'
								? { response: [m.text], type: 'model' }
								: { text: m.text, type: 'user' }
					)
				);

				if (stream) {
					response.writeHead(200, {
						'cache-control': 'no-cache, no-transform',
						connection: 'keep-alive',
						'content-type': 'text/event-stream',
						'x-accel-buffering': 'no'
					});
					response.write(chunk({ content: '', role: 'assistant' }));
				}

				await session.prompt(last.text, {
					maxTokens: body.max_tokens > 0 ? body.max_tokens : undefined,
					onTextChunk: (piece) => {
						full += piece;

						if (stream && !response.writableEnded) response.write(chunk({ content: piece }));
					},
					signal: abort.signal,
					stopOnAbortSignal: true,
					temperature: typeof body.temperature === 'number' ? body.temperature : undefined,
					topP: typeof body.top_p === 'number' ? body.top_p : undefined
				});

				if (stream) {
					if (!response.writableEnded) {
						response.write(chunk({}, 'stop'));
						response.write('data: [DONE]\n\n');
						response.end();
					}
				} else {
					sendJson(response, 200, {
						choices: [{ finish_reason: 'stop', index: 0, message: { content: full, role: 'assistant' } }],
						created,
						id: completionId,
						model: id,
						object: 'chat.completion',
						usage: { completion_tokens: 0, prompt_tokens: 0, total_tokens: 0 }
					});
				}
			} catch (error) {
				if (abort.signal.aborted) return;

				console.error('[gguf] erro:', error?.message || error);

				if (!response.headersSent) sendJson(response, 500, { error: { message: String(error?.message || error) } });
				else if (!response.writableEnded) response.end();
			} finally {
				try {
					session?.dispose({ disposeSequence: false });
					sequence?.dispose();
				} catch {
					/* ignorar */
				}
			}
		});
	}
}

export const gguf = new GgufEngine();

/** Instala o motor (npm install node-llama-cpp) na pasta do projeto. */
function installEngine() {
	return new Promise((resolve, reject) => {
		const child = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', 'node-llama-cpp'], {
			cwd: __dirname,
			shell: process.platform === 'win32',
			windowsHide: true
		});

		let out = '';

		child.stdout.on('data', (d) => (out += d));
		child.stderr.on('data', (d) => (out += d));
		child.on('error', (e) => reject(new Error('Nao foi possivel correr o npm: ' + e.message)));
		child.on('close', (code) =>
			code === 0 ? resolve() : reject(new Error('Falha ao instalar o motor GGUF:\n' + out.slice(-600)))
		);
	});
}

/** Abre a janela nativa do sistema para escolher um ficheiro .gguf. */
function browse() {
	return new Promise((resolve, reject) => {
		let cmd;
		let args;

		if (process.platform === 'win32') {
			cmd = 'powershell';
			args = [
				'-NoProfile',
				'-STA',
				'-Command',
				"Add-Type -AssemblyName System.Windows.Forms; $o = New-Object System.Windows.Forms.Form -Property @{TopMost=$true}; $f = New-Object System.Windows.Forms.OpenFileDialog; $f.Title = 'Escolher modelo GGUF'; $f.Filter = 'Modelos GGUF (*.gguf)|*.gguf'; if ($f.ShowDialog($o) -eq 'OK') { Write-Output $f.FileName }"
			];
		} else if (process.platform === 'darwin') {
			cmd = 'osascript';
			args = ['-e', 'POSIX path of (choose file with prompt "Escolher modelo GGUF" of type {"gguf"})'];
		} else {
			cmd = 'zenity';
			args = ['--file-selection', '--title=Escolher modelo GGUF', '--file-filter=*.gguf'];
		}

		execFile(cmd, args, { windowsHide: false }, (error, stdout) => {
			const picked = String(stdout || '').trim();

			if (picked) return resolve(picked);

			if (error && error.code === 'ENOENT') return reject(new Error('Nao foi possivel abrir a janela de ficheiros. Cola o caminho do ficheiro .gguf.'));

			resolve(''); // cancelado
		});
	});
}

/** Rotas /officify/gguf/*. */
export function handleGgufApi(request, response, pathname, { readBody, sendJson }) {
	const route = pathname.replace(/\/+$/, '');
	const fail = (error, status = 400) => sendJson(response, status, { error: { message: String(error?.message || error) } });
	const json = async () => {
		try {
			return JSON.parse((await readBody(request)).toString('utf8') || '{}');
		} catch {
			return {};
		}
	};

	if (route === '/officify/gguf' && request.method === 'GET') {
		gguf.status().then((s) => sendJson(response, 200, s)).catch(fail);
	} else if (route === '/officify/gguf/browse' && request.method === 'POST') {
		browse()
			.then((file) => (file ? sendJson(response, 200, { id: gguf.add(file) }) : sendJson(response, 200, { id: '' })))
			.catch(fail);
	} else if (route === '/officify/gguf/install' && request.method === 'POST') {
		installEngine().then(() => sendJson(response, 200, { success: true })).catch((e) => fail(e, 500));
	} else if (route === '/officify/gguf/add' && request.method === 'POST') {
		json().then((b) => sendJson(response, 200, { id: gguf.add(b.path) })).catch(fail);
	} else if (route === '/officify/gguf/remove' && request.method === 'POST') {
		json().then((b) => (gguf.remove(b.id), sendJson(response, 200, { success: true }))).catch(fail);
	} else {
		sendJson(response, 404, { error: { message: 'Rota desconhecida' } });
	}

	return true;
}
