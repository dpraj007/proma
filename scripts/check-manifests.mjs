#!/usr/bin/env node
// Lint the packaging manifests: they parse, carry one version, and point at the
// decided hook commands (docs/spike-results.md decisions 1-3 and 7-8).
//
// Versioned files (all must equal package.json "version"):
//   .claude-plugin/plugin.json, .codex-plugin/plugin.json,
//   .antigravity-plugin/plugin.json, gemini-extension.json, package.json
// .claude-plugin/marketplace.json carries no version of its own (the plugin
// manifest wins); if an entry names one anyway it must match too.
//
// Usage: node scripts/check-manifests.mjs [--root <dir>]
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLUGIN_NAME = 'proma';
export const CLAUDE_HOOK = 'node "${CLAUDE_PLUGIN_ROOT}${extensionPath}/cli/proma.mjs" hook session-start';
export const AGY_HOOK = 'node ./cli/proma.mjs hook session-start --format agy';
export const CONTEXT_FILE = 'context/PROMA.md';

export const VERSIONED = Object.freeze([
  '.claude-plugin/plugin.json',
  '.codex-plugin/plugin.json',
  '.antigravity-plugin/plugin.json',
  'gemini-extension.json',
  'package.json',
]);
const OTHERS = ['.claude-plugin/marketplace.json', 'hooks/hooks.json', 'hooks.json'];
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;

/** Parse `rel` under `root`: { value } or { error } (missing / not JSON). */
function load(root, rel) {
  const full = join(root, rel);
  if (!existsSync(full)) return { error: `${rel}: missing` };
  try {
    return { value: JSON.parse(readFileSync(full, 'utf8')) };
  } catch (e) {
    return { error: `${rel}: not valid JSON (${e.message})` };
  }
}

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

function nameErrors(docs) {
  const named = VERSIONED.filter((rel) => rel !== 'package.json');
  const own = named.flatMap((rel) => (docs[rel]?.name === PLUGIN_NAME ? [] : [`${rel}: name must be "${PLUGIN_NAME}" (found ${JSON.stringify(docs[rel]?.name)})`]));
  const pkg = docs['package.json']?.name === 'proma-cli' ? [] : ['package.json: name must be "proma-cli"'];
  return [...own, ...pkg];
}

function versionErrors(docs) {
  const want = docs['package.json']?.version;
  if (typeof want !== 'string' || !SEMVER.test(want)) return [`package.json: version ${JSON.stringify(want)} is not semver`];
  const entry = docs['.claude-plugin/marketplace.json']?.plugins?.[0];
  const seen = [...VERSIONED.map((rel) => [rel, docs[rel]?.version]), ...(entry && 'version' in entry ? [['.claude-plugin/marketplace.json (plugin entry)', entry.version]] : [])];
  return seen.filter(([, v]) => v !== want).map(([rel, v]) => `${rel}: version ${JSON.stringify(v)} does not match package.json ${want}`);
}

function marketplaceErrors(docs) {
  const rel = '.claude-plugin/marketplace.json';
  const plugins = docs[rel]?.plugins;
  if (!Array.isArray(plugins) || plugins.length !== 1) return [`${rel}: expected exactly one plugin entry`];
  const [p] = plugins;
  return [
    ...(p.name === PLUGIN_NAME ? [] : [`${rel}: plugin entry name must be "${PLUGIN_NAME}"`]),
    ...(p.source === './' ? [] : [`${rel}: plugin entry source must be "./" (the plugin lives at the repo root)`]),
  ];
}

