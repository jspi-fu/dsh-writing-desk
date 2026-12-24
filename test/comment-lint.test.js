import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scan } from '../scripts/comment-lint/scan.mjs';
import { additions, inventory } from '../scripts/comment-lint/git.mjs';

function inspect(path, source, expected) {
  const record = scan(path, source);
  assert.deepEqual(record.comments.map(c => c.text), expected);
  for (const c of record.comments) {
    assert.equal(source.slice(c.from, c.to), c.text);
    const coord = offset => {
      const lines = source.slice(0, offset).split(/\r\n|\r|\n/);
      return [lines.length, lines.at(-1).length + 1];
    };
    assert.deepEqual(coord(c.from), [c.line, c.column]);
    assert.deepEqual(coord(c.to), [c.endLine, c.endColumn]);
  }
  return record;
}

function lines(result, commentOnly, blank, code) {
  assert.deepEqual([result.commentOnlyLines, result.blankLines, result.codeLines], [commentOnly, blank, code]);
}

test('JavaScript and TypeScript respect strings, regexes, template interpolations, JSX text and empty expressions', () => {
  const s = [
    '#!/usr/bin/env node',
    'const url = "https://host/*text*/";',
    'const re = /[/][/*]not-a-comment/;',
    'const tpl = `// raw ${1 /* expression */} /* raw */`;',
    'const generic = <T,>(x: T) => x;',
    'const view = <main title="//attr">',
    '  // plain JSX /* also text */',
    '  {/* JSX note */ /* second */}',
    '  {1 /* inline */}',
    '</main>; // end'
  ].join('\n');
  const result = inspect('page.tsx', s, ['#!/usr/bin/env node', '/* expression */', '/* JSX note */', '/* second */', '/* inline */', '// end']);
  assert.equal(result.comments[0].kind, 'shebang');
  lines(result, 2, 0, 8);
  inspect('types.d.ts', 'export declare const id: <T>(x: T) => T; // type', ['// type']);
});

test('physical lines exclude code on either end of blocks, true blanks and a trailing newline', () => {
  const s = '\ufeffconst x = "🙂"; /* one\r\n\r\n two\r\n */ call();\r\n /* a */ /* b */\r\n \t\r\n// z\r\n';
  const r = inspect('file.js', s, ['/* one\r\n\r\n two\r\n */', '/* a */', '/* b */', '// z']);
  lines(r, 3, 2, 2);
  lines(scan('empty.js', ''), 0, 0, 0);
  lines(scan('empty.js', '\n'), 0, 1, 0);
  lines(scan('empty.js', '//single'), 1, 0, 0);
});

test('HTML and SVG parse embedded languages, template contents and decoded event/style attributes', () => {
  const s = [
    '<!doctype html><title>// title</title><!-- note -->',
    '<STYLE>a { content:"/* string */"; background:url(https://x/i/*url*/); /* css */ }</STYLE>',
    '<SCRIPT type="module">let s="//url"; const t=`/* text */`; // script',
    '</SCRIPT><script type="application/json">{"name":"// data"}</script>',
    '<script type="text/plain">// text is data</script><textarea><!-- text --></textarea>',
    '<div data-url="//not" style="content:&quot;/* str */&quot;; /* attr */"',
    ' onclick="f(&quot;//str&quot;); &#47;* event */;return true">content</div>',
    '<template><!-- template --></template>'
  ].join('\n');
  inspect('index.html', s, ['<!-- note -->', '/* css */', '// script', '/* attr */', '&#47;* event */', '<!-- template -->']);
  inspect('icon.svg', '<svg><!-- svg --><style>path{/* svg-css */}</style></svg>', ['<!-- svg -->', '/* svg-css */']);
});

