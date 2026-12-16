import type { ModelOption } from '$lib/types/models';

export const ONLINE_COPILOT_MODEL_ID = 'cloud/bing-copilot';
export const ONLINE_COPILOT_MESSAGE_LIMIT = 4000;
const ONLINE_COPILOT_ENDPOINT = 'https://area-way-search.netlify.app/api/office-copilot';

export const ONLINE_COPILOT_MODEL: ModelOption = {
	aliases: ['Copilot · Online'],
	capabilities: ['chat', 'cloud'],
	description: 'Microsoft Copilot online, sem instalar a ponte ou descarregar o EXE.',
	id: ONLINE_COPILOT_MODEL_ID,
	model: ONLINE_COPILOT_MODEL_ID,
	name: 'Copilot · Online',
	tags: ['cloud', 'copilot', 'online']
};

export function withOnlineCopilotModel(options: ModelOption[]): ModelOption[] {
	return options.some((option) => isOnlineCopilotModel(option.model))
		? options
		: [ONLINE_COPILOT_MODEL, ...options];
}

export function isOnlineCopilotModel(modelId?: string | null): boolean {
	return modelId === ONLINE_COPILOT_MODEL_ID;
}

interface CopilotPromptMessage {
	role: string;
	content: string | Array<{ type?: string; text?: string }>;
}

function messageText(content: CopilotPromptMessage['content']): string {
	if (typeof content === 'string') return content.trim();

	return content
		.map((part) => {
			if (part.type && part.type !== 'text') {
				throw new Error(
					'O Copilot online só aceita texto. Remove os anexos multimédia e tenta novamente.'
				);
			}

			return part.text ?? '';
		})
		.filter(Boolean)
		.join('\n')
		.trim();
}

export function buildOnlineCopilotMessage(
	messages: readonly CopilotPromptMessage[],
	hasConversation: boolean
): string {
	const clean = messages
		.map((message) => ({ role: message.role, text: messageText(message.content) }))
		.filter((message) => message.text);
	const system = clean
		.filter((message) => message.role === 'system')
		.map((message) => message.text);
	const conversation = clean.filter((message) => message.role !== 'system');
	const lastUserIndex = conversation.map((message) => message.role).lastIndexOf('user');
	const lastUser = lastUserIndex >= 0 ? conversation[lastUserIndex] : null;

	if (!lastUser) throw new Error('Escreve uma mensagem antes de enviar ao Copilot.');

	const systemPrefix = system.length ? `${system.join('\n\n')}\n\n` : '';
	const fixedMessage = systemPrefix + lastUser.text;

	if (fixedMessage.length > ONLINE_COPILOT_MESSAGE_LIMIT) {
		throw new Error(
			'As instruções e o pedido excedem o limite de 4000 caracteres do Copilot. Encurta o pedido ou as instruções e tenta novamente.'
		);
	}

	if (hasConversation || lastUserIndex === 0) return fixedMessage;

	const history = conversation
		.slice(0, lastUserIndex)
		.map((message) => `${message.role === 'assistant' ? 'Copilot' : 'Utilizador'}: ${message.text}`)
		.join('\n');

	if (!history) return fixedMessage;

	const historyPrefix = '[Histórico recente da conversa]\n';
	const historyBudget =
		ONLINE_COPILOT_MESSAGE_LIMIT - fixedMessage.length - historyPrefix.length - 2;

	if (historyBudget <= 0) return fixedMessage;

	const limitedHistory = history.slice(-historyBudget);

	return `${systemPrefix}${historyPrefix}${limitedHistory}\n\n${lastUser.text}`;
}

export interface OnlineCopilotResponse {
	text: string;
	conversationId?: string;
}

export async function requestOnlineCopilot(
	message: string,
	conversationId?: string,
	signal?: AbortSignal
): Promise<OnlineCopilotResponse> {
	const response = await fetch(ONLINE_COPILOT_ENDPOINT, {
		body: JSON.stringify({ message, ...(conversationId ? { conversationId } : {}) }),
		headers: { 'Content-Type': 'application/json' },
		method: 'POST',
		signal
	});
	const body: unknown = await response.json().catch(() => null);
	const result =
		body && typeof body === 'object'
			? (body as { type?: string; text?: unknown; error?: unknown; conversationId?: unknown })
			: null;

	if (!response.ok) {
		throw new Error(
			typeof result?.error === 'string'
				? result.error
				: `Não foi possível contactar o Copilot (${response.status}).`
		);
	}

	if (!result || (result.type !== 'done' && result.type !== 'error')) {
		throw new Error('O Copilot respondeu num formato inesperado.');
	}

	if (result.type === 'error') {
		throw new Error(
			typeof result.error === 'string' ? result.error : 'O Copilot encontrou um erro.'
		);
	}

	if (typeof result.text !== 'string' || !result.text.trim()) {
		throw new Error('O Copilot devolveu uma resposta vazia.');
	}

	return {
		conversationId: typeof result.conversationId === 'string' ? result.conversationId : undefined,
		text: result.text
	};
}
