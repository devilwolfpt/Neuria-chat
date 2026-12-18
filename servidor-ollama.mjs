/**
 * servidor-ollama.mjs
 *
 * Ponte local entre a interface do chat (llama.cpp UI) e o Ollama instalado
 * no computador.
 *
 * A interface fala a API do llama-server (/props, /v1/models, /models/load,
 * /models/unload, /models/sse, /v1/chat/completions, /slots, ...). Este
 * servidor serve os ficheiros estaticos da interface e traduz esses pedidos
 * para a API do Ollama (http://127.0.0.1:11434).
 *
 * Uso:
 *   node servidor-ollama.mjs
 *
 * Variaveis de ambiente (opcionais):
 *   PORT              porta da interface          (por omissao 5174)
 *   HOST              interface de escuta         (por omissao 127.0.0.1)
 *   OLLAMA_HOST       endereco do Ollama          (por omissao http://127.0.0.1:11434)
 *   OLLAMA_KEEP_ALIVE tempo que o modelo fica na memoria (por omissao 30m)
 *   DIST              pasta com o build estatico  (por omissao ./dist ou a pasta do script)
 */

import { gguf, handleGgufApi } from './gguf-engine.mjs';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 5174);
const HOST = process.env.HOST || '127.0.0.1';
const OLLAMA = (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/+$/, '');
const KEEP_ALIVE = process.env.OLLAMA_KEEP_ALIVE || '30m';
const DIST = (() => {
	if (process.env.DIST) return path.resolve(process.env.DIST);

	const localDist = path.join(__dirname, 'dist');
	const selfDist = __dirname;

	if (fs.existsSync(path.join(localDist, 'index.html'))) return localDist;

	return selfDist;
})();
const MIME = {
	'.css': 'text/css; charset=utf-8',
	'.gif': 'image/gif',
	'.html': 'text/html; charset=utf-8',
	'.ico': 'image/x-icon',
	'.jpeg': 'image/jpeg',
	'.jpg': 'image/jpeg',
	'.js': 'text/javascript; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.mp3': 'audio/mpeg',
	'.mp4': 'video/mp4',
	'.png': 'image/png',
	'.svg': 'image/svg+xml',
	'.txt': 'text/plain; charset=utf-8',
	'.wav': 'audio/wav',
	'.webmanifest': 'application/manifest+json; charset=utf-8',
	'.webp': 'image/webp',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2'
};

/* ------------------------------------------------------------------ */
/* Ollama helpers                                                      */
/* ------------------------------------------------------------------ */

async function ollamaFetch(endpoint, options = {}) {
	return fetch(`${OLLAMA}${endpoint}`, options);
}

async function ollamaJson(endpoint, options = {}) {
	const response = await ollamaFetch(endpoint, options);

	if (!response.ok) {
		const text = await response.text().catch(() => '');

		throw new Error(`Ollama ${endpoint} -> HTTP ${response.status} ${text.slice(0, 400)}`);
	}

	return response.json();
}

function ollamaCandidates() {
	const candidates = [];

	if (process.env.OLLAMA_EXE) candidates.push(process.env.OLLAMA_EXE);

	const home = os.homedir();

	candidates.push(
		path.join(home, 'AppData', 'Local', 'Programs', 'Ollama', 'ollama.exe'),
		'C:\\Program Files\\Ollama\\ollama.exe',
		'C:\\Program Files (x86)\\Ollama\\ollama.exe'
	);

	return candidates.filter((candidate) => {
		try {
			return fs.existsSync(candidate);
		} catch {
			return false;
		}
	});
}

function startOllama() {
	const [exe] = ollamaCandidates();

	if (!exe) {
		try {
			const child = spawn('ollama', ['serve'], {
				detached: true,
				stdio: 'ignore',
				windowsHide: true
			});

			// spawn falha de forma assincrona (ex.: ENOENT se o Ollama nao estiver instalado)
			child.on('error', () => {});
			child.unref();

			return 'ollama (PATH)';
		} catch {
			return null;
		}
	}

	try {
		const child = spawn(exe, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true });

		child.on('error', () => {});
		child.unref();

		return exe;
	} catch {
		return null;
	}
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ensureOllama() {
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			const version = await ollamaJson('/api/version');

			return version?.version ?? '?';
		} catch {
			if (attempt === 0) {
				const started = startOllama();

				if (started) {
					console.log('  A iniciar o Ollama: ' + started);

					for (let i = 0; i < 20; i++) {
						await sleep(500);

						try {
							const version = await ollamaJson('/api/version');

							return version?.version ?? '?';
						} catch {
							/* keep waiting */
						}
					}
				}
			}
		}
	}

	return null;
}

