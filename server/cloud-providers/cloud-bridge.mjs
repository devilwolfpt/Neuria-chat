import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { generateCopilotChat } = require('./copilot-search.cjs');
const { followUpGoogleAi, searchGoogleAi } = require('./google-ai-browser.cjs');
const { followUpGemini, searchGemini } = require('./gemini-browser.cjs');
const { followUpChatGpt, searchChatGpt } = require('./chatgpt-browser.cjs');

export const CLOUD_MODELS = [
	{
		description: 'Microsoft Bing Copilot via scraping anónimo AreaWay',
		id: 'cloud/bing-copilot',
		name: 'Bing Copilot · Microsoft',
		owned_by: 'areaway-cloud',
		provider: 'bing-copilot',
		tags: ['cloud', 'areaway', 'search']
	},
	{
		description: 'Google Search Modo IA (udm=50) via Playwright anónimo',
		id: 'cloud/google-ai-mode',
		name: 'Gemini · Modo IA (Google)',
		owned_by: 'areaway-cloud',
		provider: 'google-ai-mode',
		tags: ['cloud', 'areaway', 'search']
	},
	{
		description: 'Google Gemini Web via Playwright anónimo',
		id: 'cloud/gemini-web',
		name: 'Gemini (Google)',
		owned_by: 'areaway-cloud',
		provider: 'gemini-web',
		tags: ['cloud', 'areaway']
	},
	{
		description: 'OpenAI ChatGPT Web via Playwright anónimo',
		id: 'cloud/chatgpt-web',
		name: 'ChatGPT (OpenAI)',
		owned_by: 'areaway-cloud',
		provider: 'chatgpt-web',
		tags: ['cloud', 'areaway']
	}
];

