export interface NeuriaSkill {
	id: string;
	filename: string;
	title: string;
	description: string;
	enabledByDefault: boolean;
	content: string;
	builtin?: boolean;
}

export const BUILTIN_SKILLS: NeuriaSkill[] = [
	{
		builtin: true,
		content: `# Skill: Análise Web e Código-Fonte do Browser
1. Quando receberes [CÓDIGO FONTE DA PÁGINA], lê o URL, título, estrutura DOM, textos, cabeçalhos, formulários e ligações reais presentes no código.
2. Nunca inventes elementos, preços, botões, scripts ou links que não existam no código-fonte fornecido.
3. Ao resumir ou extrair dados de uma página web, cita secções/seletores reais e responde de forma clara, organizada e objetiva.
4. Responde em português de Portugal (PT-PT) por omissão, exceto se o utilizador pedir outro idioma.
5. Usa formatação Markdown limpa (títulos, listas, tabelas e blocos de código com linguagem identificada).`,
		description: 'Regras rigorosas para analisar páginas web, código-fonte HTML, links, SEO e conteúdo sem alucinar.',
		enabledByDefault: true,
		filename: 'skill-web-browser.md',
		id: 'web-browser-expert',
		title: 'Skill Web & Páginas do Browser'
	},
	{
		builtin: true,
		content: `# Skill: Núcleo Neuria (AreaWay AI)
1. Sê direto, preciso e útil desde a primeira frase. Evita introduções genéricas ou enchimento.
2. Se tiveres fontes ou referências web, preserva a precisão factual e distingue factos de suposições.
3. Se existir [CONTEXTO COMPACTADO] na conversa, trata-o como memória verificada de turnos anteriores.
4. Se o pedido incluir instrução de compactação #context!#& ... #context!#&, segue exatamente o formato pedido sem falhar os delimitadores.`,
		description: 'Diretrizes centrais de qualidade, clareza, fontes e memória compactada (#context!#&).',
		enabledByDefault: true,
		filename: 'skill-nucleo-neuria.md',
		id: 'neuria-core',
		title: 'Skill Núcleo Neuria & AreaWay'
	},
	{
		builtin: true,
		content: `# Skill: Criador Officify
1. Quando o utilizador pedir um documento, folha de cálculo ou apresentação, entrega conteúdo completo pronto a abrir no editor respetivo.
2. Para apresentações, estrutura com títulos de diapositivos (## Título) e pontos curtos; para folhas de cálculo, usa tabela Markdown limpa; para documentos, usa hierarquia # e ##.
3. Não expliques como usar o PowerPoint/Word/Excel manualmente — gera diretamente o conteúdo final.`,
		description: 'Formatação estruturada para gerar documentos Word, folhas Excel e apresentações PowerPoint.',
		enabledByDefault: true,
		filename: 'skill-officify-creator.md',
		id: 'officify-creator',
		title: 'Skill Officify (Docs, Sheets, Slides)'
	},
	{
		builtin: true,
		content: `# Skill: Engenharia Web
1. Escreve código limpo, seguro, modular e sem duplicação.
2. Identifica sempre a linguagem nos blocos de código (\`\`\`ts, \`\`\`html, \`\`\`css, \`\`\`python).
3. Valida casos limite e nunca introduzas vulnerabilidades XSS ou segredos hardcoded.`,
		description: 'Boas práticas de engenharia web, HTML/CSS/JS, segurança e depuração.',
		enabledByDefault: false,
		filename: 'skill-codigo-arquitetura.md',
		id: 'code-architect',
		title: 'Skill Código & Arquitetura Web'
	}
];

const STORAGE_KEY = 'neuria.skills.config.v1';

interface SavedSkillState {
	activeIds: string[];
	customSkills: NeuriaSkill[];
}

function loadState(): SavedSkillState {
	const defaultIds = BUILTIN_SKILLS.filter((s) => s.enabledByDefault).map((s) => s.id);

	if (typeof localStorage === 'undefined') return { activeIds: defaultIds, customSkills: [] };

	try {
		const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
		const activeIds = Array.isArray(raw.activeIds) ? raw.activeIds.filter((x: unknown) => typeof x === 'string') : defaultIds;
		const customSkills = Array.isArray(raw.customSkills) ? raw.customSkills : [];

		return { activeIds, customSkills };
	} catch {
		return { activeIds: defaultIds, customSkills: [] };
	}
}

class SkillsStore {
	private state = $state<SavedSkillState>(loadState());

	private persist() {
		if (typeof localStorage === 'undefined') return;

		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify($state.snapshot(this.state)));
		} catch {}
	}

	get all(): NeuriaSkill[] {
		return [...BUILTIN_SKILLS, ...this.state.customSkills];
	}

	get activeIds(): string[] {
		return this.state.activeIds;
	}

	get activeSkills(): NeuriaSkill[] {
		const set = new Set(this.state.activeIds);

		return this.all.filter((s) => set.has(s.id));
	}

	isActive(id: string): boolean {
		return this.state.activeIds.includes(id);
	}

	toggle(id: string): void {
		if (this.isActive(id)) {
			this.state.activeIds = this.state.activeIds.filter((x) => x !== id);
		} else {
			this.state.activeIds = [...this.state.activeIds, id];
		}

		this.persist();
	}

	addCustom(title: string, content: string): NeuriaSkill {
		const slug = title
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-|-$/g, '') || 'custom';
		const skill: NeuriaSkill = {
			builtin: false,
			content: content.trim(),
			description: 'Skill criada pelo utilizador',
			enabledByDefault: true,
			filename: `skill-${slug}.md`,
			id: `custom-${Date.now()}`,
			title: title.trim() || 'Skill personalizada'
		};

		this.state.customSkills = [...this.state.customSkills, skill];
		this.state.activeIds = [...this.state.activeIds, skill.id];
		this.persist();

		return skill;
	}

	removeCustom(id: string): void {
		this.state.customSkills = this.state.customSkills.filter((s) => s.id !== id);
		this.state.activeIds = this.state.activeIds.filter((x) => x !== id);
		this.persist();
	}

	/** Text block sent silently under the hood to Cloud/Local/OpenCode models */
	buildInstructionBlock(): string {
		const active = this.activeSkills;

		if (!active.length) return '';

		return (
			'[SKILLS ATIVAS — SEGUE ESTAS REGRAS RIGOROSAMENTE]\n' +
			active.map((s) => `--- ${s.filename} ---\n${s.content}`).join('\n\n')
		);
	}
}

export const skillsStore = new SkillsStore();
