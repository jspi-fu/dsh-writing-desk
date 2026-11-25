// skill 包名与 provider 注册名的唯一来源：纯常量，前后端都能引。
// frontmatter 的 name 必须与 provider 注册名一致，靠同名覆盖避免创作模式里出现两个规则 skill。
export const SKILL_PACKAGE_NAME = 'writing-desk-voice'
export const RULE_PROVIDER_NAME = 'writing-desk-rules'
// SKILL.md 的 frontmatter、provider 候选、源文件编辑器的标题用同一句：三处各写一份就会漂。
export const RULE_DESCRIPTION = '作者本人的腔调与确认过的规则。动笔前加载;流程手艺用 writing-desk-craft。'
