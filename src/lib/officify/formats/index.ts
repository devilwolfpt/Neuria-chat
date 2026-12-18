import { buildDeck } from './deck';
import { docxFile } from './docx';
import type { Block, BookModel, DocModel, SlideModel, SlideSpec } from './model';
import { mdToBook, mdToDeck, mdToDoc } from './parse';
import { pptxFile } from './pptx';
import { xlsxFile } from './xlsx';

export type FileKind = 'doc' | 'sheet' | 'slides';
export interface BuiltFile { bytes: Uint8Array; ext: 'docx' | 'xlsx' | 'pptx'; mime: string }

const MIME = {
	docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
	xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
} as const;

/** Markdown / CSV written by the model -> real .docx / .xlsx / .pptx */
export function fromMarkdown(kind: FileKind, md: string, accent?: string): BuiltFile {
	if (kind === 'sheet') return { bytes: xlsxFile(mdToBook(md, accent)), ext: 'xlsx', mime: MIME.xlsx };

	if (kind === 'slides') return { bytes: pptxFile(buildDeck(mdToDeck(md, accent))), ext: 'pptx', mime: MIME.pptx };

	return { bytes: docxFile(mdToDoc(md, accent)), ext: 'docx', mime: MIME.docx };
}

const colIndex = (s: string) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** What the editors store (HTML / cells / slides) -> real files */
export function fromStored(kind: FileKind, title: string, content: unknown): BuiltFile {
	if (kind === 'sheet') {
		const cells = (content as { cells?: Record<string, string> })?.cells ?? {};

		let maxC = 0, maxR = 0;

		const parsed = Object.entries(cells).map(([k, v]) => {
			const m = k.match(/^([A-Z]+)(\d+)$/);
			const c = m ? colIndex(m[1]) : 0, r = m ? Number(m[2]) - 1 : 0;

			maxR = Math.max(maxR, r); maxC = Math.max(maxC, c);

			return { c, r, v: String(v ?? '') };
		});
		const rows = Array.from({ length: maxR + 1 }, () => Array<string>(maxC + 1).fill(''));

		for (const { c, r, v } of parsed) rows[r][c] = v;
		const book: BookModel = { sheets: [{ freeze: true, name: 'Folha1', rows: rows.length ? rows : [['']] }], title };

		return { bytes: xlsxFile(book), ext: 'xlsx', mime: MIME.xlsx };
	}

	if (kind === 'slides') {
		const v2 = content as { v?: number; accent?: string; slides?: SlideModel[] };

		if (v2?.v === 2 && Array.isArray(v2.slides)) return { bytes: pptxFile({ accent: v2.accent ?? '2B5FD9', slides: v2.slides, title }), ext: 'pptx', mime: MIME.pptx };

		const slides = (content as { slides?: { title: string; bullets: string[] }[] })?.slides ?? [];
		const specs: SlideSpec[] = slides.map((s, i) => ({
			bullets: i === 0 ? undefined : s.bullets,
			layout: i === 0 ? 'title' : 'bullets',
			subtitle: i === 0 ? s.bullets?.[0] : undefined,
			title: s.title
		}));

		return { bytes: pptxFile(buildDeck({ slides: specs.length ? specs : [{ layout: 'title', title }], title })), ext: 'pptx', mime: MIME.pptx };
	}

	return { bytes: docxFile(htmlToDoc(title, String(content ?? ''))), ext: 'docx', mime: MIME.docx };
}

function htmlToDoc(title: string, html: string): DocModel {
	const dom = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
	const blocks: Block[] = [];
	const txt = (e: Element) => (e.textContent ?? '').replace(/\s+/g, ' ').trim();
	const walk = (parent: Element) => {
		for (const el of Array.from(parent.children)) {
			const tag = el.tagName.toLowerCase();

			if (/^h[1-6]$/.test(tag)) blocks.push({ level: Math.min(3, Number(tag[1])) as 1 | 2 | 3, text: txt(el), type: 'heading' });
			else if (tag === 'ul' || tag === 'ol') blocks.push({ items: Array.from(el.querySelectorAll(':scope > li')).map(txt), ordered: tag === 'ol', type: 'list' });
			else if (tag === 'table') blocks.push({ header: true, rows: Array.from(el.querySelectorAll('tr')).map((tr) => Array.from(tr.querySelectorAll('th,td')).map(txt)), type: 'table' });
			else if (tag === 'blockquote') blocks.push({ text: txt(el), type: 'quote' });
			else if (tag === 'hr') blocks.push({ type: 'pagebreak' });
			else if (tag === 'div' || tag === 'section') walk(el);
			else if (txt(el)) blocks.push({ text: txt(el), type: 'paragraph' });
		}
	};

	walk(dom.body);

	if (!blocks.length && dom.body.textContent?.trim()) blocks.push({ text: dom.body.textContent.trim(), type: 'paragraph' });

	return { blocks, title };
}

export function downloadFile(name: string, f: BuiltFile) {
	const safe = (name || 'ficheiro').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'ficheiro';
	const a = document.createElement('a');

	a.href = URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: f.mime }));
	a.download = `${safe}.${f.ext}`;
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