test('Python only inventories actual module, class and function docstrings (including one-line suites)', () => {
  const s = [
    '#!/usr/bin/python3', '# coding: utf-8', 'r"""module', 'doc"""', 'v = "#no" # inline',
    'class C:', '  # note', '  ("a" "b")', '  async def f(self): "one"; return "value"',
    '  def bytes(self): b"no"', '  def format(self): f"no"', 'if True:', '  "not a docstring"',
    'def assign():', '  x = """not a docstring"""', '  "not first"'
  ].join('\n');
  const r = inspect('example.py', s, ['#!/usr/bin/python3', '# coding: utf-8', 'r"""module\ndoc"""', '# inline', '# note', '("a" "b")', '"one"']);
  assert.deepEqual(r.comments.map(c => c.kind), ['shebang', 'line', 'docstring', 'line', 'line', 'docstring', 'docstring']);
});

test('shell comments respect heredocs, parameter expansion, shell quotes, bytes and CRLF', () => {
  const s = ['#!/bin/sh', 'x="#no"; echo "${x#prefix}" foo#tag \\#hash # 😀', "cat <<'END'", '# payload', 'END', '# marker'].join('\r\n');
  inspect('example.sh', s, ['#!/bin/sh', '# 😀', '# marker']);
});

test('configuration and batch parsing keeps normal scalar, pattern, command and quoted data', () => {
  inspect('.github/tool.yml', 'url: https://x/#anchor # yaml\nraw: |\n  # payload\nflow: ["#s"]\n', ['# yaml']);
  inspect('tsconfig.json', '{"value":"//literal", /* jsonc */ "url":"https://x/" // end\n}', ['/* jsonc */', '// end']);
  inspect('pkg/.gitignore', '# reason\nonly#pattern\n\\#literal\n #not-a-comment\n', ['# reason']);
  inspect('run.bat', '@echo off\r\n@REM comment\r\n:: label note\r\necho "& rem not" & rem inline\r\necho ^& rem also not\r\necho ^\r\nrem argument\r\n:label\r\n', ['@REM comment', ':: label note', 'rem inline']);
});

const docs = (...pairs) => ({ files: pairs.map(([path, source]) => ({ path, ...scan(path, source) })) });
const extra = (before, after) => additions(before, after).map(c => [c.path, c.text]);

test('ratchet only grants multiplicity of identical prior text and kind at the same path', () => {
  const old = docs(['old.js', '/* SPDX-License-Identifier: MIT */\n// eslint-disable-next-line\nlet x = 1; //foo\n/* x\r\ny */\n']);
  const movedLines = docs(['old.js', 'let x = 2;\n/* x\ny */\n//foo\n']);
  assert.deepEqual(extra(old, movedLines), []);
  assert.deepEqual(extra(old, docs(['old.js', '//foo\n//foo'])), [['old.js', '//foo']]);
  assert.deepEqual(extra(old, docs(['new.js', '//foo'])), [['new.js', '//foo']]);
  const changed = docs(['old.js', '/* SPDX-License-Identifier: ISC */\n// eslint-disable\n//@ts-ignore\n/*foo*/\n']);
  assert.deepEqual(extra(old, changed).map(x => x[1]), ['/*foo*/']);
  assert.deepEqual(extra(docs(['f.py', '#!/bin/sh']), docs(['f.py', '#!/usr/bin/python'])).map(x => x[1]), []);
});

test('machine directives and vendored reader files do not consume comment budget', () => {
  const directives = docs(
    ['new.js', '#!/usr/bin/env node\n// @ts-expect-error upstream type\n// eslint-disable-next-line no-console\n/* SPDX-License-Identifier: MIT */\n'],
    ['browser-extension/packages/extension/src/lib/reader/Readability.js', '// upstream note\nconst x = 1\n']
  );
  assert.deepEqual(extra(docs(), directives), []);
  assert.deepEqual(extra(docs(), docs(['new.js', '// explain\n// TODO fix\n'])).map(x => x[1]), ['// explain', '// TODO fix']);
});

