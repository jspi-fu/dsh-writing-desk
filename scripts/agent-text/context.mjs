import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { allowlist, budgets } from './config.mjs';
import { dirnamePosix, joinPosix, listFiles, listSnapshot, normalizePosix } from './files.mjs';

export const rootFileNames = new Set([
  'AGENTS.md',
  'GLOSSARY.md',
  'DESIGN.md',
  'PRODUCT.md',
  'README.md',
  'README.en.md',
  'index.json',
  'LICENSE',
  'package.json',
  'pnpm-workspace.yaml',
  'pnpm-lock.yaml',
  '.gitignore',
  '.gitattributes'
]);

export const repositoryRoots = new Set([
  'docs',
  'scripts',
  'test',
  'dsh-plugin',
  'browser-extension',
  '.agents',
  '.githooks',
  '.github'
]);

export const agentTextPatterns = [
  'AGENTS.md',
  'GLOSSARY.md',
  'DESIGN.md',
  'PRODUCT.md',
  'dsh-plugin/skills/*/SKILL.md',
  'dsh-plugin/skills/shared/*.md',
  'docs/adr/*.md'
];

export const packageRoots = ['dsh-plugin/', 'browser-extension/'];

export const generatedSegments = new Set(['dist', 'node_modules', '.git']);

export function agentTextFiles(list) {
  const files = [];
  for (const pattern of agentTextPatterns) files.push(...list(pattern));
  return [...new Set(files)].sort();
}

export function createContext(root, { snapshot } = {}) {
  const absolute = (relative) => join(root, normalizePosix(relative));
  const hasFile = (relative) => snapshot.has(normalizePosix(relative));
  const hasDirectory = (relative) => {
    const normalized = normalizePosix(relative);
    if (normalized === '') return true;
    const prefix = `${normalized}/`;
    return [...snapshot.keys()].some((file) => file.startsWith(prefix));
  };
  const exists = (relative) => {
    if (relative === undefined || relative === null || relative === '') return false;
    try {
      return snapshot ? hasFile(relative) || hasDirectory(relative) : existsSync(absolute(relative));
    } catch {
      return false;
    }
  };
  const isDirectory = (relative) => {
    try {
      return snapshot ? hasDirectory(relative) : statSync(absolute(relative)).isDirectory();
    } catch {
      return false;
    }
  };
  const readText = (relative) => {
    try {
      return snapshot ? (hasFile(relative) ? snapshot.get(normalizePosix(relative)).toString('utf8') : null) : readFileSync(absolute(relative), 'utf8');
    } catch {
      return null;
    }
  };
  const size = (relative) => {
    try {
      return snapshot ? snapshot.get(normalizePosix(relative))?.length ?? 0 : statSync(absolute(relative)).size;
    } catch {
      return 0;
    }
  };
  const list = (pattern) => (snapshot ? listSnapshot(snapshot, pattern) : listFiles(root, pattern));
  const aliasTarget = (relative) => {
    const normalized = normalizePosix(relative);
    for (const alias of allowlist.pathAliases) {
      if (normalized.startsWith(alias.from)) return alias.to + normalized.slice(alias.from.length);
    }
    return null;
  };
  const resolvePath = (relative) => {
    const normalized = normalizePosix(relative);
    if (normalized === '' || normalized.startsWith('..')) return { status: 'missing', path: normalized };
    if (exists(normalized)) return { status: 'ok', path: normalized };
    const aliased = aliasTarget(normalized);
    if (aliased !== null && exists(aliased)) return { status: 'alias', path: aliased };
    return { status: 'missing', path: normalized };
  };
  const resolveLink = (fromFile, target) => {
    const clean = decodePath(target);
    if (clean === null) return { status: 'skip' };
    if (clean === '') return { status: 'skip' };
    if (/^[a-z][a-z0-9+.-]*:/i.test(clean)) return { status: 'skip' };
    if (clean.startsWith('/')) return { status: 'skip' };
    return resolvePath(joinPosix(dirnamePosix(fromFile), clean));
  };
  const readJson = (relative) => {
    const text = readText(relative);
    if (text === null) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };
  return {
    root,
    exists,
    isDirectory,
    readText,
    readJson,
    size,
    list,
    agentTextFiles: () => agentTextFiles(list),
    aliasTarget,
    resolvePath,
    resolveLink,
    packageScripts: () => readJson('package.json')?.scripts ?? {},
    pluginPackage: () => readJson('dsh-plugin/package.json'),
    budgets,
    allowlist
  };
}

function decodePath(target) {
  const withoutAnchor = target.split('#')[0];
  try {
    return decodeURIComponent(withoutAnchor);
  } catch {
    return withoutAnchor;
  }
}

export function globToRegExp(pattern) {
  const source = normalizePosix(pattern)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${source}$`);
}
