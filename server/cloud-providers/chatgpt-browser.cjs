'use strict';

const crypto = require('crypto');
const { launchAnonymousBrowserContext } = require('./browser-ai-runtime.cjs');
const { navigateWithTransientRetries } = require('./browser-ai-diagnostics.cjs');
const ANSWER_TIMEOUT_MS = 45000;

let contextPromise = null;
let queue = Promise.resolve();

const sessions = new Map();

function enqueue(work) {
  const job = queue.then(work);

  queue = job.catch(() => {});

  return job;
}

async function getContext() {
  if (!contextPromise) {
    contextPromise = launchAnonymousBrowserContext('chatgpt').catch((error) => {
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
    const answers = Array.from(document.querySelectorAll('[data-message-author-role="assistant"]'));
    const container = answers.reverse().find((element) => (element.innerText || '').trim());

    if (!container) return { sources: [], text: '' };

    const sources = [];
    const seen = new Set();

    for (const link of container.querySelectorAll('a[href]')) {
      try {
        const url = new URL(link.href, location.href);

        if (!/^https?:$/.test(url.protocol) || url.hostname === 'chatgpt.com' || seen.has(url.href)) continue;

        seen.add(url.href);
        sources.push({
          title: (link.innerText || link.getAttribute('aria-label') || url.hostname).trim(),
          url: url.href,
        });

        if (sources.length >= 8) break;
      } catch {}
    }

    return { sources, text: (container.innerText || '').trim() };
  });
}

async function findComposer(page, wait) {
  const selectors = [
    '[data-testid="prompt-textarea"]',
    '[contenteditable="true"][role="textbox"]',
    '[contenteditable="true"]',
  ];

  for (const selector of selectors) {
    const field = page.locator(selector).last();

    if ((await field.count()) && (await field.isVisible().catch(() => false))) return field;
  }

  if (wait) {
    await page.locator(selectors.join(', ')).last().waitFor({ state: 'visible', timeout: 12000 }).catch(() => {});
    for (const selector of selectors) {
      const field = page.locator(selector).last();

      if ((await field.count()) && (await field.isVisible().catch(() => false))) return field;
    }
  }

  return null;
}

async function submitMessage(page, message) {
  if (/\/auth\/login|\/auth\/signup/.test(page.url())) {
    throw new Error('O ChatGPT redirecionou para autenticação e não disponibilizou acesso anónimo.');
  }

  const field = await findComposer(page, true);

  if (!field) {
    if (/\/auth\/login|\/auth\/signup/.test(page.url())) {
      throw new Error('O ChatGPT redirecionou para autenticação e não disponibilizou acesso anónimo.');
    }

    throw new Error('O ChatGPT não disponibilizou a caixa de mensagem em acesso anónimo.');
  }

  await field.fill(message);
  const send = page.locator('button[data-testid="send-button"], button[data-testid="composer-submit-button"]').last();

  if ((await send.count()) && (await send.isEnabled().catch(() => false))) await send.click();
  else await field.press('Enter');
}

async function waitForAnswer(session, previousText, onUpdate) {
  let latest = { sources: [], text: '' };
  let emittedText = '';
  let lastChangedAt = Date.now();

  const deadline = Date.now() + ANSWER_TIMEOUT_MS;

  while (Date.now() < deadline) {
    if (session.page.isClosed()) throw new Error('A sessão do ChatGPT foi encerrada.');

    latest = await readAnswer(session.page).catch(() => latest);
    let text = latest.text;

    if (previousText && text.startsWith(previousText)) text = text.slice(previousText.length).trim();

    if (text && text !== emittedText) {
      emittedText = text;
      lastChangedAt = Date.now();
      session.lastText = latest.text;
      session.sources = latest.sources;

      if (text.length >= 2 && typeof onUpdate === 'function') {
        onUpdate({
          conversationId: session.id,
          provider: 'chatgpt-web',
          sources: latest.sources,
          status: 'streaming',
          text,
        });
      }
    } else if (text.length >= 2 && Date.now() - lastChangedAt >= 1000) {
      session.lastText = latest.text;
      session.sources = latest.sources;

      return {
        conversationId: session.id,
        provider: 'chatgpt-web',
        sources: latest.sources,
        status: 'complete',
        text,
      };
    }

    await session.page.waitForTimeout(250);
  }

  let text = latest.text;

  if (previousText && text.startsWith(previousText)) text = text.slice(previousText.length).trim();

  if (text.length >= 2) {
    session.lastText = latest.text;
    session.sources = latest.sources;

    return { conversationId: session.id, provider: 'chatgpt-web', sources: latest.sources, status: 'complete', text };
  }

  const url = session.page.url();

  if (/\/auth\/login|\/auth\/signup/.test(url)) {
    throw new Error('O ChatGPT requer autenticação para esta pesquisa.');
  }

  throw new Error('O ChatGPT não apresentou uma resposta anónima em 45 segundos.');
}

async function searchChatGpt(query, onUpdate) {
  return enqueue(async () => {
    query = String(query || '').trim().slice(0, 16000);

    if (!query) throw new Error('A mensagem para o ChatGPT está vazia.');

    const context = await getContext();
    const page = await context.newPage();

    try {
      await navigateWithTransientRetries(page, 'https://chatgpt.com/', {
        goto: { timeout: 30000, waitUntil: 'domcontentloaded' },
        maxAttempts: 3,
      });
    } catch (error) {
      if (!page.isClosed()) await page.close().catch(() => {});

      throw error;
    }
    const session = { id: crypto.randomUUID(), lastText: '', page, query, sources: [] };

    sessions.set(session.id, session);
    while (sessions.size > 6) {
      const [oldId, oldSession] = sessions.entries().next().value;

      sessions.delete(oldId);

      if (oldSession.page && !oldSession.page.isClosed()) await oldSession.page.close().catch(() => {});
    }
    try {
      await submitMessage(page, query);

      return await waitForAnswer(session, '', onUpdate);
    } catch (error) {
      sessions.delete(session.id);

      if (!page.isClosed()) await page.close().catch(() => {});

      throw error;
    }
  });
}

async function followUpChatGpt(conversationId, message, onUpdate) {
  return enqueue(async () => {
    const text = String(message || '').trim().slice(0, 16000);
    const session = sessions.get(conversationId);

    if (!text) throw new Error('Escreve uma mensagem para o ChatGPT.');

    if (!session || session.id !== conversationId || session.page.isClosed()) {
      sessions.delete(conversationId);

      throw new Error('Esta conversa do ChatGPT expirou.');
    }

    const previousText = session.lastText;

    await submitMessage(session.page, text);

    return waitForAnswer(session, previousText, onUpdate);
  });
}

module.exports = { followUpChatGpt, searchChatGpt };
