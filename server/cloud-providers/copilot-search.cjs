'use strict';

const crypto = require('crypto');
const { loadModule } = require('./resolve-dep.cjs');
const cheerio = loadModule('cheerio');
const BING_ORIGIN = 'https://www.bing.com';
const API_BASE = BING_ORIGIN + '/copilotsearch/api/v1';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const COOKIE_TTL_MS = 20 * 60 * 1000;
const GENERATION_TIMEOUT_MS = 45000;
const STREAM_DELIMITER = '::csbreak::';

let sessionCookies = '';
let sessionCookieAt = 0;
let sessionCookieJob = null;

function updateCookies(headers) {
  const setCookies = headers.getSetCookie ? headers.getSetCookie() : [];

  if (!setCookies.length) return;

  const jar = new Map(sessionCookies.split(/;\s*/).filter(Boolean).map((pair) => {
    const at = pair.indexOf('=');

    return at > 0 ? [pair.slice(0, at), pair] : ['', ''];
  }).filter((pair) => pair[0]));

  for (const cookie of setCookies) {
    const pair = cookie.split(';', 1)[0];
    const at = pair.indexOf('=');

    if (at > 0) jar.set(pair.slice(0, at), pair);
  }
  sessionCookies = [...jar.values()].join('; ');
}

async function seedSessionCookies() {
  const response = await fetch(BING_ORIGIN + '/', {
    headers: {
      'Accept-Language': 'pt-PT,pt;q=0.9,en-US;q=0.8,en;q=0.7',
      'User-Agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) throw providerError('Não foi possível iniciar uma sessão anónima no Bing (HTTP ' + response.status + ')', response.status);

  updateCookies(response.headers);

  if (!sessionCookies) throw providerError('O Bing não devolveu cookies anónimos para iniciar o Modo IA', 502);

  sessionCookieAt = Date.now();
}

async function getSessionCookies() {
  if (sessionCookies && Date.now() - sessionCookieAt < COOKIE_TTL_MS) return sessionCookies;

  if (!sessionCookieJob) {
    sessionCookieJob = seedSessionCookies().finally(() => { sessionCookieJob = null; });
  }

  await sessionCookieJob;

  return sessionCookies;
}

function apiUrl(apiPath, impressionId, suffix, geo) {
  const url = new URL(API_BASE + apiPath);

  url.searchParams.set('IID', 'SnrVertical.mtv1');
  url.searchParams.set('IG', impressionId);
  url.searchParams.set('SFX', String(suffix));

  if (geo && geo.cc) url.searchParams.set('cc', String(geo.cc).slice(0, 8));

  return url;
}

function makeAnswerDom() {
  const $ = cheerio.load('<div class="cht_text"></div>');
  const root = $('.cht_text').first();

  return { $, root };
}

function isWithinRoot(node, rootNode) {
  for (let current = node; current; current = current.parent) {
    if (current === rootNode) return true;
  }

  return false;
}

function findInsertionNode($, root, insertionId) {
  const selector = String(insertionId || '').trim();

  if (!/^\.cht_text(?:\s+\.frg-ins\d+)*$/.test(selector)) return null;

  if (selector === '.cht_text') return root;

  const node = $(selector).first();

  return node.length && isWithinRoot(node[0], root[0]) ? node : null;
}

function findLevelNode($, node, root, level) {
  if (level === 0) return node;

  let remaining = level;
  let current = node[0];

  while (current && isWithinRoot(current, root[0])) {
    const hasInsertLevel = current.attribs && Object.prototype.hasOwnProperty.call(current.attribs, 'inslvl');

    if (remaining === 0 && hasInsertLevel) return $(current);

    if (hasInsertLevel) remaining--;

    current = current.parent;
  }

  return null;
}

function applyHtmlFragment(state, value) {
  if (!value || !Array.isArray(value.levelFragments)) return false;

  const { $, root } = state;
  const insertionNode = findInsertionNode($, root, value.insertionId);

  if (!insertionNode) return false;

  let fragments = value.levelFragments.map((part) => ({
    html: part && part[1],
    level: Number.isFinite(Number(part && part[0])) ? Number(part[0]) : 0,
  })).filter((part) => typeof part.html === 'string' && part.html);

  if (value.operation === 1) fragments.sort((a, b) => a.level - b.level);

  let changed = false;

  for (const fragment of fragments) {
    const target = findLevelNode($, insertionNode, root, fragment.level);

    if (!target || !target.length) continue;

    const parsed = cheerio.load(fragment.html, null, false);
    const elements = parsed.root().children().toArray().filter((node) => node.type === 'tag' && node.name !== 'script');

    if (!elements.length) continue;

    if (value.operation === 1) {
      if (target[0] === root[0]) target.empty().append(elements);
      else target.replaceWith(elements);
    } else {
      target.append(elements);
    }

    changed = true;
  }

  return changed;
}

function safeSource(url, label) {
  try {
    const parsed = new URL(url);

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;

    return {
      domain: parsed.hostname.replace(/^www\./, ''),
      label: String(label || parsed.hostname).replace(/\s*\+\s*\d+\s*$/, '').replace(/\s+/g, ' ').trim().slice(0, 80),
      url: parsed.href,
    };
  } catch {
    return null;
  }
}

function extractBlocks(state) {
  const { $, root } = state;
  const selector = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,pre';
  const blockTags = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote', 'pre']);
  const nodes = root.find(selector).toArray().filter((node) => {
    let parent = node.parent;

    while (parent && parent !== root[0]) {
      if (blockTags.has(parent.name)) return false;

      parent = parent.parent;
    }

    return true;
  });

  return nodes.map((node) => {
    const element = $(node);
    const fragment = cheerio.load($.html(node), null, false);

    fragment('a').remove();
    const tag = String(node.name || '').toLowerCase();
    const rawText = fragment.root().text();
    const text = tag === 'pre'
      ? rawText.replace(/\r\n?/g, '\n')
      : rawText.replace(/\r\n?/g, '\n').replace(/\*\*/g, '').trim();
    const sources = element.find('a[href]').toArray()
      .map((anchor) => safeSource($(anchor).attr('href'), $(anchor).text()))
      .filter(Boolean);
    const kind = tag === 'pre' ? 'code'
      : /^h[1-6]$/.test(tag) ? 'heading'
      : tag === 'li' ? 'list'
      : tag === 'blockquote' ? 'quote'
      : 'paragraph';
    const codeClass = (tag === 'pre' && element.find('code').first().attr('class')) || '';
    const languageMatch = codeClass.match(/(?:^|\s)language-([a-z0-9_+-]+)/i);
    const language = languageMatch ? languageMatch[1] : '';
    const parentList = tag === 'li' ? element.closest('ol,ul').first().get(0) : null;

    return {
      kind,
      sources,
      text,
      ...(kind === 'heading' ? { level: Number(tag.slice(1)) } : {}),
      ...(kind === 'list' ? { ordered: Boolean(parentList && parentList.name === 'ol') } : {}),
      ...(kind === 'code' && language ? { language } : {}),
    };
  }).filter((block) => block.text.length > 0);
}

function blocksToMarkdown(blocks) {
  let out = '';

  for (const block of blocks || []) {
    if (!block || !block.text) continue;

    if (block.kind === 'heading') {
      const hashes = '#'.repeat(Math.min(6, Math.max(1, block.level || 3)));

      out += `${hashes} ${block.text}\n\n`;
    } else if (block.kind === 'list') {
      out += `${block.ordered ? '1.' : '-'} ${block.text}\n`;
    } else if (block.kind === 'quote') {
      out += `> ${block.text.replace(/\n/g, '\n> ')}\n\n`;
    } else if (block.kind === 'code') {
      out += `\`\`\`${block.language || ''}\n${block.text}\n\`\`\`\n\n`;
    } else {
      out += `${block.text}\n\n`;
    }
  }

  return out.trim();
}

function buildSummary(state, status, conversation) {
  const blocks = extractBlocks(state);
  const seen = new Set();
  const sources = [];

  for (const block of blocks) {
    for (const source of block.sources) {
      if (seen.has(source.url)) continue;

      seen.add(source.url);
      sources.push(source);
    }
  }

  return {
    blocks,
    provider: 'bing-copilot',
    sources,
    status,
    text: blocksToMarkdown(blocks),
    ...(conversation ? { conversation } : {}),
  };
}

function parseRecord(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('O Bing enviou um fragmento inválido para o Modo IA');
  }
}

function acceptLanguage(geo) {
  const mkt = String((geo && geo.mkt) || '').trim();

  if (/^[a-z]{2}(?:-[A-Z]{2})?$/.test(mkt)) {
    const language = mkt.split('-')[0];

    return mkt + ',' + language + ';q=0.9,en;q=0.8';
  }

  return 'pt-PT,pt;q=0.9,en;q=0.8';
}

function providerError(message, statusCode) {
  const error = new Error(message);

  error.provider = 'bing-copilot';

  if (Number.isFinite(statusCode)) error.statusCode = statusCode;

  return error;
}

async function* readRecords(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  let buffer = '';
  let streamEnded = false;

  try {
    while (true) {
      const chunk = await reader.read();

      if (chunk.done) {
        streamEnded = true;

        break;
      }

      buffer += decoder.decode(chunk.value, { stream: true });
      let end;

      while ((end = buffer.indexOf(STREAM_DELIMITER)) >= 0) {
        const record = buffer.slice(0, end).trim();

        buffer = buffer.slice(end + STREAM_DELIMITER.length).replace(/^\r?\n/, '');

        if (record) yield parseRecord(record);
      }
    }
    buffer += decoder.decode();

    if (buffer.trim()) yield parseRecord(buffer.trim());
  } finally {
    if (!streamEnded) await reader.cancel().catch(() => {});

    reader.releaseLock();
  }
}

async function generateCopilotChat(query, geo, onUpdate, existingConversation) {
  query = String(query || '').trim().slice(0, 14000);

  if (!query) throw new Error('A mensagem para o Bing Copilot está vazia.');

  if (existingConversation && (!existingConversation.conversationId || !existingConversation.impressionId || !existingConversation.etag)) {
    throw new Error('A conversa do Bing Copilot está incompleta.');
  }

  const cookies = await getSessionCookies();
  const impressionId = existingConversation
    ? String(existingConversation.impressionId).slice(0, 128)
    : crypto.randomBytes(16).toString('hex').toUpperCase();
  const referer = new URL(BING_ORIGIN + '/copilotsearch');

  if (!existingConversation) referer.searchParams.set('q', query.slice(0, 200));

  referer.searchParams.set('FORM', 'CSSCOP');
  const commonHeaders = {
    'Accept-Language': acceptLanguage(geo),
    'Cookie': cookies,
    'Origin': BING_ORIGIN,
    'Referer': referer.href,
    'User-Agent': USER_AGENT,
    'X-CSRF-Protection': '1',
  };

  let conversationId;
  let etag;

  if (existingConversation) {
    conversationId = String(existingConversation.conversationId).slice(0, 256);
    etag = String(existingConversation.etag).slice(0, 256);
  } else {
    const created = await fetch(apiUrl('/conversations', impressionId, 1, geo), {
      body: JSON.stringify({ schema_version: '1.0' }),
      headers: Object.assign({}, commonHeaders, {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      }),
      method: 'POST',
      signal: AbortSignal.timeout(8000),
    });

    updateCookies(created.headers);

    if (!created.ok) throw providerError('Bing Copilot não conseguiu criar uma conversa (HTTP ' + created.status + ')', created.status);

    const createdConversation = await created.json();

    conversationId = createdConversation && createdConversation.conversation_id;
    etag = created.headers.get('etag');

    if (!conversationId || !etag) {
      throw providerError('Bing Copilot devolveu uma conversa sem identificador ou ETag', 502);
    }
  }

  const generated = await fetch(apiUrl('/conversations/' + encodeURIComponent(conversationId) + '/generate', impressionId, 2, geo), {
    body: JSON.stringify({ context_items: [], query, schema_version: '1.0' }),
    headers: Object.assign({}, commonHeaders, {
      'Accept': 'text/plain',
      'Content-Type': 'application/json',
      'Idempotency-Key': crypto.randomUUID(),
      'If-Match': etag,
    }),
    method: 'POST',
    signal: AbortSignal.timeout(GENERATION_TIMEOUT_MS),
  });

  updateCookies(generated.headers);

  if (!generated.ok) throw providerError('Bing Copilot não conseguiu gerar uma resposta (HTTP ' + generated.status + ')', generated.status);

  if (!generated.body || !generated.body.getReader) {
    throw providerError('Bing Copilot não devolveu um fluxo de resposta legível', 502);
  }

  const state = makeAnswerDom();
  const conversationState = {
    conversationId: String(conversationId),
    etag: generated.headers.get('etag') || etag,
    impressionId,
  };

  let responseEnded = false;

  for await (const event of readRecords(generated)) {
    if (!event || typeof event.type !== 'string') continue;

    if (event.type === 'htmlFragment') {
      if (applyHtmlFragment(state, event.value)) {
        const partial = buildSummary(state, 'streaming', conversationState);

        if (partial.blocks.length && typeof onUpdate === 'function') onUpdate(partial);
      }
    } else if (event.type === 'deleteHTMLFragment') {
      const target = event.value && findInsertionNode(state.$, state.root, event.value.insertionId);

      if (target && target[0] !== state.root[0]) target.remove();
    } else if (event.type === 'clientEndpointError') {
      const detail = event.value && (event.value.message || event.value.code);

      throw providerError('Bing Copilot encerrou a geração com erro' + (detail ? ': ' + detail : ''), 502);
    } else if (event.type === 'responseEnd') {
      responseEnded = true;
    }
  }

  if (!responseEnded) throw providerError('O fluxo do Bing Copilot terminou sem evento de conclusão', 502);

  const summary = buildSummary(state, 'complete', conversationState);

  if (!summary.blocks.length) throw providerError('O Bing Copilot concluiu sem conteúdo de resposta', 502);

  if (typeof onUpdate === 'function') onUpdate(summary);

  return summary;
}

module.exports = { blocksToMarkdown, generateCopilotChat };