async function getTags() {
	const data = await ollamaJson('/api/tags');

	return Array.isArray(data?.models) ? data.models : [];
}

async function getRunning() {
	try {
		const data = await ollamaJson('/api/ps');
		const running = new Set();

		for (const model of data?.models ?? []) {
			if (model?.name) running.add(model.name);

			if (model?.model) running.add(model.model);
		}

		return running;
	} catch {
		return new Set();
	}
}

const modelInfoCache = new Map();

async function getModelInfo(name) {
	if (!name) return null;

	if (modelInfoCache.has(name)) return modelInfoCache.get(name);

	try {
		const info = await ollamaJson('/api/show', {
			body: JSON.stringify({ model: name }),
			headers: { 'content-type': 'application/json' },
			method: 'POST'
		});

		modelInfoCache.set(name, info);

		return info;
	} catch {
		modelInfoCache.set(name, null);

		return null;
	}
}

function contextLengthFromInfo(info) {
	const modelInfo = info?.model_info ?? {};

	for (const [key, value] of Object.entries(modelInfo)) {
		if (key.endsWith('.context_length') && typeof value === 'number' && value > 0) {
			return value;
		}
	}

	return null;
}

function supportsVisionFromInfo(info) {
	const modelInfo = info?.model_info ?? {};
	const families = info?.details?.families ?? [];

	if (Array.isArray(families) && families.some((f) => String(f).toLowerCase() === 'clip')) {
		return true;
	}

	return Object.keys(modelInfo).some((key) => {
		const k = key.toLowerCase();

		return k.startsWith('clip.') || k.includes('vision') || k.includes('mmproj');
	});
}

/* ------------------------------------------------------------------ */
/* /models/sse feed                                                    */
/* ------------------------------------------------------------------ */

const sseClients = new Set();

function writeSseEvent(response, model, status, extra = {}) {
	const envelope = {
		data: { status, ...extra },
		event: 'model_status',
		model
	};

	try {
		response.write(`data: ${JSON.stringify(envelope)}\n\n`);
	} catch {
		/* client gone */
	}
}

function broadcastStatus(model, status, extra = {}) {
	for (const client of sseClients) {
		writeSseEvent(client, model, status, extra);
	}
}

const interval = setInterval(() => {
	for (const client of sseClients) {
		try {
			client.write(': ping\n\n');
		} catch {
			/* ignore */
		}
	}
}, 15000);

interval.unref?.();

/* ------------------------------------------------------------------ */
/* Model load / unload                                                 */
/* ------------------------------------------------------------------ */

const loadJobs = new Map();

async function warmModel(name) {
	if (!name) return;

	if (loadJobs.has(name)) return loadJobs.get(name);

	const job = (async () => {
		broadcastStatus(name, 'loading');

		try {
			if (gguf.has(name)) {
				await gguf.load(name);
				broadcastStatus(name, 'loaded');

				return;
			}

			const response = await ollamaFetch('/api/generate', {
				body: JSON.stringify({ keep_alive: KEEP_ALIVE, model: name, prompt: '', stream: false }),
				headers: { 'content-type': 'application/json' },
				method: 'POST'
			});

			if (!response.ok) {
				const text = await response.text().catch(() => '');

				throw new Error(`HTTP ${response.status} ${text.slice(0, 300)}`);
			}

			await response.text();
			broadcastStatus(name, 'loaded');
		} catch (error) {
			console.error(`[bridge] falha ao carregar ${name}:`, error.message);
			broadcastStatus(name, 'failed');
		} finally {
			loadJobs.delete(name);
		}
	})();

	loadJobs.set(name, job);

	return job;
}

async function unloadOne(name) {
	if (!name) return;

	if (gguf.has(name)) {
		await gguf.unload();
		broadcastStatus(name, 'unloaded');

		return;
	}

	try {
		await ollamaFetch('/api/generate', {
			body: JSON.stringify({ keep_alive: 0, model: name, prompt: '', stream: false }),
			headers: { 'content-type': 'application/json' },
			method: 'POST'
		}).then((r) => r.text());
	} catch (error) {
		console.error(`[bridge] falha ao descarregar ${name}:`, error.message);
	}

	broadcastStatus(name, 'unloaded');
}

