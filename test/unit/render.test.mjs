import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { renderViews, renderTodo, renderProgress } from '../../cli/lib/render.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { fixture, readLf, tempDir, writeTree, REPO } from './_helpers.mjs';

const render = (...parts) => renderViews(loadProject(fixture(...parts)));

test('rendering v2-valid equals the committed TODO.md and PROGRESS.md exactly', () => {
  const { todo, progress } = render('v2-valid');
  assert.equal(todo, readLf(fixture('v2-valid', 'proma', 'TODO.md')));
  assert.equal(progress, readLf(fixture('v2-valid', 'proma', 'PROGRESS.md')));
});

test('every v2-invalid fixture renders to its committed views (stale-view is the only exception)', () => {
  const dir = fixture('v2-invalid');
  const names = readdirSync(dir).filter((n) => n !== 'stale-view');
  assert.ok(names.length > 40);
  for (const name of names) {
    const root = join(dir, name);
    const model = loadProject(root);
    if (!model.views.todo || !model.views.progress) continue;
    const { todo, progress } = renderViews(model);
    assert.equal(todo, readLf(join(root, 'proma', 'TODO.md')), `${name} TODO.md`);
    assert.equal(progress, readLf(join(root, 'proma', 'PROGRESS.md')), `${name} PROGRESS.md`);
  }
});

test('stale-view fixture really differs from a fresh render', () => {
  const { todo } = render('v2-invalid', 'stale-view');
  assert.notEqual(todo, readLf(fixture('v2-invalid', 'stale-view', 'proma', 'TODO.md')));
});

test('illegal-transition prev snapshot also renders to its committed views', () => {
  const root = fixture('v2-invalid', 'illegal-transition', 'prev');
  const { todo, progress } = renderViews(loadProject(root));
  assert.equal(todo, readLf(join(root, 'proma', 'TODO.md')));
  assert.equal(progress, readLf(join(root, 'proma', 'PROGRESS.md')));
});

test('rendering is deterministic and independent of today', () => {
  const a = render('v2-valid');
  const prev = process.env.PROMA_TODAY;
  process.env.PROMA_TODAY = '2030-01-01';
  try {
    assert.deepEqual(render('v2-valid'), a);
  } finally {
    if (prev === undefined) delete process.env.PROMA_TODAY; else process.env.PROMA_TODAY = prev;
  }
  assert.equal(renderTodo(loadProject(fixture('v2-valid'))), a.todo);
  assert.equal(renderProgress(loadProject(fixture('v2-valid'))), a.progress);
});

test('flags render as emoji and ages come from last_tick', () => {
  const { todo } = render('v2-valid');
  assert.match(todo, /\| IN-007 \|.*\| 9d \| 🔴 \|/);
  assert.match(todo, /\| IN-004 \|.*\| 4d \| 🟡 \|/);
  assert.match(todo, /\| IN-005 \|.*\| 2d \|  \|/);
});

test('rendering the shipped templates reproduces spec/templates/TODO.md and PROGRESS.md', () => {
  const tokens = { '{{PROJECT_NAME}}': 'Demo', '{{PROJECT_DESC}}': 'A demo project', '{{DATE}}': '2026-12-02', '{{AGENT}}': 'claude-code/opus-5.5' };
  const fill = (name) => Object.entries(tokens).reduce((s, [k, v]) => s.replaceAll(k, v), readLf(join(REPO, 'spec', 'templates', name)));
  const t = tempDir();
  try {
    const files = {};
    for (const n of ['STATE', 'ROADMAP', 'BACKLOG', 'INBOX', 'LOG', 'EXTENSIONS']) files[`proma/${n}.md`] = fill(`${n}.md`);
    writeTree(t.dir, files);
    const { todo, progress } = renderViews(loadProject(t.dir));
    assert.equal(todo, fill('TODO.md'));
    assert.equal(progress, fill('PROGRESS.md'));
  } finally {
    t.cleanup();
  }
});

function project(files) {
  const t = tempDir();
  writeTree(t.dir, {
    'proma/STATE.md': '---\nproject: P\nlast_tick: 2026-12-10\n---\n# S\n',
    ...files,
  });
  const out = renderViews(loadProject(t.dir));
  t.cleanup();
  return out;
}

const task = (id, title, extra = {}) => {
  const f = { status: 'open', epic: 'EPIC-01', priority: 'normal', blocked_by: 'none', opened: '2026-12-01', ...extra };
  return `### ${id} — ${title}\n${Object.entries(f).map(([k, v]) => `- ${k}: ${v}`).join('\n')}\n`;
};

test('agent queue order: status, then priority, then numeric id; pipes in titles are escaped', () => {
  const { todo } = project({
    'proma/BACKLOG.md': [
      task('TASK-1000', 'late id'), task('TASK-009', 'nine', { priority: 'low' }),
      task('TASK-010', 'ten | pipe', { priority: 'critical' }), task('TASK-011', 'wip', { status: 'in_progress', priority: 'low' }),
      task('TASK-012', 'blocked', { status: 'blocked', blocked_by: 'IN-001', priority: 'critical' }),
      task('TASK-013', 'finished', { status: 'done', closed: '2026-12-02' }),
      task('TASK-014', 'flagged', { priority: 'high', flag: 'yellow' }),
    ].join('\n'),
  });
  const ids = [...todo.matchAll(/^\| (TASK-\d+) \|/gm)].map((m) => m[1]);
  assert.deepEqual(ids, ['TASK-011', 'TASK-010', 'TASK-014', 'TASK-1000', 'TASK-009', 'TASK-012']);
  assert.ok(todo.includes('| TASK-010 | ten \\| pipe | critical |'));
  assert.ok(todo.includes('| TASK-014 | flagged | high | open | EPIC-01 |  | 🟡 |'));
  assert.ok(todo.includes('| TASK-012 | blocked | critical | blocked | EPIC-01 | IN-001 |  |'));
});

