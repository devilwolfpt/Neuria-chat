import {
	type CloudSourceItem,
	type CopilotConversationTokens,
	updateConvMeta
} from './context-compaction';
import { goto } from '$app/navigation';
import { MessageRole } from '$lib/enums';
import { DatabaseService } from '$lib/services/database.service';
import { RouterService } from '$lib/services/router.service';
import { chatStore } from '$lib/stores/chat.svelte';
import { conversationsStore } from '$lib/stores/conversations.svelte';
import { modelsStore } from '$lib/stores/models.svelte';

export interface AreaWayHandoffMessage {
	role: 'user' | 'assistant';
	text: string;
	sources?: CloudSourceItem[];
}

export interface AreaWayHandoffPayload {
	provider?: 'copilot' | 'google' | 'gemini' | 'chatgpt' | string;
	query?: string;
	autoSend?: boolean;
	conversation?: CopilotConversationTokens | null;
	conversationId?: string | null;
	messages?: AreaWayHandoffMessage[];
	sources?: CloudSourceItem[];
}

export function mapAreaWayProviderToModel(provider?: string): string {
	switch (provider) {
		case 'google':
			return 'cloud/google-ai-mode';
		case 'gemini':
			return 'cloud/gemini-web';
		case 'chatgpt':
			return 'cloud/chatgpt-web';
		case 'copilot':
		default:
			return 'cloud/bing-copilot';
	}
}

function decodeBase64Utf8(b64: string): string {
	const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
	const bytes = new Uint8Array(bin.length);

	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

	return new TextDecoder().decode(bytes);
}

const IMPORTED_KEY = 'neuria.areaway.imported';
const inflightImports = new Map<string, Promise<string | null>>();
const autoSendStarted = new Set<string>();

interface StoredImport {
	fp?: string;
	convId?: string;
	autoSent?: boolean;
}

function getStoredImportState(): StoredImport | null {
	try {
		const raw = sessionStorage.getItem(IMPORTED_KEY);

		if (!raw) return null;

		return JSON.parse(raw) as StoredImport;
	} catch {
		return null;
	}
}

function getStoredImport(fingerprint: string): string | null {
	const stored = getStoredImportState();

	return stored?.fp === fingerprint && stored.convId ? stored.convId : null;
}

function saveStoredImport(fingerprint: string, convId: string, autoSent = false): boolean {
	try {
		sessionStorage.setItem(IMPORTED_KEY, JSON.stringify({ autoSent, convId, fp: fingerprint }));

		return true;
	} catch {
		// Storage may be unavailable in private browsing contexts.
	}

	return false;
}

async function navigateToImportedChat(convId: string, modelId: string): Promise<void> {
	await conversationsStore.loadConversations();

	if (!(await conversationsStore.loadConversation(convId))) {
		throw new Error('Não foi possível carregar a conversa importada do AreaWay.');
	}

	const targetHash = RouterService.chat(convId);

	try {
		await goto(targetHash);
	} catch (error) {
		console.warn('Falha ao navegar para a conversa importada do AreaWay:', error);
	}

	if (!window.location.hash.includes(`/chat/${convId}`)) {
		window.location.hash = targetHash;
	}

	await modelsStore.fetch().catch((error) => {
		console.warn('Falha ao atualizar os modelos antes do envio do AreaWay:', error);
	});
	const targetOpt = modelsStore.models.find((m) => m.id === modelId || m.model === modelId);

	if (targetOpt) {
		await modelsStore.selectModelById(targetOpt.id);
	} else {
		modelsStore.selectedModelId = modelId;
		modelsStore.selectedModelName = modelId;
	}
}

async function sendAutomaticQuery(
	fingerprint: string,
	convId: string,
	query: string
): Promise<void> {
	const stored = getStoredImportState();

	if (
		!query ||
		(stored?.fp === fingerprint && stored.autoSent) ||
		autoSendStarted.has(fingerprint)
	) {
		return;
	}

	autoSendStarted.add(fingerprint);

	if (!saveStoredImport(fingerprint, convId, true)) {
		throw new Error('Não foi possível evitar o reenvio automático desta pergunta.');
	}

	await chatStore.sendMessage(query);
}

