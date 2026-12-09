import { frontmatter } from '../markdown.mjs';

const allowedKeys = new Set(['name', 'description']);

export function run(ctx) {
  const findings = [];
  if (!ctx.exists('DESIGN.md')) {
    return { findings: [{ path: 'DESIGN.md', line: 1, severity: 'error', code: 'missing-design', message: 'DESIGN.md 不存在' }], notes: [] };
  }
  const meta = frontmatter(ctx.readText('DESIGN.md') ?? '');
  if (!meta.present) {
    return {
      findings: [{ path: 'DESIGN.md', line: 1, severity: 'error', code: 'missing-frontmatter', message: 'DESIGN.md 缺少 YAML frontmatter' }],
      notes: []
    };
  }
  if (meta.unclosed) {
    return {
      findings: [{ path: 'DESIGN.md', line: 1, severity: 'error', code: 'unclosed-frontmatter', message: 'YAML frontmatter 没有闭合的 --- 行' }],
      notes: []
    };
  }
  for (const key of ['name', 'description']) {
    if (!meta.entries.some((entry) => entry.key === key)) {
      findings.push({ path: 'DESIGN.md', line: 1, severity: 'error', code: 'missing-key', message: `frontmatter 缺少 ${key}` });
    }
  }
  for (const entry of meta.entries) {
    if (allowedKeys.has(entry.key)) continue;
    findings.push({
      path: 'DESIGN.md',
      line: entry.line,
      severity: 'error',
      code: 'unexpected-key',
      message: `frontmatter 只允许 name 与 description，发现了 ${entry.key}`
    });
  }
  return { findings, notes: [] };
}
