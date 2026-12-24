import { execFileSync } from 'node:child_process';

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const records = (buffer) => utf8.decode(buffer).split('\0').filter(Boolean);

function git(root, args, input) {
  return execFileSync('git', args, { cwd: root, input, maxBuffer: 256 * 1024 * 1024, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
}

export function indexSnapshot(root) {
  const entries = records(git(root, ['ls-files', '--stage', '-z'])).map((line) => {
    const tab = line.indexOf('\t');
    const [mode, oid, stage] = line.slice(0, tab).split(' ');
    return { path: line.slice(tab + 1), mode, oid, stage };
  }).filter((entry) => entry.mode.startsWith('100') && entry.stage === '0' && !/^0+$/.test(entry.oid));
  const ids = [...new Set(entries.map((entry) => entry.oid))];
  const buffer = git(root, ['cat-file', '--batch'], ids.length ? `${ids.join('\n')}\n` : '');
  let offset = 0;
  const blobs = new Map();
  for (const id of ids) {
    const lineEnd = buffer.indexOf(10, offset);
    const [oid, type, size] = buffer.toString('ascii', offset, lineEnd).split(' ');
    if (oid !== id || type !== 'blob') throw new Error(`Cannot read Git blob ${id}`);
    const contentEnd = lineEnd + 1 + Number(size);
    blobs.set(id, buffer.subarray(lineEnd + 1, contentEnd));
    offset = contentEnd + 1;
  }
  return new Map(entries.map((entry) => [entry.path, blobs.get(entry.oid)]));
}
