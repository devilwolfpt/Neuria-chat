import { unzipSync, zipSync } from 'fflate';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageSource = path.join(repoRoot, 'server', 'downloadable-bridge');
const providerSource = path.join(repoRoot, 'server', 'cloud-providers');
const outputDirectory = path.join(repoRoot, 'static', 'downloads', 'bridge');
const outputExecutable = process.env.NEURIA_BRIDGE_OUTPUT
	? path.resolve(process.env.NEURIA_BRIDGE_OUTPUT)
	: path.join(outputDirectory, 'Neuria-Bridge.exe');
const launcherProject = path.join(
	repoRoot,
	'server',
	'bridge-launcher',
	'NeuriaBridgeLauncher.csproj'
);
const stopScript = path.join(packageSource, 'Stop-Neuria-Bridge.ps1');
const stageDirectory = await mkdtemp(path.join(tmpdir(), 'neuria-bridge-package-'));
const buildDirectory = await mkdtemp(path.join(tmpdir(), 'neuria-bridge-executable-'));

async function copyPackageFile(name, destination = name) {
	const contents = await readFile(path.join(packageSource, name));
	const target = path.join(stageDirectory, destination);

	await mkdir(path.dirname(target), { recursive: true });
	await writeFile(target, contents);
}

async function collectFiles(directory, prefix = '') {
	const files = {};

	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const absolutePath = path.join(directory, entry.name);
		const archivePath = path.posix.join(prefix, entry.name);

		if (entry.isDirectory()) {
			Object.assign(files, await collectFiles(absolutePath, archivePath));
		} else if (entry.isFile()) {
			files[archivePath] = await readFile(absolutePath);
		}
	}

	return files;
}

function run(command, args, options = {}) {
	const result = spawnSync(command, args, { stdio: 'inherit', ...options });

	if (result.error) throw result.error;

	if (result.status !== 0) throw new Error(`${command} terminou com o código ${result.status}.`);
}