export async function importAreaWayHandoff(payload: AreaWayHandoffPayload): Promise<string | null> {
	if (!payload || typeof payload !== 'object') return null;

	const msgs = Array.isArray(payload.messages)
		? payload.messages.filter((m) => m && m.text?.trim())
		: [];
	const query = String(payload.query || msgs[0]?.text || 'Conversa do AreaWay').trim();

	if (!msgs.length && !query) return null;

	if (payload.autoSend && !String(payload.query || '').trim()) {
		throw new Error('O handoff automático não contém uma pergunta para enviar.');
	}

	const fingerprint = JSON.stringify({
		c: payload.conversationId || payload.conversation?.conversationId || '',
		n: msgs.length,
		p: payload.provider,
		q: query
	});
	const existing = inflightImports.get(fingerprint);

	if (existing) return existing;

	const modelId = mapAreaWayProviderToModel(payload.provider);
	const storedConvId = getStoredImport(fingerprint);

	if (storedConvId) {
		const conv = await DatabaseService.getConversation(storedConvId).catch(() => null);

		if (conv) {
			await navigateToImportedChat(conv.id, modelId);

			if (payload.autoSend) await sendAutomaticQuery(fingerprint, conv.id, query);

			return conv.id;
		}
	}

	const task = (async (): Promise<string | null> => {
		const title = query.slice(0, 60) || 'Conversa AreaWay';
		const conv = await DatabaseService.createConversation(title);

		saveStoredImport(fingerprint, conv.id);

		let parentId = await DatabaseService.createRootMessage(conv.id);

		const sourceMap: Record<string, CloudSourceItem[]> = {};
		const itemsToInsert: AreaWayHandoffMessage[] = msgs.length
			? msgs
			: [{ role: 'user', text: query }];

		if (payload.autoSend) {
			let lastQuestionIndex = -1;

			for (let i = itemsToInsert.length - 1; i >= 0; i--) {
				if (itemsToInsert[i].role === 'user' && itemsToInsert[i].text.trim() === query) {
					lastQuestionIndex = i;

					break;
				}
			}

			if (lastQuestionIndex >= 0) itemsToInsert.splice(lastQuestionIndex, 1);
		}

		for (let i = 0; i < itemsToInsert.length; i++) {
			const item = itemsToInsert[i];
			const role = item.role === 'assistant' ? MessageRole.ASSISTANT : MessageRole.USER;
			const created = await DatabaseService.createMessageBranch(
				{
					children: [],
					content: item.text,
					convId: conv.id,
					model: role === MessageRole.ASSISTANT ? modelId : null,
					role,
					thinking: '',
					timestamp: Date.now() + i,
					toolCalls: '',
					type: 'text'
				},
				parentId
			);

			parentId = created.id;
			const srcs = item.sources?.length
				? item.sources
				: i === itemsToInsert.length - 1
					? payload.sources
					: undefined;

			if (role === MessageRole.ASSISTANT && srcs?.length) {
				sourceMap[created.id] = srcs;
			}
		}

		await DatabaseService.updateConversation(conv.id, {
			currNode: parentId,
			lastModified: Date.now()
		});

		updateConvMeta(conv.id, (prev) => ({
			...prev,
			cloudSessions: {
				...prev.cloudSessions,
				[modelId]: {
					conversation: payload.conversation || undefined,
					conversationId:
						payload.conversationId || payload.conversation?.conversationId || undefined
				}
			},
			lastModel: modelId,
			messageSources: { ...prev.messageSources, ...sourceMap },
			turnsSinceCompaction: itemsToInsert.filter((m) => m.role === 'assistant').length % 5
		}));

		await navigateToImportedChat(conv.id, modelId);

		if (payload.autoSend) await sendAutomaticQuery(fingerprint, conv.id, query);

		return conv.id;
	})();

	inflightImports.set(fingerprint, task);
	try {
		return await task;
	} finally {
		inflightImports.delete(fingerprint);
	}
}

export function installAreaWayHandoffListener(
	onImported?: (convId: string) => void,
	onError?: (error: unknown) => void
): () => void {
	if (typeof window === 'undefined') return () => {};

	const handlePayload = async (payload: AreaWayHandoffPayload) => {
		try {
			const id = await importAreaWayHandoff(payload);

			if (id) onImported?.(id);
		} catch (error) {
			console.error('Falha ao processar handoff AreaWay:', error);
			onError?.(error);
		}
	};
	const onMessage = (event: MessageEvent) => {
		const data = event.data;

		if (!data || typeof data !== 'object') return;

		if (data.type === 'areaway:handoff' && data.payload) {
			void handlePayload(data.payload as AreaWayHandoffPayload);
		}
	};

	window.addEventListener('message', onMessage);

	let bc: BroadcastChannel | null = null;

	if (typeof BroadcastChannel !== 'undefined') {
		bc = new BroadcastChannel('areaway-ai-bridge');
		bc.onmessage = (event) => {
			if (event.data?.type === 'areaway:handoff' && event.data.payload) {
				void handlePayload(event.data.payload as AreaWayHandoffPayload);
			}
		};
		bc.postMessage({ type: 'neuria:ready' });
	}

	// Notify opener (e.g. AreaWay Search tab) that we are ready to receive chat history
	if (window.opener) {
		try {
			window.opener.postMessage({ type: 'neuria:ready' }, '*');
		} catch (error) {
			console.warn('Falha ao notificar a janela de origem do AreaWay:', error);
		}
	}

	// Support #handoff=<base64url> or ?aw_handoff=<base64url>
	const readHashHandoff = () => {
		try {
			const hash = window.location.hash || '';
			const m = hash.match(/handoff=([^&]+)/);
			const params = new URLSearchParams(window.location.search);
			const raw = m?.[1] || params.get('aw_handoff');

			if (raw) {
				const parsed = JSON.parse(
					decodeBase64Utf8(decodeURIComponent(raw))
				) as AreaWayHandoffPayload;

				void handlePayload(parsed);
			}
		} catch (e) {
			console.warn('Falha ao ler handoff AreaWay do URL:', e);
		}
	};

	readHashHandoff();
	window.addEventListener('hashchange', readHashHandoff);

	return () => {
		window.removeEventListener('message', onMessage);
		window.removeEventListener('hashchange', readHashHandoff);
		bc?.close();
	};
}
