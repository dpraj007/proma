// proma migrate [--dry-run | --write] [--root <dir>] [--agent <id>]
// Upgrade a protocol 1.x proma/ directory to 2.0 (PROTOCOL Appendix B).
import { resolveAgent } from '../lib/init.mjs';
import { ROOT_OPTION, buildHelp, failWith, noProject, parseOrUsage, usageError } from '../lib/cli-util.mjs';
import { hasProma, resolveRoot } from '../lib/root.mjs';
import { today as clockToday } from '../lib/clock.mjs';
import { writeAll } from '../lib/fsx.mjs';
import { planMigration, REPORT_PATH } from '../lib/migrate/index.mjs';
import { applyMigration } from '../lib/migrate/apply.mjs';

const SPEC = { flags: ['--dry-run', '--write'], values: ['--root', '--agent'] };

const USAGE = buildHelp({
  synopsis: 'proma migrate [--dry-run | --write] [--root <dir>] [--agent <id>]',
  description: 'Upgrade a protocol 1.x proma/ directory to protocol 2.0 (PROTOCOL Appendix B). Nothing is lost:\nvalues that do not map go to `note:` fields or under `## Unmigrated`. Never runs git or commits.',
  options: [
    ['--dry-run', '(default) write only proma/MIGRATION-REPORT.md and print a summary'],
    ['--write', 'back up proma/ to proma/.v1-backup-<date>/, apply every change, vendor PROTOCOL.md, move the CLAUDE.md block to AGENTS.md, re-render the views and run check'],
    ['--agent <id>', 'agent id for the LOG summary line (default: env PROMA_AGENT, else "unknown")'],
    ROOT_OPTION,
  ],
  attention: 'no proma/ here, the project is not recognisable or is newer than this tool, the backup failed, or check reports errors after --write',
  example: 'proma migrate --dry-run',
});

const summary = (plan) => {
  const r = plan.report;
  const c = plan.counts;
  return [
    `  records: ${c.epics} epics, ${c.tasks} tasks (${c.archivedTasks} archived), ${c.ins} inbox items (${c.archivedIns} archived), ${c.adrs} ADRs, ${c.ext} extension prefixes`,
    `  transforms ${r.mapped.length}, notes ${r.notes.length}, unmigrated ${r.unmigrated.length}, dropped ${r.dropped.length}, warnings ${r.warnings.length}`,
    `  check after migration: ${plan.check.errors} error(s), ${plan.check.warnings} warning(s)`,
  ].join('\n');
};

const findingLine = (f) => `  ${f.severity} ${f.rule} ${f.file}${f.line ? `:${f.line}` : ''}: ${f.message}`;

function dryRun(root, plan, io) {
  writeAll(root, plan.changes.filter((c) => c.path === REPORT_PATH));
  io.stdout(`proma migrate (dry run): protocol 1.x -> 2.0\n${summary(plan)}\nwrote ${REPORT_PATH}; nothing else was changed.\nReview it, then run \`proma migrate --write\`.\n`);
  return 0;
}

function write(root, plan, io, today) {
  const out = applyMigration(root, plan, today);
  const findings = out.check.findings.map(findingLine);
  io.stdout(`proma migrate: protocol 1.x -> 2.0\n${summary(plan)}\nbackup: ${out.backup.dir} (${out.backup.files} files, verified)\nwrote ${out.written.length} file(s), removed ${out.removed.length}.\n`);
  for (const n of plan.notes ?? []) io.stdout(`${n}\n`);
  io.stdout(`proma check: ${out.check.errors} error(s), ${out.check.warnings} warning(s)\n${findings.length ? `${findings.join('\n')}\n` : ''}`);
  io.stdout(`Review ${REPORT_PATH}. Nothing was committed.\n`);
  return out.check.errors === 0 ? 0 : 1;
}

async function run(args, io) {
  const { parsed, exit } = parseOrUsage(io, 'migrate', USAGE, args, SPEC);
  if (exit !== undefined) return exit;
  if (parsed.flags.has('--dry-run') && parsed.flags.has('--write')) {
    return usageError(io, 'migrate', '--dry-run and --write are mutually exclusive', USAGE);
  }
  const root = resolveRoot({ root: parsed.values['--root'], cwd: io.cwd ?? process.cwd() });
  if (!hasProma(root)) return noProject(io, 'migrate', root);
  const env = io.env ?? {};
  try {
    const today = clockToday(env);
    const agent = resolveAgent(parsed.values['--agent'], env);
    const mode = parsed.flags.has('--write') ? 'write' : 'dry-run';
    const plan = planMigration(root, { today, agent, env, mode });
    if (plan.alreadyV2) {
      io.stdout(`proma migrate: already protocol 2.x (STATE says ${plan.version}); nothing to do.\n`);
      return 0;
    }
    return mode === 'write' ? write(root, plan, io, today) : dryRun(root, plan, io);
  } catch (err) {
    return failWith(io, 'migrate', err);
  }
}

export default {
  name: 'migrate',
  summary: 'upgrade a v1 proma/ directory to protocol 2.0',
  usage: USAGE,
  run,
};
