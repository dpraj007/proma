// Anti-drift guard: spec.mjs must equal the tables and regexes of PROTOCOL.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PROTOCOL_PATH, mdTable, ticks } from './_helpers.mjs';
import * as S from '../../cli/lib/spec.mjs';

const md = readFileSync(PROTOCOL_PATH, 'utf8').replace(/\r\n/g, '\n');

test('protocol version marker matches PROTOCOL_VERSION', () => {
  assert.equal(md.split('\n')[0], `<!-- proma-protocol: ${S.PROTOCOL_VERSION} -->`);
});

test('section 6 enum table equals ENUMS', () => {
  const rows = mdTable(md, '| Name | Values |');
  assert.equal(rows.length, Object.keys(S.ENUMS).length);
  for (const [name, values] of rows) {
    const key = S.ENUM_TITLES[name];
    assert.ok(key, `unknown enum title ${name}`);
    assert.deepEqual([...S.ENUMS[key]], ticks(values), name);
  }
});

test('section 6 transition table equals TRANSITIONS', () => {
  const rows = mdTable(md, '| Record | Transitions |');
  const typeOf = { Task: 'task', Epic: 'epic', Inbox: 'in', ADR: 'adr' };
  for (const [record, cell] of rows) {
    const parsed = {};
    for (const clause of cell.split(';')) {
      const chain = ticks(clause.replace(/→/g, ' ')).length ? clause.trim() : '';
      const parts = chain.split('→').map((p) => p.trim());
      // "a→b/c" is a fan-out; "a→b→c" is a chain
      if (parts.length === 2) {
        parsed[ticks(parts[0])[0]] = ticks(parts[1]);
      } else {
        for (let i = 0; i < parts.length - 1; i += 1) {
          parsed[ticks(parts[i])[0]] = [ticks(parts[i + 1])[0]];
        }
      }
    }
    const actual = S.TRANSITIONS[typeOf[record]];
    for (const [from, tos] of Object.entries(parsed)) {
      assert.deepEqual([...actual[from]].sort(), [...tos].sort(), `${record} ${from}`);
    }
    const nonTerminal = Object.keys(actual).filter((k) => actual[k].length > 0);
    assert.deepEqual(nonTerminal.sort(), Object.keys(parsed).sort(), `${record} sources`);
  }
});

test('section 7 ID table equals ID_PATTERNS', () => {
  const rows = mdTable(md, '| Kind | Final ID | Provisional ID |');
  const prefixOf = { Epic: 'EPIC', Task: 'TASK', Inbox: 'IN', ADR: 'ADR' };
  assert.equal(rows.length, 4);
  for (const [kind, fin, prov] of rows) {
    const p = S.ID_PATTERNS[prefixOf[kind]];
    assert.equal(p.final.source, ticks(fin)[0], `${kind} final`);
    if (prov === 'not allowed') assert.equal(p.provisional, null);
    else assert.equal(p.provisional.source, ticks(prov)[0], `${kind} provisional`);
  }
});

test('section 3 heading regex and section 14 LOG regex match the spec text', () => {
  assert.ok(md.includes(`\`${S.HEADING_RE.source}\``), 'heading regex');
  assert.ok(md.includes(`\`${S.LOG_LINE_RE.source}\``), 'log regex');
});

test('section 14 event list equals LOG_EVENTS', () => {
  const m = /Events: `([^`]+)`/.exec(md);
  assert.deepEqual([...S.LOG_EVENTS], m[1].split(' '));
});

test('section 15 agent-id regex matches the spec text', () => {
  assert.ok(md.includes(`\`${S.AGENT_ID_RE.source.replaceAll('\\/', '/')}\``));
});

