export type Tone = 'neutro' | 'formal' | 'descontraido' | 'conciso';

const KEY = 'Officify.prefs';
const defaults = {
	ai: { instructions: '', model: '', temperature: 0.7, tone: 'neutro' as Tone },
	user: { color: '#c0845f', name: 'devilwolfpt', start: 'workspace' as 'workspace' | 'chat' }
};

function load() {
	try {
		const j = JSON.parse(localStorage.getItem(KEY) ?? '{}');

		return {
			ai: { ...defaults.ai, model: localStorage.getItem('Officify.model') ?? '', ...j.ai },
			user: { ...defaults.user, name: localStorage.getItem('Officify.user') ?? defaults.user.name, ...j.user }
		};
	} catch {
		return structuredClone(defaults);
	}
}

export const prefs = $state(load());

$effect.root(() => {
	$effect(() => {
		try {
			localStorage.setItem(KEY, JSON.stringify($state.snapshot(prefs)));
		} catch {
			/* storage unavailable */
		}
	});
});

export const TONES: Record<Tone, { label: string; text: string }> = {
	conciso: { label: 'Conciso', text: 'Sê muito conciso e direto, sem rodeios.' },
	descontraido: { label: 'Descontraído', text: 'Usa um tom descontraído e próximo.' },
	formal: { label: 'Formal', text: 'Usa um tom formal e profissional.' },
	neutro: { label: 'Neutro', text: '' }
};

export const systemExtras = () =>
	[TONES[prefs.ai.tone].text, prefs.ai.instructions.trim() && `Instruções do utilizador: ${prefs.ai.instructions.trim()}`]
		.filter(Boolean)
		.join('\n');