/* ------------------------------------------------------------------ */
/* /props                                                             */
/* ------------------------------------------------------------------ */

function baseParams(nCtx) {
	return {
		backend_sampling: false,
		chat_format: '',
		dry_allowed_length: 2,
		dry_base: 1.75,
		dry_multiplier: 0,
		dry_penalty_last_n: 0,
		dry_sequence_breakers: ['\n', ':', '"', '*'],
		dynatemp_exponent: 1,
		dynatemp_range: 0,
		frequency_penalty: 0,
		generation_prompt: '',
		grammar: '',
		grammar_lazy: false,
		grammar_triggers: [],
		ignore_eos: false,
		logit_bias: [],
		lora: [],
		max_tokens: -1,
		min_keep: 0,
		min_p: 0.05,
		mirostat: 0,
		mirostat_eta: 0.1,
		mirostat_tau: 5,
		n_ctx: nCtx,
		n_discard: 0,
		n_keep: 0,
		n_predict: -1,
		n_probs: 0,
		post_sampling_probs: false,
		presence_penalty: 0,
		preserved_tokens: [],
		reasoning_format: 'auto',
		reasoning_in_content: false,
		repeat_last_n: 64,
		repeat_penalty: 1.1,
		samplers: ['top_k', 'top_p', 'min_p', 'temperature'],
		seed: -1,
		'speculative.n_max': 0,
		'speculative.n_min': 0,
		'speculative.p_min': 0,
		stop: [],
		stream: true,
		temperature: 0.8,
		timings_per_token: false,
		top_k: 40,
		top_n_sigma: -1,
		top_p: 0.95,
		typ_p: 1,
		xtc_probability: 0,
		xtc_threshold: 0.1
	};
}

async function buildProps(modelName) {
	let name = modelName;

	if (!name) {
		const tags = await getTags().catch(() => []);

		name = tags[0]?.name ?? gguf.list()[0]?.id ?? '';
	}

	const isGguf = gguf.has(name);
	const info = name && !isGguf ? await getModelInfo(name) : null;
	const nCtx = isGguf ? gguf.nCtx() : (contextLengthFromInfo(info) ?? 4096);
	const vision = supportsVisionFromInfo(info);

	return {
		bos_token: '',
		build_info: 'ollama-bridge',
		chat_template: '',
		cors_proxy_enabled: false,
		default_generation_settings: {
			id: 0,
			id_task: 0,
			is_processing: false,
			n_ctx: nCtx,
			next_token: {
				has_new_line: false,
				has_next_token: false,
				n_decoded: 0,
				n_remain: -1,
				stopping_word: ''
			},
			params: baseParams(nCtx),
			prompt: '',
			speculative: false
		},
		eos_token: '',
		modalities: { audio: false, video: false, vision },
		model_alias: name || undefined,
		model_path: name || '',
		role: 'router',
		total_slots: 1,
		ui_settings: {}
	};
}

/* ------------------------------------------------------------------ */
/* /v1/models                                                         */
/* ------------------------------------------------------------------ */

async function buildModelList() {
	const [tags, running] = await Promise.all([getTags().catch(() => []), getRunning()]);
	const data = [];
	const models = [];

	for (const tag of tags) {
		const name = tag.name;

		if (!name) continue;

		const isRunning = running.has(name) || running.has(tag.model);
		const created = Number.isFinite(Date.parse(tag.modified_at))
			? Math.floor(Date.parse(tag.modified_at) / 1000)
			: Math.floor(Date.now() / 1000);

		data.push({
			aliases: [],
			architecture: { input_modalities: ['text'] },
			created,
			id: name,
			in_cache: true,
			meta: null,
			name,
			object: 'model',
			owned_by: 'ollama',
			path: name,
			status: { value: isRunning ? 'loaded' : 'unloaded' },
			tags: []
		});

		models.push({
			capabilities: ['completion'],
			details: tag.details,
			digest: tag.digest,
			model: name,
			modified_at: tag.modified_at,
			name,
			size: tag.size,
			type: 'model'
		});
	}

	for (const m of gguf.list()) {
		data.push({
			aliases: [],
			architecture: { input_modalities: ['text'] },
			created: Math.floor(m.added / 1000),
			id: m.id,
			in_cache: true,
			meta: null,
			name: m.id,
			object: 'model',
			owned_by: 'gguf',
			path: m.path,
			status: { value: gguf.isLoaded(m.id) ? 'loaded' : 'unloaded' },
			tags: ['gguf']
		});

		models.push({
			capabilities: ['completion'],
			details: { format: 'gguf' },
			model: m.id,
			modified_at: new Date(m.added).toISOString(),
			name: m.id,
			size: m.size,
			type: 'model'
		});
	}

	return { data, models, object: 'list' };
}

