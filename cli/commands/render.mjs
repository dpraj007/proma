// proma render [--check] [--root <dir>]: regenerate the derived views (PROTOCOL §13).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from '../lib/project.mjs';
import { renderViews } from '../lib/render.mjs';
import { serializeText } from '../lib/text.mjs';
import { writeAll } from '../lib/fsx.mjs';
import { parseArgs, projectRoot } from '../lib/args.mjs';
import { PromaError } from '../lib/errors.mjs';
import { assertWritable } from '../lib/guard.mjs';

const USAGE = `Usage: proma render [--check] [--force-eol] [--root <dir>]

Regenerate proma/TODO.md and proma/PROGRESS.md from the record files.
  --check       do not write; exit 1 if a view is missing or stale
  --force-eol   allow rewriting a view whose line endings are mixed (refused by default)
  --root <dir>  project root (default: current directory)
`;

/** Refusals that are the user's to act on (exit 1); any other failure keeps the generic exit 2. */
const REFUSALS = ['E_SKEW', 'E_MIXED_EOL'];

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

async function run(args, io) {
  const parsed = parseArgs(args, { flags: ['--check', '--force-eol'], values: ['--root'] });
  if (!parsed.ok) {
    io.stderr(`proma render: ${parsed.error}\n${USAGE}`);
    return 2;
  }
  const root = projectRoot(parsed, io);
  if (!existsSync(join(root, 'proma', 'STATE.md'))) {
    io.stderr(`proma render: no proma/STATE.md under ${root}. Run \`proma init\` first.\n`);
    return 1;
  }
  const model = loadProject(root);
  const stale = staleViews(model);
  if (parsed.flags.has('--check')) {
    stale.forEach((v) => io.stdout(`${v.path} is ${v.missing ? 'missing' : 'stale'}\n`));
    if (stale.length === 0) io.stdout('views are up to date\n');
    return stale.length === 0 ? 0 : 1;
  }
  if (stale.length === 0) {
    io.stdout('views are up to date\n');
    return 0;
  }
  try {
    assertWritable(model);
    writeAll(root, stale.map(({ path, content }) => ({ path, content })), { forceEol: parsed.flags.has('--force-eol') });
  } catch (err) {
    if (!(err instanceof PromaError) || !REFUSALS.includes(err.code)) throw err;
    io.stderr(`proma render: ${err.message}\n`);
    return 1;
  }
  stale.forEach((v) => io.stdout(`wrote ${v.path}\n`));
  return 0;
}

export default { name: 'render', summary: 'regenerate TODO.md and PROGRESS.md', usage: USAGE, run };
