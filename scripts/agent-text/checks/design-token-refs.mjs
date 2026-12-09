import { listFiles } from '../files.mjs';

const hostPrefix = '--';

function definedTokens(root, ctx) {
  const defined = new Set();
  const files = [
    ...listFiles(root, 'dsh-plugin/client/*.css'),
    ...listFiles(root, 'dsh-plugin/client/**/*.css')
  ];
  for (const file of files) {
    const text = ctx.readText(file) ?? '';
    for (const match of text.matchAll(/(--[A-Za-z][\w-]*)\s*:/g)) defined.add(match[1]);
  }
  return defined;
}

export function run(ctx) {
  const findings = [];
  const notes = [];
  if (!ctx.exists('DESIGN.md')) return { findings, notes };
  const design = ctx.readText('DESIGN.md') ?? '';
  const defined = definedTokens(ctx.root, ctx);
  const hostTokens = new Set();
  design.split(/\r?\n/).forEach((line, index) => {
    for (const match of line.matchAll(/--[A-Za-z][\w-]*/g)) {
      const token = match[0];
      if (token.endsWith('-')) {
        hostTokens.add(token);
        continue;
      }
      if (token.startsWith('--dsw-')) {
        hostTokens.add(token);
        continue;
      }
      if (defined.has(token)) continue;
      findings.push({
        path: 'DESIGN.md',
        line: index + 1,
        severity: 'error',
        code: 'undefined-token',
        message: `令牌 ${token} 在 dsh-plugin/client 的 CSS 里没有定义`
      });
    }
  });
  if (hostTokens.size > 0) notes.push(`${hostTokens.size} 个宿主令牌（--dsw-* 与前缀片段）不参与核对`);
  return { findings, notes };
}