export function isCloudModel(modelId) {
	return CLOUD_MODELS.some((m) => m.id === modelId);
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

function buildOutboundPrompt(messages, hasSession) {
	const clean = (Array.isArray(messages) ? messages : [])
		.map((m) => ({ role: m.role, text: contentToText(m.content).trim() }))
		.filter((m) => m.text);

	if (!clean.length) return '';

	if (hasSession) {
		const lastUser = [...clean].reverse().find((m) => m.role === 'user');
		const systemMsgs = clean.filter((m) => m.role === 'system').map((m) => m.text);

		if (systemMsgs.length && lastUser) {
			return `${systemMsgs.join('\n\n')}\n\n${lastUser.text}`;
		}

		return lastUser?.text ?? clean[clean.length - 1].text;
	}

	if (clean.length === 1) return clean[0].text;

	const systemParts = clean.filter((m) => m.role === 'system').map((m) => m.text);
	const convoParts = clean.filter((m) => m.role !== 'system');
	const lastUserIdx = convoParts.map((m) => m.role).lastIndexOf('user');
	const history = lastUserIdx > 0 ? convoParts.slice(0, lastUserIdx) : [];
	const current = lastUserIdx >= 0 ? convoParts[lastUserIdx] : convoParts[convoParts.length - 1];
	const sections = [];

	if (systemParts.length) sections.push(systemParts.join('\n\n'));

	if (history.length) {
		sections.push(
			'[HISTÓRICO RECENTE DA CONVERSA]\n' +
				history.map((m) => `${m.role === 'user' ? 'Utilizador' : 'Assistente'}: ${m.text}`).join('\n')
		);
	}

	if (current) sections.push(current.text);

	return sections.join('\n\n');
}

export async function streamCloudChat(body, request, response, sendJson) {
	const modelId = body.model;
	const stream = body.stream !== false;
	const sessionMeta = body.x_neuria_session || null;
	const hasCopilotSession =
		modelId === 'cloud/bing-copilot' &&
		sessionMeta?.conversation?.conversationId &&
		sessionMeta?.conversation?.impressionId &&
		sessionMeta?.conversation?.etag;
	const hasBrowserSession =
		modelId !== 'cloud/bing-copilot' && typeof sessionMeta?.conversationId === 'string' && sessionMeta.conversationId.length > 0;
	const prompt = buildOutboundPrompt(body.messages, hasCopilotSession || hasBrowserSession);

	if (!prompt) {
		return sendJson(response, 400, { error: { message: 'Mensagem vazia para o modelo cloud.' } });
	}

	const completionId = 'chatcmpl-' + Math.random().toString(36).slice(2);
	const created = Math.floor(Date.now() / 1000);

	let aborted = false;

	response.on('close', () => {
		aborted = true;
	});

	if (stream) {
		response.writeHead(200, {
			'cache-control': 'no-cache, no-transform',
			connection: 'keep-alive',
			'content-type': 'text/event-stream; charset=utf-8',
			'x-accel-buffering': 'no'
		});
	}

	let emittedText = '';

	const emitChunk = (delta, finish = null, extra = null) => {
		if (!stream || aborted || response.writableEnded) return;

		const payload = {
			choices: [{ delta, finish_reason: finish, index: 0 }],
			created,
			id: completionId,
			model: modelId,
			object: 'chat.completion.chunk',
			...(extra ? { x_neuria: extra } : {})
		};

		response.write(`data: ${JSON.stringify(payload)}\n\n`);
	};
	const onUpdate = (update) => {
		if (aborted) return;

		const text = String(update?.text || '');

		if (!text) return;

		if (text.startsWith(emittedText)) {
			const diff = text.slice(emittedText.length);

			if (diff) {
				emittedText = text;
				emitChunk({ content: diff }, null, {
					sources: update?.sources || []
				});
			}
		} else {
			emittedText = text;
			emitChunk({ content: text }, null, {
				replace: text,
				sources: update?.sources || []
			});
		}
	};

	try {
		let result;

		if (modelId === 'cloud/bing-copilot') {
			try {
				result = await generateCopilotChat(
					prompt,
					body.geo || { cc: 'PT', mkt: 'pt-PT' },
					onUpdate,
					hasCopilotSession ? sessionMeta.conversation : null
				);
			} catch (err) {
				// If an imported/stale Copilot conversation expired, transparently retry fresh with full history
				if (hasCopilotSession) {
					const freshPrompt = buildOutboundPrompt(body.messages, false);

					emittedText = '';
					result = await generateCopilotChat(freshPrompt, body.geo || { cc: 'PT', mkt: 'pt-PT' }, onUpdate, null);
				} else {
					throw err;
				}
			}
		} else {
			const searchFn =
				modelId === 'cloud/chatgpt-web'
					? searchChatGpt
					: modelId === 'cloud/gemini-web'
						? searchGemini
						: searchGoogleAi;
			const followUpFn =
				modelId === 'cloud/chatgpt-web'
					? followUpChatGpt
					: modelId === 'cloud/gemini-web'
						? followUpGemini
						: followUpGoogleAi;

			if (hasBrowserSession) {
				try {
					result = await followUpFn(sessionMeta.conversationId, prompt, onUpdate);
				} catch {
					// Browser session expired (e.g., server restarted or imported from AreaWay) -> start new session with history
					const freshPrompt = buildOutboundPrompt(body.messages, false);

					emittedText = '';
					result = await searchFn(freshPrompt, onUpdate);
				}
			} else {
				result = await searchFn(prompt, onUpdate);
			}
		}

		const finalText = String(result?.text || emittedText || '');

		if (stream) {
			if (finalText && finalText !== emittedText) {
				if (finalText.startsWith(emittedText)) {
					emitChunk({ content: finalText.slice(emittedText.length) });
				} else {
					emitChunk({ content: finalText }, null, { replace: finalText });
				}
			}

			emitChunk({}, 'stop', {
				conversation: result?.conversation || null,
				conversationId: result?.conversationId || result?.conversation?.conversationId || null,
				provider: result?.provider || modelId,
				sources: result?.sources || []
			});

			if (!response.writableEnded) {
				response.write('data: [DONE]\n\n');
				response.end();
			}
		} else {
			sendJson(response, 200, {
				choices: [{ finish_reason: 'stop', index: 0, message: { content: finalText, role: 'assistant' } }],
				created,
				id: completionId,
				model: modelId,
				object: 'chat.completion',
				x_neuria: {
					conversation: result?.conversation || null,
					conversationId: result?.conversationId || result?.conversation?.conversationId || null,
					provider: result?.provider || modelId,
					sources: result?.sources || []
				}
			});
		}
	} catch (error) {
		const message = String(error?.message || error || 'Erro no modelo cloud');

		if (stream) {
			if (!response.writableEnded) {
				response.write(`data: ${JSON.stringify({ error: { message } })}\n\n`);
				response.end();
			}
		} else {
			sendJson(response, error?.statusCode || 502, { error: { message } });
		}
	}
}
