import { tr } from './i18n.js'

export function formatRule(rule) {
  return `- **${rule.name}**:${rule.rule}`
}

export function rulesGuide() {
  return `## ${tr('怎么用这些规则')}\n\n- ${tr('这份正文是你自己确认过的写法,动笔时照做')}。\n- ${tr('和本篇意图单冲突时,以意图单为准')}。\n- ${tr('规则原文不抄进正文,按它的意思写')}。\n`
}
