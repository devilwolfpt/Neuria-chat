'use strict';

const crypto = require('crypto');
const { launchAnonymousBrowserContext } = require('./browser-ai-runtime.cjs');
const { navigateWithTransientRetries } = require('./browser-ai-diagnostics.cjs');

let contextPromise = null;
let queue = Promise.resolve();

const sessions = new Map();

async function getContext() {
  if (!contextPromise) {
    contextPromise = launchAnonymousBrowserContext('google').catch((error) => {
      contextPromise = null;

      throw error;
    });
  }

  const context = await contextPromise;

  if (!context.browser()?.isConnected()) {
    contextPromise = null;

    return getContext();
  }

  return context;
}

async function readAnswer(page) {
  return page.evaluate(() => {
    const selectors = [
      'div[data-subtree="aimfl"]',
      'div[data-subtree="aimc"]',
      'div[data-async-context] div[data-subtree]',
      '#im-box',
      'div[jsname="txFAF"]',
    ];
    const visible = (element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);

      return rect.width > 40 && rect.height > 20 && style.display !== 'none' && style.visibility !== 'hidden';
    };

    let container = null;

    for (const selector of selectors) {
      const matches = Array.from(document.querySelectorAll(selector))
        .filter((el) => visible(el) && (el.innerText || '').trim().length > 40);

      if (matches.length) {
        container = matches[matches.length - 1];

        break;
      }
    }

    if (!container) return { sources: [], text: '' };

    const text = (container.innerText || '').trim();
    const sources = [];
    const seen = new Set();

    for (const link of container.querySelectorAll('a[href]')) {
      try {
        const url = new URL(link.href, location.href);
        const target = url.searchParams.get('url') || url.searchParams.get('q');

        if (target && /^https?:\/\//i.test(target)) url.href = target;

        if (!/^https?:$/.test(url.protocol) || /(^|\.)google\./i.test(url.hostname)) continue;

        if (seen.has(url.href)) continue;

        seen.add(url.href);
        sources.push({ title: (link.innerText || link.getAttribute('aria-label') || url.hostname).trim(), url: url.href });

        if (sources.length >= 8) break;
      } catch {}
    }

    return { sources, text };
  });
}

function enqueue(work) {
  const job = queue.then(work);

  queue = job.catch(() => {});

  return job;
}

async function googleIsBlocking(page) {
  if (page.url().includes('/sorry/')) return true;

  const body = await page.locator('body').innerText({ timeout: 1000 }).catch(() => '');
  const text = body.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  return text.includes('unusual traffic') || text.includes('traffic from your computer network') ||
    text.includes('trafego fora do comum') || text.includes('trafego incomum') ||
    text.includes('nossos sistemas detectaram') || text.includes('os nossos sistemas detetaram');
}

async function googleAiUnavailable(page) {
  const body = await page.locator('body').innerText({ timeout: 1000 }).catch(() => '');
  const text = body.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  return text.includes('modo ia nao esta atualmente disponivel no seu dispositivo ou conta') ||
    text.includes('ai mode is not currently available on your device or account');
}

function googleRequiresSignIn(page) {
  return new URL(page.url()).hostname === 'accounts.google.com';
}

async function waitForAnswer(session, previousText, emit) {
  let latest = { sources: [], text: '' };
  let lastChangedAt = Date.now();
  let lastBlockCheckAt = 0;
  let lastAvailabilityCheckAt = 0;
  let emittedText = '';

  const deadline = Date.now() + 45000;

  while (Date.now() < deadline) {
    if (session.page.isClosed()) throw new Error('A sessão do Modo IA foi encerrada.');

    if (googleRequiresSignIn(session.page)) {
      throw new Error('O Modo IA do Google redirecionou para autenticação e não está disponível para esta sessão anónima.');
    }

    let blocked = session.page.url().includes('/sorry/');

    if (!blocked && Date.now() - lastBlockCheckAt > 1500) {
      lastBlockCheckAt = Date.now();
      blocked = await googleIsBlocking(session.page);
    }

    if (blocked) {
      throw new Error('O Google apresentou uma verificação de tráfego. O scraping não tenta contorná-la.');
    }

    if (Date.now() - lastAvailabilityCheckAt > 1500) {
      lastAvailabilityCheckAt = Date.now();

      if (await googleAiUnavailable(session.page)) {
        throw new Error('O Google indica que o Modo IA não está disponível para esta pesquisa anónima ou para este dispositivo/região.');
      }
    }

    latest = await readAnswer(session.page).catch(() => latest);
    let answerText = latest.text;

    if (previousText && answerText.startsWith(previousText)) {
      answerText = answerText.slice(previousText.length).trim();
    }

    if (answerText && answerText !== emittedText) {
      emittedText = answerText;
      lastChangedAt = Date.now();
      session.lastText = latest.text;
      session.sources = latest.sources;

      if (answerText.length >= 2 && typeof emit === 'function') {
        emit({
          conversationId: session.id,
          provider: 'google-ai-mode',
          sources: latest.sources,
          status: 'streaming',
          text: answerText,
        });
      }
    } else if (answerText.length >= 2 && Date.now() - lastChangedAt >= 1000) {
      session.lastText = latest.text;
      session.sources = latest.sources;

      return {
        conversationId: session.id,
        provider: 'google-ai-mode',
        sources: latest.sources,
        status: 'complete',
        text: answerText,
      };
    }

    await session.page.waitForTimeout(250);
  }

  let answerText = latest.text;

  if (previousText && answerText.startsWith(previousText)) answerText = answerText.slice(previousText.length).trim();

  if (answerText.length >= 2) {
    session.lastText = latest.text;
    session.sources = latest.sources;

    return { conversationId: session.id, provider: 'google-ai-mode', sources: latest.sources, status: 'complete', text: answerText };
  }

  if (await googleIsBlocking(session.page)) {
    throw new Error('O Google está a bloquear o pedido automatizado com uma verificação de tráfego.');
  }

  throw new Error('O Google não apresentou uma resposta do Modo IA em 45 segundos.');
}

