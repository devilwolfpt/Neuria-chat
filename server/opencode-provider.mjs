import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedModels = null;
let cachedAt = 0;
let discoveryPromise = null;

function isWindows() {
	return process.platform === 'win32';
}

function runCommandCapture(args, timeoutMs = 15000) {
	return new Promise((resolve, reject) => {
		const cmd = isWindows() ? 'cmd.exe' : 'opencode';
		const cmdArgs = isWindows() ? ['/d', '/s', '/c', 'opencode', ...args] : args;

		execFile(cmd, cmdArgs, { maxBuffer: 4 * 1024 * 1024, timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
			if (err) {
				reject(new Error(stderr?.trim() || err.message));

				return;
			}

			resolve(String(stdout || ''));
		});
	});
}

export async function listOpenCodeModels(force = false) {
	if (!force && cachedModels && Date.now() - cachedAt < CACHE_TTL_MS) {
		return cachedModels;
	}

	if (discoveryPromise) return discoveryPromise;

	discoveryPromise = (async () => {
		try {
			const out = await runCommandCapture(['models'], 15000);
			const models = out
				.split(/\r?\n/)
				.map((line) => line.trim())
				.filter((line) => line && line.includes('/') && !line.startsWith('█') && !line.startsWith('⠀'));

			cachedModels = [...new Set(models)];
			cachedAt = Date.now();

			return cachedModels;
		} catch {
			cachedModels = cachedModels || [];
			cachedAt = Date.now();

			return cachedModels;
		} finally {
			discoveryPromise = null;
		}
	})();

	return discoveryPromise;
}

export function isOpenCodeModel(modelId) {
	if (!modelId) return false;

	if (modelId.startsWith('opencode/')) return true;

	return Array.isArray(cachedModels) && cachedModels.includes(modelId);
}

function contentToText(content) {
	if (typeof content === 'string') return content;

	if (Array.isArray(content)) {
		return content
			.map((part) => (typeof part === 'string' ? part : part?.text ?? ''))
			.filter(Boolean)
			.join('\n');
	}

	return String(content ?? '');
}

function buildOpenCodePrompt(messages) {
	const items = (Array.isArray(messages) ? messages : [])
		.map((m) => ({ role: m.role, text: contentToText(m.content).trim() }))
		.filter((m) => m.text);

	if (!items.length) return '';

	if (items.length === 1) return items[0].text;

	const system = items.filter((m) => m.role === 'system').map((m) => m.text);
	const conv = items.filter((m) => m.role !== 'system');
	const lastUserIdx = conv.map((m) => m.role).lastIndexOf('user');
	const history = lastUserIdx > 0 ? conv.slice(0, lastUserIdx) : [];
	const current = lastUserIdx >= 0 ? conv[lastUserIdx] : conv[conv.length - 1];
	const parts = [];

	if (system.length) parts.push(`[INSTRUÇÕES E SKILLS]\n${system.join('\n\n')}`);

	if (history.length) {
		parts.push(
			'[HISTÓRICO DA CONVERSA]\n' +
				history.map((m) => `${m.role === 'user' ? 'Utilizador' : 'Assistente'}: ${m.text}`).join('\n')
		);
	}

	if (current) parts.push(current.text);

	return parts.join('\n\n');
}

function extractTextFromOpenCodeEvent(evt) {
	if (!evt || typeof evt !== 'object') return { done: false, error: '', reasoning: '', text: '' };

	if (evt.type === 'error') {
		return { done: false, error: evt.error?.message || evt.message || JSON.stringify(evt), reasoning: '', text: '' };
	}

	if (evt.type === 'text' && typeof evt.part?.text === 'string') {
		return { done: false, error: '', reasoning: '', text: evt.part.text };
	}

	if (evt.type === 'reasoning' && typeof evt.part?.text === 'string') {
		return { done: false, error: '', reasoning: evt.part.text, text: '' };
	}

	if (evt.type === 'message' && typeof evt.text === 'string') {
		return { done: false, error: '', reasoning: '', text: evt.text };
	}

	if (evt.type === 'step_finish') {
		return { done: evt.part?.reason === 'stop', error: '', reasoning: '', text: '' };
	}

	return { done: false, error: '', reasoning: '', text: '' };
}

