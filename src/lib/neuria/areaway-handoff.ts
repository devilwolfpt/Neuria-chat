import { goto } from '$app/navigation';
import { MessageRole } from '$lib/enums';
import { DatabaseService } from '$lib/services/database.service';
import { RouterService } from '$lib/services/router.service';
import { conversationsStore } from '$lib/stores/conversations.svelte';
import { modelsStore } from '$lib/stores/models.svelte';
import { updateConvMeta, type CloudSourceItem, type CopilotConversationTokens } from './context-compaction';

export interface AreaWayHandoffMessage {
	role: 'user' | 'assistant';
	text: string;
	sources?: CloudSourceItem[];
}

export interface AreaWayHandoffPayload {
	provider?: 'copilot' | 'google' | 'gemini' | 'chatgpt' | string;
	query?: string;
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

function getStoredImport(fingerprint: string): string | null {
	try {
		const raw = sessionStorage.getItem(IMPORTED_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as { fp?: string; convId?: string };
		return parsed?.fp === fingerprint && parsed?.convId ? parsed.convId : null;
	} catch {
		return null;
	}
}

function saveStoredImport(fingerprint: string, convId: string): void {
	try {
		sessionStorage.setItem(IMPORTED_KEY, JSON.stringify({ fp: fingerprint, convId }));
	} catch {}
}

async function navigateToImportedChat(convId: string, modelId: string): Promise<void> {
	await conversationsStore.loadConversations();
	await conversationsStore.loadConversation(convId).catch(() => {});

	const targetHash = RouterService.chat(convId);
	try {
		await goto(targetHash);
	} catch {}
	if (!window.location.hash.includes(`/chat/${convId}`)) {
		window.location.hash = targetHash;
	}

	void (async () => {
		await modelsStore.fetch().catch(() => {});
		const targetOpt = modelsStore.models.find((m) => m.id === modelId || m.model === modelId);
		if (targetOpt) {
			await modelsStore.selectModelById(targetOpt.id).catch(() => {});
		} else {
			modelsStore.selectedModelId = modelId;
			modelsStore.selectedModelName = modelId;
		}
	})();
}

export async function importAreaWayHandoff(payload: AreaWayHandoffPayload): Promise<string | null> {
	if (!payload || typeof payload !== 'object') return null;
	const msgs = Array.isArray(payload.messages) ? payload.messages.filter((m) => m && m.text?.trim()) : [];
	const query = String(payload.query || msgs[0]?.text || 'Conversa do AreaWay').trim();
	if (!msgs.length && !query) return null;

	const fingerprint = JSON.stringify({
		p: payload.provider,
		q: query,
		c: payload.conversationId || payload.conversation?.conversationId || '',
		n: msgs.length
	});

	const existing = inflightImports.get(fingerprint);
	if (existing) return existing;

	const modelId = mapAreaWayProviderToModel(payload.provider);
	const storedConvId = getStoredImport(fingerprint);
	if (storedConvId) {
		const conv = await DatabaseService.getConversation(storedConvId).catch(() => null);
		if (conv) {
			await navigateToImportedChat(conv.id, modelId);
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

		for (let i = 0; i < itemsToInsert.length; i++) {
			const item = itemsToInsert[i];
			const role = item.role === 'assistant' ? MessageRole.ASSISTANT : MessageRole.USER;
			const created = await DatabaseService.createMessageBranch(
				{
					convId: conv.id,
					type: 'text',
					timestamp: Date.now() + i,
					role,
					content: item.text,
					thinking: '',
					toolCalls: '',
					children: [],
					model: role === MessageRole.ASSISTANT ? modelId : null
				},
				parentId
			);
			parentId = created.id;
			const srcs = item.sources?.length ? item.sources : i === itemsToInsert.length - 1 ? payload.sources : undefined;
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
			lastModel: modelId,
			turnsSinceCompaction: itemsToInsert.filter((m) => m.role === 'assistant').length % 5,
			cloudSessions: {
				...prev.cloudSessions,
				[modelId]: {
					conversationId: payload.conversationId || payload.conversation?.conversationId || undefined,
					conversation: payload.conversation || undefined
				}
			},
			messageSources: { ...prev.messageSources, ...sourceMap }
		}));

		await navigateToImportedChat(conv.id, modelId);
		return conv.id;
	})();

	inflightImports.set(fingerprint, task);
	try {
		return await task;
	} finally {
		inflightImports.delete(fingerprint);
	}
}

export function installAreaWayHandoffListener(onImported?: (convId: string) => void): () => void {
	if (typeof window === 'undefined') return () => {};

	const handlePayload = async (payload: AreaWayHandoffPayload) => {
		const id = await importAreaWayHandoff(payload);
		if (id) onImported?.(id);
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
		} catch {}
	}

	// Support #handoff=<base64url> or ?aw_handoff=<base64url>
	const readHashHandoff = () => {
		try {
			const hash = window.location.hash || '';
			const m = hash.match(/handoff=([^&]+)/);
			const params = new URLSearchParams(window.location.search);
			const raw = m?.[1] || params.get('aw_handoff');
			if (raw) {
				const parsed = JSON.parse(decodeBase64Utf8(decodeURIComponent(raw))) as AreaWayHandoffPayload;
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
