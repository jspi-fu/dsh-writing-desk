import { listFiles } from '../files.mjs';

const hexPattern = /#[0-9a-fA-F]{3,8}\b/g;

export function run(ctx) {
  const findings = [];
  const notes = [];
  const baseline = new Set((ctx.allowlist['private-colors']?.baselineValues ?? []).map((value) => value.toLowerCase()));
  const files = [
    ...listFiles(ctx.root, 'dsh-plugin/client/*.css'),
    ...listFiles(ctx.root, 'dsh-plugin/client/**/*.css')
  ];
  const used = new Map();
  for (const file of files) {
    const text = ctx.readText(file);
    if (text === null) continue;
    text.split(/\r?\n/).forEach((line, index) => {
      for (const match of line.matchAll(hexPattern)) {
        const value = match[0].toLowerCase();
        const record = used.get(value) ?? { total: 0, first: { path: file, line: index + 1 } };
        record.total += 1;
        used.set(value, record);
      }
    });
  }
  for (const [value, record] of used) {
    if (baseline.has(value)) continue;
    findings.push({
      path: record.first.path,
      line: record.first.line,
      severity: 'error',
      code: 'new-color',
      message: `出现了未登记的颜色 ${value}（${record.total} 处）；不自造品牌色，宿主主题用 var(--dsw-*)`
    });
  }
  const unused = [...baseline].filter((value) => !used.has(value));
  if (unused.length > 0) notes.push(`基线里有 ${unused.length} 个颜色已不再使用，可从 allowlist 删掉`);
  return { findings, notes };
}
