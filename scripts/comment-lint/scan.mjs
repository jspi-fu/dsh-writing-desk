import { posix } from 'node:path';
import { javascript, stylesheet, pythonSource, shell, batch, yamlSource, jsonSource, lineConfig } from './syntax.mjs';
import { markup } from './markup.mjs';

const gitPatterns = (s, add) => lineConfig(s, add, /^#[^\r\n]*/gm);
const ini = (s, add) => lineConfig(s, add, /^([\t ]*)[;#][^\r\n]*/gm);
const byName = { '.gitignore': gitPatterns, '.gitattributes': gitPatterns, '.npmignore': gitPatterns, '.dockerignore': gitPatterns, '.editorconfig': ini, '.npmrc': ini, '.gitmodules': ini };
const byExt = { css: stylesheet, html: markup, htm: markup, svg: markup, py: pythonSource, sh: shell, bash: shell, bat: batch, cmd: batch, yaml: yamlSource, yml: yamlSource, json: jsonSource, jsonc: jsonSource };
function grammar(path) {
  const base = posix.basename(path).toLowerCase();
  const ext = posix.extname(base).slice(1);
  if (/^(?:[cm]?[jt]s|[jt]sx)$/.test(ext)) {
    const ts = ext.includes('ts'), jsx = !ts || ext === 'tsx', dts = /\.d\.[cm]?ts$/.test(base);
    return (s, add, cover) => javascript(s, add, cover, { ts, jsx, dts });
  }
  return (Object.hasOwn(byName, base) && byName[base]) || (Object.hasOwn(byExt, ext) && byExt[ext]);
}
export const supported = path => Boolean(grammar(path));

function coordinates(starts, offset) {
  let lo = 0, hi = starts.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (starts[mid] <= offset) lo = mid; else hi = mid;
  }
  return [lo + 1, offset - starts[lo] + 1];
}

export function scan(path, source) {
  const parse = grammar(path);
  if (!parse) throw new Error('Unsupported source type');
  const starts = [0];
  for (const m of source.matchAll(/\r\n|[\r\n]/g)) starts.push(m.index + m[0].length);
  const comments = [], covered = [];
  const prefix = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  const cover = (a, b) => covered.push([a + prefix, b + prefix]);
  parse(source.slice(prefix), (a, b, kind) => {
    if (!(0 <= a && a < b && b + prefix <= source.length)) throw new Error(`Invalid ${kind} range ${a}:${b}`);
    cover(a, b);
    const from = a + prefix, to = b + prefix;
    const [line, column] = coordinates(starts, from), [endLine, endColumn] = coordinates(starts, to);
    comments.push({ kind, from, to, line, column, endLine, endColumn, text: source.slice(from, to) });
  }, cover);
  comments.sort((a, b) => a.from - b.from || b.to - a.to);
  const visible = [];
  let end = 0;
  for (const [from, to] of covered.sort((a, b) => a[0] - b[0])) {
    if (end < from) visible.push(source.slice(end, from));
    if (to > end) visible.push(' '.repeat(to - Math.max(end, from)));
    end = Math.max(to, end);
  }
  const outside = visible.join('') + source.slice(end);
  let commentOnlyLines = 0, blankLines = 0, codeLines = 0;
  for (let i = 0; i < starts.length && starts[i] < source.length; i++) {
    const a = starts[i], b = starts[i + 1] ?? source.length;
    if (!source.slice(a, b).trim()) blankLines++;
    else if (outside.slice(a, b).trim()) codeLines++;
    else commentOnlyLines++;
  }
  return { comments, commentOnlyLines, blankLines, codeLines };
}
