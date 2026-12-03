// planMigration: compute the whole v1 -> v2 change set in memory (PROTOCOL
// Appendix B). It reads the project but writes nothing under `root`.
import { basename } from 'node:path';
import { PATHS } from '../spec.mjs';
import { PromaError } from '../errors.mjs';
import { today as clockToday } from '../clock.mjs';
import { vendoredProtocol } from '../inject.mjs';
import { readSources } from './sources.mjs';
import { detectVersion } from './detect.mjs';
import { mapState, sortLog } from './state.mjs';
import { routeAll } from './route.mjs';
import {
  releaseLive, dropInvalidIds, dedupe, fixTaskEpics, cleanRefs, applyBlocking, settleTasks, allDrafts,
} from './reconcile.mjs';
import { settleEpics } from './epics-reconcile.mjs';
import { settleState, renderState } from './stateout.mjs';
import { emit, recordFileText, logText, extensionsText, adrText } from './output.mjs';
import { archiveFiles } from './archive.mjs';
import { instructionChanges } from './instructions.mjs';
import { finish } from './stage.mjs';
import { renderReport, transformReport } from './report.mjs';
import { idsIn, rep, mergeReports, emptyReport } from './util.mjs';

export const REPORT_PATH = 'proma/MIGRATION-REPORT.md';

/** Mention index over the v1 history lines: first and last date an ID is named. */
function buildCtx(st, today) {
  const index = new Map();
  for (const e of st.history) {
    for (const id of idsIn(e.text)) {
      const cur = index.get(id);
      index.set(id, { first: cur ? (e.date < cur.first ? e.date : cur.first) : e.date, last: cur ? (e.date > cur.last ? e.date : cur.last) : e.date });
    }
  }
  return {
    today,
    lastTick: st.meta.last_tick,
    firstMention: (id) => index.get(id)?.first ?? null,
    lastMention: (id) => index.get(id)?.last ?? null,
  };
}

const reconcileAll = (m, ctx) => [releaseLive, dropInvalidIds, dedupe, (x) => fixTaskEpics(x, ctx), cleanRefs, applyBlocking,
  (x) => settleTasks(x, ctx), settleEpics, cleanRefs].reduce((acc, step) => step(acc), m);

function counts(m, logLines) {
  const arch = (type) => m.archive.filter((d) => d.type === type).length;
  return {
    epics: m.epics.length, tasks: m.tasks.length + arch('task'), archivedTasks: arch('task'), ins: m.ins.length + arch('in'),
    archivedIns: arch('in'), adrs: m.adrs.length, ext: m.ext.length, logLines,
  };
}

function noteReport(m) {
  return mergeReports(...allDrafts(m).filter((d) => d.notes.length > 0)
    .map((d) => rep('notes', `${d.src?.file ?? d.type}:${d.src?.line ?? 0} ${d.id}`, d.notes.join('; '))));
}

const deleteOf = (path) => ({ path, content: null });

/** Report entries for the v1 views (replaced by a fresh render) and for files with mixed line endings. */
function fileReport(src) {
  const views = [['TODO.md', src.todo], ['PROGRESS.md', src.progress]].filter(([, f]) => f);
  const mixed = Object.entries(src).flatMap(([key, f]) => (f?.mixed ? [key] : []));
  return mergeReports(
    ...views.map(([name]) => rep('dropped', name, 'derived view re-rendered from the records (PROTOCOL §13); the v1 file is kept in the backup')),
    ...(views.length ? [rep('warnings', 'TODO.md, PROGRESS.md', 'hand-written text in the v1 views survives only in the backup directory')] : []),
    ...mixed.map((key) => rep('warnings', key, 'mixed line endings were normalised to the dominant style')),
  );
}

/** Files for ADRs, relocations, the archive and the deleted v1 index files. */
function recordSideFiles(m, src, routed) {
  const adrFiles = m.adrs.flatMap((d) => {
    const info = routed.paths.get(d.id);
    return [emit(info.path, adrText(d), info.file), ...(info.oldPath !== info.path ? [deleteOf(info.oldPath)] : [])];
  });
  const moved = m.relocate.flatMap((r) => {
    const file = src.adrs.find((a) => `decisions/${a.name}` === r.from)?.file;
    return file ? [emit(`proma/${r.to}`, file.text, file), deleteOf(`proma/${r.from}`)] : [];
  });
  const archive = [...archiveFiles(m.archive), ...routed.removed.map(deleteOf)];
  return [...adrFiles, ...moved, ...archive, ...(src.adrIndex ? [deleteOf('proma/decisions/INDEX.md')] : [])];
}

