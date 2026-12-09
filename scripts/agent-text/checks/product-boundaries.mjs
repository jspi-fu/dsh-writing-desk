import { listFiles } from '../files.mjs';

const modelCallPatterns = [
  /\bfetch\s*\(/,
  /new\s+XMLHttpRequest\b/,
  /require\(\s*['"]https?['"]\s*\)/,
  /from\s+['"]https?['"]/,
  /\bopenai\b/i,
  /\banthropic\b/i,
  /\bchat\/completions\b/,
  /\bresponses\.create\b/,
  /\blanguageModel\b/,
  /\bapiKey\b/
];

const declaredRange = /DSH\s*`([^`]+)`/;

function normalize(range) {
  return range.replace(/\s+/g, ' ').trim();
}

export function run(ctx) {
  const findings = [];
  const files = listFiles(ctx.root, 'dsh-plugin/src/**/*.js');
  for (const file of files) {
    const text = ctx.readText(file);
    if (text === null) continue;
    text.split(/\r?\n/).forEach((line, index) => {
      for (const pattern of modelCallPatterns) {
        if (!pattern.test(line)) continue;
        findings.push({
          path: file,
          line: index + 1,
          severity: 'error',
          code: 'model-call',
          message: `插件宿主侧不得出现模型或 HTTP 调用：${line.trim().slice(0, 80)}`
        });
        break;
      }
    });
  }
  const product = ctx.readText('PRODUCT.md') ?? '';
  const declared = product.match(declaredRange);
  const plugin = ctx.pluginPackage();
  const engines = plugin?.engines?.dsh ?? plugin?.peerDependencies?.dsh ?? null;
  if (declared === null) {
    findings.push({
      path: 'PRODUCT.md',
      line: 1,
      severity: 'error',
      code: 'missing-declared-range',
      message: 'PRODUCT.md 里找不到 DSH `>=... <...` 宿主版本范围'
    });
  } else if (engines === null) {
    findings.push({
      path: 'dsh-plugin/package.json',
      line: 1,
      severity: 'error',
      code: 'missing-engine-range',
      message: 'dsh-plugin/package.json 的 engines.dsh 或 peerDependencies.dsh 缺失'
    });
  } else if (normalize(engines) !== normalize(declared[1])) {
    findings.push({
      path: 'dsh-plugin/package.json',
      line: 1,
      severity: 'error',
      code: 'engine-range-mismatch',
      message: `engines.dsh「${normalize(engines)}」与 PRODUCT.md 的「${normalize(declared[1])}」不一致`
    });
  }
  return { findings, notes: [] };
}
