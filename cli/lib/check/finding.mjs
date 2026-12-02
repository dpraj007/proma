// Finding helpers for `proma check`: construction, ordering, strict mode.
import { ruleInfo } from '../spec.mjs';
import { redactSecrets } from '../redact.mjs';

/** Rule name used when a rule crashes; it is never part of PROTOCOL §22. */
export const INTERNAL_RULE = 'internal-error';

const MAX_MESSAGE_CHARS = 400;

/** Redact first (a cut could leave a secret prefix), then cap: a rule may quote a whole attacker-chosen line. */
function boundedMessage(message) {
  const text = redactSecrets(message);
  return text.length > MAX_MESSAGE_CHARS ? `${text.slice(0, MAX_MESSAGE_CHARS)}...` : text;
}

/**
 * Build one finding. `severity` defaults to the first severity of the rule.
 * The message is passed through `redactSecrets` and capped at 400 characters, whatever the rule.
 * @returns {{rule:string,severity:'error'|'warning',file:string,line:number,message:string}}
 */
export function finding(rule, file, line, message, severity) {
  const info = ruleInfo(rule);
  return Object.freeze({
    rule,
    severity: severity ?? info?.severities[0] ?? 'error',
    file,
    line: Number.isInteger(line) && line > 0 ? line : 0,
    message: boundedMessage(message),
  });
}

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Order by file, line, rule, then message (plain code-unit order, locale independent). */
export function compareFindings(a, b) {
  return cmp(a.file, b.file) || a.line - b.line || cmp(a.rule, b.rule) || cmp(a.message, b.message);
}

/** Sorted copy without exact duplicates. */
export function sortFindings(list) {
  const seen = new Set();
  const unique = list.filter((f) => {
    const key = `${f.file}\u0000${f.line}\u0000${f.rule}\u0000${f.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [...unique].sort(compareFindings);
}

/** --strict: every warning becomes an error. */
export function strictify(list) {
  return list.map((f) => (f.severity === 'warning' ? Object.freeze({ ...f, severity: 'error' }) : f));
}

/** Count errors and warnings. */
export function tally(list) {
  const errors = list.filter((f) => f.severity === 'error').length;
  return { errors, warnings: list.length - errors };
}

/** A crash inside one rule group becomes an internal finding (never a thrown error). */
export function internalFinding(group, err) {
  const text = err instanceof Error ? err.message : String(err);
  return finding(INTERNAL_RULE, '-', 0, `rule group ${group} crashed: ${text}`, 'error');
}
