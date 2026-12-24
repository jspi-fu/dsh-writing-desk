import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { runChecks } from './agent-text/run.mjs';
import { checkIds } from './agent-text/registry.mjs';
import { indexSnapshot } from './agent-text/snapshot.mjs';

const usage = `Usage: node scripts/agent-text-lint.mjs [--json] [--check <id>] [--strict] [--root <dir>] [--staged]
Checks: ${checkIds.join(', ')}
Default: report warnings but only fail on errors. --strict also fails on warnings.
--staged reads files from the Git index instead of the working tree.
--json prints one JSON document; --check accepts a comma-separated id list.`;

function selectedIds(value) {
  if (value === undefined) return [];
  return value.split(',').map((id) => id.trim()).filter((id) => id !== '');
}

function main() {
  const { values } = parseArgs({
    options: {
      json: { type: 'boolean' },
      check: { type: 'string' },
      strict: { type: 'boolean' },
      root: { type: 'string' },
      staged: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' }
    }
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  const ids = selectedIds(values.check);
  const root = resolve(values.root ?? process.cwd());
  const snapshot = values.staged === true ? indexSnapshot(root) : undefined;
  const report = runChecks({ root, ids, snapshot });
  const failed = report.errors.length > 0 || (values.strict === true && report.warnings.length > 0);
  if (values.json === true) {
    const document = {
      root: report.root,
      strict: values.strict === true,
      errors: report.errors.length,
      warnings: report.warnings.length,
      checks: report.results.map((result) => ({
        id: result.id,
        title: result.title,
        findings: result.findings,
        notes: result.notes
      }))
    };
    process.stdout.write(`${JSON.stringify(document, null, 2)}\n`);
  } else {
    for (const result of report.results) {
      for (const finding of result.findings) {
        const prefix = finding.severity === 'warn' ? 'warning: ' : '';
        console.log(`${finding.path}:${finding.line}: ${result.id}: ${prefix}${finding.message}`);
      }
    }
    for (const result of report.results) {
      for (const note of result.notes) console.log(`note: ${result.id}: ${note}`);
    }
    const summary = `${report.errors.length} error(s), ${report.warnings.length} warning(s)`;
    console.log(`agent-text-lint: ${summary}${values.strict === true ? ' [strict]' : ''}`);
  }
  if (failed) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