try {
	await mkdir(path.join(stageDirectory, 'server', 'cloud-providers'), { recursive: true });
	for (const name of [
		'package.json',
		'README.txt',
		'Start-Neuria-Bridge.ps1',
		'Stop-Neuria-Bridge.ps1'
	]) {
		await copyPackageFile(name);
	}
	for (const name of ['cloud-server-download.mjs', 'cloud-server-download.test.mjs']) {
		const source = path.join(repoRoot, 'server', name);
		const target = path.join(stageDirectory, 'server', name);

		await writeFile(target, await readFile(source));
	}
	for (const entry of await readdir(providerSource, { withFileTypes: true })) {
		if (!entry.isFile() || !/\.(?:mjs|cjs)$/.test(entry.name)) continue;

		await writeFile(
			path.join(stageDirectory, 'server', 'cloud-providers', entry.name),
			await readFile(path.join(providerSource, entry.name))
		);
	}

	const releasesResponse = await fetch('https://nodejs.org/dist/index.json', {
		signal: AbortSignal.timeout(60_000)
	});

	if (!releasesResponse.ok) throw new Error(`Node.js releases: HTTP ${releasesResponse.status}.`);

	const releases = await releasesResponse.json();
	const release = releases.find((item) => /^v22\.\d+\.\d+$/.test(item.version));

	if (!release) throw new Error('Não foi encontrada uma release estável do Node.js 22.');

	const nodeArchiveName = `node-${release.version}-win-x64.zip`;
	const distributionUrl = `https://nodejs.org/dist/${release.version}`;
	const [archiveResponse, checksumsResponse] = await Promise.all([
		fetch(`${distributionUrl}/${nodeArchiveName}`, { signal: AbortSignal.timeout(120_000) }),
		fetch(`${distributionUrl}/SHASUMS256.txt`, { signal: AbortSignal.timeout(60_000) })
	]);

	if (!archiveResponse.ok) throw new Error(`Node.js runtime: HTTP ${archiveResponse.status}.`);

	if (!checksumsResponse.ok)
		throw new Error(`Node.js checksums: HTTP ${checksumsResponse.status}.`);

	const archiveBytes = new Uint8Array(await archiveResponse.arrayBuffer());
	const checksumText = await checksumsResponse.text();
	const checksumLine = checksumText
		.split(/\r?\n/)
		.find((line) => line.endsWith(`  ${nodeArchiveName}`) || line.endsWith(` *${nodeArchiveName}`));
	const expectedHash = checksumLine?.match(/^([a-f0-9]{64})\s+/i)?.[1];
	const actualHash = createHash('sha256').update(archiveBytes).digest('hex');

	if (!expectedHash || actualHash.toLowerCase() !== expectedHash.toLowerCase()) {
		throw new Error(
			'O checksum SHA-256 do runtime Node.js não corresponde ao publicado oficialmente.'
		);
	}

	const distribution = unzipSync(archiveBytes);
	const distributionPrefix = `node-${release.version}-win-x64/`;
	const nodeExecutable = distribution[`${distributionPrefix}node.exe`];
	const nodeLicense = distribution[`${distributionPrefix}LICENSE`];

	if (!nodeExecutable || !nodeLicense) {
		throw new Error('O arquivo oficial do Node.js não contém node.exe e LICENSE como esperado.');
	}

	await writeFile(path.join(stageDirectory, 'node.exe'), nodeExecutable);
	await writeFile(path.join(stageDirectory, 'NODE-LICENSE.txt'), nodeLicense);

	const npmArgs = ['install', '--prefix', stageDirectory, '--omit=dev', '--no-audit', '--no-fund'];

	if (process.platform === 'win32') {
		const npmCli = (process.env.PATH || '')
			.split(path.delimiter)
			.map((directory) => path.join(directory, 'node_modules', 'npm', 'bin', 'npm-cli.js'))
			.find(existsSync);

		if (!npmCli) throw new Error('npm-cli.js não foi encontrado no PATH do Node.js.');

		run(process.execPath, [npmCli, ...npmArgs]);
	} else {
		run('npm', npmArgs);
	}

	run(process.execPath, ['--test', 'server/cloud-server-download.test.mjs'], {
		cwd: stageDirectory
	});

	await rm(path.join(stageDirectory, 'server', 'cloud-server-download.test.mjs'));
	await rm(path.join(stageDirectory, 'package.json'));
	await rm(path.join(stageDirectory, 'package-lock.json'), { force: true });

	const archiveFiles = await collectFiles(stageDirectory);
	const bridgeArchive = zipSync(archiveFiles, { level: 6 });
	const bridgeArchivePath = path.join(buildDirectory, 'bridge-package.zip');
	const publishDirectory = path.join(buildDirectory, 'publish');

	await writeFile(bridgeArchivePath, bridgeArchive);
	run(
		'dotnet',
		[
			'publish',
			launcherProject,
			'--configuration',
			'Release',
			'--runtime',
			'win-x64',
			'--self-contained',
			'true',
			'--output',
			publishDirectory,
			`-p:BridgePackagePath=${bridgeArchivePath}`,
			`-p:BridgeStopScriptPath=${stopScript}`
		],
		{ cwd: repoRoot }
	);

	const publishedExecutable = path.join(publishDirectory, 'NeuriaBridgeLauncher.exe');

	if (!existsSync(publishedExecutable)) {
		throw new Error('O executável Windows não foi criado pelo dotnet publish.');
	}

	await mkdir(path.dirname(outputExecutable), { recursive: true });
	await copyFile(publishedExecutable, outputExecutable);
	const executableStats = await stat(outputExecutable);

	console.log(
		`Executável da Ponte Neuria criado: ${outputExecutable} (${executableStats.size} bytes)`
	);
} finally {
	await rm(stageDirectory, { force: true, recursive: true });
	await rm(buildDirectory, { force: true, recursive: true });
}
