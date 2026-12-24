import { createContext } from './context.mjs';
import { checks } from './registry.mjs';

function sortFindings(findings) {
  return [...findings].sort((left, right) => {
    if (left.path !== right.path) return left.path < right.path ? -1 : 1;
    if (left.line !== right.line) return left.line - right.line;
    return left.message < right.message ? -1 : left.message > right.message ? 1 : 0;
  });
}

export function runChecks(options = {}) {
  const root = options.root ?? process.cwd();
  const requested = options.ids ?? [];
  const unknown = requested.filter((id) => !checks.some((check) => check.id === id));
  if (unknown.length > 0) throw new Error(`unknown check id: ${unknown.join(', ')}`);
  const selected = requested.length > 0 ? checks.filter((check) => requested.includes(check.id)) : checks;
  const ctx = createContext(root, { snapshot: options.snapshot });
  const results = [];
  for (const check of selected) {
    let output;
    try {
      output = check.run(ctx);
    } catch (error) {
      output = {
        findings: [
          { path: check.id, line: 1, severity: 'error', code: 'internal-error', message: String(error?.message ?? error) }
        ],
        notes: []
      };
    }
    const findings = sortFindings(output.findings ?? []);
    results.push({ id: check.id, title: check.title, findings, notes: output.notes ?? [] });
  }
  const all = results.flatMap((result) => result.findings.map((finding) => ({ ...finding, checkId: result.id })));
  const errors = all.filter((finding) => finding.severity === 'error');
  const warnings = all.filter((finding) => finding.severity === 'warn');
  return { root, results, errors, warnings, findings: all };
}
