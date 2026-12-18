import { mdToHtml, stripThinking } from './ai';
import { officeFiles, type OfficeKind, type Slide } from './db.svelte';
import { buildDeck } from './formats/deck';
import type { SlideModel } from './formats/model';
import { mdToDeck } from './formats/parse';
import { keyOf } from './sheet-eval';

const uid = () => Math.random().toString(36).slice(2, 10);
const fresh = (s: SlideModel): SlideModel => ({
	...structuredClone(s),
	els: s.els.map((e) => ({ ...structuredClone(e), id: uid() }))
});
/** Detects "cria um documento / folha de cálculo / apresentação" requests written in the chat. */
const VERB = /\b(cri[ae]r?|cria|faz|fazer|gera|gerar|escreve|escrever|elabora|elaborar|prepara|preparar|produz|produzir|monta|montar|create|make|generate|write|build|draft)\b/i;
const NOUNS: [OfficeKind, RegExp][] = [
	['slides', /(apresenta[çc][ãa]o|apresenta[çc][õo]es|powerpoint|pptx?|slides?|diapositivos?|presentation)/i],
	['sheet', /(folha\s+de\s+c[áa]lculo|folhas?\s+de\s+calculo|excel|xlsx?|planilha|spreadsheet|csv)/i],
	['doc', /(documento|ficheiro\s+(?:de\s+)?(?:word|palavra)|arquivo\s+(?:de\s+)?(?:word|palavra)|word|docx?|carta|relat[óo]rio|curr[íi]culo|ata|contrato|document|letter|report|resume|memo|ofício|oficio)/i]
];
const FILEWORD = /\b(ficheiros?|arquivos?|files?)\b/i;
const kindIn = (t: string): OfficeKind | null => {
	for (const [kind, re] of NOUNS) if (re.test(t)) return kind;

	return null;
};

/**
 * Which file the user wants. `history` = earlier user messages (most recent first), used for
 * short follow-ups such as "cria o arquivo" after talking about a presentation.
 */
export function intentOf(userText: string, history: string[] = []): OfficeKind | null {
	if (!VERB.test(userText)) return null;

	const direct = kindIn(userText);

	if (direct) return direct;

	const shortWord = userText.trim().split(/\s+/).length <= 6 && /\b(pa?lavra|pavra)\b/i.test(userText);

	if (shortWord) return 'doc'; // "palavra" = Word

	if (!FILEWORD.test(userText)) return null;

	for (const h of history) {
		const k = kindIn(h);

		if (k) return k;
	}

	return 'doc';
}

const EXAMPLE: Record<OfficeKind, string> = {
	doc: '# Título do documento\n\n## Introdução\nUm parágrafo de texto.\n\n## Desenvolvimento\n- primeiro ponto\n- segundo ponto\n\n## Conclusão\nUm parágrafo final.',
	sheet: '| Produto | Preço | Quantidade |\n|---|---|---|\n| Maçã | 2 | 10 |\n| Pêra | 3 | 5 |',
	slides: '## Título da apresentação\n- subtítulo\n\n## Primeiro tema\n- ideia curta\n- ideia curta\n- ideia curta\n\n## Conclusão\n- resumo'
};

type Msg = { role: string; content: string | { type: string; text?: string }[] };

/** Rewrites the last user message of a file request so even small models answer with the content only. */
export function steerMessages<T extends Msg>(messages: T[]): T[] {
	const texts = messages.map((m) =>
		m.role !== 'user' ? '' : typeof m.content === 'string' ? m.content : m.content.map((p) => p.text ?? '').join(' ')
	);
	const i = messages.map((m) => m.role).lastIndexOf('user');

	if (i < 0) return messages;

	const earlier = texts.slice(0, i).filter(Boolean).reverse();
	const kind = intentOf(texts[i], earlier);

	if (!kind) return messages;

	const source = earlier.find((t) => kindIn(t)) ?? earlier[0];
	const topic = !kindIn(texts[i]) && source ? `\nTema do pedido anterior: ${source}` : '';
	const note =
		`${topic}\n\n[INSTRUÇÕES PARA A RESPOSTA]\n` +
		'Não expliques como se faz. Não escrevas código (Python, etc.) nem passos para usar o Word, Excel ou PowerPoint. ' +
		'Escreve tu o conteúdo final, completo e pronto a usar, em português de Portugal. ' +
		'Começa logo pelo conteúdo, sem introdução e sem despedida.\n' +
		`Usa exatamente este formato (o exemplo é de outro tema; copia só a estrutura):\n${EXAMPLE[kind]}`;
	const m = messages[i];
	const content =
		typeof m.content === 'string'
			? m.content + note
			: m.content.map((p, k, a) => (p.type === 'text' && k === a.map((x) => x.type).lastIndexOf('text') ? { ...p, text: (p.text ?? '') + note } : p));
	const out = [...messages];

	out[i] = { ...m, content } as T;

	return out;
}

