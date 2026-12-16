import {
	buildOnlineCopilotMessage,
	ONLINE_COPILOT_MESSAGE_LIMIT,
	requestOnlineCopilot,
	withOnlineCopilotModel
} from '$lib/neuria/online-copilot';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('withOnlineCopilotModel', () => {
	it('adds the online Copilot ahead of bridge models without duplicating it', () => {
		const localModel = {
			capabilities: ['chat'],
			id: 'ollama/qwen',
			model: 'ollama/qwen',
			name: 'Qwen'
		};

		expect(withOnlineCopilotModel([localModel]).map((option) => option.model)).toEqual([
			'cloud/bing-copilot',
			'ollama/qwen'
		]);
		expect(withOnlineCopilotModel([localModel, withOnlineCopilotModel([])[0]])).toHaveLength(2);
	});
});

describe('buildOnlineCopilotMessage', () => {
	it('preserves system instructions and the latest user request with a session', () => {
		expect(
			buildOnlineCopilotMessage(
				[
					{ content: 'Responde em português.', role: 'system' },
					{ content: 'Pergunta anterior', role: 'user' },
					{ content: 'Resposta anterior', role: 'assistant' },
					{ content: 'Pedido atual', role: 'user' }
				],
				true
			)
		).toBe('Responde em português.\n\nPedido atual');
	});

	it('limits first-turn history without truncating the current request', () => {
		const message = buildOnlineCopilotMessage(
			[
				{ content: 'Instruções', role: 'system' },
				{ content: `antigo ${'x'.repeat(5000)}`, role: 'user' },
				{ content: 'Pedido atual', role: 'user' }
			],
			false
		);

		expect(message.length).toBeLessThanOrEqual(ONLINE_COPILOT_MESSAGE_LIMIT);
		expect(message).toContain('Instruções');
		expect(message).toContain('Pedido atual');
		expect(message).not.toContain('antigo');
	});

	it('rejects instructions and a user prompt that exceed the service limit', () => {
		expect(() =>
			buildOnlineCopilotMessage(
				[
					{ content: 'x'.repeat(ONLINE_COPILOT_MESSAGE_LIMIT), role: 'system' },
					{ content: 'Pedido', role: 'user' }
				],
				true
			)
		).toThrow(/4000 caracteres/);
	});

	it('rejects multimedia attachments instead of silently dropping them', () => {
		expect(() =>
			buildOnlineCopilotMessage(
				[
					{
						content: [{ text: 'Analisa isto' }, { text: undefined, type: 'image_url' }],
						role: 'user'
					}
				],
				false
			)
		).toThrow(/só aceita texto/);
	});
});

describe('requestOnlineCopilot', () => {
	it('sends the prompt and server-side conversation id to the Office endpoint', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			new Response(JSON.stringify({ conversationId: 'session-123', text: 'Olá', type: 'done' }), {
				headers: { 'Content-Type': 'application/json' },
				status: 200
			})
		);

		vi.stubGlobal('fetch', fetchMock);

		await expect(requestOnlineCopilot('Pergunta', 'session-123')).resolves.toEqual({
			conversationId: 'session-123',
			text: 'Olá'
		});
		expect(fetchMock).toHaveBeenCalledWith(
			'https://area-way-search.netlify.app/api/office-copilot',
			expect.objectContaining({
				method: 'POST'
			})
		);
		expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
			conversationId: 'session-123',
			message: 'Pergunta'
		});
	});
});
