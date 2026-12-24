import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { supported, scan } from './scan.mjs';
import { isMachineDirective, isVendoredFile } from './policy.mjs';

function git(cwd, args, input) {
  return execFileSync('git', args, { cwd, input, maxBuffer: 256 * 1024 * 1024, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
}
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const records = buf => utf8.decode(buf).split('\0').filter(Boolean);
export const rootDirectory = () => utf8.decode(git(process.cwd(), ['rev-parse', '--show-toplevel'])).replace(/\r?\n$/, '');

function snapshot(cwd, ref) {
  const tree = git(cwd, ['rev-parse', '--verify', '--end-of-options', `${ref}^{tree}`]).toString().trim();
  const entries = records(git(cwd, ['ls-tree', '-rz', '--full-tree', tree])).map(line => {
    const tab = line.indexOf('\t');
    const [mode, , oid] = line.slice(0, tab).split(' ');
    return { path: line.slice(tab + 1), mode, oid };
  }).filter(e => e.mode.startsWith('100') && supported(e.path));
  const ids = [...new Set(entries.map(e => e.oid))];
  const buffer = git(cwd, ['cat-file', '--batch'], ids.length ? ids.join('\n') + '\n' : '');
  let offset = 0;
  const blobs = new Map();
  for (const id of ids) {
    const nl = buffer.indexOf(10, offset);
    const [oid, type, size] = buffer.toString('ascii', offset, nl).split(' ');
    if (oid !== id || type !== 'blob') throw new Error(`Cannot read Git blob ${id}`);
    const end = nl + 1 + Number(size);
    blobs.set(id, buffer.subarray(nl + 1, end));
    offset = end + 1;
  }
  return { tree, entries: entries.map(e => ({ path: e.path, bytes: blobs.get(e.oid) })) };
}

function worktree(cwd) {
  const tracked = new Set(records(git(cwd, ['ls-files', '--cached', '-z'])));
  const others = records(git(cwd, ['ls-files', '--others', '--exclude-standard', '-z']));
  const entries = [];
  for (const path of new Set([...tracked, ...others])) {
    if (!supported(path)) continue;
    const absolute = join(cwd, path);
    if (!lstatSync(absolute, { throwIfNoEntry: false })?.isFile()) continue;
    entries.push({ path, bytes: readFileSync(absolute), untracked: !tracked.has(path) });
  }
  return { tree: null, entries };
}

export function inventory(cwd, ref = null) {
  const { tree, entries } = ref === null ? worktree(cwd) : snapshot(cwd, ref);
  const totals = { files: 0, comments: 0, commentOnlyLines: 0, blankLines: 0, codeLines: 0 };
  const files = entries.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0).map(({ path, bytes, untracked = false }) => {
    let result;
    try { result = scan(path, utf8.decode(bytes)); }
    catch (error) { throw new Error(`${ref || 'WORKTREE'}:${path}: ${error.message}`, { cause: error }); }
    totals.files++;
    totals.comments += result.comments.length;
    for (const key of ['commentOnlyLines', 'blankLines', 'codeLines']) totals[key] += result[key];
    return { path, untracked, ...result };
  });
  return { ref, tree, totals, files };
}

export function indexInventory(cwd) {
  return inventory(cwd, git(cwd, ['write-tree']).toString().trim());
}

export function renames(cwd, ref, { index = false } = {}) {
  const fields = records(git(cwd, ['diff', ...(index ? ['--cached'] : []), '--name-status', '--find-renames', '-z', ref]));
  const map = new Map();
  for (let i = 0; i < fields.length;) {
    const status = fields[i++];
    if (status.startsWith('R') || status.startsWith('C')) {
      if (i + 1 < fields.length) map.set(fields[i++], fields[i++]);
    } else if (status === 'A' || status === 'M' || status === 'D' || status === 'T') i++;
  }
  return map;
}

export function additions(before, after, renameMap = new Map()) {
  const previous = new Map();
  for (const file of before.files) {
    const path = renameMap.get(file.path) || file.path;
    if (!previous.has(path)) previous.set(path, []);
    previous.get(path).push(...file.comments);
  }
  const added = [];
  const key = c => c.kind + '\0' + c.text.replace(/\r\n?/g, '\n');
  for (const file of after.files) {
    if (isVendoredFile(file.path)) continue;
    const remaining = new Map();
    for (const c of previous.get(file.path) || []) remaining.set(key(c), (remaining.get(key(c)) || 0) + 1);
    for (const c of file.comments) {
      if (isMachineDirective(c)) continue;
      const id = key(c), count = remaining.get(id) || 0;
      if (count) remaining.set(id, count - 1);
      else added.push({ path: file.path, ...c });
    }
  }
  return added;
}
