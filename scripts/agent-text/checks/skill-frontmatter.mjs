import { fenceBalance, frontmatter } from '../markdown.mjs';

const descriptionLimit = 400;

export function run(ctx) {
  const findings = [];
  const files = ctx.list('.agents/skills/*/SKILL.md');
  for (const file of files) {
    const text = ctx.readText(file) ?? '';
    const directory = file.split('/').slice(-2)[0];
    const meta = frontmatter(text);
    if (!meta.present) {
      findings.push({ path: file, line: 1, severity: 'error', code: 'missing-frontmatter', message: 'SKILL.md 缺少 YAML frontmatter' });
    } else if (meta.unclosed) {
      findings.push({ path: file, line: 1, severity: 'error', code: 'unclosed-frontmatter', message: 'YAML frontmatter 没有闭合的 --- 行' });
    } else {
      const name = meta.entries.find((entry) => entry.key === 'name');
      const description = meta.entries.find((entry) => entry.key === 'description');
      if (name === undefined) {
        findings.push({ path: file, line: 1, severity: 'error', code: 'missing-name', message: 'frontmatter 缺少 name' });
      } else if (name.value !== directory) {
        findings.push({ path: file, line: name.line, severity: 'error', code: 'name-mismatch', message: `name「${name.value}」与目录名「${directory}」不一致` });
      }
      if (description === undefined || description.value.trim() === '') {
        findings.push({ path: file, line: 1, severity: 'error', code: 'missing-description', message: 'frontmatter 缺少非空 description' });
      } else {
        const length = [...description.value].length;
        if (length > descriptionLimit) {
          findings.push({
            path: file,
            line: description.line,
            severity: 'error',
            code: 'description-too-long',
            message: `description ${length} 字，超过 ${descriptionLimit} 字上限`
          });
        }
      }
    }
    const fences = fenceBalance(text);
    if (!fences.balanced) {
      findings.push({ path: file, line: fences.openLine, severity: 'error', code: 'unclosed-fence', message: '代码围栏没有闭合' });
    }
  }
  return { findings, notes: [] };
}
