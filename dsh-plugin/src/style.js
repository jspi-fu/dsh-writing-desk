import { currentLang } from './i18n.js'
import { DEFAULT_STYLE_ID } from './style-presets.js'

export function styleToVoice(style) {
  if (!style) return ''
  const en = currentLang() === 'en'
  const [overall, tone, sentences, opening, structure, logic, story, flow, words, avoid, samples, sep] = en
    ? ['Overall: ', 'Tone: ', 'Sentences: ', 'Opening: ', 'Structure: ', 'Reasoning: ', 'Storytelling: ', 'Transitions: ', 'Go-to words: ', 'Never: ', 'Sample lines (study the rhythm, write your own):', ', ']
    : ['整体：', '语气：', '句式：', '开头：', '结构：', '逻辑：', '讲述：', '衔接：', '常用词：', '绝不要：', '样句（学节奏，正文另写）：', '、']
  const lines = [
    style.summary && `${overall}${style.summary}`,
    style.tone && `${tone}${style.tone}`,
    style.sentences && `${sentences}${style.sentences}`,
    style.opening && `${opening}${style.opening}`,
    style.structure && `${structure}${style.structure}`,
    style.logic && `${logic}${style.logic}`,
    style.story && `${story}${style.story}`,
    style.flow && `${flow}${style.flow}`,
    style.words?.length && `${words}${style.words.join(sep)}`,
    style.avoid?.length && `${avoid}${style.avoid.join(sep)}`,
    style.samples?.length && `${samples}\n${style.samples.map(row => `- ${row}`).join('\n')}`,
    Array.isArray(style.prose) && style.prose.length && style.prose.join('\n'),
  ]
  return lines.filter(Boolean).join('\n')
}

export function activeStyle(state) {
  return state.styles?.find(row => row.id === state.activeStyleId) ?? null
}

export function defaultStyle(state) {
  return activeStyle(state) ?? state.styles?.find(row => row.id === DEFAULT_STYLE_ID) ?? null
}

export function styleForPlatform(state, platformId) {
  if (!platformId || platformId === 'general') return defaultStyle(state)
  const bound = (state.styles ?? []).find(row => (row.platforms ?? []).includes(platformId))
  return bound ?? defaultStyle(state)
}
