import { headings, links } from '../markdown.mjs';

const fileNamePattern = /^(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;

function statusLine(text) {
  const lines = text.split(/\r?\n/).slice(0, 12);
  for (let i = 0; i < lines.length; i += 1) {
    if (/^(状态|Status)\s*[:：]/.test(lines[i].trim())) return i + 1;
  }
  return 0;
}

export function run(ctx) {
  const warnRules = new Set(ctx.allowlist.adrFormat?.warnRules ?? []);
  const allowedDuplicates = new Set(ctx.allowlist.adrFormat?.allowedDuplicateNumbers ?? []);
  const findings = [];
  const files = ctx.list('docs/adr/*.md');
  const byNumber = new Map();
  for (const file of files) {
    const name = file.split('/').pop();
    const match = name.match(fileNamePattern);
    if (!match) {
      findings.push({
        path: file,
        line: 1,
        severity: 'error',
        code: 'bad-file-name',
        message: `文件名必须形如 NNNN-kebab.md：${name}`
      });
    } else {
      const number = match[1];
      if (!byNumber.has(number)) byNumber.set(number, []);
      byNumber.get(number).push(file);
    }
    const text = ctx.readText(file) ?? '';
    if (statusLine(text) === 0) {
      findings.push({
        path: file,
        line: 1,
        severity: warnRules.has('status-line') ? 'warn' : 'error',
        code: 'missing-status',
        message: '缺少状态行（状态： 或 Status:）'
      });
    }
    if (!headings(text).some((heading) => heading.depth === 2)) {
      findings.push({
        path: file,
        line: 1,
        severity: warnRules.has('sections') ? 'warn' : 'error',
        code: 'missing-sections',
        message: '缺少至少一个二级标题（## 小节）'
      });
    }
    for (const link of links(text)) {
      const target = link.target.replace(/^<|>$/g, '');
      const resolved = ctx.resolveLink(file, target);
      if (resolved.status === 'skip' || resolved.status === 'ok' || resolved.status === 'alias') continue;
      findings.push({ path: file, line: link.line, severity: 'error', code: 'missing-link', message: `内部链接不存在：${target}` });
    }
  }
  for (const [number, group] of byNumber) {
    if (group.length < 2) continue;
    const severity = allowedDuplicates.has(number) ? 'warn' : 'error';
    for (const file of group) {
      findings.push({
        path: file,
        line: 1,
        severity,
        code: 'duplicate-number',
        message: `ADR 编号 ${number} 重复出现 ${group.length} 次：${group.map((entry) => entry.split('/').pop()).join('、')}`
      });
    }
  }
  return { findings, notes: [] };
}
