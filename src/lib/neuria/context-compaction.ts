export const CONTEXT_MARKER = '#context!#&';

export interface CloudSourceItem {
	title?: string;
	label?: string;
	url: string;
	domain?: string;
}

export interface CopilotConversationTokens {
	conversationId: string;
	impressionId: string;
	etag: string;
}

export interface ConversationNeuriaMeta {
	lastModel: string | null;
	turnsSinceCompaction: number;
	compactedContext: string;
	compactedAt: number;
	compactedByModel: string;
	cloudSessions: Record<
		string,
		{
			conversationId?: string;
			conversation?: CopilotConversationTokens;
		}
	>;
	messageSources: Record<string, CloudSourceItem[]>;
}

const META_PREFIX = 'neuria.convmeta.';

function emptyMeta(): ConversationNeuriaMeta {
	return {
		cloudSessions: {},
		compactedAt: 0,
		compactedByModel: '',
		compactedContext: '',
		lastModel: null,
		messageSources: {},
		turnsSinceCompaction: 0
	};
}

export function getConvMeta(convId: string): ConversationNeuriaMeta {
	if (!convId || typeof localStorage === 'undefined') return emptyMeta();

	try {
		const raw = JSON.parse(localStorage.getItem(META_PREFIX + convId) || '{}');

		return {
			...emptyMeta(),
			...raw,
			cloudSessions: raw.cloudSessions && typeof raw.cloudSessions === 'object' ? raw.cloudSessions : {},
			messageSources: raw.messageSources && typeof raw.messageSources === 'object' ? raw.messageSources : {}
		};
	} catch {
		return emptyMeta();
	}
}

export function saveConvMeta(convId: string, meta: ConversationNeuriaMeta): void {
	if (!convId || typeof localStorage === 'undefined') return;

	try {
		localStorage.setItem(META_PREFIX + convId, JSON.stringify(meta));
	} catch {}
}

export function updateConvMeta(
	convId: string,
	updater: (prev: ConversationNeuriaMeta) => ConversationNeuriaMeta
): ConversationNeuriaMeta {
	const next = updater(getConvMeta(convId));

	saveConvMeta(convId, next);

	return next;
}

/**
 * Extracts `#context!#& ... #context!#&` from model output.
 * Strips the marker block(s) from the visible answer so the user only sees the clean reply.
 */
export function parseCompactedContext(rawText: string): {
	cleanText: string;
	compactedContext: string;
	hasContext: boolean;
} {
	const text = String(rawText || '');
	const escaped = CONTEXT_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const fullRegex = new RegExp(`${escaped}([\\s\\S]*?)${escaped}`, 'g');
	const extracted: string[] = [];

	let cleanText = text.replace(fullRegex, (_, inner: string) => {
		const trimmed = String(inner || '').trim();

		if (trimmed) extracted.push(trimmed);

		return '';
	});

	// While streaming: hide an unclosed leading/trailing `#context!#&...` block until it closes
	const openIdx = cleanText.indexOf(CONTEXT_MARKER);

	if (openIdx !== -1) {
		cleanText = cleanText.slice(0, openIdx).trimEnd();
	}

	cleanText = cleanText.replace(/^\s*\n+/, '').trim();

	return {
		cleanText,
		compactedContext: extracted.join('\n\n').trim(),
		hasContext: extracted.length > 0
	};
}

export type CompactionReason = 'model-switch' | 'periodic-5' | null;

export function shouldCompactContext(
	convId: string,
	targetModel: string,
	existingMessageCount: number
): { needed: boolean; reason: CompactionReason; meta: ConversationNeuriaMeta } {
	const meta = getConvMeta(convId);

	if (existingMessageCount > 0 && meta.lastModel && targetModel && meta.lastModel !== targetModel) {
		return { meta, needed: true, reason: 'model-switch' };
	}

	// Every 5th assistant response (turnsSinceCompaction reaches 4 before the 5th answer completes)
	if (existingMessageCount > 0 && meta.turnsSinceCompaction >= 4) {
		return { meta, needed: true, reason: 'periodic-5' };
	}

	return { meta, needed: false, reason: null };
}

export function buildCompactionInstruction(reason: CompactionReason, previousContext?: string): string {
	const prev = previousContext?.trim()
		? `\nContexto compactado anterior a preservar/atualizar:\n${previousContext.trim()}\n`
		: '';
	const why =
		reason === 'model-switch'
			? 'O utilizador mudou para este modelo a meio da conversa.'
			: 'Atingimos a marca periódica de 5 respostas na conversa.';

	return (
		`[INSTRUÇÃO DE COMPACTAÇÃO DE CONTEXTO]\n` +
		`${why} Antes de responderes ao pedido atual:\n` +
		`1. Resume de forma densa e fiel todas as informações importantes, factos, decisões e preferências do histórico acima.\n` +
		`2. Coloca esse resumo EXCLUSIVAMENTE entre os delimitadores exatos ${CONTEXT_MARKER} e ${CONTEXT_MARKER} (exemplo: ${CONTEXT_MARKER} Pedido de ajuda para escolher um gelado. - Aconselhei gelado de morango. ${CONTEXT_MARKER}).\n` +
		`3. Logo após o segundo ${CONTEXT_MARKER}, dá a tua resposta normal e completa ao pedido atual do utilizador.` +
		prev
	);
}