const inbound = (id, extra = {}) => {
  const f = { status: 'open', gate: 'info', opened: '2026-12-01', affects: 'none', ...extra };
  return `### ${id} — q ${id}\n${Object.entries(f).map(([k, v]) => `- ${k}: ${v}`).join('\n')}\n`;
};

test('human queue: open before answered, flags red/yellow/none, then oldest, then id; resolved hidden', () => {
  const { todo } = project({
    'proma/INBOX.md': [
      inbound('IN-001', { opened: '2026-12-09' }), inbound('IN-002', { opened: '2026-12-01' }),
      inbound('IN-003', { opened: '2026-12-05', flag: 'yellow' }), inbound('IN-004', { opened: '2026-12-08', flag: 'red' }),
      inbound('IN-005', { status: 'answered', opened: '2026-11-01', answered: '2026-12-09' }),
      inbound('IN-006', { status: 'resolved', closed: '2026-12-02' }), inbound('IN-007', { opened: '2026-12-01' }),
      inbound('IN-008', { opened: '2026-12-20' }),
    ].join('\n'),
  });
  const ids = [...todo.matchAll(/^\| (IN-\d+) \|/gm)].map((m) => m[1]);
  assert.deepEqual(ids, ['IN-004', 'IN-003', 'IN-002', 'IN-007', 'IN-001', 'IN-008', 'IN-005']);
  assert.ok(todo.includes('| IN-008 | q IN-008 | info | open | 0d |'), 'future opened dates clamp to 0d');
});

test('empty queues and missing files print _none_', () => {
  const { todo, progress } = project({});
  assert.equal(todo, [
    '<!-- DERIVED VIEW — generated by proma render from the record files; do not edit -->',
    '# TODO — P', 'As of 2026-12-10 (last tick).', '', '## Agent queue', '_none_', '', '## Human queue', '_none_', '',
  ].join('\n'));
  assert.match(progress, /## Epics\n_none_\n\n## Counts\n- tasks: open 0, in_progress 0, blocked 0, done 0, cancelled 0\n- inbox: open 0, answered 0, resolved 0\n- decisions: proposed 0, accepted 0, rejected 0, superseded 0\n\n## Recent activity\n_none_\n$/);
});

test('without STATE the views still render with unknown project and date', () => {
  const t = tempDir();
  try {
    const { todo } = renderViews(loadProject(t.dir));
    assert.match(todo, /# TODO — unknown\nAs of unknown \(last tick\)\./);
  } finally {
    t.cleanup();
  }
});

test('progress counts tasks per epic over live and archive, excluding cancelled; criteria per epic', () => {
  const { progress } = project({
    'proma/ROADMAP.md': '### EPIC-01 — One\n- status: open\n- opened: 2026-12-01\n\n#### Exit criteria\n- [x] a\n- [ ] b\n- [X] c\n',
    'proma/BACKLOG.md': [
      task('TASK-001', 'a', { status: 'done', closed: '2026-12-02' }), task('TASK-002', 'b'),
      task('TASK-003', 'c', { status: 'cancelled', closed: '2026-12-02' }), task('TASK-004', 'other', { epic: 'EPIC-02' }),
    ].join('\n'),
    'proma/archive/2026-11.md': `# Archive — 2026-11\n\n${task('TASK-900', 'old', { status: 'done', closed: '2026-11-01' })}`,
  });
  assert.ok(progress.includes('| EPIC-01 | One | open | 2/3 | 2/3 |'), progress);
  assert.ok(progress.includes('- tasks: open 2, in_progress 0, blocked 0, done 1, cancelled 1'));
});

test('recent activity is the last 10 log lines, newest first, verbatim', () => {
  const log = ['# LOG — P', '', ...Array.from({ length: 12 }, (_, i) => `- 2026-12-${String(i + 1).padStart(2, '0')} [a/b] - note — n${i + 1}`)].join('\n');
  const { progress } = project({ 'proma/LOG.md': `${log}\n` });
  const tail = progress.split('## Recent activity\n')[1].trim().split('\n');
  assert.equal(tail.length, 10);
  assert.equal(tail[0], '- 2026-12-12 [a/b] - note — n12');
  assert.equal(tail[9], '- 2026-12-03 [a/b] - note — n3');
});

test('invalid last_tick renders as unknown with empty ages', () => {
  const t = tempDir();
  try {
    writeTree(t.dir, {
      'proma/STATE.md': '---\nproject: P\nlast_tick: soon\n---\n',
      'proma/INBOX.md': inbound('IN-001'),
    });
    const { todo } = renderViews(loadProject(t.dir));
    assert.match(todo, /As of unknown/);
    assert.ok(todo.includes('| IN-001 | q IN-001 | info | open |  |  |  |'));
  } finally {
    t.cleanup();
  }
});

test('the committed v2-valid views are LF with a trailing newline', () => {
  assert.ok(existsSync(fixture('v2-valid', 'proma', 'TODO.md')));
  assert.ok(render('v2-valid').todo.endsWith('|\n'));
});
