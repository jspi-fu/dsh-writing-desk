import { parse } from '@babel/parser';
import { listFiles } from '../files.mjs';

const maxFoldedActions = 3;

function walk(node, visit) {
  if (node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (typeof node.type === 'string') visit(node);
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra' || key === 'errors') continue;
    if (key.endsWith('Comments')) continue;
    walk(node[key], visit);
  }
}

function calleeName(node) {
  if (node?.type === 'Identifier') return node.name;
  if (node?.type === 'MemberExpression' && node.computed !== true && node.property?.type === 'Identifier') return node.property.name;
  return null;
}

function literalItemCount(node) {
  if (node?.type !== 'ArrayExpression') return null;
  if (node.elements.some((element) => element === null || element.type === 'SpreadElement')) return null;
  return node.elements.length;
}

export function run(ctx) {
  const findings = [];
  const notes = [];
  const entries = ctx.allowlist['ui-overflow'] ?? [];
  const files = [
    ...listFiles(ctx.root, 'dsh-plugin/client/*.jsx'),
    ...listFiles(ctx.root, 'dsh-plugin/client/*.js')
  ].sort();
  for (const file of files) {
    const source = ctx.readText(file);
    if (source === null) continue;
    let tree;
    try {
      tree = parse(source, { sourceType: 'module', plugins: ['jsx'] });
    } catch (error) {
      findings.push({
        path: file,
        line: 1,
        severity: 'error',
        code: 'parse-error',
        message: `无法解析：${String(error.message).split('\n')[0]}`
      });
      continue;
    }
    walk(tree, (node) => {
      if (node.type !== 'CallExpression' || calleeName(node.callee) !== 'openMenuAt') return;
      if (node.arguments.length < 2) return;
      const count = literalItemCount(node.arguments[1]);
      if (count === null || count > maxFoldedActions) return;
      const line = node.loc?.start?.line ?? 1;
      const allowed = entries.some((entry) => entry.file === file && entry.items === count);
      if (allowed) return;
      findings.push({
        path: file,
        line,
        severity: 'error',
        code: 'overflow-menu-too-small',
        message: `openMenuAt 只有 ${count} 个动作，≤${maxFoldedActions} 个动作不得折进溢出菜单`
      });
    });
  }
  for (const entry of entries) {
    if (!ctx.exists(entry.file)) {
      findings.push({
        path: entry.file,
        line: 1,
        severity: 'error',
        code: 'stale-allowlist',
        message: `allowlist 里的文件已不存在：${entry.file}`
      });
      continue;
    }
    notes.push(`${entry.file} 的 ${entry.items} 项溢出菜单在 allowlist 里（${entry.reason}）`);
  }
  return { findings, notes };
}
