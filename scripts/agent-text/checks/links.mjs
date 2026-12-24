import { allowlist } from '../config.mjs';
import { codeSpans, links } from '../markdown.mjs';
import { repositoryRoots, rootFileNames } from '../context.mjs';

const tokenNoise = /[\s<>…|="'{}?+()[\],;@$~^&!#]/;
const generated = new Set(['dist', 'node_modules', '.git']);

function stripLineSuffix(token) {
  return token.replace(/:[0-9][0-9,\-]*$/, '');
}

function hasGeneratedSegment(relative) {
  return relative.split('/').some((segment) => generated.has(segment));
}

function classifyToken(rawToken) {
  let token = rawToken.trim();
  if (token === '' || tokenNoise.test(token)) return null;
  token = stripLineSuffix(token);
  if (token === '') return null;
  if (token.includes('*')) {
    const prefix = token.slice(0, token.indexOf('*'));
    const head = prefix.split('/')[0];
    if (!repositoryRoots.has(head)) return null;
    const directory = prefix.slice(0, prefix.lastIndexOf('/') + 1);
    return { kind: 'glob', raw: rawToken, target: directory };
  }
  if (!token.includes('/')) {
    return rootFileNames.has(token) ? { kind: 'file', raw: rawToken, target: token } : null;
  }
  const head = token.split('/')[0];
  if (repositoryRoots.has(head)) return { kind: 'file', raw: rawToken, target: token };
  return null;
}

function adrShortReference(ctx, relative) {
  const match = relative.match(/^docs\/adr\/(\d{4})$/);
  if (!match) return false;
  return ctx.list('docs/adr/*.md').some((file) => file.startsWith(`docs/adr/${match[1]}-`));
}

function resolveTarget(ctx, relative) {
  if (hasGeneratedSegment(relative)) return { status: 'skip' };
  const direct = ctx.resolvePath(relative);
  if (direct.status !== 'missing') return direct;
  for (const base of ['dsh-plugin/', 'browser-extension/']) {
    const nested = ctx.resolvePath(base + relative);
    if (nested.status !== 'missing') return nested;
  }
  if (adrShortReference(ctx, relative)) return { status: 'ok', path: relative };
  return direct;
}

function allowedMissing(fromFile, rawTarget) {
  return allowlist.links.allowedMissing.some((entry) => entry.path === fromFile && entry.target === rawTarget);
}

export function run(ctx) {
  const findings = [];
  const notes = [];
  const files = ctx.agentTextFiles();
  for (const file of files) {
    const text = ctx.readText(file);
    if (text === null) continue;
    const historical = [];
    for (const link of links(text)) {
      const target = link.target.replace(/^<|>$/g, '');
      const resolved = ctx.resolveLink(file, target);
      if (resolved.status === 'skip') continue;
      if (resolved.status === 'ok') continue;
      if (resolved.status === 'alias') {
        findings.push({
          path: file,
          line: link.line,
          severity: 'warn',
          code: 'stale-path-alias',
          message: `链接 ${target} 用的是改名前的路径前缀，映射后存在（${resolved.path}）；请改写成新路径`
        });
        continue;
      }
      findings.push({
        path: file,
        line: link.line,
        severity: allowedMissing(file, target) ? 'warn' : 'error',
        code: allowedMissing(file, target) ? 'allowed-missing-link' : 'missing-link',
        message: `链接目标不存在：${target}`
      });
    }
    for (const span of codeSpans(text)) {
      const candidate = classifyToken(span.text);
      if (candidate === null) continue;
      const resolved = resolveTarget(ctx, candidate.target);
      if (resolved.status === 'skip' || resolved.status === 'ok') continue;
      if (resolved.status === 'alias') {
        findings.push({
          path: file,
          line: span.line,
          severity: 'warn',
          code: 'stale-path-alias',
          message: `路径 ${span.text.trim()} 用的是改名前的路径前缀，映射后存在（${resolved.path}）；请改写成新路径`
        });
        continue;
      }
      if (file.startsWith('docs/adr/')) {
        historical.push(span.text.trim());
        continue;
      }
      const baseline = allowedMissing(file, stripLineSuffix(span.text.trim()));
      findings.push({
        path: file,
        line: span.line,
        severity: baseline ? 'warn' : 'error',
        code: baseline ? 'allowed-missing-path' : 'missing-path',
        message: `反引号里的仓库路径不存在：${span.text.trim()}`
      });
    }
    if (historical.length > 0) {
      notes.push(`${file}: ${historical.length} 处反引号路径指向已删文件（ADR 是历史记录，不计为违规）：${historical.join('、')}`);
    }
  }
  return { findings, notes };
}