test('git-detected renames carry the prior comment budget to the new path', () => {
  const old = docs(['src/old.js', '/* keep */\n// same\n']);
  const renames = new Map([['src/old.js', 'dsh-plugin/src/old.js']]);
  const moved = docs(['dsh-plugin/src/old.js', '// same\n/* keep */\n']);
  assert.deepEqual(additions(old, moved, renames), []);
  assert.deepEqual(additions(old, moved).map(c => c.path), ['dsh-plugin/src/old.js', 'dsh-plugin/src/old.js']);
  const changed = docs(['dsh-plugin/src/old.js', '// same\n/* changed */\n']);
  assert.deepEqual(additions(old, changed, renames).map(c => c.text), ['/* changed */']);
});

const cli = fileURLToPath(new URL('../scripts/comment-lint.mjs', import.meta.url));
test('CLI covers dirty and untracked files, path changes, committed PRs, empty trees and invalid refs', t => {
  const dir = mkdtempSync(join(tmpdir(), 'comment-lint-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', input: '' }).trim();
  const write = (p, text) => writeFileSync(join(dir, p), text);
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.name', 'Scanner Test');
  git('config', 'user.email', 'scanner@example.invalid');
  git('config', 'core.autocrlf', 'false');
  write('.gitignore', 'ignored.js\n');
  write('file.js', '/* old */\n');
  git('add', '.'); git('commit', '-qm', 'baseline');
  const base = git('rev-parse', 'HEAD'), empty = git('mktree');
  const before = inventory(dir, base);
  assert.equal(before.totals.comments, 1);
  assert.equal(inventory(dir, empty).totals.files, 0);
  write('ignored.js', '// ignored\n');
  write('file.js', 'const value=1;\n');
  assert.equal(run().status, 0);
  const unusual = 'naïve name.js';
  write(unusual, '/* old */\n');
  const current = JSON.parse(run('--inventory').stdout);
  assert.deepEqual(current.files.filter(f => f.untracked).map(f => f.path), [unusual]);
  assert.deepEqual(JSON.parse(run('--inventory', '--ref', base).stdout), before);
  assert.equal(run().status, 1);
  renameSync(join(dir, unusual), join(dir, 'copied.js'));
  write('file.js', '/* changed */\n');
  git('add', '-A'); git('commit', '-qm', 'replaced and moved');
  assert.equal(run().status, 0);
  const pr = run('--base', base);
  assert.equal(pr.status, 1);
  assert.match(pr.stderr, /copied\.js:1:1/);
  assert.match(pr.stderr, /file\.js:1:1/);
  assert.equal(run('--base', empty).status, 1);
  assert.equal(run('--base', 'missing-ref').status, 2);
  assert.equal(run('--ref', base).status, 2);
  write('bad.js', 'const = ;');
  const bad = run('--inventory');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /WORKTREE:bad\.js:/);
  assert.equal(bad.stdout, '');
  assert.equal(readFileSync(join(dir, 'file.js'), 'utf8'), '/* changed */\n');
});

test('CLI --staged compares HEAD with the index and ignores worktree sources', t => {
  const dir = mkdtempSync(join(tmpdir(), 'comment-lint-staged-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', input: '' }).trim();
  const write = (p, text) => writeFileSync(join(dir, p), text);
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.name', 'Scanner Test');
  git('config', 'user.email', 'scanner@example.invalid');
  git('config', 'core.autocrlf', 'false');
  write('file.js', 'const value = 1\n');
  git('add', '.'); git('commit', '-qm', 'baseline');

  write('file.js', '// staged only\nconst value = 1\n');
  git('add', 'file.js');
  write('file.js', 'const value = 1\n');
  const leaked = run('--staged');
  assert.equal(leaked.status, 1);
  assert.match(leaked.stderr, /file\.js:1:1/);
  assert.equal(run().status, 0);

  git('reset', '-q', 'HEAD', '--', 'file.js');
  write('file.js', '// worktree only\nconst value = 1\n');
  const cleanIndex = run('--staged');
  assert.equal(cleanIndex.status, 0);
  assert.equal(run().status, 1);

  write('scratch.js', '// untracked only\nconst scratch = 1\n');
  assert.equal(run('--staged').status, 0);
  assert.equal(run().status, 1);
});
