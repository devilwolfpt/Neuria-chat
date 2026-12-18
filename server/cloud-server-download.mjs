import { CLOUD_MODELS, isCloudModel, streamCloudChat } from './cloud-providers/cloud-bridge.mjs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 5174);
const MAX_BODY_BYTES = 2 * 1024 * 1024;

function sendJson(response, status, payload) {
	if (response.writableEnded || response.headersSent) return;

	response.writeHead(status, {
		'cache-control': 'no-store',
		'content-type': 'application/json; charset=utf-8'
	});
	response.end(JSON.stringify(payload));
}

function readJson(request) {
	return new Promise((resolve, reject) => {
		const chunks = [];

		let size = 0;
		let tooLarge = false;

		request.on('data', (chunk) => {
			size += chunk.length;

			if (size > MAX_BODY_BYTES) {
				tooLarge = true;
				chunks.length = 0;

				return;
			}

			if (!tooLarge) chunks.push(chunk);
		});
		request.on('error', reject);
		request.on('end', () => {
			if (tooLarge) {
				reject(Object.assign(new Error('O pedido excede o limite de 2 MB.'), { statusCode: 413 }));

				return;
			}

			try {
				resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
			} catch {
				reject(
					Object.assign(new Error('O corpo do pedido não contém JSON válido.'), { statusCode: 400 })
				);
			}
		});
	});
}

function modelList() {
	const now = Math.floor(Date.now() / 1000);
	const data = CLOUD_MODELS.map((model) => ({
		aliases: [model.name],
		architecture: { input_modalities: ['text'] },
		created: now,
		id: model.id,
		in_cache: true,
		meta: { category: 'cloud', description: model.description, provider: model.provider },
		name: model.name,
		object: 'model',
		owned_by: model.owned_by,
		path: model.id,
		status: { value: 'loaded' },
		tags: model.tags
	}));
	const models = CLOUD_MODELS.map((model) => ({
		capabilities: ['completion'],
		details: { family: 'areaway', format: 'cloud-scraper' },
		model: model.id,
		name: model.name,
		type: 'model'
	}));

	return { data, models, object: 'list' };
}

function bridgeProps(modelId) {
	const model = CLOUD_MODELS.find((entry) => entry.id === modelId) || CLOUD_MODELS[0];
	const nCtx = 32768;

	return {
		bos_token: '',
		build_info: 'neuria-cloud-bridge',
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
			params: {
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
			},
			prompt: '',
			speculative: false
		},
		eos_token: '',
		modalities: { audio: false, video: false, vision: false },
		model_alias: model.id,
		model_path: model.id,
		role: 'router',
		total_slots: 1,
		ui_settings: {}
	};
}

export function createCloudBridgeServer() {
	return http.createServer((request, response) => {
		response.setHeader('access-control-allow-origin', request.headers.origin || '*');
		response.setHeader('access-control-allow-credentials', 'true');
		response.setHeader('access-control-allow-private-network', 'true');
		response.setHeader('vary', 'Origin');
		response.setHeader(
			'access-control-allow-headers',
			request.headers['access-control-request-headers'] || '*'
		);
		response.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS');

		if (request.method === 'OPTIONS') {
			response.writeHead(204);
			response.end();

			return;
		}

		let url;

		try {
			url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
		} catch {
			sendJson(response, 400, { error: { message: 'URL inválido.' } });

			return;
		}

		const sharedAliases = new Map([
			['/api/office/status', '/api/bridge/status'],
			['/api/office/models', '/v1/models'],
			['/api/office/chat', '/v1/chat/completions'],
			['/api/areaway/status', '/api/bridge/status'],
			['/api/areaway/models', '/v1/models'],
			['/api/areaway/chat', '/v1/chat/completions'],
			['/api/neuria/status', '/api/bridge/status'],
			['/api/neuria/models', '/v1/models'],
			['/api/neuria/chat', '/v1/chat/completions']
		]);
		const normalizedPath = sharedAliases.get(url.pathname) || url.pathname;

		if (request.method === 'GET' && normalizedPath === '/health') {
			sendJson(response, 200, { name: 'Neuria Cloud Bridge', status: 'ok' });

			return;
		}

		if (request.method === 'GET' && normalizedPath === '/api/bridge/status') {
			sendJson(response, 200, {
				api: 'neuria-openai-compatible-v1',
				apps: ['neuria-chat', 'neuria-office', 'area-way'],
				cloud: CLOUD_MODELS.map((model) => model.id),
				gguf: { engine: false, models: [] },
				ollama: { count: 0, ok: false },
				opencode: { count: 0, ok: false },
				status: 'ok'
			});

			return;
		}

		if (request.method === 'GET' && normalizedPath === '/props') {
			sendJson(response, 200, bridgeProps(url.searchParams.get('model') || ''));

			return;
		}

		if (
			request.method === 'GET' &&
			(normalizedPath === '/v1/models' || normalizedPath === '/models')
		) {
			sendJson(response, 200, modelList());

			return;
		}

		if (request.method === 'GET' && normalizedPath === '/models/sse') {
			response.writeHead(200, {
				'cache-control': 'no-cache, no-transform',
				connection: 'keep-alive',
				'content-type': 'text/event-stream; charset=utf-8',
				'x-accel-buffering': 'no'
			});
			for (const model of CLOUD_MODELS) {
				response.write(
					`data: ${JSON.stringify({ data: { status: 'loaded' }, event: 'model_status', model: model.id })}\n\n`
				);
			}
			const heartbeat = setInterval(() => response.write(': ping\n\n'), 15000);

			heartbeat.unref();
			response.on('close', () => clearInterval(heartbeat));

			return;
		}

		if (request.method === 'POST' && normalizedPath === '/v1/chat/completions') {
			readJson(request)
				.then((body) => {
					if (!isCloudModel(body?.model)) {
						sendJson(response, 400, { error: { message: 'Seleciona um modelo cloud suportado.' } });

						return;
					}

					return streamCloudChat(body, request, response, sendJson);
				})
				.catch((error) =>
					sendJson(response, error.statusCode || 400, { error: { message: error.message } })
				);

			return;
		}

		if (request.method === 'POST' && normalizedPath === '/v1/chat/completions/control') {
			sendJson(response, 200, { success: true });

			return;
		}

		if (request.method === 'GET' && normalizedPath === '/') {
			sendJson(response, 200, {
				models: CLOUD_MODELS.map((model) => model.id),
				name: 'Neuria Cloud Bridge',
				status: 'ok'
			});

			return;
		}

		sendJson(response, 404, { error: { message: 'Rota não encontrada.' } });
	});
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const server = createCloudBridgeServer();

	server.on('error', (error) => {
		console.error('[Neuria Bridge] Erro no servidor:', error);
		process.exitCode = 1;
	});
	server.listen(PORT, HOST, () => {
		console.log(`[Neuria Bridge] A ouvir em http://${HOST}:${PORT}`);
		console.log(
			`[Neuria Bridge] Modelos cloud: ${CLOUD_MODELS.map((model) => model.id).join(', ')}`
		);
	});
}
