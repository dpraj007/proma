// Assemble the v2 file contents (LF text; EOL and BOM of files that already
// existed are restored with serializeText).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatLogLine, compareIds } from '../spec.mjs';
import { isValidDate } from '../clock.mjs';
import { normalizeEol, serializeText } from '../text.mjs';
import { SPEC_DIR } from '../inject.mjs';
import { renderDraft, renderDrafts } from './draft.mjs';
import { trimBlank, verbatim } from './util.mjs';

/** A change entry: keeps the EOL and BOM of the file it replaces. */
export const emit = (path, text, old) => ({ path, content: old ? serializeText({ ...old, text }) : text });

/** Head of a shipped template: its text before the first line matching `stop`. */
export function templateHead(name, project, stop) {
  const text = normalizeEol(readFileSync(join(SPEC_DIR, 'templates', name), 'utf8'));
  const lines = text.split('\n');
  const at = lines.findIndex((l) => stop.test(l));
  const head = (at < 0 ? lines : lines.slice(0, at)).join('\n')
    .replace(/\{\{PROJECT_NAME\}\}/g, project).replace(/\{\{PROJECT_DESC\}\}/g, 'to be defined').replace(/\{\{[A-Z_]+\}\}/g, 'unknown');
  return trimBlank(head.split('\n'));
}

/** `## Unmigrated` section lines for the given verbatim blocks ([] when there are none). */
export function unmigratedSection(blocks, intro = 'Content from protocol 1.x that proma migrate could not map (PROTOCOL Appendix B). Move what belongs in a record, then delete this section.') {
  if (blocks.length === 0) return [];
  return ['## Unmigrated', '', intro, '', blocks.map((b) => b.join('\n')).join('\n\n')];
}

const byId = (a, b) => compareIds(a.id, b.id);

/** ROADMAP, BACKLOG or INBOX text: preamble, records sorted by ID, Unmigrated. */
export function recordFileText({ lead, templateName, project, drafts, blocks }) {
  const head = trimBlank(lead).length > 0 ? trimBlank(lead) : templateHead(templateName, project, /^### /);
  const body = renderDrafts([...drafts].sort(byId));
  const tail = unmigratedSection(blocks);
  return `${[head.join('\n'), body, tail.join('\n')].filter((s) => s !== '').join('\n\n')}\n`;
}

/** LOG.md text from sorted entries [{ date, text }]. */
export function logText(project, entries, agent) {
  const head = templateHead('LOG.md', project, /^- /);
  const lines = entries.filter((e) => isValidDate(e.date) && e.text !== '')
    .map((e) => formatLogLine({ date: e.date, agent: e.agent ?? agent, subject: '-', event: e.event ?? 'migrated', text: e.text }));
  return `${head.join('\n')}\n\n${lines.join('\n')}\n`;
}

/** EXTENSIONS.md text: template head, any prose kept from v1, registry records. */
export function extensionsText(project, drafts, prose, existing) {
  const head = existing ? trimBlank(existing.text.split('\n')) : templateHead('EXTENSIONS.md', project, /^### /);
  const notes = prose.length > 0 ? ['', ...verbatim('Notes kept from the v1 "Local Extensions" section of ROADMAP.md', prose)] : [];
  const body = renderDrafts(drafts);
  return `${[[...head, ...notes].join('\n'), body].filter((s) => s !== '').join('\n\n')}\n`;
}

/** One ADR file's text: exactly one record. */
export const adrText = (draft) => `${renderDraft(draft).join('\n')}\n`;