/* ------------------------------------------------------------------ */
/* Chat completions proxy                                             */
/* ------------------------------------------------------------------ */

const OPENAI_FIELDS = [
	'frequency_penalty',
	'max_tokens',
	'messages',
	'model',
	'n',
	'presence_penalty',
	'response_format',
	'seed',
	'stop',
	'stream',
	'temperature',
	'tool_choice',
	'tools',
	'top_p',
	'user'
];

function sanitizeChatBody(body) {
	const payload = {};

	for (const field of OPENAI_FIELDS) {
		if (body[field] !== undefined) payload[field] = body[field];
	}

	if (typeof payload.max_tokens === 'number' && payload.max_tokens <= 0) {
		delete payload.max_tokens;
	}

	payload.stream = body.stream !== false;

	return payload;
}

async function proxyChat(request, response) {
	const bodyBuffer = await readBody(request);

	let body;

	try {
		body = JSON.parse(bodyBuffer.toString('utf8') || '{}');
	} catch {
		return sendJson(response, 400, { error: { message: 'JSON invalido' } });
	}

	const payload = sanitizeChatBody(body);

	if (!payload.model) {
		return sendJson(response, 400, { error: { message: 'Falta o campo "model"' } });
	}

	if (gguf.has(payload.model)) return gguf.chat(payload, request, response, sendJson);

	const controller = new AbortController();

	response.on('close', () => controller.abort());

	let upstream;

	try {
		upstream = await ollamaFetch('/v1/chat/completions', {
			body: JSON.stringify(payload),
			headers: {
				accept: payload.stream ? 'text/event-stream' : 'application/json',
				'content-type': 'application/json'
			},
			method: 'POST',
			signal: controller.signal
		});
	} catch (error) {
		if (controller.signal.aborted) return;

		console.error('[bridge] erro ao contactar o Ollama:', error.message);

		return sendJson(response, 502, {
			error: { message: `Nao foi possivel contactar o Ollama em ${OLLAMA}: ${error.message}` }
		});
	}

	const contentType = upstream.headers.get('content-type') || 'application/json';

	response.writeHead(upstream.status, {
		'cache-control': 'no-cache, no-transform',
		connection: 'keep-alive',
		'content-type': contentType,
		'x-accel-buffering': 'no'
	});

	if (!upstream.body) {
		response.end();

		return;
	}

	try {
		const reader = upstream.body.getReader();

		while (true) {
			const { done, value } = await reader.read();

			if (done) break;

			if (!response.writableEnded) response.write(Buffer.from(value));
		}
	} catch (error) {
		if (!controller.signal.aborted) {
			console.error('[bridge] stream interrompido:', error.message);
		}
	} finally {
		if (!response.writableEnded) response.end();
	}
}

/* ------------------------------------------------------------------ */
/* HTTP plumbing                                                      */
/* ------------------------------------------------------------------ */

function readBody(request) {
	return new Promise((resolve, reject) => {
		const chunks = [];

		request.on('data', (chunk) => chunks.push(chunk));
		request.on('end', () => resolve(Buffer.concat(chunks)));
		request.on('error', reject);
	});
}

function sendJson(response, status, payload) {
	if (response.writableEnded) return true;

	const body = JSON.stringify(payload);

	response.writeHead(status, {
		'cache-control': 'no-store',
		'content-length': Buffer.byteLength(body),
		'content-type': 'application/json; charset=utf-8'
	});
	response.end(body);

	return true;
}

