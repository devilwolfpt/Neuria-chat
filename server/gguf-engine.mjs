/**
 * gguf-engine.mjs
 * Local GGUF engine powered by node-llama-cpp (auto-discovers ./modelos,
 * ../../officify-continuado/modelos, ../../IA New, and ~/.officify/modelos).
 */
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REGISTRY_DIR = path.join(os.homedir(), '.officify');
const REGISTRY = path.join(REGISTRY_DIR, 'gguf.json');
const MODELS_DIRS = [
	path.join(__dirname, 'modelos'),
	path.resolve(__dirname, '../../officify-continuado/modelos'),
	path.resolve(__dirname, '../../IA New'),
	path.join(REGISTRY_DIR, 'modelos')
];
const MAX_CTX = Number(process.env.GGUF_CONTEXT || 8192);
const INSTALL_HINT = 'O motor GGUF não está instalado. Corre "npm install node-llama-cpp" e reinicia o servidor.';

let lib = null;
let libError = '';

async function getLib() {
	if (lib) return lib;

	try {
		lib = await import('node-llama-cpp');

		return lib;
	} catch (error) {
		const fallbackEntry = path.resolve(__dirname, '../../officify-continuado/node_modules/node-llama-cpp/dist/index.js');

		if (fs.existsSync(fallbackEntry)) {
			try {
				lib = await import('file:///' + fallbackEntry.replace(/\\/g, '/'));

				return lib;
			} catch (err2) {
				libError = String(err2?.message || err2);

				return null;
			}
		}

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
		} catch {}
	}

	return found;
}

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

	list() {
		const seen = new Map();
		const reg = readRegistry();

		for (const file of [...reg, ...scanFolders()]) {
			try {
				const stat = fs.statSync(file);

				if (!stat.isFile() || !isGguf(file)) continue;

				const id = path.basename(file);

				if (!seen.has(id)) {
					seen.set(id, { added: stat.mtimeMs, id, managed: reg.includes(file), path: file, size: stat.size });
				}
			} catch {}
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

		if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) throw new Error('Ficheiro não encontrado: ' + resolved);

		if (!isGguf(resolved)) throw new Error('Este ficheiro não é um modelo GGUF válido: ' + resolved);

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

		if (!entry) throw new Error('Modelo GGUF não encontrado: ' + id);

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
		} catch {}
		this.context = null;
		this.model = null;
		this.loadedId = '';
	}

	enqueue(task) {
		const run = this.queue.then(task, task);

		this.queue = run.catch(() => {});

		return run;
	}

	nCtx() {
		return this.context?.contextSize ?? MAX_CTX;
	}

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
			return sendJson(response, 400, { error: { message: 'A última mensagem tem de ser do utilizador' } });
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
					response.write(chunk({ role: 'assistant' }));
				}

				const reply = await session.prompt(last.text, {
					maxTokens: body.max_tokens > 0 ? body.max_tokens : undefined,
					onTextChunk: (piece) => {
						full += piece;

						if (stream && !abort.signal.aborted && !response.writableEnded) {
							response.write(chunk({ content: piece }));
						}
					},
					signal: abort.signal,
					stopOnAbortSignal: true,
					temperature: body.temperature,
					topP: body.top_p
				});

				if (abort.signal.aborted) return;

				if (stream) {
					if (!full && reply) response.write(chunk({ content: reply }));

					response.write(chunk({}, 'stop'));
					response.end('data: [DONE]\n\n');
				} else {
					sendJson(response, 200, {
						choices: [{ finish_reason: 'stop', index: 0, message: { content: reply || full, role: 'assistant' } }],
						created,
						id: completionId,
						model: id,
						object: 'chat.completion'
					});
				}
			} catch (error) {
				if (abort.signal.aborted) return;

				if (stream && response.headersSent) {
					response.write(`data: ${JSON.stringify({ error: { message: error.message } })}\n\n`);
					response.end();
				} else {
					sendJson(response, 500, { error: { message: error.message } });
				}
			} finally {
				session?.dispose?.();
				sequence?.dispose?.();
			}
		});
	}
}

export const gguf = new GgufEngine();

function browseFile() {
	if (process.platform === 'win32') {
		const ps =
			"Add-Type -AssemblyName System.Windows.Forms;$d=New-Object System.Windows.Forms.OpenFileDialog;" +
			"$d.Filter='Modelos GGUF (*.gguf)|*.gguf|Todos (*.*)|*.*';$d.Title='Escolher modelo GGUF';" +
			"if($d.ShowDialog() -eq 'OK'){$d.FileName}";

		return new Promise((resolve, reject) =>
			execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], { windowsHide: false }, (err, out) =>
				err ? reject(err) : resolve(out.trim())
			)
		);
	}

	return Promise.reject(new Error('Cola o caminho do ficheiro .gguf no campo de texto.'));
}

export function handleGgufApi(request, response, pathname, { readBody, sendJson }) {
	const json = (fn) =>
		Promise.resolve()
			.then(fn)
			.then((data) => sendJson(response, 200, data))
			.catch((error) => sendJson(response, 400, { error: { message: error.message } }));

	if (pathname === '/officify/gguf/status' && request.method === 'GET') return json(() => gguf.status()), true;

	if (pathname === '/officify/gguf/browse' && request.method === 'POST') {
		return json(async () => {
			const file = await browseFile();

			return file ? { id: gguf.add(file), path: file } : { canceled: true };
		}), true;
	}

	if (pathname === '/officify/gguf/add' && request.method === 'POST') {
		return json(async () => {
			const { path: file } = JSON.parse((await readBody(request)).toString('utf8') || '{}');

			return { id: gguf.add(file) };
		}), true;
	}

	if (pathname === '/officify/gguf/remove' && request.method === 'POST') {
		return json(async () => {
			const { id } = JSON.parse((await readBody(request)).toString('utf8') || '{}');

			gguf.remove(id);

			return { ok: true };
		}), true;
	}

	if (pathname === '/officify/gguf/install' && request.method === 'POST') {
		return json(async () => {
			const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

			await new Promise((resolve, reject) => {
				const p = spawn(npm, ['install', 'node-llama-cpp'], { cwd: __dirname, shell: process.platform === 'win32' });

				let err = '';

				p.stderr.on('data', (d) => (err += d));
				p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim() || `npm saiu com codigo ${code}`))));
			});
			lib = null;
			libError = '';

			return gguf.status();
		}), true;
	}

	return false;
}