test('section 4 field tables equal FIELDS', () => {
  const anchors = { task: '**TASK**', epic: '**EPIC**', in: '**IN**', adr: '**ADR**' };
  for (const [type, anchor] of Object.entries(anchors)) {
    const rows = mdTable(md, (l) => l.startsWith(anchor));
    const fromSpec = Object.fromEntries(rows.map(([field, req]) => [ticks(field)[0], req]));
    const fromCode = Object.fromEntries(Object.entries(S.FIELDS[type]).map(([k, v]) => [k, v.req]));
    assert.deepEqual(fromCode, fromSpec, type);
  }
});

test('section 18 EXTENSIONS field table equals FIELDS.extension', () => {
  const start = md.indexOf('## 18. EXTENSIONS.md');
  const rows = mdTable(md.slice(start), '| Field | | Value |');
  const fromSpec = Object.fromEntries(rows.map(([field, req]) => [ticks(field)[0], req]));
  const fromCode = Object.fromEntries(Object.entries(S.FIELDS.extension).map(([k, v]) => [k, v.req]));
  assert.deepEqual(fromCode, fromSpec);
});

test('section 5 STATE keys and Handoff fields equal the code', () => {
  const keys = mdTable(md, '| Key | Value |').map((r) => ticks(r[0])[0]);
  assert.deepEqual([...S.STATE_KEY_NAMES], keys);
  const hand = mdTable(md, '| Handoff field | Value |').map((r) => ticks(r[0])[0]);
  assert.deepEqual([...S.HANDOFF_FIELD_NAMES], hand);
});

test('section 22 rule table equals RULES (order, name, severity, section)', () => {
  const rows = mdTable(md, '| Rule | Sev | Violation | § |');
  assert.equal(rows.length, S.RULES.length);
  rows.forEach(([rule, sev, , section], i) => {
    const code = S.RULES[i];
    assert.equal(code.name, ticks(rule)[0], `rule #${i}`);
    assert.equal(code.section, section, `${code.name} section`);
    const sevs = [];
    if (/\bE\b/.test(sev)) sevs.push('error');
    if (/\bW\b/.test(sev)) sevs.push('warning');
    const strict = /E strict/.test(sev) ? 'error' : null;
    const expected = strict ? sevs.filter((s) => s !== 'error') : sevs;
    assert.deepEqual([...code.severities], expected, `${code.name} severities`);
    assert.equal(code.strict, strict, `${code.name} strict`);
  });
});

test('section 19 budgets equal BUDGETS', () => {
  const rows = mdTable(md, '| Budget | Limit |');
  const text = rows.map((r) => r.join(' ')).join('\n');
  assert.ok(text.includes('8 KB') && S.BUDGETS.stateBytes === 8 * 1024);
  assert.ok(text.includes('20 KiB') && S.BUDGETS.agentsBlockStartBytes === 20 * 1024);
  assert.ok(text.includes('20 lines and 1.5 KB') && S.BUDGETS.blockLines === 20 && S.BUDGETS.blockBytes === 1536);
  assert.ok(text.includes('150 lines') && S.BUDGETS.skillLines === 150);
});

test('section 9 and 13 thresholds appear in the spec', () => {
  assert.match(md, /7 or more days → `flag: red`, 3 to 6 → `flag: yellow`/);
  assert.equal(S.THRESHOLDS.inboxRedDays, 7);
  assert.equal(S.THRESHOLDS.inboxYellowDays, 3);
  assert.match(md, /last 10 LOG lines/);
  assert.equal(S.THRESHOLDS.recentLogLines, 10);
});

test('sentinels, placeholder, view header and gitattributes line appear in the spec', () => {
  for (const s of [S.BLOCK.start, S.BLOCK.end, S.ANSWER_PLACEHOLDER, S.VIEW_HEADER, S.GITATTRIBUTES_LINE]) {
    assert.ok(md.includes(s), s);
  }
});

test('required body parts appear in the spec', () => {
  for (const [type, parts] of Object.entries(S.BODY_PARTS)) {
    for (const p of parts.required) assert.ok(md.includes(`\`#### ${p}\``), `${type} ${p}`);
  }
});
