'use strict';

const MAX_TRANSIENT_ATTEMPTS = 3;

function normalized(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function classifyAccess({ status = 0, text = '', title = '', url = '' } = {}) {
  let host = '';
  let pathname = '';

  try {
    const parsed = new URL(url);

    host = parsed.hostname.toLowerCase();
    pathname = parsed.pathname.toLowerCase();
  } catch {}

  const body = normalized(`${title}\n${text}`).slice(0, 12000);

  if (
    /\/sorry(?:\/|$)/.test(pathname) ||
    /unusual traffic|traffic from your computer network|automated quer|verify you are human|complete (?:the )?captcha|trafego (?:fora do comum|incomum)|verificacao (?:de )?(?:trafego|acesso)|sistemas detetaram/.test(body)
  ) {
    return 'verification-required';
  }

  if (status === 429 || /too many requests|rate limit|temporarily blocked/.test(body)) return 'rate-limited';

  if (status === 401 || host === 'accounts.google.com' || /\/auth\/(?:login|signup)/.test(pathname)) return 'sign-in-required';

  if (/caixa de mensagem em acesso anonimo|requer autenticacao|requires authentication|login required/.test(body)) return 'sign-in-required';

  if (status === 403 || /access denied|request forbidden/.test(body)) return 'access-denied';

  if (/ai mode is not currently available|modo ia nao esta atualmente disponivel/.test(body)) return 'feature-unavailable';

  if (status >= 500 && status <= 599) return 'upstream-error';

  return 'unknown';
}

function shouldRetryNavigation({ attempt = 1, classification = 'unknown', error, maxAttempts = MAX_TRANSIENT_ATTEMPTS, status = 0 } = {}) {
  if (attempt >= maxAttempts || !['unknown', 'upstream-error'].includes(classification)) return false;

  if (status >= 400 && status < 500) return false;

  if (status >= 500 && status <= 599) return true;

  const message = String((error && (error.message || error)) || '');

  return /ERR_(?:TIMED_OUT|CONNECTION_RESET|NETWORK_CHANGED|INTERNET_DISCONNECTED)|ECONNRESET|ETIMEDOUT|Navigation timeout/i.test(message);
}

function errorForClassification(classification, status, url = '') {
  let host = '';

  try { host = new URL(url).hostname.toLowerCase(); } catch {}
  const providerName = /(^|\.)chatgpt\.com$/.test(host) ? 'O ChatGPT'
    : /(^|\.)gemini\.google\.com$/.test(host) ? 'O Gemini'
    : /(^|\.)google\./.test(host) ? 'O Modo IA do Google'
    : /(^|\.)bing\.com$/.test(host) ? 'O Bing Copilot' : 'O site';
  const messages = {
    'access-denied': `${providerName} recusou este pedido (HTTP 403).`,
    'feature-unavailable': 'A funcionalidade de IA não está disponível nesta sessão, conta ou região.',
    'rate-limited': 'O site limitou os pedidos. As tentativas automáticas foram interrompidas.',
    'sign-in-required': 'O site exige uma sessão autenticada que este browser anónimo não possui.',
    'upstream-error': `O site devolveu um erro temporário (HTTP ${status}).`,
    'verification-required': 'O site pediu uma verificação de acesso. As tentativas automáticas foram interrompidas.',
  };
  const error = new Error(messages[classification] || `A navegação terminou sem uma página utilizável (HTTP ${status || 'desconhecido'}).`);

  error.code = classification;
  error.statusCode = status || 0;

  return error;
}

async function snapshot(page, response) {
  const [title, text] = await Promise.all([
    page.title().catch(() => ''),
    page.locator('body').innerText({ timeout: 1200 }).catch(() => ''),
  ]);

  return { status: response ? response.status() : 0, text: text.slice(0, 12000), title, url: page.url() };
}

async function navigateWithTransientRetries(page, url, options = {}) {
  const maxAttempts = Math.max(1, Math.min(MAX_TRANSIENT_ATTEMPTS, Number(options.maxAttempts) || MAX_TRANSIENT_ATTEMPTS));

  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let response = null;
    let attemptError = null;

    try {
      response = await page.goto(url, options.goto || { timeout: 30000, waitUntil: 'domcontentloaded' });
    } catch (error) {
      attemptError = error;
      lastError = error;
    }

    const state = await snapshot(page, response);
    const classification = classifyAccess(state);

    if (classification !== 'unknown' && classification !== 'upstream-error') {
      throw errorForClassification(classification, state.status, state.url);
    }

    if (response && state.status >= 400 && state.status < 500) {
      throw errorForClassification(classifyAccess(state), state.status, state.url);
    }

    if (!attemptError && !(state.status >= 500 && state.status <= 599)) return state;

    if (!shouldRetryNavigation({ attempt, classification, error: attemptError, maxAttempts, status: state.status })) {
      if (state.status >= 500) throw errorForClassification('upstream-error', state.status);

      if (attemptError || lastError) throw attemptError || lastError;

      return state;
    }

    await page.waitForTimeout(Math.min(1200, 300 * (2 ** (attempt - 1))));
  }

  if (lastError) throw lastError;

  return snapshot(page, null);
}

module.exports = {
  classifyAccess,
  errorForClassification,
  MAX_TRANSIENT_ATTEMPTS,
  navigateWithTransientRetries,
  shouldRetryNavigation,
};
