// proma render [--check] [--root <dir>]: regenerate the derived views (PROTOCOL §13).
import { loadProject } from '../lib/project.mjs';
import { renderViews } from '../lib/render.mjs';
import { serializeText } from '../lib/text.mjs';
import { writeAll } from '../lib/fsx.mjs';
import { EXIT, ROOT_OPTION, buildHelp, failWith, noProject, parseOrUsage } from '../lib/cli-util.mjs';
import { isProjectRoot, resolveRoot } from '../lib/root.mjs';
import { assertWritable } from '../lib/guard.mjs';

const USAGE = buildHelp({
  synopsis: 'proma render [--check] [--force-eol] [--root <dir>]',
  description: 'Regenerate the derived views proma/TODO.md and proma/PROGRESS.md from the record files (PROTOCOL section 13).',
  options: [
    ['--check', 'do not write; exit 1 if a view is missing or stale'],
    ['--force-eol', 'allow rewriting a view whose line endings are mixed (refused by default)'],
    ROOT_OPTION,
  ],
  attention: 'no ProMa project here, a view is stale (with --check), or a write was refused (protocol skew, mixed line endings)',
  example: 'proma render --check',
});

const SPEC = { flags: ['--check', '--force-eol'], values: ['--root'] };

const VIEWS = [
  { key: 'todo', path: 'proma/TODO.md' },
  { key: 'progress', path: 'proma/PROGRESS.md' },
];

/** Views whose committed text differs from a fresh render, with the content to write. */
function staleViews(model) {
  const fresh = renderViews(model);
  return VIEWS.flatMap(({ key, path }) => {
    const current = model.views[key];
    if (current && current.text === fresh[key]) return [];
    const content = current ? serializeText({ ...current, text: fresh[key] }) : fresh[key];
    return [{ path, content, missing: !current }];
  });
}

function check(stale, io) {
  stale.forEach((v) => io.stdout(`${v.path} is ${v.missing ? 'missing' : 'stale'}\n`));
  if (stale.length === 0) io.stdout('views are up to date\n');
  return stale.length === 0 ? EXIT.OK : EXIT.ATTENTION;
}

async function run(args, io) {
  const cli = parseOrUsage(io, 'render', USAGE, args, SPEC);
  if (cli.exit !== undefined) return cli.exit;
  const { parsed } = cli;
  const root = resolveRoot({ root: parsed.values['--root'], cwd: io.cwd });
  if (!isProjectRoot(root)) return noProject(io, 'render', root, { what: 'proma/STATE.md' });
  const model = loadProject(root);
  const stale = staleViews(model);
  if (parsed.flags.has('--check')) return check(stale, io);
  if (stale.length === 0) {
    io.stdout('views are up to date\n');
    return EXIT.OK;
  }
  try {
    assertWritable(model);
    writeAll(root, stale.map(({ path, content }) => ({ path, content })), { forceEol: parsed.flags.has('--force-eol') });
  } catch (err) {
    return failWith(io, 'render', err);
  }
  stale.forEach((v) => io.stdout(`wrote ${v.path}\n`));
  return EXIT.OK;
}

export default { name: 'render', summary: 'regenerate TODO.md and PROGRESS.md', usage: USAGE, run };
