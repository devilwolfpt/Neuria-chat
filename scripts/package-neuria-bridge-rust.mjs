import { unzipSync, zipSync } from 'fflate';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageSource = path.join(repoRoot, 'server', 'downloadable-bridge');
const providerSource = path.join(repoRoot, 'server', 'cloud-providers');
const rustProject = path.join(repoRoot, 'server', 'bridge-rust');
const cargoTargetDirectory = path.join(rustProject, 'target', 'windows-package');
const outputDirectory = path.join(repoRoot, 'static', 'downloads', 'bridge');
const outputExecutable = process.env.NEURIA_BRIDGE_RUST_OUTPUT
	? path.resolve(process.env.NEURIA_BRIDGE_RUST_OUTPUT)
	: path.join(outputDirectory, 'Neuria-Bridge-Rust.exe');
const buildDirectory = path.join(repoRoot, '.neuria-rust-build');
const stageDirectory = path.join(buildDirectory, 'bridge-package');

function run(command, args, options = {}) {
	const result = spawnSync(command, args, { stdio: 'inherit', ...options });

	if (result.error) throw result.error;

	if (result.status !== 0) throw new Error(`${command} terminou com o código ${result.status}.`);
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

try {
	await rm(buildDirectory, { force: true, recursive: true });
	await mkdir(path.join(stageDirectory, 'server', 'cloud-providers'), { recursive: true });

	for (const name of ['package.json', 'Start-Neuria-Bridge.ps1', 'Stop-Neuria-Bridge.ps1']) {
		await writeFile(
			path.join(stageDirectory, name),
			await readFile(path.join(packageSource, name))
		);
	}
	await writeFile(
		path.join(stageDirectory, 'README.txt'),
		await readFile(path.join(packageSource, 'README-Rust.txt'))
	);
	for (const name of ['cloud-server-download.mjs', 'cloud-server-download.test.mjs']) {
		await writeFile(
			path.join(stageDirectory, 'server', name),
			await readFile(path.join(repoRoot, 'server', name))
		);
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

	const archiveName = `node-${release.version}-win-x64.zip`;
	const baseUrl = `https://nodejs.org/dist/${release.version}`;
	const [archiveResponse, checksumsResponse] = await Promise.all([
		fetch(`${baseUrl}/${archiveName}`, { signal: AbortSignal.timeout(120_000) }),
		fetch(`${baseUrl}/SHASUMS256.txt`, { signal: AbortSignal.timeout(60_000) })
	]);

	if (!archiveResponse.ok) throw new Error(`Node.js runtime: HTTP ${archiveResponse.status}.`);

	if (!checksumsResponse.ok)
		throw new Error(`Node.js checksums: HTTP ${checksumsResponse.status}.`);

	const archiveBytes = new Uint8Array(await archiveResponse.arrayBuffer());
	const checksumText = await checksumsResponse.text();
	const checksumLine = checksumText
		.split(/\r?\n/)
		.find((line) => line.endsWith(`  ${archiveName}`) || line.endsWith(` *${archiveName}`));
	const expectedHash = checksumLine?.match(/^([a-f0-9]{64})\s+/i)?.[1];
	const actualHash = createHash('sha256').update(archiveBytes).digest('hex');

	if (!expectedHash || actualHash.toLowerCase() !== expectedHash.toLowerCase()) {
		throw new Error(
			'O checksum SHA-256 do runtime Node.js não corresponde ao publicado oficialmente.'
		);
	}

	const distribution = unzipSync(archiveBytes);
	const prefix = `node-${release.version}-win-x64/`;

	await writeFile(path.join(stageDirectory, 'node.exe'), distribution[`${prefix}node.exe`]);
	await writeFile(path.join(stageDirectory, 'NODE-LICENSE.txt'), distribution[`${prefix}LICENSE`]);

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

	await writeFile(bridgeArchivePath, bridgeArchive);

	run(
		'cargo',
		[
			'build',
			'--release',
			'--target',
			'x86_64-pc-windows-msvc',
			'--target-dir',
			cargoTargetDirectory,
			'--manifest-path',
			path.join(rustProject, 'Cargo.toml')
		],
		{
			cwd: rustProject,
			env: { ...process.env, NEURIA_BRIDGE_PACKAGE: bridgeArchivePath }
		}
	);

	const publishedExecutable = path.join(
		rustProject,
		'target',
		'windows-package',
		'x86_64-pc-windows-msvc',
		'release',
		'neuria_bridge_rust.exe'
	);

	if (!existsSync(publishedExecutable)) {
		throw new Error('O executável Rust Windows não foi criado pelo cargo build.');
	}

	await mkdir(path.dirname(outputExecutable), { recursive: true });
	await copyFile(publishedExecutable, outputExecutable);
	const stats = await stat(outputExecutable);

	console.log(`Executável Rust da Ponte Neuria criado: ${outputExecutable} (${stats.size} bytes)`);
} finally {
	await rm(buildDirectory, { force: true, recursive: true });
}
