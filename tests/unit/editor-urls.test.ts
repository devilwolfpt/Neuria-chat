import { resolveEditorBaseUrl } from '$lib/neuria/editor-urls';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('resolveEditorBaseUrl', () => {
	it('points GitHub Pages editors to the Neuria-Office repository subpaths', () => {
		vi.stubGlobal('localStorage', undefined);
		vi.stubGlobal('window', {
			location: new URL('https://devilwolfpt.github.io/Neuria-chat/')
		});

		expect(resolveEditorBaseUrl('workspace')).toBe(
			'https://devilwolfpt.github.io/Neuria-Office/workspace/'
		);
		expect(resolveEditorBaseUrl('docs')).toBe('https://devilwolfpt.github.io/Neuria-Office/docs/');
		expect(resolveEditorBaseUrl('sheets')).toBe(
			'https://devilwolfpt.github.io/Neuria-Office/sheets/'
		);
		expect(resolveEditorBaseUrl('slides')).toBe(
			'https://devilwolfpt.github.io/Neuria-Office/slides/'
		);
	});
});
