import { base } from '$app/paths';
import Dexie, { type EntityTable } from 'dexie';

export type OfficeKind = 'doc' | 'sheet' | 'slides';

export interface OfficeFile {
	id: string;
	kind: OfficeKind;
	title: string;
	content: unknown;
	created: number;
	modified: number;
}

export interface SheetContent {
	cells: Record<string, string>;
}
export interface Slide {
	title: string;
	bullets: string[];
}
export interface SlidesContent {
	slides: Slide[];
}

export const KINDS: Record<
	OfficeKind,
	{ label: string; newLabel: string; icon: string; color: string; ext: string }
> = {
	doc: {
		color: '#00a2e8',
		ext: 'docx',
		icon: `${base}/officify/doc.png`,
		label: 'Documento',
		newLabel: 'Novo documento'
	},
	sheet: {
		color: '#22b14c',
		ext: 'xlsx',
		icon: `${base}/officify/sheet.png`,
		label: 'Folha de cálculo',
		newLabel: 'Nova folha de cálculo'
	},
	slides: {
		color: '#ff7f27',
		ext: 'pptx',
		icon: `${base}/officify/slides.png`,
		label: 'Apresentação',
		newLabel: 'Nova apresentação'
	}
};

class OfficifyDb extends Dexie {
	files!: EntityTable<OfficeFile, 'id'>;
	constructor() {
		super('Officify');
		this.version(1).stores({ files: 'id,kind,modified' });
	}
}
const db = new OfficifyDb();

function defaultContent(kind: OfficeKind): unknown {
	if (kind === 'doc') return '<h1>Documento sem título</h1><p><br></p>';

	if (kind === 'sheet') return { cells: {} } satisfies SheetContent;

	return {
		slides: [{ bullets: ['Subtítulo'], title: 'Título da apresentação' }]
	} satisfies SlidesContent;
}

class OfficeFiles {
	list = $state<OfficeFile[]>([]);
	loaded = $state(false);

	async refresh() {
		this.list = await db.files.orderBy('modified').reverse().toArray();
		this.loaded = true;
	}
	async create(kind: OfficeKind, title?: string, content?: unknown) {
		const now = Date.now();
		const file: OfficeFile = {
			content: content ?? defaultContent(kind),
			created: now,
			id: crypto.randomUUID(),
			kind,
			modified: now,
			title: title ?? `${KINDS[kind].label} sem título`
		};

		await db.files.add(file);
		await this.refresh();

		return file;
	}
	get(id: string) {
		return db.files.get(id);
	}
	async save(id: string, patch: Partial<Pick<OfficeFile, 'title' | 'content'>>) {
		await db.files.update(id, { ...patch, modified: Date.now() });
		await this.refresh();
	}
	async exportAll() {
		return JSON.stringify({ app: 'Officify', files: await db.files.toArray(), version: 1 });
	}
	async importAll(json: string) {
		const data = JSON.parse(json);

		if (data?.app !== 'Officify' || !Array.isArray(data.files)) throw new Error('Ficheiro de cópia inválido');

		await db.files.bulkPut(data.files);
		await this.refresh();

		return data.files.length as number;
	}
	async clear() {
		await db.files.clear();
		await this.refresh();
	}
	async remove(id: string) {
		await db.files.delete(id);
		await this.refresh();
	}
}

export const officeFiles = new OfficeFiles();

/** Each editor is its own app: #/docs/…, #/sheets/…, #/slides/… */
export const APP_SLUG: Record<OfficeKind, string> = { doc: 'docs', sheet: 'sheets', slides: 'slides' };

export function openPath(f: Pick<OfficeFile, 'kind' | 'id'>) {
	return `#/${APP_SLUG[f.kind]}/${f.id}`;
}

export function formatDate(ts: number) {
	return new Date(ts).toLocaleDateString('pt-PT', {
		day: '2-digit',
		month: '2-digit',
		year: 'numeric'
	});
}
