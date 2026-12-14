import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLOUD_MODELS, isCloudModel, streamCloudChat } from './cloud-providers/cloud-bridge.mjs';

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
		meta: { provider: model.provider, description: model.description, category: 'cloud' },
		name: model.name,
		object: 'model',
		owned_by: model.owned_by,
		path: model.id,
		status: { value: 'loaded' },
		tags: model.tags
	}));
	const models = CLOUD_MODELS.map((model) => ({
		capabilities: ['completion'],
		details: { format: 'cloud-scraper', family: 'areaway' },
		model: model.id,
		name: model.name,
		type: 'model'
	}));
	return { data, models, object: 'list' };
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

		if (request.method === 'GET' && url.pathname === '/health') {
			sendJson(response, 200, { status: 'ok' });
			return;
		}
		if (request.method === 'GET' && url.pathname === '/api/bridge/status') {
			sendJson(response, 200, { status: 'ok', cloud: CLOUD_MODELS.map((model) => model.id) });
			return;
		}
		if (request.method === 'GET' && (url.pathname === '/v1/models' || url.pathname === '/models')) {
			sendJson(response, 200, modelList());
			return;
		}
		if (request.method === 'GET' && url.pathname === '/models/sse') {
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
		if (request.method === 'POST' && url.pathname === '/v1/chat/completions') {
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
		if (request.method === 'POST' && url.pathname === '/v1/chat/completions/control') {
			sendJson(response, 200, { success: true });
			return;
		}
		if (request.method === 'GET' && url.pathname === '/') {
			sendJson(response, 200, {
				name: 'Neuria Cloud Bridge',
				status: 'ok',
				models: CLOUD_MODELS.map((model) => model.id)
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
