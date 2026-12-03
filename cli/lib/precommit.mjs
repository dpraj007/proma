// The git pre-commit hook `proma init --pre-commit` installs. It runs `proma check`
// with the first proma it finds and NEVER installs anything: `npx -y proma-cli`
// would fetch whatever the npm name resolves to at commit time (supply chain).
// Order: `proma` on PATH, ./node_modules/.bin/proma, then `npx --no-install`
// pinned to this tool's exact version. If none exists it warns and lets the commit through.
import { readFileSync } from 'node:fs';

function toolVersion() {
  try {
    return JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
  } catch {
    return 'unknown';
  }
}

const NPX = `proma-cli@${toolVersion()}`;

/** Where the hook lives, relative to the project root. */
export const HOOK_PATH = '.git/hooks/pre-commit';

/** The hook script written by init (and the only content uninstall removes, with LEGACY_HOOK_CONTENT). */
export const HOOK_CONTENT = [
  '#!/bin/sh',
  '# Installed by `proma init --pre-commit`; `proma uninstall` removes it.',
  '# Runs `proma check` with a proma that is already installed; never downloads anything.',
  'if command -v proma >/dev/null 2>&1; then',
  '  proma check || exit 1',
  'elif [ -x ./node_modules/.bin/proma ]; then',
  '  ./node_modules/.bin/proma check || exit 1',
  `elif command -v npx >/dev/null 2>&1 && npx --no-install ${NPX} --version >/dev/null 2>&1; then`,
  `  npx --no-install ${NPX} check || exit 1`,
  'else',
  '  echo "proma: pre-commit check skipped (proma is not installed; npm i -D proma-cli to enable it)" >&2',
  'fi',
  'exit 0',
  '',
].join('\n');

/** What earlier versions of init installed; uninstall still recognizes it. */
export const LEGACY_HOOK_CONTENT = '#!/bin/sh\n# Installed by `proma init --pre-commit`; `proma uninstall` removes it.\nnpx -y proma-cli check\n';

/** The line to add by hand to an existing hook. */
export const HOOK_SNIPPET = 'command -v proma >/dev/null 2>&1 && { proma check || exit 1; }';

/** True when `content` is a hook this tool installed (current or legacy). */
export const isInstalledHook = (content) => content === HOOK_CONTENT || content === LEGACY_HOOK_CONTENT;
