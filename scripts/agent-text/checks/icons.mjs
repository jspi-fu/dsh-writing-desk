import { allowlist } from '../config.mjs';
import { listFiles } from '../files.mjs';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';

const pathPattern = /<path\s+d=/g;

function readText(root, relative) {
  try {
    return readFileSync(join(root, relative), 'utf8');
  } catch {
    return null;
  }
}

export function run(ctx) {
  const findings = [];
  const notes = [];
  const allowed = new Map((allowlist.icons ?? []).map((entry) => [entry.path, entry]));
  const files = [
    ...listFiles(ctx.root, 'dsh-plugin/client/*.jsx'),
    ...listFiles(ctx.root, 'dsh-plugin/client/*.js')
  ].sort();
  for (const file of files) {
    const text = readText(ctx.root, file);
    if (text === null) continue;
    const lines = text.split(/\r?\n/);
    const hits = [];
    lines.forEach((line, index) => {
      pathPattern.lastIndex = 0;
      if (pathPattern.test(line)) hits.push(index + 1);
    });
    if (hits.length === 0) continue;
    if (allowed.has(file)) {
      notes.push(`${file} 的手搓 path ${hits.length} 处在 allowlist 里（${allowed.get(file).reason}）`);
      continue;
    }
    for (const line of hits) {
      findings.push({
        path: file,
        line,
        severity: 'error',
        code: 'handmade-icon-path',
        message: '手搓 <path d= 图标；图标只能来自 lucide'
      });
    }
  }
  for (const entry of allowlist.icons ?? []) {
    if (!ctx.exists(entry.path)) {
      findings.push({
        path: entry.path,
        line: 1,
        severity: 'error',
        code: 'stale-allowlist',
        message: `allowlist 里的文件已不存在：${entry.path}`
      });
    }
  }
  return { findings, notes };
}
