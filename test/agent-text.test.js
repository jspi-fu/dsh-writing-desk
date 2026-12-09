import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runChecks } from '../scripts/agent-text/run.mjs';
import { budgets } from '../scripts/agent-text/config.mjs';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
const cli = join(repositoryRoot, 'scripts/agent-text-lint.mjs');

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'agent-text-'));
  for (const [relative, content] of Object.entries(files)) {
    const target = join(root, relative);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return root;
}

function withFixture(files, body) {
  const root = fixture(files);
  try {
    return body(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function check(root, id) {
  const report = runChecks({ root, ids: [id] });
  return report.results[0];
}

function codes(result) {
  return result.findings.map((finding) => `${finding.severity}:${finding.code}`).sort();
}

function menu(items) {
  return `export function Page() {\n  const openMenu = (event) => openMenuAt(event, [${items}])\n  return null\n}\n`;
}

const twoActions = "{ label: 'a', onSelect: () => {} }, { label: 'b', onSelect: () => {} }";
const fourActions = `${twoActions}, { label: 'c', onSelect: () => {} }, { label: 'd', onSelect: () => {} }`;

test('links catches broken markdown links and backticked repository paths', () => {
  withFixture({ 'AGENTS.md': '# a\n\nsee [gone](docs/gone.md) and `docs/also-gone.md`\n' }, (root) => {
    const result = check(root, 'links');
    assert.deepEqual(codes(result), ['error:missing-link', 'error:missing-path']);
    assert.deepEqual(result.findings.map((finding) => finding.line).sort(), [3, 3]);
  });
});

test('links reports the renamed extension/ prefix as a warning instead of a hard failure', () => {
  withFixture(
    {
      'browser-extension/NOTICE': 'license\n',
      'docs/adr/0001-demo.md': '[notice](../../extension/NOTICE)\n'
    },
    (root) => {
      const result = check(root, 'links');
      assert.deepEqual(codes(result), ['warn:stale-path-alias']);
      assert.match(result.findings[0].message, /browser-extension\/NOTICE/);
    }
  );
});

test('links ignores links that live inside code spans and fences', () => {
  withFixture({ 'AGENTS.md': '`[x](gone.md)`\n\n```\n[y](also-gone.md)\n```\n' }, (root) => {
    assert.deepEqual(check(root, 'links').findings, []);
  });
});

test('links treats missing backticked paths in ADRs as notes but keeps markdown links strict', () => {
  withFixture(
    {
      'docs/adr/0001-demo.md': '`scripts/gone.sh:12`\n\n[gone](missing.md)\n'
    },
    (root) => {
      const result = check(root, 'links');
      assert.deepEqual(codes(result), ['error:missing-link']);
      assert.equal(result.notes.length, 1);
      assert.match(result.notes[0], /scripts\/gone\.sh:12/);
    }
  );
});

test('budget fails only when a file exceeds the byte limit of its rule', () => {
  const limit = budgets['AGENTS.md'];
  withFixture({ 'AGENTS.md': 'x'.repeat(limit + 1) }, (root) => {
    const result = check(root, 'budget');
    assert.deepEqual(codes(result), ['error:over-budget']);
  });
  withFixture({ 'AGENTS.md': 'x'.repeat(limit - 1) }, (root) => {
    assert.deepEqual(check(root, 'budget').findings, []);
  });
});

test('pointers catches named files and scripts that do not exist', () => {
  withFixture(
    {
      'AGENTS.md': 'See `docs/agents/gone.md` and run `pnpm lint:gone` after `pnpm install`.\n',
      'package.json': JSON.stringify({ scripts: { 'lint:comments': 'node scripts/comment-lint.mjs' } })
    },
    (root) => {
      const result = check(root, 'pointers');
      assert.deepEqual(codes(result), ['error:missing-pointer', 'error:missing-script']);
      assert.ok(result.findings.some((finding) => finding.message.includes('pnpm lint:gone')));
    }
  );
});

test('skill-frontmatter validates name, description, fences and frontmatter presence', () => {
  withFixture(
    {
      '.agents/skills/alpha/SKILL.md': '---\nname: beta\ndescription: ok\n---\n\nbody\n',
      '.agents/skills/gamma/SKILL.md': 'no frontmatter\n',
      '.agents/skills/delta/SKILL.md': `---\nname: delta\ndescription: ${'字'.repeat(401)}\n---\n`,
      '.agents/skills/epsilon/SKILL.md': '---\nname: epsilon\ndescription: ok\n---\n\n```js\nconst a = 1\n',
      '.agents/skills/zeta/SKILL.md': '---\nname: zeta\ndescription: ok\n---\n\n```js\nconst a = 1\n```\n'
    },
    (root) => {
      const result = check(root, 'skill-frontmatter');
      assert.deepEqual(codes(result), [
        'error:description-too-long',
        'error:missing-frontmatter',
        'error:name-mismatch',
        'error:unclosed-fence'
      ]);
      assert.deepEqual(result.findings.filter((finding) => finding.path.endsWith('zeta/SKILL.md')), []);
    }
  );
});

test('adr-format enforces file names, unique numbers, structure and internal links', () => {
  withFixture(
    {
      'docs/adr/0042-alpha.md': '状态：已采纳\n\n## 背景\n\n背景\n\n## 决策\n\n决策\n',
      'docs/adr/0042-beta.md': '状态：已采纳\n\n## 背景\n\n背景\n\n## 决策\n\n决策\n',
      'docs/adr/9999-bad_Name.md': 'no status\n',
      'docs/adr/0007-no-status.md': '## 背景\n\n背景\n\n## 决策\n\n决策\n',
      'docs/adr/0008-no-section.md': '状态：已采纳\n\n没有二级标题的正文\n',
      'docs/adr/0009-bad-link.md': '状态：已采纳\n\n## 背景\n\n## 决策\n\n[gone](missing.md)\n'
    },
    (root) => {
      const result = check(root, 'adr-format');
      const found = result.findings.map((finding) => `${finding.path}:${finding.code}`);
      const alpha = result.findings.filter((finding) => finding.path === 'docs/adr/0042-alpha.md');
      assert.deepEqual(alpha.map((finding) => finding.code), ['duplicate-number']);
      assert.ok(found.includes('docs/adr/9999-bad_Name.md:bad-file-name'));
      assert.ok(found.includes('docs/adr/9999-bad_Name.md:missing-status'));
      assert.ok(found.includes('docs/adr/0007-no-status.md:missing-status'));
      assert.ok(found.includes('docs/adr/0008-no-section.md:missing-sections'));
      assert.ok(found.includes('docs/adr/0009-bad-link.md:missing-link'));
      assert.equal(found.filter((entry) => entry.endsWith(':duplicate-number')).length, 2);
      const severity = new Map(result.findings.map((finding) => [finding.code, finding.severity]));
      assert.equal(severity.get('missing-status'), 'error');
      assert.equal(severity.get('duplicate-number'), 'error');
    }
  );
});

test('design-frontmatter allows only name and description', () => {
  withFixture({ 'DESIGN.md': '---\nname: desk\ndescription: ui\ncolors:\n  ink: "#000"\n---\n\nbody\n' }, (root) => {
    const result = check(root, 'design-frontmatter');
    assert.deepEqual(codes(result), ['error:unexpected-key']);
    assert.equal(result.findings[0].line, 4);
  });
  withFixture({ 'DESIGN.md': '---\nname: desk\ndescription: ui\n---\n\nbody\n' }, (root) => {
    assert.deepEqual(check(root, 'design-frontmatter').findings, []);
  });
  withFixture({ 'DESIGN.md': '# design\n' }, (root) => {
    assert.deepEqual(codes(check(root, 'design-frontmatter')), ['error:missing-frontmatter']);
  });
  withFixture({ 'DESIGN.md': '---\nname: desk\n---\n' }, (root) => {
    assert.deepEqual(codes(check(root, 'design-frontmatter')), ['error:missing-key']);
  });
});

test('icons rejects handcrafted path glyphs outside the allowlist', () => {
  withFixture(
    {
      'dsh-plugin/client/style.jsx': 'export const A = () => <svg><path d="M0 0" /></svg>\n',
      'dsh-plugin/client/ui.jsx': 'export const B = () => <svg><path d="M1 1" /></svg>\n',
      'dsh-plugin/client/legacy.js': 'const icon = <path d="M2 2" />\n'
    },
    (root) => {
      const result = check(root, 'icons');
      assert.deepEqual(codes(result), ['error:handmade-icon-path', 'error:handmade-icon-path']);
      assert.deepEqual(result.findings.filter((finding) => finding.path === 'dsh-plugin/client/style.jsx'), []);
    }
  );
});

test('icons reports allowlist entries whose file disappeared', () => {
  withFixture({ 'dsh-plugin/client/ui.jsx': '\n' }, (root) => {
    assert.deepEqual(codes(check(root, 'icons')), ['error:stale-allowlist']);
  });
});

test('product-boundaries blocks model calls and compares the declared host range', () => {
  withFixture(
    {
      'PRODUCT.md': 'DSH `>=0.2.2-rc.2 <0.3.0`\n',
      'dsh-plugin/package.json': JSON.stringify({ engines: { dsh: '>=0.3.0' } }),
      'dsh-plugin/src/host.js': "export const call = () => fetch('https://api.openai.com/v1/chat/completions')\n",
      'dsh-plugin/src/ops.js': "export const ops = ['status']\n"
    },
    (root) => {
      assert.deepEqual(codes(check(root, 'product-boundaries')), ['error:engine-range-mismatch', 'error:model-call']);
    }
  );
  withFixture(
    {
      'PRODUCT.md': 'DSH `>=0.2.2-rc.2 <0.3.0`\n',
      'dsh-plugin/package.json': JSON.stringify({ engines: { dsh: '>=0.2.2-rc.2 <0.3.0' } }),
      'dsh-plugin/src/host.js': "export const version = '1'\n"
    },
    (root) => {
      assert.deepEqual(check(root, 'product-boundaries').findings, []);
    }
  );
});

test('manifest-coverage skips cleanly without the inventory manifest', () => {
  withFixture({ 'AGENTS.md': '# a\n' }, (root) => {
    const result = check(root, 'manifest-coverage');
    assert.deepEqual(result.findings, []);
    assert.equal(result.notes.length, 1);
    assert.match(result.notes[0], /audit\/manifest\.json/);
  });
});

test('manifest-coverage requires every agent-facing file and rejects dangling entries', () => {
  withFixture(
    {
      'AGENTS.md': '# a\n',
      'GLOSSARY.md': '# g\n',
      'audit/manifest.json': JSON.stringify({ files: [{ path: 'AGENTS.md' }] })
    },
    (root) => {
      const result = check(root, 'manifest-coverage');
      assert.deepEqual(codes(result), ['error:missing-entry']);
      assert.match(result.findings[0].message, /GLOSSARY\.md/);
    }
  );
  withFixture(
    {
      'AGENTS.md': '# a\n',
      'audit/manifest.json': JSON.stringify({ files: [{ path: 'AGENTS.md', checks: ['links'] }, { path: 'docs/gone.md' }] })
    },
    (root) => {
      assert.deepEqual(codes(check(root, 'manifest-coverage')), ['error:dangling-entry']);
    }
  );
  withFixture(
    {
      'AGENTS.md': '# a\n',
      'audit/manifest.json': JSON.stringify({
        files: [
          { path: 'AGENTS.md', checks: ['links'] },
          { path: 'docs/removed.md', disposition: 'delete' }
        ]
      })
    },
    (root) => {
      const result = check(root, 'manifest-coverage');
      assert.deepEqual(result.findings, []);
      assert.match(result.notes[0], /disposition=delete/);
    }
  );
  withFixture(
    {
      'AGENTS.md': '# a\n',
      'docs/kept.md': '# k\n',
      'audit/manifest.json': JSON.stringify({
        files: [
          { path: 'AGENTS.md', checks: ['links'] },
          { path: 'docs/kept.md', disposition: 'delete' }
        ]
      })
    },
    (root) => {
      assert.deepEqual(codes(check(root, 'manifest-coverage')), ['warn:delete-pending']);
    }
  );
  withFixture(
    {
      'AGENTS.md': '# a\n',
      'audit/manifest.json': JSON.stringify({ files: [{ path: 'AGENTS.md', checks: ['links', 'nope'] }] })
    },
    (root) => {
      assert.deepEqual(codes(check(root, 'manifest-coverage')), ['warn:unknown-check-id']);
    }
  );
});

test('ui-overflow rejects literal arrays with three or fewer actions', () => {
  withFixture(
    {
      'dsh-plugin/client/card.jsx': menu(twoActions),
      'dsh-plugin/client/capsule.jsx': menu(`${twoActions}, { label: 'c', onSelect: () => {} }`),
      'dsh-plugin/client/page.jsx': `\n\n${menu(twoActions)}`,
      'dsh-plugin/client/four.jsx': menu(fourActions),
      'dsh-plugin/client/picker.jsx': 'export const pick = (event, options) => openMenuAt(event, options.map((option) => ({ label: option, onSelect: () => {} })))\n',
      'dsh-plugin/client/broken.jsx': 'export const = ;\n'
    },
    (root) => {
      const result = check(root, 'ui-overflow');
      const page = result.findings.filter((finding) => finding.path === 'dsh-plugin/client/page.jsx');
      assert.deepEqual(codes({ findings: page }), ['error:overflow-menu-too-small']);
      assert.equal(page[0].line, 4);
      assert.deepEqual(result.findings.filter((finding) => finding.path === 'dsh-plugin/client/four.jsx'), []);
      assert.deepEqual(result.findings.filter((finding) => finding.path === 'dsh-plugin/client/picker.jsx'), []);
      assert.deepEqual(result.findings.filter((finding) => finding.path === 'dsh-plugin/client/card.jsx'), []);
      assert.deepEqual(codes({ findings: result.findings.filter((finding) => finding.path === 'dsh-plugin/client/broken.jsx') }), ['error:parse-error']);
    }
  );
});

test('design-token-refs requires non host tokens to be defined in client CSS', () => {
  withFixture(
    {
      'DESIGN.md': '---\nname: desk\ndescription: ui\n---\n\n--ink 与 --brand-ink 与 --dsw-alias-bg-base\n',
      'dsh-plugin/client/a.css': ':root { --ink: #000; }\n'
    },
    (root) => {
      const result = check(root, 'design-token-refs');
      assert.deepEqual(codes(result), ['error:undefined-token']);
      assert.match(result.findings[0].message, /--brand-ink/);
    }
  );
});

test('private-colors only rejects colors outside the recorded palette', () => {
  withFixture({ 'dsh-plugin/client/a.css': ':root { --ink: #fff; --brand: #123456; }\n' }, (root) => {
    const result = check(root, 'private-colors');
    assert.deepEqual(codes(result), ['error:new-color']);
    assert.match(result.findings[0].message, /#123456/);
  });
});

test('runChecks rejects unknown check ids', () => {
  assert.throws(() => runChecks({ root: repositoryRoot, ids: ['nope'] }), /unknown check id/);
});

test('cli prints path:line: check-id messages and fails on errors', () => {
  withFixture({ 'AGENTS.md': '# a\n\n[x](gone.md)\n' }, (root) => {
    const run = spawnSync(process.execPath, [cli, '--root', root, '--check', 'links'], { encoding: 'utf8' });
    assert.equal(run.status, 1);
    assert.match(run.stdout, /^AGENTS\.md:3: links: 链接目标不存在：gone\.md$/m);
  });
});

test('cli json mode exposes findings and only fails on warnings with --strict', () => {
  withFixture(
    {
      'browser-extension/NOTICE': 'license\n',
      'docs/adr/0001-demo.md': '[notice](../../extension/NOTICE)\n'
    },
    (root) => {
      const relaxed = spawnSync(process.execPath, [cli, '--json', '--root', root, '--check', 'links'], { encoding: 'utf8' });
      assert.equal(relaxed.status, 0);
      const document = JSON.parse(relaxed.stdout);
      assert.equal(document.checks[0].id, 'links');
      assert.equal(document.errors, 0);
      assert.equal(document.warnings, 1);
      const strict = spawnSync(process.execPath, [cli, '--json', '--strict', '--root', root, '--check', 'links'], { encoding: 'utf8' });
      assert.equal(strict.status, 1);
      assert.equal(JSON.parse(strict.stdout).strict, true);
    }
  );
});

test('current repository tree has no blocking findings', () => {
  const report = runChecks({ root: repositoryRoot });
  assert.deepEqual(report.errors.map((finding) => `${finding.path}:${finding.code}`), []);
  const allowedWarnings = new Set([
    'stale-path-alias',
    'missing-status',
    'missing-sections',
    'duplicate-number',
    'unknown-check-id'
  ]);
  const unexpected = report.warnings.filter((finding) => !allowedWarnings.has(finding.code));
  assert.deepEqual(unexpected.map((finding) => `${finding.path}:${finding.code}`), []);
  for (const id of ['budget', 'pointers', 'skill-frontmatter', 'design-frontmatter', 'icons', 'product-boundaries', 'design-token-refs', 'private-colors']) {
    const result = report.results.find((entry) => entry.id === id);
    assert.deepEqual(result.findings, [], `${id} 在当前树上应无违规`);
  }
});
