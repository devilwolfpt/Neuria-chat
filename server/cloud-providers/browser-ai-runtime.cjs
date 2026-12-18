'use strict';

const fs = require('fs');
const path = require('path');
const { loadModule } = require('./resolve-dep.cjs');
const { chromium } = loadModule('playwright-core');
const CHROME_CANDIDATES = [
  process.env.AW_CHROME_PATH,
  path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
].filter(Boolean);

function browserExecutable() {
  return CHROME_CANDIDATES.find((candidate) => fs.existsSync(candidate));
}

async function launchAnonymousBrowserContext(provider) {
  if (!['google', 'gemini', 'chatgpt'].includes(provider)) {
    throw new Error('Fornecedor de IA não suportado.');
  }

  const executablePath = browserExecutable();

  if (!executablePath) {
    throw new Error('Não encontrei o Chrome ou Edge. Define AW_CHROME_PATH com o caminho do browser.');
  }

  const browser = await chromium.launch({
    args: ['--no-first-run', '--no-default-browser-check'],
    executablePath,
    headless: true,
  });

  try {
    return await browser.newContext({
      locale: 'pt-PT',
      viewport: { height: 900, width: 1365 },
    });
  } catch (error) {
    await browser.close();

    throw error;
  }
}

module.exports = { launchAnonymousBrowserContext };