function claudeHookErrors(docs) {
  const rel = 'hooks/hooks.json';
  const groups = docs[rel]?.hooks?.SessionStart;
  if (!Array.isArray(groups) || groups.length !== 1) return [`${rel}: expected exactly one SessionStart group`];
  const [group] = groups;
  const inner = group?.hooks;
  return [
    ...('matcher' in group ? [`${rel}: SessionStart must not set a matcher (Grok and Claude disagree on source names)`] : []),
    ...(Array.isArray(inner) && inner.length === 1 && inner[0]?.type === 'command' && inner[0]?.command === CLAUDE_HOOK
      ? []
      : [`${rel}: the SessionStart command must be exactly ${CLAUDE_HOOK}`]),
    ...(inner?.[0]?.timeout === 10 ? [] : [`${rel}: the SessionStart timeout must be 10`]),
  ];
}

function agyHookErrors(docs) {
  const rel = 'hooks.json';
  const doc = docs[rel];
  if (!isObject(doc) || Object.keys(doc).join() !== PLUGIN_NAME) return [`${rel}: the only top-level key must be "${PLUGIN_NAME}"`];
  const steps = doc[PLUGIN_NAME].SessionStart;
  return [
    ...(Array.isArray(steps) && steps.length === 1 && steps[0]?.command === AGY_HOOK ? [] : [`${rel}: the SessionStart command must be exactly ${AGY_HOOK}`]),
    ...(steps?.[0]?.timeout === 10 ? [] : [`${rel}: the SessionStart timeout must be 10`]),
  ];
}

function fieldErrors(docs) {
  const pkg = docs['package.json'];
  return [
    ...(docs['gemini-extension.json']?.contextFileName === CONTEXT_FILE ? [] : [`gemini-extension.json: contextFileName must be "${CONTEXT_FILE}"`]),
    ...(docs['.codex-plugin/plugin.json']?.skills === './skills/' ? [] : ['.codex-plugin/plugin.json: skills must be "./skills/"']),
    ...(JSON.stringify(pkg?.pi) === JSON.stringify({ skills: ['./skills'] }) ? [] : ['package.json: pi must be {"skills":["./skills"]}']),
    ...(Array.isArray(pkg?.keywords) && pkg.keywords.includes('pi-package') ? [] : ['package.json: keywords must include "pi-package"']),
    ...(pkg?.bin?.proma === 'cli/proma.mjs' ? [] : ['package.json: bin.proma must be "cli/proma.mjs"']),
    ...(Array.isArray(pkg?.files) ? [] : ['package.json: files whitelist is missing']),
  ];
}

/**
 * Check the manifests under `root`.
 * Returns { errors, version }: `errors` is a list of messages, `version` the shared version or null.
 */
export function checkManifests(root) {
  const loaded = [...VERSIONED, ...OTHERS].map((rel) => [rel, load(root, rel)]);
  const loadErrors = loaded.flatMap(([, r]) => (r.error ? [r.error] : []));
  const rootPlugin = existsSync(join(root, 'plugin.json'))
    ? ['root plugin.json must not exist (Codex disables hooks when it carries a $schema; Grok reads it before .claude-plugin)']
    : [];
  if (loadErrors.length > 0) return { errors: [...loadErrors, ...rootPlugin], version: null };
  const docs = Object.fromEntries(loaded.map(([rel, r]) => [rel, r.value]));
  const errors = [
    ...rootPlugin,
    ...nameErrors(docs),
    ...versionErrors(docs),
    ...marketplaceErrors(docs),
    ...claudeHookErrors(docs),
    ...agyHookErrors(docs),
    ...fieldErrors(docs),
  ];
  return { errors, version: errors.length === 0 ? docs['package.json'].version : null };
}

function main(argv) {
  const at = argv.indexOf('--root');
  const defaultRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
  const root = resolve(at >= 0 && argv[at + 1] ? argv[at + 1] : defaultRoot);
  const { errors, version } = checkManifests(root);
  if (errors.length > 0) {
    process.stderr.write(`check-manifests: ${errors.length} problem(s)\n${errors.map((e) => `  - ${e}`).join('\n')}\n`);
    return 1;
  }
  process.stdout.write(`check-manifests: ok, ${VERSIONED.length} manifests at version ${version}\n`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