function serveStatic(request, response, pathname) {
	if (response.writableEnded) return;

	let relative = decodeURIComponent(pathname);

	if (relative.endsWith('/')) relative += 'index.html';

	const filePath = path.join(DIST, relative);

	if (!filePath.startsWith(DIST)) {
		return sendJson(response, 403, { error: { message: 'Acesso negado' } });
	}

	fs.stat(filePath, (error, stats) => {
		if (!error && stats.isFile()) {
			return sendFile(response, filePath, stats);
		}

		if (!error && stats.isDirectory()) {
			const index = path.join(filePath, 'index.html');

			return fs.stat(index, (dirError, dirStats) => {
				if (!dirError && dirStats.isFile()) return sendFile(response, index, dirStats);

				serveFallback(response);
			});
		}

		// SPA: qualquer rota desconhecida devolve index.html
		serveFallback(response);
	});
}

function sendFile(response, filePath, stats) {
	if (response.writableEnded || response.headersSent) return;

	const contentType = MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';

	response.writeHead(200, {
		'cache-control': filePath.endsWith('index.html') ? 'no-store' : 'public, max-age=3600',
		'content-length': stats.size,
		'content-type': contentType
	});

	const stream = fs.createReadStream(filePath);

	stream.on('error', () => response.destroy());
	stream.pipe(response);
}

function serveFallback(response) {
	const index = path.join(DIST, 'index.html');

	fs.stat(index, (error, stats) => {
		if (error || !stats.isFile()) {
			return sendJson(response, 404, {
				error: { message: `Interface nao encontrada em ${DIST} (executa o build primeiro)` }
			});
		}

		sendFile(response, index, stats);
	});
}

function handleApi(request, response, pathname, searchParams) {
	// Motor GGUF (modelos locais sem Ollama)
	if (pathname.startsWith('/officify/gguf')) {
		return handleGgufApi(request, response, pathname, { readBody, sendJson });
	}

	// Estado do servidor (role router => mostra o seletor de modelos)
	if (pathname === '/props') {
		buildProps(searchParams.get('model') || '')
			.then((props) => sendJson(response, 200, props))
			.catch((error) => sendJson(response, 500, { error: { message: error.message } }));

		return true;
	}

	// Lista de modelos (router usa o mesmo /v1/models com metadados extra)
	if (pathname === '/v1/models' || pathname === '/models') {
		buildModelList()
			.then((list) => sendJson(response, 200, list))
			.catch((error) =>
				sendJson(response, 502, {
					error: { message: `Nao foi possivel ler os modelos do Ollama: ${error.message}` }
				})
			);

		return true;
	}

	// Feed SSE com o estado dos modelos
	if (pathname === '/models/sse') {
		response.writeHead(200, {
			'cache-control': 'no-cache, no-transform',
			connection: 'keep-alive',
			'content-type': 'text/event-stream; charset=utf-8',
			'x-accel-buffering': 'no'
		});
		response.write(': connected\n\n');
		sseClients.add(response);

		getTags()
			.then(async (tags) => {
				const running = await getRunning();

				for (const tag of tags) {
					const name = tag.name;

					if (!name) continue;

					const status = running.has(name) || running.has(tag.model) ? 'loaded' : 'unloaded';

					writeSseEvent(response, name, status);
				}
			})
			.catch(() => {});

		request.on('close', () => sseClients.delete(response));

		return true;
	}

	// Carregar modelo
	if (pathname === '/models/load' && request.method === 'POST') {
		readBody(request)
			.then((buffer) => {
				let name = '';

				try {
					name = JSON.parse(buffer.toString('utf8') || '{}').model ?? '';
				} catch {
					/* ignore */
				}

				if (!name) return sendJson(response, 400, { error: { message: 'Falta o modelo' } });

				sendJson(response, 200, { success: true });
				void warmModel(name);
			})
			.catch((error) => sendJson(response, 500, { error: { message: error.message } }));

		return true;
	}

	// Descarregar modelo
	if (pathname === '/models/unload' && request.method === 'POST') {
		readBody(request)
			.then(async (buffer) => {
				let name = '';

				try {
					name = JSON.parse(buffer.toString('utf8') || '{}').model ?? '';
				} catch {
					/* ignore */
				}

				if (!name) return sendJson(response, 400, { error: { message: 'Falta o modelo' } });

				sendJson(response, 200, { success: true });
				await unloadOne(name);
			})
			.catch((error) => sendJson(response, 500, { error: { message: error.message } }));

		return true;
	}

	// Conclusao de chat (streaming e normal)
	if (pathname === '/v1/chat/completions' && request.method === 'POST') {
		proxyChat(request, response).catch((error) => {
			console.error('[bridge] falha no chat:', error);

			if (!response.headersSent) sendJson(response, 500, { error: { message: error.message } });
			else if (!response.writableEnded) response.end();
		});

		return true;
	}

	// Controlo de raciocinio: nao suportado pelo Ollama, responde OK para nao bloquear
	if (pathname === '/v1/chat/completions/control') {
		return sendJson(response, 200, { success: true });
	}

	// Introspecao de slots: devolve vazio (o cliente assume "livre")
	if (pathname === '/slots') {
		const model = searchParams.get('model') || '';
		const busy = model ? loadJobs.has(model) : loadJobs.size > 0;

		return sendJson(response, 200, [{ id: 0, id_task: 0, is_processing: busy }]);
	}

	// Retoma de streams: devolve lista vazia, o cliente nao tenta retomar
	if (pathname === '/v1/streams/lookup') {
		return sendJson(response, 200, []);
	}

	if (pathname === '/v1/stream' || pathname.startsWith('/v1/stream/')) {
		if (request.method === 'DELETE') return sendJson(response, 200, { success: true });

		return sendJson(response, 404, { error: { message: 'Sem stream guardado' } });
	}

	// Ferramentas internas desativadas (sem erro visivel na interface)
	if (pathname === '/tools') {
		return sendJson(response, 403, { error: { message: 'this feature is disabled' } });
	}

	if (pathname === '/cors-proxy') {
		return sendJson(response, 400, { error: { message: 'CORS proxy desativado' } });
	}

	if (pathname === '/health') {
		return sendJson(response, 200, { status: 'ok' });
	}

	return false;
}