/** Keeps only the useful part of the model reply: the biggest code block, or the whole text. */
export function extractBody(reply: string): string {
	const text = stripThinking(reply);
	const blocks = [...text.matchAll(/```([^\n]*)\n([\s\S]*?)```/g)]
		.filter((m) => /^(|text|txt|md|markdown|html|csv)$/i.test(m[1].trim()))
		.map((m) => m[2].trim());

	if (blocks.length) return blocks.sort((a, b) => b.length - a.length)[0];

	return text
		.replace(/```[^\n]*\n?/g, '')
		.replace(/^(claro|com certeza|certo|aqui est[áa]|segue|of course|sure)[^\n]*:\s*\n+/i, '')
		.trim();
}

const firstHeading = (md: string) => md.match(/^\s{0,3}#{1,3}\s+(.+)$/m)?.[1]?.replace(/[*_`]/g, '').trim();

function tableRows(md: string): string[][] {
	const lines = md.split('\n').map((l) => l.trim()).filter(Boolean);
	const piped = lines.filter((l) => l.includes('|'));

	if (piped.length >= 2) {
		return piped
			.filter((l) => !/^\|?[\s:|-]+\|?$/.test(l))
			.map((l) => l.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim().replace(/[*`]/g, '')));
	}

	const sep = [';', '\t', ','].find((s) => lines.filter((l) => l.includes(s)).length >= Math.max(2, lines.length * 0.6));

	return sep ? lines.map((l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''))) : lines.map((l) => [l]);
}

function toSlides(md: string): Slide[] {
	const slides: Slide[] = [];

	for (const raw of md.split('\n')) {
		const l = raw.trim();

		if (!l) continue;

		const h = l.match(/^#{1,3}\s+(.*)/) ?? l.match(/^(?:slide|diapositivo)\s*\d+\s*[:.-]\s*(.*)/i);

		if (h) slides.push({ bullets: [], title: h[1].replace(/[*_`]/g, '').trim() });
		else {
			if (!slides.length) slides.push({ bullets: [], title: 'Apresentação' });

			slides[slides.length - 1].bullets.push(l.replace(/^([-*•]|\d+[.)])\s+/, '').replace(/[*_`]/g, ''));
		}
	}

	return slides.length ? slides : [{ bullets: [], title: 'Apresentação' }];
}

export function buildFile(kind: OfficeKind, reply: string) {
	const md = extractBody(reply);

	if (kind === 'sheet') {
		const cells: Record<string, string> = {};

		tableRows(md).forEach((row, r) => row.forEach((v, c) => v !== '' && (cells[keyOf(r, c)] = v)));

		return { content: { cells }, title: 'Folha gerada pelo assistente' };
	}

	if (kind === 'slides') {
		const spec = mdToDeck(md);
		const deck = buildDeck(spec);

		return { content: { accent: deck.accent, slides: deck.slides.map(fresh), v: 2 }, title: spec.title || toSlides(md)[0].title || 'Apresentação' };
	}

	return { content: mdToHtml(md), title: firstHeading(md) ?? 'Documento gerado pelo assistente' };
}

const KEY = 'Officify.msgfiles';
const read = (): Record<string, string> => {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? '{}');
	} catch {
		return {};
	}
};

export const fileOfMessage = (messageId: string) => read()[messageId] ?? '';

/** Creates the Officify file for a chat reply (once per message) and remembers it. */
export async function createFromReply(messageId: string, kind: OfficeKind, reply: string) {
	const known = fileOfMessage(messageId);

	if (known && (await officeFiles.get(known))) return known;

	const { content, title } = buildFile(kind, reply);
	const file = await officeFiles.create(kind, title, content);

	try {
		localStorage.setItem(KEY, JSON.stringify({ ...read(), [messageId]: file.id }));
	} catch {
		/* storage unavailable */
	}

	return file.id;
}
