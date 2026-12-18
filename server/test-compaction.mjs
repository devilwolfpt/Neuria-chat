import assert from 'node:assert/strict';

const CONTEXT_MARKER = '#context!#&';

function parseCompactedContext(rawText) {
	const text = String(rawText || '');
	const escaped = CONTEXT_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const fullRegex = new RegExp(`${escaped}([\\s\\S]*?)${escaped}`, 'g');
	const extracted = [];

	let cleanText = text.replace(fullRegex, (_, inner) => {
		const trimmed = String(inner || '').trim();

		if (trimmed) extracted.push(trimmed);

		return '';
	});

	const openIdx = cleanText.indexOf(CONTEXT_MARKER);

	if (openIdx !== -1) cleanText = cleanText.slice(0, openIdx).trimEnd();

	cleanText = cleanText.replace(/^\s*\n+/, '').trim();

	return { cleanText, compactedContext: extracted.join('\n\n').trim(), hasContext: extracted.length > 0 };
}

// 1. Test full marker extraction + stripping
const raw = `#context!#& Pedido de ajuda para escolher um gelado. - Aconselhei gelado de morango #context!#&\n\nClaro! Também podes experimentar gelado de baunilha com chocolate.`;
const parsed = parseCompactedContext(raw);

assert.equal(parsed.hasContext, true);
assert.equal(parsed.compactedContext, 'Pedido de ajuda para escolher um gelado. - Aconselhei gelado de morango');
assert.equal(parsed.cleanText, 'Claro! Também podes experimentar gelado de baunilha com chocolate.');
assert.ok(!parsed.cleanText.includes('#context!#&'));
console.log('  [PASS] #context!#& extraction & stripping from visible reply');

// 2. Test partial streaming hiding
const partial = 'Aqui vai a resposta\n#context!#& ainda a resumir';
const parsedPartial = parseCompactedContext(partial);

assert.equal(parsedPartial.cleanText, 'Aqui vai a resposta');
console.log('  [PASS] Partial #context!#& hidden while streaming');

// 3. Test 5-turn and model-switch compaction logic
function shouldCompact(meta, targetModel, existingCount) {
	if (existingCount > 0 && meta.lastModel && targetModel && meta.lastModel !== targetModel) {
		return { needed: true, reason: 'model-switch' };
	}

	if (existingCount > 0 && meta.turnsSinceCompaction >= 4) {
		return { needed: true, reason: 'periodic-5' };
	}

	return { needed: false, reason: null };
}

assert.deepEqual(shouldCompact({ lastModel: 'cloud/bing-copilot', turnsSinceCompaction: 1 }, 'cloud/gemini-web', 2), {
	needed: true,
	reason: 'model-switch'
});
assert.deepEqual(shouldCompact({ lastModel: 'cloud/bing-copilot', turnsSinceCompaction: 4 }, 'cloud/bing-copilot', 8), {
	needed: true,
	reason: 'periodic-5'
});
assert.deepEqual(shouldCompact({ lastModel: 'cloud/bing-copilot', turnsSinceCompaction: 2 }, 'cloud/bing-copilot', 4), {
	needed: false,
	reason: null
});
console.log('  [PASS] Model-switch and 5-turn compaction triggers verified');
