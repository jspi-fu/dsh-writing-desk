import { globToRegExp } from '../context.mjs';

export function run(ctx) {
  const findings = [];
  const notes = [];
  const rules = Object.entries(ctx.budgets).map(([pattern, limit]) => ({ pattern, limit, matcher: globToRegExp(pattern) }));
  const files = ctx.agentTextFiles();
  const covered = new Set();
  for (const file of files) {
    for (const rule of rules) {
      if (!rule.matcher.test(file)) continue;
      covered.add(file);
      const bytes = ctx.size(file);
      if (bytes > rule.limit) {
        findings.push({
          path: file,
          line: 1,
          severity: 'error',
          code: 'over-budget',
          message: `${bytes}B 超出 ${rule.pattern} 的 ${rule.limit}B 上限（超 ${bytes - rule.limit}B）`
        });
      }
    }
  }
  const uncovered = files.filter((file) => !covered.has(file) && !file.startsWith('docs/adr/'));
  if (uncovered.length > 0) {
    notes.push(`${uncovered.length} 个 agent-facing 文件没有预算规则（现覆盖 ${rules.map((rule) => rule.pattern).join('、')}）`);
  }
  return { findings, notes };
}
