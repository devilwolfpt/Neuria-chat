import { createCloudBridgeServer } from './cloud-server-download.mjs';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

let server;
let origin;

before(async () => {
	server = createCloudBridgeServer();
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
	await new Promise((resolve, reject) =>
		server.close((error) => (error ? reject(error) : resolve()))
	);
});

test('health endpoint confirms the downloaded bridge is ready', async () => {
	const response = await fetch(`${origin}/health`);

	assert.equal(response.status, 200);
	assert.equal((await response.json()).status, 'ok');
});

test('Office, AreaWay and Neuria share compatible API aliases', async () => {
	for (const [prefix, path] of [
		['office', '/api/office/status'],
		['areaway', '/api/areaway/status'],
		['neuria', '/api/neuria/status']
	]) {
		const response = await fetch(`${origin}${path}`);
		const body = await response.json();

		assert.equal(response.status, 200);
		assert.equal(body.status, 'ok');
		assert.ok(
			body.apps.includes(
				prefix === 'areaway' ? 'area-way' : prefix === 'office' ? 'neuria-office' : 'neuria-chat'
			)
		);
		assert.equal(body.api, 'neuria-openai-compatible-v1');
	}

	const models = await fetch(`${origin}/api/office/models`);

	assert.equal(models.status, 200);
	assert.equal((await models.json()).data.length, 4);
});

test('props endpoint exposes valid router properties for cloud models', async () => {
	const response = await fetch(`${origin}/props?model=cloud%2Fgemini-web&autoload=false`);
	const body = await response.json();

	assert.equal(response.status, 200);
	assert.equal(body.role, 'router');
	assert.equal(body.model_path, 'cloud/gemini-web');
	assert.equal(body.model_alias, 'cloud/gemini-web');
	assert.equal(body.default_generation_settings.n_ctx, 32768);
	assert.equal(body.default_generation_settings.params.n_ctx, 32768);
	assert.deepEqual(body.modalities, { audio: false, video: false, vision: false });
});

test('model list contains only the four cloud models', async () => {
	const response = await fetch(`${origin}/v1/models`);
	const body = await response.json();

	assert.equal(response.status, 200);
	assert.equal(body.data.length, 4);
	assert.ok(body.data.every((model) => model.meta.category === 'cloud'));
	assert.equal(body.models.length, 4);
});

test('status feed reports the cloud models as ready', async () => {
	const response = await fetch(`${origin}/models/sse`);
	const reader = response.body.getReader();
	const firstRecord = new TextDecoder().decode((await reader.read()).value);

	await reader.cancel();
	assert.equal(response.status, 200);
	assert.match(firstRecord, /"event":"model_status"/);
	assert.match(firstRecord, /"status":"loaded"/);
});

test('rejects malformed JSON and models outside the cloud bridge', async () => {
	const malformed = await fetch(`${origin}/v1/chat/completions`, {
		body: '{',
		headers: { 'content-type': 'application/json' },
		method: 'POST'
	});

	assert.equal(malformed.status, 400);

	const unsupported = await fetch(`${origin}/v1/chat/completions`, {
		body: JSON.stringify({ model: 'local/ollama' }),
		headers: { 'content-type': 'application/json' },
		method: 'POST'
	});

	assert.equal(unsupported.status, 400);
});
