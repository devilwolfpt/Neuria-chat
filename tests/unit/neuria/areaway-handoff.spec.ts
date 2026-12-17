import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	chatSendMessage: vi.fn(),
	createConversation: vi.fn(),
	createMessageBranch: vi.fn(),
	createRootMessage: vi.fn(),
	getConversation: vi.fn(),
	goto: vi.fn(),
	loadConversation: vi.fn(),
	loadConversations: vi.fn(),
	modelsFetch: vi.fn(),
	modelsSelect: vi.fn(),
	updateConversation: vi.fn(),
	updateConvMeta: vi.fn()
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('$lib/enums', () => ({
	MessageRole: { ASSISTANT: 'assistant', USER: 'user' }
}));
vi.mock('$lib/services/database.service', () => ({
	DatabaseService: {
		createConversation: mocks.createConversation,
		createMessageBranch: mocks.createMessageBranch,
		createRootMessage: mocks.createRootMessage,
		getConversation: mocks.getConversation,
		updateConversation: mocks.updateConversation
	}
}));
vi.mock('$lib/services/router.service', () => ({
	RouterService: { chat: (id: string) => `#/chat/${id}` }
}));
vi.mock('$lib/stores/chat.svelte', () => ({
	chatStore: { sendMessage: mocks.chatSendMessage }
}));
vi.mock('$lib/stores/conversations.svelte', () => ({
	conversationsStore: {
		loadConversation: mocks.loadConversation,
		loadConversations: mocks.loadConversations
	}
}));
vi.mock('$lib/stores/models.svelte', () => ({
	modelsStore: {
		fetch: mocks.modelsFetch,
		models: [{ id: 'cloud/gemini-web', model: 'cloud/gemini-web' }],
		selectedModelId: null,
		selectedModelName: null,
		selectModelById: mocks.modelsSelect
	}
}));
vi.mock('$lib/neuria/context-compaction', () => ({
	updateConvMeta: mocks.updateConvMeta
}));

import { importAreaWayHandoff } from '$lib/neuria/areaway-handoff';

describe('Area Way automatic handoff', () => {
	const question = 'Qual é a capital de Portugal?';

	beforeEach(() => {
		vi.clearAllMocks();
		const values = new Map<string, string>();

		vi.stubGlobal('sessionStorage', {
			getItem: vi.fn((key: string) => values.get(key) ?? null),
			setItem: vi.fn((key: string, value: string) => values.set(key, value))
		});
		vi.stubGlobal('window', { location: { hash: '' } });

		mocks.chatSendMessage.mockResolvedValue(undefined);
		mocks.createConversation.mockResolvedValue({ id: 'conv-1' });
		mocks.createMessageBranch.mockResolvedValue({ id: 'message-1' });
		mocks.createRootMessage.mockResolvedValue('root-1');
		mocks.getConversation.mockResolvedValue({ id: 'conv-1' });
		mocks.goto.mockResolvedValue(undefined);
		mocks.loadConversation.mockResolvedValue(true);
		mocks.loadConversations.mockResolvedValue(undefined);
		mocks.modelsFetch.mockResolvedValue(undefined);
		mocks.modelsSelect.mockResolvedValue(undefined);
		mocks.updateConversation.mockResolvedValue(undefined);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('sends the imported question once without duplicating it in the transcript', async () => {
		const payload = {
			autoSend: true,
			messages: [{ role: 'user' as const, text: question }],
			provider: 'gemini',
			query: question
		};

		await expect(importAreaWayHandoff(payload)).resolves.toBe('conv-1');
		await expect(importAreaWayHandoff(payload)).resolves.toBe('conv-1');

		expect(mocks.createMessageBranch).not.toHaveBeenCalled();
		expect(mocks.chatSendMessage).toHaveBeenCalledTimes(1);
		expect(mocks.chatSendMessage).toHaveBeenCalledWith(question);
		expect(mocks.modelsSelect).toHaveBeenCalledWith('cloud/gemini-web');
	});

	it('keeps handoffs without autoSend as an import-only operation', async () => {
		await importAreaWayHandoff({
			messages: [{ role: 'user', text: question }],
			provider: 'gemini',
			query: question
		});

		expect(mocks.createMessageBranch).toHaveBeenCalledTimes(1);
		expect(mocks.chatSendMessage).not.toHaveBeenCalled();
	});
});
