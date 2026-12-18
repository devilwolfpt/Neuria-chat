import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

function checkGithubCompatibility(distDir, label) {
	const indexHtml = path.join(distDir, 'index.html');
	const fallbackHtml = path.join(distDir, '404.html');
	const nojekyll = path.join(distDir, '.nojekyll');

	assert.ok(fs.existsSync(indexHtml), `${label}: missing dist/index.html`);
	assert.ok(fs.existsSync(fallbackHtml), `${label}: missing dist/404.html`);
	assert.ok(fs.existsSync(nojekyll), `${label}: missing dist/.nojekyll`);
	const html = fs.readFileSync(indexHtml, 'utf8');

	assert.ok(!html.includes('"/_app/'), `${label}: found non-relative /_app/ path in index.html`);
	assert.ok(!html.includes('"/assets/'), `${label}: found non-relative /assets/ path in index.html`);
	console.log(`  [PASS] GitHub Pages compatibility: ${label}`);
}

console.log('1. Checking separated Officify editors...');
for (const slug of ['docs', 'sheets', 'slides', 'workspace']) {
	const editorDir = path.join(ROOT, 'officify-editors', slug);

	assert.ok(fs.existsSync(path.join(editorDir, '.github/workflows/pages.yml')), `${slug}: missing pages.yml`);
	checkGithubCompatibility(path.join(editorDir, 'dist'), `officify-editors/${slug}`);
}

console.log('2. Checking AI Website bundle (without embedded editors)...');
const aiDist = path.join(ROOT, 'neuria-ai-site/dist');

checkGithubCompatibility(aiDist, 'neuria-ai-site');
assert.ok(fs.existsSync(path.join(aiDist, 'skills/skill-web-browser.md')), 'missing static/skills/skill-web-browser.md');
assert.ok(fs.existsSync(path.join(aiDist, 'neuria/neuria-logo.png')), 'missing static/neuria/neuria-logo.png');

console.log('3. Starting unified AI bridge server...');
const srv = spawn('node', [path.join(__dirname, 'server.mjs')], {
	cwd: __dirname,
	env: { ...process.env, HOST: '127.0.0.1', PORT: '5199' },
	stdio: ['ignore', 'pipe', 'pipe']
});

async function waitForServer() {
	for (let i = 0; i < 40; i++) {
		try {
			const r = await fetch('http://127.0.0.1:5199/health');

			if (r.ok) return;
		} catch {}
		await new Promise((r) => setTimeout(r, 250));
	}

	throw new Error('Server did not become ready on port 5199');
}

try {
	await waitForServer();
	const status = await (await fetch('http://127.0.0.1:5199/api/bridge/status')).json();

	assert.equal(status.status, 'ok');
	assert.equal(status.cloud.length, 4, 'Expected 4 AreaWay cloud models');
	assert.ok(status.gguf.models.includes('neuria-stack-Q4.gguf'), 'Expected neuria-stack-Q4.gguf to be auto-discovered');
	console.log(`  [PASS] /api/bridge/status -> cloud:${status.cloud.length}, gguf:${status.gguf.models.length}, opencode:${status.opencode.count}`);

	const modelsRes = await (await fetch('http://127.0.0.1:5199/v1/models')).json();
	const ids = modelsRes.data.map((m) => m.id);

	for (const reqId of ['cloud/bing-copilot', 'cloud/google-ai-mode', 'cloud/gemini-web', 'cloud/chatgpt-web']) {
		assert.ok(ids.includes(reqId), `Missing cloud model ${reqId}`);
	}
	console.log(`  [PASS] /v1/models returned ${ids.length} models`);

	for (const slug of ['docs', 'sheets', 'slides', 'workspace']) {
		const res = await fetch(`http://127.0.0.1:5199/editors/${slug}/`);

		assert.equal(res.status, 200, `Editor /editors/${slug}/ failed`);
	}
	console.log('  [PASS] Separated editors served at /editors/{docs,sheets,slides,workspace}/');

	const homeRes = await fetch('http://127.0.0.1:5199/');

	assert.equal(homeRes.status, 200);
	console.log('  [PASS] AI site served at http://127.0.0.1:5199/');
} finally {
	srv.kill();
}
console.log('ALL PHASE 1 CHECKS PASSED!');
