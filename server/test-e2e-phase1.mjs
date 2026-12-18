import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const { chromium } = require(path.join(ROOT, 'area-way-search-v2/node_modules/playwright-core'));

function findChrome() {
	const candidates = [
		process.env.AW_CHROME_PATH,
		'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
		'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
		path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
		'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
		'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
	].filter(Boolean);

	return candidates.find((p) => fs.existsSync(p));
}

const exe = findChrome();

assert.ok(exe, 'Chrome/Edge not found for Playwright E2E test');

const srv = spawn('node', [path.join(__dirname, 'server.mjs')], {
	cwd: __dirname,
	env: { ...process.env, HOST: '127.0.0.1', PORT: '5198' },
	stdio: ['ignore', 'pipe', 'pipe']
});

async function waitForServer() {
	for (let i = 0; i < 40; i++) {
		try {
			const r = await fetch('http://127.0.0.1:5198/health');

			if (r.ok) return;
		} catch {}
		await new Promise((r) => setTimeout(r, 250));
	}

	throw new Error('Server failed to start on 5198');
}

let browser;

try {
	await waitForServer();
	browser = await chromium.launch({ executablePath: exe, headless: true });
	const context = await browser.newContext({ viewport: { height: 900, width: 1400 } });
	const page = await context.newPage();
	const pageErrors = [];

	page.on('pageerror', (e) => pageErrors.push(e.message));

	console.log('1. Opening AI site at http://127.0.0.1:5198/ ...');
	await page.goto('http://127.0.0.1:5198/', { waitUntil: 'domcontentloaded' });
	await page.waitForSelector('[data-slot="input-area"]');

	const titleText = await page.locator('h1').first().innerText();

	assert.ok(titleText.includes('Como posso ajudar hoje?'), `Unexpected greeting: ${titleText}`);
	assert.ok((await page.locator('.neuria-bg-aura').count()) === 1, 'Missing .neuria-bg-aura');
	console.log('  [PASS] UI loaded with AreaWay + AI New fusion styles');

	console.log('2. Testing Skills modal...');
	await page.getByRole('button', { name: /Skills \(/i }).click();
	await page.waitForSelector('text=skill-web-browser.md');
	await page.keyboard.press('Escape');
	await page.locator('[aria-label="Fechar"]').click().catch(() => {});
	console.log('  [PASS] Web Skills modal works');

	console.log('3. Testing Browser Page Source reception via postMessage...');
	await page.evaluate(() => {
		window.postMessage(
			{
				html: '<!doctype html><html><head><title>Notícia Teste AreaWay</title></head><body><h1>Título Real</h1><p>Texto completo da página.</p></body></html>',
				title: 'Notícia Teste AreaWay',
				type: 'neuria:page-source',
				url: 'https://areaway.example/noticia'
			},
			'*'
		);
	});
	await page.waitForSelector('button:has-text("Notícia Teste AreaWay")');
	console.log('  [PASS] Webpage source received and displayed as compact attachment pill');

	console.log('4. Testing separated Office editor opening in a NEW TAB...');
	const [popup] = await Promise.all([
		page.waitForEvent('popup'),
		page.locator('a[href*="/editors/slides/"]').first().click()
	]);

	await popup.waitForLoadState('domcontentloaded');
	await popup.waitForSelector('h1', { timeout: 10000 });
	assert.ok(popup.url().includes('/editors/slides/'), `Expected slides editor URL, got ${popup.url()}`);
	const slidesTitle = await popup.locator('h1').first().innerText();

	assert.ok(slidesTitle.includes('Officify Slides'), `Unexpected standalone editor title: ${slidesTitle}`);
	await popup.close();
	console.log('  [PASS] Officify Slides opened independently in a new TAB');

	console.log('5. Testing AreaWay Search Engine chat handoff...');
	const handoffPayload = {
		messages: [
			{ role: 'user', text: 'Qual é a capital de Portugal?' },
			{
				role: 'assistant',
				sources: [{ domain: 'pt.wikipedia.org', title: 'Wikipédia - Lisboa', url: 'https://pt.wikipedia.org/wiki/Lisboa' }],
				text: 'A capital de Portugal é Lisboa.'
			}
		],
		provider: 'copilot',
		query: 'Qual é a capital de Portugal?',
		sources: [{ domain: 'pt.wikipedia.org', title: 'Wikipédia - Lisboa', url: 'https://pt.wikipedia.org/wiki/Lisboa' }]
	};
	const b64 = Buffer.from(JSON.stringify(handoffPayload), 'utf8').toString('base64url');

	await page.goto(`http://127.0.0.1:5198/#/?handoff=${b64}`, { waitUntil: 'domcontentloaded' });
	await page.waitForSelector('text=A capital de Portugal é Lisboa.', { timeout: 15000 });
	await page.waitForSelector('.aw-source-card');
	console.log('  [PASS] AreaWay handoff imported conversation & rendered AreaWay sources');

	console.log('6. Testing live Cloud scraping endpoint (/v1/chat/completions -> cloud/bing-copilot)...');
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 25000);

	try {
		const chatRes = await fetch('http://127.0.0.1:5198/v1/chat/completions', {
			body: JSON.stringify({
				messages: [{ content: 'Diz apenas: Olá Neuria OK', role: 'user' }],
				model: 'cloud/bing-copilot',
				stream: false
			}),
			headers: { 'content-type': 'application/json' },
			method: 'POST',
			signal: controller.signal
		});
		const chatJson = await chatRes.json();

		if (chatRes.ok && chatJson.choices?.[0]?.message?.content) {
			console.log('  [PASS] Live cloud/bing-copilot response:', chatJson.choices[0].message.content.slice(0, 100));
		} else {
			console.log('  [INFO] Live cloud/bing-copilot returned status', chatRes.status, chatJson?.error?.message || '');
		}
	} catch (e) {
		console.log('  [INFO] Live cloud test skipped/timed out:', e.message);
	} finally {
		clearTimeout(timer);
	}

	assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.join('; ')}`);
	console.log('ALL E2E BROWSER CHECKS PASSED WITH 0 PAGE ERRORS!');
} finally {
	await browser?.close();
	srv.kill();
}
