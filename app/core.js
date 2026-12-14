/* Odda core: pure functions behind every tool. Runs in the browser and in Node. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Odda = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- shared

  const count = (text, re) => (text.match(re) || []).length;

  /** Rough token estimate. Not a real tokenizer: good for sizing, not billing. */
  function estimateTokens(text) {
    if (!text) return 0;
    const latin = count(text, /[A-Za-z]/g);
    const digits = count(text, /[0-9]/g);
    const letters = count(text, /\p{L}/gu) - latin;
    const other = count(text, /[^\s\p{L}0-9]/gu);
    return Math.ceil(latin / 4 + digits / 2.5 + letters / 2 + other);
  }

  function parseCsv(text) {
    text = String(text).replace(/^﻿/, '');
    const firstLine = text.split(/\r?\n/, 1)[0] || '';
    const delim = [',', ';', '\t']
      .map(d => [d, firstLine.split(d).length])
      .sort((a, b) => b[1] - a[1])[0][0];
    const rows = [];
    let row = [], field = '', quoted = false, i = 0;
    while (i < text.length) {
      const c = text[i];
      if (quoted) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
          quoted = false; i++; continue;
        }
        field += c; i++; continue;
      }
      if (c === '"' && field === '') { quoted = true; i++; continue; }
      if (c === delim) { row.push(field); field = ''; i++; continue; }
      if (c === '\r') { i++; continue; }
      if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
      field += c; i++;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(r => r.some(x => x.trim() !== ''));
  }

  function csvObjects(text) {
    const rows = parseCsv(text);
    if (!rows.length) return { header: [], rows: [] };
    const header = rows[0].map(h => h.trim());
    return {
      header,
      rows: rows.slice(1).map(r => Object.fromEntries(header.map((h, i) => [h, r[i] ?? '']))),
    };
  }

  function toCsv(header, rows) {
    const cell = v => (/[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
    return [header, ...rows.map(r => header.map(h => String(r[h] ?? '')))]
      .map(r => r.map(cell).join(','))
      .join('\n');
  }

  // ------------------------------------------------------- 1. privacy shield

  const luhn = raw => {
    const d = raw.replace(/\D/g, '');
    let sum = 0;
    for (let i = 0; i < d.length; i++) {
      let n = +d[d.length - 1 - i];
      if (i % 2) { n *= 2; if (n > 9) n -= 9; }
      sum += n;
    }
    return d.length > 0 && sum % 10 === 0;
  };

  const ibanOk = raw => {
    const s = raw.replace(/\s/g, '');
    if (s.length < 15 || s.length > 34) return false;
    const moved = s.slice(4) + s.slice(0, 4);
    let rem = 0;
    for (const ch of moved) {
      const v = /[0-9]/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
      for (const digit of v) rem = (rem * 10 + +digit) % 97;
    }
    return rem === 1;
  };

  // Order is priority: earlier detectors win when two matches overlap.
  const DETECTORS = [
    { type: 'PRIVATE_KEY', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
    { type: 'API_KEY', re: /\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[abprs]-[A-Za-z0-9-]{10,}|hf_[A-Za-z0-9]{30,}|glpat-[A-Za-z0-9_-]{20,})/g },
    { type: 'JWT', re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
    { type: 'EMAIL', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
    { type: 'URL', re: /\bhttps?:\/\/[^\s<>"')\]]+/g },
    { type: 'IBAN', re: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g, ok: ibanOk },
    { type: 'CARD', re: /\b\d(?:[ -]?\d){12,18}\b/g, ok: luhn },
    { type: 'PHONE', re: /(?<![\w.])(?:\+|00)[1-9]\d{0,3}[ -]?\d(?:[ -]?\d){6,12}\b|(?<![\w.])05\d{8}\b/g },
    { type: 'NATIONAL_ID', re: /(?<!\d)[12]\d{9}(?!\d)/g, ok: luhn },
    { type: 'IPV4', re: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g },
  ];
  const REDACT_TYPES = DETECTORS.map(d => d.type);
  const DEFAULT_REDACT_TYPES = REDACT_TYPES.filter(t => t !== 'URL');

  /** Replace sensitive values with stable placeholders; `map` lets you undo it. */
  function redact(text, opts = {}) {
    text = String(text);
    const enabled = opts.types || DEFAULT_REDACT_TYPES;
    // Arabic-Indic and Persian digits are matched as if they were ASCII digits.
    const shadow = text
      .replace(/[٠-٩]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x0660 + 48))
      .replace(/[۰-۹]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x06F0 + 48));
    const hits = [];
    for (const raw of opts.custom || []) {
      const term = raw.trim();
      if (!term) continue;
      const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      for (const m of text.matchAll(re)) hits.push({ s: m.index, e: m.index + m[0].length, type: 'CUSTOM', pr: 0 });
    }
    DETECTORS.forEach((d, i) => {
      if (!enabled.includes(d.type)) return;
      for (const m of shadow.matchAll(d.re)) {
        if (d.ok && !d.ok(m[0])) continue;
        hits.push({ s: m.index, e: m.index + m[0].length, type: d.type, pr: i + 1 });
      }
    });
    hits.sort((a, b) => a.pr - b.pr || a.s - b.s);
    const kept = [];
    for (const h of hits) if (!kept.some(k => h.s < k.e && k.s < h.e)) kept.push(h);
    kept.sort((a, b) => a.s - b.s);

    const map = {}, seen = new Map(), counters = {}, counts = {};
    let out = '', pos = 0;
    for (const h of kept) {
      const value = text.slice(h.s, h.e);
      const key = h.type + '\u0000' + value;
      let ph = seen.get(key);
      if (!ph) {
        counters[h.type] = (counters[h.type] || 0) + 1;
        ph = `[${h.type}_${counters[h.type]}]`;
        seen.set(key, ph);
        map[ph] = value;
      }
      counts[h.type] = (counts[h.type] || 0) + 1;
      out += text.slice(pos, h.s) + ph;
      pos = h.e;
    }
    return { text: out + text.slice(pos), map, counts, total: kept.length };
  }

  function restore(text, map) {
    let out = String(text);
    for (const [ph, value] of Object.entries(map || {})) out = out.split(ph).join(value);
    return out;
  }

  // ------------------------------------------------ 2. hidden text scanner

  const HIDDEN = [
    [0x200B, 0x200B, 'zero-width', 'ZERO WIDTH SPACE'],
    [0x200C, 0x200C, 'joiner', 'ZERO WIDTH NON-JOINER'],
    [0x200D, 0x200D, 'joiner', 'ZERO WIDTH JOINER'],
    [0x2060, 0x2064, 'zero-width', 'WORD JOINER / INVISIBLE OPERATOR'],
    [0xFEFF, 0xFEFF, 'zero-width', 'ZERO WIDTH NO-BREAK SPACE (BOM)'],
    [0x180E, 0x180E, 'zero-width', 'MONGOLIAN VOWEL SEPARATOR'],
    [0x00AD, 0x00AD, 'zero-width', 'SOFT HYPHEN'],
    [0x034F, 0x034F, 'zero-width', 'COMBINING GRAPHEME JOINER'],
    [0x115F, 0x1160, 'zero-width', 'HANGUL FILLER'],
    [0x3164, 0x3164, 'zero-width', 'HANGUL FILLER'],
    [0x202A, 0x202E, 'bidi', 'BIDI EMBEDDING / OVERRIDE'],
    [0x2066, 0x2069, 'bidi', 'BIDI ISOLATE'],
    [0x200E, 0x200F, 'bidi', 'LEFT-TO-RIGHT / RIGHT-TO-LEFT MARK'],
    [0x061C, 0x061C, 'bidi', 'ARABIC LETTER MARK'],
    [0xE0000, 0xE007F, 'tag', 'TAG CHARACTER'],
    [0xE0100, 0xE01EF, 'variation', 'VARIATION SELECTOR SUPPLEMENT'],
    [0x00A0, 0x00A0, 'space', 'NO-BREAK SPACE'],
    [0x2000, 0x200A, 'space', 'UNICODE SPACE'],
    [0x202F, 0x202F, 'space', 'NARROW NO-BREAK SPACE'],
    [0x205F, 0x205F, 'space', 'MEDIUM MATHEMATICAL SPACE'],
    [0x3000, 0x3000, 'space', 'IDEOGRAPHIC SPACE'],
    [0x0000, 0x0008, 'control', 'CONTROL CHARACTER'],
    [0x000B, 0x000C, 'control', 'CONTROL CHARACTER'],
    [0x000E, 0x001F, 'control', 'CONTROL CHARACTER'],
    [0x007F, 0x009F, 'control', 'CONTROL CHARACTER'],
  ];
  const HIDDEN_RISK = { tag: 'high', bidi: 'high', 'zero-width': 'medium', control: 'medium', variation: 'medium', joiner: 'low', space: 'low' };

  function classifyHidden(cp) {
    for (const [lo, hi, category, name] of HIDDEN) if (cp >= lo && cp <= hi) return { category, name };
    return null;
  }

  /**
   * Find characters a reader cannot see but a model still reads.
   * `segments` alternates visible text and findings, for rendering.
   */
  function scanHidden(text, opts = {}) {
    text = String(text);
    const keepJoiners = opts.keepJoiners !== false;
    const findings = [], counts = {}, segments = [];
    let cleaned = '', visible = '', hiddenMessage = '', index = 0;
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      const hit = classifyHidden(cp);
      if (!hit) { cleaned += ch; visible += ch; index += ch.length; continue; }
      const hex = 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');
      const f = { index, cp, hex, name: hit.name, category: hit.category, risk: HIDDEN_RISK[hit.category] };
      findings.push(f);
      counts[hit.category] = (counts[hit.category] || 0) + 1;
      if (visible) { segments.push({ text: visible }); visible = ''; }
      segments.push({ finding: f });
      if (hit.category === 'tag' && cp >= 0xE0020 && cp <= 0xE007E) hiddenMessage += String.fromCharCode(cp - 0xE0000);
      if (hit.category === 'space') cleaned += ' ';
      else if (hit.category === 'joiner' && keepJoiners) cleaned += ch;
      index += ch.length;
    }
    if (visible) segments.push({ text: visible });
    const risk = findings.some(f => f.risk === 'high') ? 'high'
      : findings.some(f => f.risk === 'medium') ? 'medium'
      : findings.length ? 'low' : 'none';
    return { findings, counts, segments, hiddenMessage, cleaned, risk };
  }

  // ------------------------------------------------------- 3. JSON repair

  /** Parse JSON the way models actually emit it; report every repair made. */
  function repairJson(input) {
    const src = String(input == null ? '' : input);
    const fixes = [];
    const note = c => { if (!fixes.includes(c)) fixes.push(c); };
    try {
      const v = JSON.parse(src);
      return { ok: true, value: v, text: JSON.stringify(v, null, 2), fixes };
    } catch (e) { /* fall through to tolerant parsing */ }

    let s = src;
    const fence = s.match(/```[a-zA-Z0-9]*[ \t]*\r?\n?([\s\S]*?)(?:```|$)/);
    if (fence && /[[{]/.test(fence[1])) { s = fence[1]; note('code-fence'); }
    const start = s.search(/[[{]/);
    if (start < 0) return { ok: false, error: 'no-json', fixes };
    if (s.slice(0, start).trim()) note('surrounding-text');
    const n = s.length;
    let i = start;
    const QUOTES = '"\'“‘`';
    const ESC = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '/': '/', '\\': '\\', '"': '"', "'": "'" };

    function ws() {
      for (;;) {
        while (i < n && /\s/.test(s[i])) i++;
        if (s.startsWith('//', i)) { note('comments'); while (i < n && s[i] !== '\n') i++; }
        else if (s.startsWith('/*', i)) { note('comments'); const e = s.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; }
        else if (s.startsWith('...', i)) { note('ellipsis'); i += 3; }
        else break;
      }
    }

    function string() {
      const q = s[i++];
      const closers = q === '"' ? '"' : q === "'" ? "'" : q === '“' ? '”“"' : q === '‘' ? "’‘'" : '`';
      if (q !== '"') note(q === "'" ? 'single-quotes' : 'smart-quotes');
      let out = '';
      for (;;) {
        if (i >= n) { note('truncated'); return out; }
        const c = s[i];
        if (c === '\\') {
          const d = s[i + 1];
          i += 2;
          if (d === undefined) { note('truncated'); return out; }
          if (d === 'u') {
            const hex = s.slice(i, i + 4);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) { out += String.fromCharCode(parseInt(hex, 16)); i += 4; }
            else { note('bad-escape'); out += 'u'; }
          } else if (d in ESC) out += ESC[d];
          else { note('bad-escape'); out += d; }
          continue;
        }
        if (closers.includes(c)) {
          if (q === '"') {
            // A quote only closes the string if what follows looks like JSON structure.
            let j = i + 1, newline = false;
            while (j < n && /\s/.test(s[j])) { if (s[j] === '\n') newline = true; j++; }
            const structural = j >= n || newline || ',:}]'.includes(s[j]) || s.startsWith('//', j) || s.startsWith('/*', j);
            if (!structural) { note('unescaped-quote'); out += c; i++; continue; }
          }
          i++;
          return out;
        }
        if (c === '\n' || c === '\r') note('raw-newline');
        out += c;
        i++;
      }
    }

    function value() {
      ws();
      if (i >= n) { note('truncated'); return null; }
      const c = s[i];
      if (c === '{') return object();
      if (c === '[') return array();
      if (QUOTES.includes(c)) return string();
      const rest = s.slice(i, i + 64);
      const lit = /^(true|false|null|True|False|None|undefined|NaN|-?Infinity)(?![\w$])/.exec(rest);
      if (lit) {
        i += lit[1].length;
        if (lit[1] === 'true') return true;
        if (lit[1] === 'false') return false;
        if (lit[1] === 'null') return null;
        note('non-json-literal');
        return lit[1] === 'True' ? true : lit[1] === 'False' ? false : null;
      }
      const num = /^[-+]?(?:\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+)(?![\w$])/.exec(rest);
      if (num) {
        i += num[0].length;
        if (/^\+|^-?\.|\.$/.test(num[0])) note('number-format');
        return Number(num[0]);
      }
      let end = i;
      while (end < n && !',}]\n'.includes(s[end])) end++;
      const bare = s.slice(i, end).trim();
      if (!bare) { note('missing-value'); return null; }
      i = end;
      note('unquoted-value');
      return bare;
    }

    function object() {
      i++;
      const o = {};
      for (;;) {
        ws();
        if (i >= n) { note('truncated'); break; }
        if (s[i] === '}') { i++; break; }
        if (s[i] === ']') { note('mismatched-bracket'); i++; break; }
        if (s[i] === ',') { i++; note('extra-comma'); continue; }
        let key;
        if (QUOTES.includes(s[i])) key = string();
        else {
          const m = /^[^\s:,{}[\]"']+/.exec(s.slice(i, i + 200));
          if (!m) { i++; note('stray-character'); continue; }
          key = m[0];
          i += key.length;
          note('unquoted-key');
        }
        ws();
        if (i >= n) { note('truncated'); break; }
        if (s[i] === ':') i++;
        else if (s[i] === '=') { i += s[i + 1] === '>' ? 2 : 1; note('missing-colon'); }
        else note('missing-colon');
        ws();
        if (i >= n) { note('truncated'); break; }
        o[key] = value();
        ws();
        if (i >= n) { note('truncated'); break; }
        if (s[i] === ',') { i++; ws(); if (s[i] === '}') note('trailing-comma'); }
        else if (s[i] !== '}' && s[i] !== ']') note('missing-comma');
      }
      return o;
    }

    function array() {
      i++;
      const a = [];
      for (;;) {
        ws();
        if (i >= n) { note('truncated'); break; }
        if (s[i] === ']') { i++; break; }
        if (s[i] === '}') { note('mismatched-bracket'); i++; break; }
        if (s[i] === ',') { i++; note('extra-comma'); continue; }
        a.push(value());
        ws();
        if (i >= n) { note('truncated'); break; }
        if (s[i] === ',') { i++; ws(); if (s[i] === ']') note('trailing-comma'); }
        else if (s[i] !== ']' && s[i] !== '}') note('missing-comma');
      }
      return a;
    }

    const v = value();
    ws();
    if (i < n && s.slice(i).trim()) note('surrounding-text');
    return { ok: true, value: v, text: JSON.stringify(v, null, 2), fixes };
  }

  // --------------------------------------------- 4. fine-tuning data doctor

  const OPENAI_ROLES = ['system', 'developer', 'user', 'assistant', 'tool', 'function'];
  const SHAREGPT_ROLES = ['system', 'human', 'user', 'gpt', 'assistant', 'tool', 'function_call', 'observation'];
  const isText = v => typeof v === 'string' && v.trim() !== '';

  function detectFormat(row) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return 'unknown';
    if (Array.isArray(row.messages)) return 'openai';
    if (Array.isArray(row.conversations)) return 'sharegpt';
    if ('instruction' in row) return 'alpaca';
    if ('prompt' in row && ('completion' in row || 'response' in row)) return 'completion';
    return 'unknown';
  }

  function contentText(content) {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) return content.map(p => (p && typeof p.text === 'string' ? p.text : '')).join('\n');
    return '';
  }

  function rowText(row, format) {
    if (format === 'openai') return row.messages.map(m => contentText(m && m.content)).join('\n');
    if (format === 'sharegpt') return row.conversations.map(m => (m && m.value) || '').join('\n');
    if (format === 'alpaca') return [row.system, row.instruction, row.input, row.output].filter(isText).join('\n');
    if (format === 'completion') return [row.prompt, row.completion ?? row.response].filter(isText).join('\n');
    return JSON.stringify(row);
  }

  function checkRow(row, format) {
    const out = [];
    const err = (code, detail) => out.push({ level: 'error', code, detail });
    const warn = (code, detail) => out.push({ level: 'warning', code, detail });
    if (format === 'unknown') { warn('unknown-format'); return out; }
    if (format === 'openai') {
      const ms = row.messages;
      if (!ms.length) { err('empty-messages'); return out; }
      ms.forEach((m, k) => {
        if (!m || typeof m !== 'object') return err('bad-message', `#${k + 1}`);
        if (!OPENAI_ROLES.includes(m.role)) err('bad-role', `#${k + 1}: ${JSON.stringify(m.role)}`);
        const hasCall = Array.isArray(m.tool_calls) || m.function_call;
        if (!isText(contentText(m.content)) && !hasCall) err('empty-content', `#${k + 1} (${m.role})`);
        if ((m.role === 'system' || m.role === 'developer') && k > 0) warn('system-not-first', `#${k + 1}`);
        if (k > 0 && m.role === ms[k - 1].role && (m.role === 'user' || m.role === 'assistant')) warn('repeated-role', `#${k + 1} (${m.role})`);
      });
      if (!ms.some(m => m && m.role === 'assistant')) err('no-assistant');
      else if (ms[ms.length - 1].role !== 'assistant') warn('last-not-assistant');
      if (!ms.some(m => m && m.role === 'user')) warn('no-user');
    } else if (format === 'sharegpt') {
      const ms = row.conversations;
      if (!ms.length) { err('empty-messages'); return out; }
      ms.forEach((m, k) => {
        if (!m || typeof m !== 'object') return err('bad-message', `#${k + 1}`);
        if (!SHAREGPT_ROLES.includes(m.from)) err('bad-role', `#${k + 1}: ${JSON.stringify(m.from)}`);
        if (!isText(m.value)) err('empty-content', `#${k + 1} (${m.from})`);
      });
      if (!ms.some(m => m && (m.from === 'gpt' || m.from === 'assistant'))) err('no-assistant');
    } else if (format === 'alpaca') {
      if (!isText(row.instruction)) err('empty-content', 'instruction');
      if (!isText(row.output)) err('empty-content', 'output');
    } else if (format === 'completion') {
      if (!isText(row.prompt)) err('empty-content', 'prompt');
      if (!isText(row.completion ?? row.response)) err('empty-content', 'completion');
    }
    return out;
  }

  /** Validate a JSONL training file line by line and build a cleaned copy. */
  function inspectDataset(text) {
    const lines = String(text).replace(/^﻿/, '').split(/\r?\n/);
    const issues = [], formats = {}, seen = new Map(), cleaned = [];
    let total = 0, valid = 0, duplicates = 0, tokenSum = 0, tokenMax = 0, tokenMaxLine = 0;
    lines.forEach((raw, idx) => {
      if (!raw.trim()) return;
      total++;
      const line = idx + 1;
      let row;
      try { row = JSON.parse(raw); }
      catch (e) {
        issues.push({ line, level: 'error', code: 'invalid-json', detail: repairJson(raw).ok ? 'repairable' : '' });
        return;
      }
      const format = detectFormat(row);
      formats[format] = (formats[format] || 0) + 1;
      const found = checkRow(row, format);
      const key = JSON.stringify(row);
      let dup = false;
      if (seen.has(key)) { dup = true; duplicates++; found.push({ level: 'warning', code: 'duplicate', detail: String(seen.get(key)) }); }
      else seen.set(key, line);
      for (const f of found) issues.push({ line, ...f });
      const tokens = estimateTokens(rowText(row, format));
      tokenSum += tokens;
      if (tokens > tokenMax) { tokenMax = tokens; tokenMaxLine = line; }
      if (!found.some(f => f.level === 'error')) {
        valid++;
        if (!dup) cleaned.push(JSON.stringify(row));
      }
    });
    const known = Object.keys(formats).filter(f => f !== 'unknown');
    if (known.length > 1) issues.unshift({ line: 0, level: 'warning', code: 'mixed-formats', detail: known.join(', ') });
    return {
      total, valid, invalid: total - valid, duplicates, formats, issues,
      errors: issues.filter(x => x.level === 'error').length,
      warnings: issues.filter(x => x.level === 'warning').length,
      tokens: { total: tokenSum, avg: total ? Math.round(tokenSum / total) : 0, max: tokenMax, maxLine: tokenMaxLine },
      kept: cleaned.length,
      cleaned: cleaned.join('\n'),
    };
  }

  // -------------------------------------------------- 5. dataset converter

  const CONVERT_FORMATS = ['openai', 'sharegpt', 'alpaca', 'csv'];
  const USER_COLS = ['prompt', 'instruction', 'question', 'input', 'user', 'السؤال'];
  const BOT_COLS = ['response', 'completion', 'output', 'answer', 'assistant', 'الجواب'];

  function readRecords(text, warnings) {
    const t = String(text).replace(/^﻿/, '').trim();
    if (t.startsWith('[')) {
      const v = JSON.parse(t);
      if (!Array.isArray(v)) throw new Error('not-an-array');
      return v;
    }
    const out = [];
    t.split(/\r?\n/).forEach((line, idx) => {
      if (!line.trim()) return;
      try { out.push(JSON.parse(line)); }
      catch (e) { warnings.push({ code: 'skipped-line', detail: String(idx + 1) }); }
    });
    return out;
  }

  function toConversation(row, format) {
    const conv = { system: '', turns: [] };
    if (format === 'openai') {
      for (const m of row.messages || []) {
        const c = contentText(m.content);
        if (m.role === 'system' || m.role === 'developer') conv.system = conv.system ? conv.system + '\n' + c : c;
        else if (m.role === 'user' || m.role === 'assistant') conv.turns.push({ role: m.role, content: c });
      }
    } else if (format === 'sharegpt') {
      if (isText(row.system)) conv.system = row.system;
      for (const m of row.conversations || []) {
        if (m.from === 'system') conv.system = m.value || '';
        else if (m.from === 'human' || m.from === 'user') conv.turns.push({ role: 'user', content: m.value || '' });
        else if (m.from === 'gpt' || m.from === 'assistant') conv.turns.push({ role: 'assistant', content: m.value || '' });
      }
    } else if (format === 'alpaca') {
      conv.system = row.system || '';
      const user = isText(row.input) ? `${row.instruction || ''}\n\n${row.input}` : row.instruction || '';
      conv.turns.push({ role: 'user', content: user }, { role: 'assistant', content: row.output || '' });
    } else if (format === 'completion') {
      conv.turns.push({ role: 'user', content: row.prompt || '' }, { role: 'assistant', content: row.completion ?? row.response ?? '' });
    }
    return conv;
  }

  /** Convert training data between chat JSONL, ShareGPT, Alpaca and CSV. */
  function convertDataset(text, from, to) {
    const warnings = [];
    let convs = [];
    if (from === 'auto') from = /^\s*[[{]/.test(text) ? 'json' : 'csv';
    if (from === 'csv') {
      const { header, rows } = csvObjects(text);
      const find = names => header.find(h => names.includes(h.toLowerCase()));
      const u = find(USER_COLS), a = find(BOT_COLS), sys = find(['system']);
      if (!u || !a) throw new Error('csv-columns');
      convs = rows.map(r => ({
        system: sys ? r[sys] : '',
        turns: [{ role: 'user', content: r[u] }, { role: 'assistant', content: r[a] }],
      }));
    } else {
      for (const row of readRecords(text, warnings)) {
        const f = detectFormat(row);
        if (f === 'unknown') { warnings.push({ code: 'unknown-row' }); continue; }
        convs.push(toConversation(row, f));
      }
    }
    const firstPair = c => {
      const ui = c.turns.findIndex(t => t.role === 'user');
      const ai = c.turns.findIndex((t, k) => t.role === 'assistant' && k > ui);
      return { prompt: ui < 0 ? '' : c.turns[ui].content, response: ai < 0 ? '' : c.turns[ai].content };
    };
    const multi = convs.filter(c => c.turns.length > 2).length;
    let output;
    if (to === 'openai') {
      output = convs.map(c => JSON.stringify({
        messages: [...(c.system ? [{ role: 'system', content: c.system }] : []), ...c.turns],
      })).join('\n');
    } else if (to === 'sharegpt') {
      output = convs.map(c => JSON.stringify({
        ...(c.system ? { system: c.system } : {}),
        conversations: c.turns.map(t => ({ from: t.role === 'user' ? 'human' : 'gpt', value: t.content })),
      })).join('\n');
    } else if (to === 'alpaca') {
      if (multi) warnings.push({ code: 'multi-turn-truncated', detail: String(multi) });
      output = convs.map(c => {
        const p = firstPair(c);
        return JSON.stringify({ ...(c.system ? { system: c.system } : {}), instruction: p.prompt, input: '', output: p.response });
      }).join('\n');
    } else if (to === 'csv') {
      if (multi) warnings.push({ code: 'multi-turn-truncated', detail: String(multi) });
      output = toCsv(['system', 'prompt', 'response'], convs.map(c => ({ system: c.system, ...firstPair(c) })));
    } else throw new Error('unknown-target');
    return { output, count: convs.length, warnings };
  }

  // ------------------------------------------------------- 6. RAG chunker

  const SEPARATORS = ['\n\n', '\n', '. ', '؟ ', '? ', '! ', '، ', ', ', ' '];

  /** Split text on the most natural boundary that fits, with overlap. */
  function chunkText(text, opts = {}) {
    text = String(text);
    const size = Math.max(1, Math.floor(opts.size || 800));
    const overlap = Math.max(0, Math.min(Math.floor(opts.overlap || 0), size - 1));
    const len = opts.unit === 'tokens' ? estimateTokens : s => s.length;

    function split(t, level, limit) {
      if (len(t) <= limit) return [t];
      if (level >= SEPARATORS.length) {
        const step = Math.max(1, Math.floor((limit * t.length) / len(t)));
        const out = [];
        for (let k = 0; k < t.length; k += step) out.push(t.slice(k, k + step));
        return out;
      }
      const sep = SEPARATORS[level];
      const parts = [];
      let from = 0, at;
      while ((at = t.indexOf(sep, from)) !== -1) { parts.push(t.slice(from, at + sep.length)); from = at + sep.length; }
      if (from < t.length) parts.push(t.slice(from));
      if (parts.length <= 1) return split(t, level + 1, limit);
      return parts.flatMap(p => (len(p) > limit ? split(p, level + 1, limit) : [p]));
    }

    const pieces = [];
    let offset = 0;
    for (const p of split(text, 0, size)) { pieces.push({ text: p, start: offset }); offset += p.length; }

    const chunks = [];
    let cur = [];
    const emit = () => {
      const body = cur.map(p => p.text).join('');
      if (!body.trim()) return;
      chunks.push({
        index: chunks.length, text: body, start: cur[0].start, end: cur[0].start + body.length,
        chars: body.length, tokens: estimateTokens(body),
      });
    };
    for (const piece of pieces) {
      const curText = cur.map(p => p.text).join('');
      if (cur.length && len(curText + piece.text) > size) {
        emit();
        // Carry the end of this chunk into the next one, cut on a natural boundary.
        let tail = '';
        if (overlap > 0) {
          const bits = split(curText, 0, overlap);
          for (let k = bits.length - 1; k >= 0 && len(bits[k] + tail) <= overlap; k--) tail = bits[k] + tail;
        }
        const fits = tail && tail.length < curText.length && len(tail + piece.text) <= size;
        cur = fits ? [{ text: tail, start: piece.start - tail.length }] : [];
      }
      cur.push(piece);
    }
    if (cur.length) emit();
    return chunks;
  }

  // ------------------------------------------------------- 7. prompt diff

  function lcsOps(A, B) {
    const n = A.length, m = B.length, w = m + 1;
    const dp = new Uint16Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * w + j] = A[i] === B[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
      }
    }
    const ops = [];
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { ops.push(['eq', A[i]]); i++; j++; }
      else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) ops.push(['del', A[i++]]);
      else ops.push(['ins', B[j++]]);
    }
    while (i < n) ops.push(['del', A[i++]]);
    while (j < m) ops.push(['ins', B[j++]]);
    return ops;
  }

  /** Word-level diff between two prompts or two model outputs. */
  function diffText(a, b) {
    const A = String(a).match(/\s+|[^\s]+/g) || [];
    const B = String(b).match(/\s+|[^\s]+/g) || [];
    let p = 0;
    while (p < A.length && p < B.length && A[p] === B[p]) p++;
    let ea = A.length, eb = B.length;
    while (ea > p && eb > p && A[ea - 1] === B[eb - 1]) { ea--; eb--; }
    const midA = A.slice(p, ea), midB = B.slice(p, eb);
    const coarse = midA.length * midB.length > 6e6;
    const mid = coarse ? [...midA.map(t => ['del', t]), ...midB.map(t => ['ins', t])] : lcsOps(midA, midB);
    const raw = [...A.slice(0, p).map(t => ['eq', t]), ...mid, ...A.slice(ea).map(t => ['eq', t])];

    const ops = [];
    const stats = { same: 0, removed: 0, added: 0 };
    for (const [type, t] of raw) {
      if (t.trim()) stats[type === 'eq' ? 'same' : type === 'del' ? 'removed' : 'added']++;
      const last = ops[ops.length - 1];
      if (last && last.type === type) last.text += t;
      else ops.push({ type, text: t });
    }
    const denom = 2 * stats.same + stats.removed + stats.added;
    stats.similarity = denom ? Math.round((2 * stats.same * 1000) / denom) / 10 : 100;
    return { ops, stats, coarse };
  }

  // ---------------------------------------------------- 8. batch builder

  /** Fill a {{variable}} template once per CSV row. */
  function buildBatch(template, csvText) {
    template = String(template);
    const { header, rows } = csvObjects(csvText);
    const vars = [...new Set([...template.matchAll(/\{\{\s*([^{}\s]+)\s*\}\}/g)].map(m => m[1]))];
    const missing = vars.filter(v => !header.includes(v));
    const unused = header.filter(h => !vars.includes(h));
    const prompts = rows.map(r => template.replace(/\{\{\s*([^{}\s]+)\s*\}\}/g, (whole, name) => (name in r ? r[name] : whole)));
    return { vars, missing, unused, prompts, rows: rows.length };
  }

  function batchToJsonl(prompts, system) {
    return prompts.map((p, k) => JSON.stringify({
      custom_id: `row-${k + 1}`,
      messages: [...(system && system.trim() ? [{ role: 'system', content: system }] : []), { role: 'user', content: p }],
    })).join('\n');
  }

  return {
    estimateTokens, parseCsv, csvObjects, toCsv,
    redact, restore, REDACT_TYPES, DEFAULT_REDACT_TYPES,
    scanHidden,
    repairJson,
    inspectDataset, detectFormat,
    convertDataset, CONVERT_FORMATS,
    chunkText,
    diffText,
    buildBatch, batchToJsonl,
  };
});