export async function streamOpenCodeChat(body, request, response, sendJson) {
	const modelId = body.model;
	const stream = body.stream !== false;
	const prompt = buildOpenCodePrompt(body.messages);

	if (!prompt) {
		return sendJson(response, 400, { error: { message: 'Mensagem vazia para o OpenCode.' } });
	}

	const completionId = 'chatcmpl-' + Math.random().toString(36).slice(2);
	const created = Math.floor(Date.now() / 1000);

	// For very long prompts (e.g. full web page source), write context to a temporary file and attach via -f
	let tempFile = null;
	let cliPrompt = prompt;

	const cliArgs = ['run', '--format', 'json', '-m', modelId];

	if (prompt.length > 6000) {
		tempFile = path.join(os.tmpdir(), `neuria-opencode-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
		fs.writeFileSync(tempFile, prompt, 'utf8');
		cliArgs.push('-f', tempFile);
		cliPrompt = 'Analisa o ficheiro anexado com todas as instruções, contexto e pergunta do utilizador, e responde diretamente ao pedido.';
	}

	cliArgs.push(cliPrompt);

	const cleanupTemp = () => {
		if (tempFile) {
			try {
				fs.unlinkSync(tempFile);
			} catch {}
			tempFile = null;
		}
	};
	const child = isWindows()
		? spawn('cmd.exe', ['/d', '/s', '/c', 'opencode', ...cliArgs], { windowsHide: true })
		: spawn('opencode', cliArgs, { windowsHide: true });

	let closed = false;

	response.on('close', () => {
		closed = true;
		child.kill();
		cleanupTemp();
	});

	if (stream) {
		response.writeHead(200, {
			'cache-control': 'no-cache, no-transform',
			connection: 'keep-alive',
			'content-type': 'text/event-stream; charset=utf-8',
			'x-accel-buffering': 'no'
		});
	}

	const emitDelta = (delta, finish = null) => {
		if (!stream || closed || response.writableEnded) return;

		const payload = {
			choices: [{ delta, finish_reason: finish, index: 0 }],
			created,
			id: completionId,
			model: modelId,
			object: 'chat.completion.chunk'
		};

		response.write(`data: ${JSON.stringify(payload)}\n\n`);
	};

	let fullText = '';
	let emittedText = '';
	let buffer = '';
	let stderrText = '';
	let errorMsg = '';

	child.stdout.on('data', (chunk) => {
		buffer += chunk.toString('utf8');
		let nl;

		while ((nl = buffer.indexOf('\n')) >= 0) {
			const line = buffer.slice(0, nl).trim();

			buffer = buffer.slice(nl + 1);

			if (!line) continue;

			try {
				const evt = JSON.parse(line);
				const parsed = extractTextFromOpenCodeEvent(evt);

				if (parsed.error) errorMsg = parsed.error;

				if (parsed.reasoning) emitDelta({ reasoning_content: parsed.reasoning });

				if (parsed.text) {
					if (parsed.text.startsWith(emittedText) && parsed.text.length > emittedText.length) {
						const diff = parsed.text.slice(emittedText.length);

						emittedText = parsed.text;
						fullText = parsed.text;
						emitDelta({ content: diff });
					} else {
						fullText += parsed.text;
						emittedText += parsed.text;
						emitDelta({ content: parsed.text });
					}
				}
			} catch {
				// Ignore non-JSON log lines
			}
		}
	});

	child.stderr.on('data', (chunk) => {
		stderrText += chunk.toString('utf8');
	});

	child.on('error', (err) => {
		cleanupTemp();

		if (stream) {
			if (!response.writableEnded) {
				response.write(`data: ${JSON.stringify({ error: { message: err.message } })}\n\n`);
				response.end();
			}
		} else {
			sendJson(response, 502, { error: { message: err.message } });
		}
	});

	child.on('close', (code) => {
		cleanupTemp();

		if (closed) return;

		if (buffer.trim()) {
			try {
				const evt = JSON.parse(buffer.trim());
				const parsed = extractTextFromOpenCodeEvent(evt);

				if (parsed.error) errorMsg = parsed.error;

				if (parsed.text) {
					fullText += parsed.text;
					emitDelta({ content: parsed.text });
				}
			} catch {}
		}

		if (!fullText && (errorMsg || code !== 0)) {
			const msg = errorMsg || stderrText.trim() || `OpenCode saiu com código ${code}`;

			if (stream) {
				if (!response.writableEnded) {
					response.write(`data: ${JSON.stringify({ error: { message: msg } })}\n\n`);
					response.end();
				}
			} else {
				sendJson(response, 502, { error: { message: msg } });
			}

			return;
		}

		if (stream) {
			emitDelta({}, 'stop');

			if (!response.writableEnded) {
				response.write('data: [DONE]\n\n');
				response.end();
			}
		} else {
			sendJson(response, 200, {
				choices: [{ finish_reason: 'stop', index: 0, message: { content: fullText, role: 'assistant' } }],
				created,
				id: completionId,
				model: modelId,
				object: 'chat.completion'
			});
		}
	});
}
