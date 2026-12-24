import { codeSpans, links } from '../markdown.mjs';
import { repositoryRoots, rootFileNames } from '../context.mjs';
import { normalizePosix } from '../files.mjs';

const packageManagers = new Set(['pnpm', 'npm']);
const builtins = new Set([
  'add',
  'audit',
  'bin',
  'ci',
  'config',
  'create',
  'dedupe',
  'deploy',
  'dlx',
  'doctor',
  'env',
  'exec',
  'fetch',
  'help',
  'i',
  'import',
  'init',
  'install',
  'licenses',
  'link',
  'list',
  'ls',
  'outdated',
  'pack',
  'patch',
  'patch-commit',
  'prune',
  'publish',
  'rebuild',
  'remove',
  'rm',
  'root',
  'run',
  'server',
  'setup',
  'store',
  'unlink',
  'uninstall',
  'update',
  'up',
  'upgrade',
  'version',
  'why'
]);
const tokenNoise = /[\s<>…|="'{}?+()[\],;@$~^&!#]/;

function commandLine(text) {
  const commands = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const regex = /(?:^|[\s`(])(pnpm|npm)\s+(?:run\s+)?([A-Za-z][A-Za-z0-9:_-]*)/g;
    let match;
    while ((match = regex.exec(line))) {
      if (!packageManagers.has(match[1])) continue;
      if (builtins.has(match[2])) continue;
      commands.push({ line: index + 1, name: match[2], raw: `${match[1]} ${match[2]}` });
    }
  });
  return commands;
}

function namedPath(rawToken) {
  const token = rawToken.trim().replace(/:[0-9][0-9,\-]*$/, '');
  if (token === '' || tokenNoise.test(token)) return null;
  if (token.includes('*')) return null;
  if (!token.includes('/')) return rootFileNames.has(token) ? token : null;
  return repositoryRoots.has(token.split('/')[0]) ? token : null;
}

export function run(ctx) {
  const findings = [];
  if (!ctx.exists('AGENTS.md')) {
    return { findings: [{ path: 'AGENTS.md', line: 1, severity: 'error', code: 'missing-agents', message: 'AGENTS.md 不存在' }], notes: [] };
  }
  const text = ctx.readText('AGENTS.md') ?? '';
  for (const link of links(text)) {
    const target = link.target.replace(/^<|>$/g, '');
    const resolved = ctx.resolveLink('AGENTS.md', target);
    if (resolved.status === 'skip' || resolved.status === 'ok' || resolved.status === 'alias') continue;
    findings.push({ path: 'AGENTS.md', line: link.line, severity: 'error', code: 'missing-pointer', message: `点名的文件不存在：${target}` });
  }
  for (const span of codeSpans(text)) {
    const token = namedPath(span.text);
    if (token === null) continue;
    const relative = normalizePosix(token);
    const resolved = ctx.resolvePath(relative);
    if (resolved.status === 'ok' || resolved.status === 'alias') continue;
    findings.push({ path: 'AGENTS.md', line: span.line, severity: 'error', code: 'missing-pointer', message: `点名的文件不存在：${token}` });
  }
  const scripts = ctx.packageScripts();
  for (const command of commandLine(text)) {
    if (Object.prototype.hasOwnProperty.call(scripts, command.name)) continue;
    findings.push({
      path: 'AGENTS.md',
      line: command.line,
      severity: 'error',
      code: 'missing-script',
      message: `点名的脚本 ${command.raw} 不在根 package.json 的 scripts 里`
    });
  }
  return { findings, notes: [] };
}
