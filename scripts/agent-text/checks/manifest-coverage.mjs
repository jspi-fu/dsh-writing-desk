import { checks } from '../registry.mjs';

function manifestEntries(document) {
  if (Array.isArray(document)) return document;
  if (Array.isArray(document?.files)) return document.files;
  if (Array.isArray(document?.entries)) return document.entries;
  return [];
}

export function run(ctx) {
  const findings = [];
  const notes = [];
  const document = ctx.readJson('audit/manifest.json');
  if (document === null) {
    notes.push('audit/manifest.json 尚未生成（inventory 负责）；本次跳过清单覆盖核对');
    return { findings, notes };
  }
  const entries = manifestEntries(document);
  if (entries.length === 0) {
    findings.push({
      path: 'audit/manifest.json',
      line: 1,
      severity: 'error',
      code: 'empty-manifest',
      message: 'audit/manifest.json 没有任何条目'
    });
    return { findings, notes };
  }
  const known = new Map();
  const knownIds = new Set(checks.map((check) => check.id));
  let deleted = 0;
  for (const entry of entries) {
    if (typeof entry?.path !== 'string' || entry.path === '') {
      findings.push({
        path: 'audit/manifest.json',
        line: 1,
        severity: 'error',
        code: 'malformed-entry',
        message: '存在没有 path 字段的条目'
      });
      continue;
    }
    known.set(entry.path, entry);
    const present = ctx.exists(entry.path);
    if (entry.disposition === 'delete') {
      deleted += 1;
      if (present) {
        findings.push({
          path: 'audit/manifest.json',
          line: 1,
          severity: 'warn',
          code: 'delete-pending',
          message: `清单标记为删除但文件仍在：${entry.path}`
        });
      }
    } else if (!present) {
      findings.push({
        path: 'audit/manifest.json',
        line: 1,
        severity: 'error',
        code: 'dangling-entry',
        message: `清单条目指向不存在的文件：${entry.path}`
      });
    }
    if (Array.isArray(entry.checks)) {
      for (const id of entry.checks) {
        if (knownIds.has(id)) continue;
        findings.push({
          path: 'audit/manifest.json',
          line: 1,
          severity: 'warn',
          code: 'unknown-check-id',
          message: `条目 ${entry.path} 引用了未知检查 id：${id}`
        });
      }
    }
  }
  for (const file of ctx.agentTextFiles()) {
    if (known.has(file)) continue;
    findings.push({
      path: 'audit/manifest.json',
      line: 1,
      severity: 'error',
      code: 'missing-entry',
      message: `agent-facing 文件缺少清单条目：${file}`
    });
  }
  if (deleted > 0) notes.push(`${deleted} 个条目记录了已删除文件（disposition=delete），不计为悬空条目`);
  return { findings, notes };
}