async function searchGoogleAi(query, onUpdate) {
  return enqueue(async () => {
    const fullQuery = String(query || '').trim().slice(0, 16000);

    if (!fullQuery) throw new Error('A pesquisa do Modo IA está vazia.');

    const context = await getContext();
    const page = await context.newPage();
    const url = new URL('https://www.google.com/search');

    url.searchParams.set('q', fullQuery.slice(0, 1800));
    url.searchParams.set('udm', '50');
    url.searchParams.set('hl', 'pt-PT');
    url.searchParams.set('gl', 'pt');
    url.hash = 'aof=1';
    let session;

    try {
      await navigateWithTransientRetries(page, url.href, {
        goto: { timeout: 30000, waitUntil: 'domcontentloaded' },
        maxAttempts: 3,
      });

      if (await googleIsBlocking(page)) throw new Error('O Google apresentou uma verificação de tráfego. O scraping não tenta contorná-la.');

      if (googleRequiresSignIn(page)) {
        throw new Error('O Modo IA do Google redirecionou para autenticação e não está disponível para esta pesquisa anónima.');
      }

      if (await googleAiUnavailable(page)) {
        throw new Error('O Google indica que o Modo IA não está disponível para esta pesquisa anónima ou para este dispositivo/região.');
      }

      session = { id: crypto.randomUUID(), lastText: '', page, query: fullQuery, sources: [] };
      sessions.set(session.id, session);
      while (sessions.size > 6) {
        const [oldId, oldSession] = sessions.entries().next().value;

        sessions.delete(oldId);

        if (oldSession.page && !oldSession.page.isClosed()) await oldSession.page.close().catch(() => {});
      }

      return await waitForAnswer(session, '', onUpdate);
    } catch (error) {
      if (session) sessions.delete(session.id);

      if (!page.isClosed()) await page.close().catch(() => {});

      throw error;
    }
  });
}

async function followUpGoogleAi(conversationId, message, onUpdate) {
  return enqueue(async () => {
    const text = String(message || '').trim().slice(0, 16000);
    const session = sessions.get(conversationId);

    if (!text) throw new Error('Escreve uma mensagem para o Modo IA do Google.');

    if (!session || session.id !== conversationId || session.page.isClosed()) {
      sessions.delete(conversationId);

      throw new Error('Esta conversa do Modo IA do Google expirou. A iniciar nova sessão...');
    }

    const page = session.page;
    const plate = page.locator('[data-xid="aim-mars-input-plate"]').last();

    let textbox = plate.locator('textarea').last();

    if (!(await textbox.count())) textbox = page.locator('textarea').last();

    if (!(await textbox.count()) || !(await textbox.isVisible().catch(() => false))) {
      throw new Error('Não encontrei a caixa «Pergunta o que quiseres» do Google.');
    }

    const previousText = session.lastText;

    await textbox.fill(text);
    const sendButton = plate.locator('button[data-xid="input-plate-send-button"]').last();

    if (await sendButton.count() && await sendButton.isEnabled().catch(() => false)) {
      await sendButton.click();
    } else {
      await textbox.press('Enter');
    }

    return waitForAnswer(session, previousText, onUpdate);
  });
}

module.exports = { followUpGoogleAi, searchGoogleAi };
