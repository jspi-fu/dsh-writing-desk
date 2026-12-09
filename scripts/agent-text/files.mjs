import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const toPosix = (value) => value.split('\\').join('/');

function toRegExp(pattern) {
  const source = pattern
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/]*');
  return new RegExp(`^${source}$`);
}

function matchSegment(pattern, name) {
  if (pattern === '*') return true;
  if (!pattern.includes('*')) return pattern === name;
  return toRegExp(pattern).test(name);
}

export function listFiles(root, pattern) {
  const segments = toPosix(pattern).split('/');
  const results = [];
  const walk = (directory, index) => {
    if (index >= segments.length) return;
    const segment = segments[index];
    let entries;
    try {
      entries = readdirSync(join(root, directory), { withFileTypes: true });
    } catch {
      return;
    }
    if (segment === '**') {
      walk(directory, index + 1);
      for (const entry of entries) {
        if (entry.isDirectory()) walk(directory === '' ? entry.name : `${directory}/${entry.name}`, index);
      }
      return;
    }
    for (const entry of entries) {
      if (!matchSegment(segment, entry.name)) continue;
      const next = directory === '' ? entry.name : `${directory}/${entry.name}`;
      if (index === segments.length - 1) {
        if (entry.isFile()) results.push(next);
      } else if (entry.isDirectory()) {
        walk(next, index + 1);
      }
    }
  };
  walk('', 0);
  return results.sort();
}

export function normalizePosix(value) {
  const parts = [];
  for (const segment of toPosix(value).split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop();
      else parts.push('..');
      continue;
    }
    parts.push(segment);
  }
  return parts.join('/');
}

export function joinPosix(...values) {
  return normalizePosix(values.filter((value) => value !== undefined && value !== null && value !== '').join('/'));
}

export function dirnamePosix(value) {
  const parts = normalizePosix(value).split('/');
  parts.pop();
  return parts.join('/');
}
