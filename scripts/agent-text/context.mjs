import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { allowlist, budgets } from './config.mjs';
import { dirnamePosix, joinPosix, listFiles, normalizePosix } from './files.mjs';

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

export function agentTextFiles(root) {
  const files = [];
  for (const pattern of agentTextPatterns) files.push(...listFiles(root, pattern));
  return [...new Set(files)].sort();
}

export function readJsonFile(root, relative) {
  try {
    return JSON.parse(readFileSync(join(root, relative), 'utf8'));
  } catch {
    return null;
  }
}

export function createContext(root) {
  const absolute = (relative) => join(root, normalizePosix(relative));
  const exists = (relative) => {
    if (relative === undefined || relative === null || relative === '') return false;
    try {
      return existsSync(absolute(relative));
    } catch {
      return false;
    }
  };
  const isDirectory = (relative) => {
    try {
      return statSync(absolute(relative)).isDirectory();
    } catch {
      return false;
    }
  };
  const readText = (relative) => {
    try {
      return readFileSync(absolute(relative), 'utf8');
    } catch {
      return null;
    }
  };
  const size = (relative) => {
    try {
      return statSync(absolute(relative)).size;
    } catch {
      return 0;
    }
  };
  const list = (pattern) => listFiles(root, pattern);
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
  return {
    root,
    exists,
    isDirectory,
    readText,
    readJson: (relative) => readJsonFile(root, relative),
    size,
    list,
    agentTextFiles: () => agentTextFiles(root),
    aliasTarget,
    resolvePath,
    resolveLink,
    packageScripts: () => readJsonFile(root, 'package.json')?.scripts ?? {},
    pluginPackage: () => readJsonFile(root, 'dsh-plugin/package.json'),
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