const server = http.createServer((request, response) => {
	response.setHeader('access-control-allow-origin', request.headers.origin || '*');
	response.setHeader('access-control-allow-credentials', 'true');
	// Chrome exige este cabeçalho quando uma página pública (ex.: GitHub Pages) fala com localhost
	response.setHeader('access-control-allow-private-network', 'true');
	response.setHeader('vary', 'Origin');
	response.setHeader(
		'access-control-allow-headers',
		request.headers['access-control-request-headers'] || '*'
	);
	response.setHeader('access-control-allow-methods', 'GET,POST,PUT,DELETE,OPTIONS');

	if (request.method === 'OPTIONS') {
		response.writeHead(204);
		response.end();

		return;
	}

	let url;

	try {
		url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
	} catch {
		response.writeHead(400);
		response.end();

		return;
	}

	const pathname = url.pathname;

	try {
		if (handleApi(request, response, pathname, url.searchParams)) return;

		serveStatic(request, response, pathname);
	} catch (error) {
		console.error('[bridge] erro inesperado:', error);

		if (!response.headersSent) sendJson(response, 500, { error: { message: String(error) } });
	}
});

server.on('error', (error) => {
	if (error.code === 'EADDRINUSE') {
		console.error('');
		console.error(`  A porta ${PORT} ja esta a ser usada.`);
		console.error('  Fecha a outra janela/servidor ou define outra porta:');
		console.error(`    set PORT=5175 && node servidor-ollama.mjs`);
		process.exit(1);
	}

	console.error('[bridge] erro no servidor:', error);
	process.exit(1);
});

server.listen(PORT, HOST, async () => {
	console.log('');
	console.log('  Chat Ollama  ->  http://' + HOST + ':' + PORT + '/');
	console.log('  Interface    ->  ' + DIST);
	console.log('  Ollama       ->  ' + OLLAMA);

	const version = await ensureOllama();

	if (version) {
		console.log('  Ollama OK    ->  versao ' + version);
	} else {
		console.error('');
		console.log('  Ollama       ->  nao detetado (opcional)');
		console.log('  Podes usar ficheiros .gguf diretamente: escolhe-os em Assistente nos ficheiros.');
	}

	try {
		const tags = await getTags();

		console.log(
			'  Modelos      ->  ' +
				(tags.length ? tags.map((t) => t.name).join(', ') : '(nenhum instalado)')
		);
	} catch {
		/* already warned above */
	}

	console.log('');
});