function mainFiles({ m, src, routed, ss, st, agent, project, ctx, logEntries }) {
  const lead = (name) => routed.leads[name];
  const file = (templateName, name, drafts, blocks, old) => emit(`proma/${name}`, recordFileText({ lead: lead(name), templateName, project, drafts, blocks }), old);
  const next = 'review proma/MIGRATION-REPORT.md and the migrated records, then run `proma check` and `proma tick`';
  const state = renderState({ project, meta: ss.meta, flags: ss.flags, unmigrated: st.unmigrated, agent, next });
  const log = src.log ? `${src.log.text.trimEnd()}\n${logText(project, logEntries, agent).split('\n\n').slice(1).join('\n\n')}` : logText(project, logEntries, agent);
  return [
    emit(PATHS.state, state, src.state),
    file('ROADMAP.md', 'ROADMAP.md', m.epics, m.unmig.roadmap, src.roadmap),
    file('BACKLOG.md', 'BACKLOG.md', m.tasks, m.unmig.backlog, src.backlog),
    file('INBOX.md', 'INBOX.md', m.ins, m.unmig.inbox, src.inbox),
    emit(PATHS.log, log, src.log),
    emit(PATHS.extensions, extensionsText(project, m.ext, ctx.extProse, src.extensions), src.extensions),
    vendoredProtocol(),
  ];
}

const dedupeChanges = (list) => {
  const seen = new Map();
  for (const c of list) seen.set(c.path, c);
  return [...seen.values()];
};

function mappingOf(changes) {
  return { files: changes.map((c) => ({ path: c.path, action: c.content === null ? 'delete' : 'write' })) };
}

/**
 * Plan the migration of the project in `root`.
 * `opts`: { today, agent, env, mode }. Returns { alreadyV2, version?, changes, report, mapping, check, counts }
 * where `changes` is [{ path, content | null }] for `writeAll` (root-relative POSIX paths).
 * Throws PromaError E_MIGRATE when the project is not a recognisable v1 project.
 */
export function planMigration(root, opts = {}) {
  const env = opts.env ?? {};
  const today = opts.today ?? clockToday(env);
  const agent = opts.agent ?? 'unknown';
  const src = readSources(root);
  const det = detectVersion(src);
  if (det.kind === 'v2') return { alreadyV2: true, version: det.version, changes: [], report: emptyReport(), mapping: { files: [] }, check: null, counts: null };
  if (det.kind !== 'v1') throw new PromaError('E_MIGRATE', migrateMessage(det));
  const st = mapState(src.state.text, { today, fallbackProject: basename(root) });
  const ctx = { ...buildCtx(st, today) };
  const routed = routeAll(src, ctx);
  const m = reconcileAll(routed.m, ctx);
  const ss = settleState(m, st, ctx);
  const done = ss.m;
  const full = { ...ctx, extProse: routed.ext.prose };
  const entries = sortLog([...st.log, ...done.log, ...ss.log]);
  const stats = counts(done, entries.length + 1);
  const summary = { date: today, agent, event: 'migrated', text: `migrated from protocol 1.x to 2.0: ${stats.epics} epics, ${stats.tasks} tasks, ${stats.ins} inbox items, ${stats.adrs} ADRs (see proma/MIGRATION-REPORT.md)` };
  const instr = instructionChanges(root, env);
  const base = [
    ...mainFiles({ m: done, src, routed, ss, st: { ...st, unmigrated: st.unmigrated }, agent, project: st.project, ctx: full, logEntries: [...entries, summary] }),
    ...recordSideFiles(done, src, routed), ...instr.files,
  ];
  const { changes, check } = finish(root, dedupeChanges(base));
  const report = mergeReports(done.report, transformReport(done), ss.report, st.report, noteReport(done), instr.report, fileReport(src),
    ...instr.warnings.map((w) => rep('warnings', 'instructions', w)));
  const text = renderReport({ today, agent, mode: opts.mode ?? 'write', report, check, counts: stats });
  const all = dedupeChanges([...changes, { path: REPORT_PATH, content: text }]);
  return { alreadyV2: false, changes: all, report, mapping: mappingOf(all), check, counts: stats, notes: instr.notes };
}

function migrateMessage(det) {
  if (det.kind === 'none') return 'no proma/STATE.md found: nothing to migrate. Run `proma init` for a new project.';
  if (det.kind === 'newer') return `protocol ${det.version} is newer than this tool understands; update proma-cli. Nothing was changed.`;
  return `proma/STATE.md is not recognisable as protocol 1.x or 2.x${det.version ? ` (protocol: ${det.version})` : ''}. Nothing was changed.`;
}
