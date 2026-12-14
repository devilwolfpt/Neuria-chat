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
    executablePath,
    headless: true,
    args: ['--no-first-run', '--no-default-browser-check'],
  });
  try {
    return await browser.newContext({
      viewport: { width: 1365, height: 900 },
      locale: 'pt-PT',
    });
  } catch (error) {
    await browser.close();
    throw error;
  }
}

module.exports = { launchAnonymousBrowserContext };
