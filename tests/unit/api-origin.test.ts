import { rewriteApiUrl } from '$lib/utils/api-origin';
import { describe, expect, it } from 'vitest';

const ORIGIN = 'http://127.0.0.1:5174';
const PAGE = 'https://user.github.io/chat-code-ollama/';

describe('rewriteApiUrl', () => {
	it('não altera nada sem origem configurada', () => {
		expect(rewriteApiUrl('./props', PAGE, '')).toBeNull();
	});

	it('redireciona caminhos relativos da API', () => {
		expect(rewriteApiUrl('./v1/chat/completions', PAGE, ORIGIN)).toBe(
			'http://127.0.0.1:5174/v1/chat/completions'
		);
		expect(rewriteApiUrl('/chat-code-ollama/props', PAGE, ORIGIN)).toBe(
			'http://127.0.0.1:5174/props'
		);
	});

	it('mantém a query string', () => {
		expect(rewriteApiUrl('./v1/stream?conv_id=a&from=0', PAGE, ORIGIN)).toBe(
			'http://127.0.0.1:5174/v1/stream?conv_id=a&from=0'
		);
	});

	it('aceita origem com barra final', () => {
		expect(rewriteApiUrl('./models', PAGE, ORIGIN + '/')).toBe('http://127.0.0.1:5174/models');
	});

	it('não mexe em ficheiros da própria app', () => {
		expect(rewriteApiUrl('./build.json', PAGE, ORIGIN)).toBeNull();
		expect(rewriteApiUrl('./_app/version.json', PAGE, ORIGIN)).toBeNull();
		expect(rewriteApiUrl('./v10/x', PAGE, ORIGIN)).toBeNull();
	});

	it('não mexe em pedidos para outras origens', () => {
		expect(rewriteApiUrl('https://example.com/v1/models', PAGE, ORIGIN)).toBeNull();
	});
});
