import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const androidRoot = path.join(repoRoot, 'android');
const gradlew = path.join(androidRoot, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
const apkSource = path.join(
	androidRoot,
	'app',
	'build',
	'outputs',
	'apk',
	'debug',
	'app-debug.apk'
);
const apkOutput = path.join(repoRoot, 'static', 'downloads', 'bridge', 'Neuria-Bridge.apk');
const args =
	process.platform === 'win32' ? [gradlew, 'assembleDebug'] : ['gradlew', 'assembleDebug'];
const command = process.platform === 'win32' ? gradlew : '/usr/bin/bash';
const result = spawnSync(command, process.platform === 'win32' ? ['assembleDebug'] : args, {
	cwd: androidRoot,
	env: process.env,
	stdio: 'inherit'
});

if (result.error) throw result.error;

if (result.status !== 0)
	throw new Error(`A compilação Android terminou com o código ${result.status}.`);

await mkdir(path.dirname(apkOutput), { recursive: true });
await copyFile(apkSource, apkOutput);
const apkStats = await stat(apkOutput);

console.log(`APK da Ponte Neuria criado: ${apkOutput} (${apkStats.size} bytes)`);
