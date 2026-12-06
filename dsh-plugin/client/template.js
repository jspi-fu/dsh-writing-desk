import MarkdownIt from 'markdown-it'

const FONTS = {
  sans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
  serif: "'Songti SC', 'STSong', 'Noto Serif SC', Georgia, serif",
  mono: "'SFMono-Regular', Menlo, Consolas, 'Liberation Mono', 'Courier New', monospace",
}

const INK = {
  ink: '#1f2329',
  inkSecondary: '#4e5560',
  inkTertiary: '#86909c',
  inkCaption: '#a9b0b8',
}

export const TEMPLATES = [
  {
    id: 'plain',
    name: '素纸',
    tokens: {
      fontFamily: 'sans', fontSize: 16, lineHeight: 1.8, letterSpacing: 0, paragraphSpacing: 1.3, textAlign: 'left',
      ...INK, accent: '#1f2329',
      scale: { h1: 22, h2: 19, h3: 16.5 }, weights: { h1: 700, h2: 700, h3: 700, strong: 600 },
      headingSpacing: { h1: [1.7, 0.7], h2: [1.6, 0.6], h3: [1.4, 0.5] },
      headingLine: { h1: 1.4, h2: 1.45, h3: 1.5 }, headingLetter: {}, headingColor: {},
      quote: { before: 1.6, bar: 1, barColor: 'rgba(31, 35, 41, .18)', color: '#4e5560', padX: 14, pGap: 0.6 },
      listSpacing: 0.4, listIndent: 1.4,
      code: { bg: 'rgba(31, 35, 41, .06)', ratio: 0.88, padY: 0.15, padX: 0.35, radius: 3 },
      pre: { bg: '#f4f5f7', radius: 4, before: 1.5, padY: 14, padX: 16, codeSize: 13, codeLine: 1.7 },
      imgSpacing: 1.6,
      table: { size: 14, padY: 8, padX: 10, ruleWidth: 1, ruleStyle: 'solid', ruleColor: 'rgba(31, 35, 41, .1)', headBg: 'rgba(31, 35, 41, .03)', headRule: null },
      hr: { style: 'short', before: 2.2, width: 1, color: 'rgba(31, 35, 41, .2)' },
      link: { style: 'underline', offset: 3, color: 'rgba(31, 35, 41, .3)' },
      lead: null, indentBar: null,
    },
  },
  {
    id: 'serif',
    name: '衬线',
    tokens: {
      fontFamily: 'serif', fontSize: 16, lineHeight: 1.95, letterSpacing: 0.01, paragraphSpacing: 1.55, textAlign: 'left',
      ...INK, accent: '#1f2329',
      scale: { h1: 23, h2: 17, h3: 15.5 }, weights: { h1: 600, h2: 600, h3: 600, strong: 600 },
      headingSpacing: { h1: [0, 1.3], h2: [2.4, 2.4], h3: [2, 0.7] },
      headingLine: { h1: 1.5, h2: 1.6 }, headingLetter: { h1: 0.05, h2: 0.1, h3: 0.04 }, headingColor: {},
      h2Rules: { color: 'rgba(31, 35, 41, .2)', padY: 0.6 },
      quote: { before: 2, bar: 0.5, barColor: 'rgba(31, 35, 41, .25)', color: '#4e5560', padX: 16, pGap: 0.6 },
      listSpacing: 0.55, listIndent: 1.35,
      code: { bg: '#f3f2ee', ratio: 0.84, padY: 0.12, padX: 0.3, radius: 0 },
      pre: { bg: '#f7f6f2', radius: 2, before: 1.7, padY: 13, padX: 15, codeSize: 12.5, codeLine: 1.8 },
      imgSpacing: 1.8,
      table: { size: 14, padY: 7, padX: 9, ruleWidth: 0.5, ruleStyle: 'solid', ruleColor: 'rgba(31, 35, 41, .14)', headRule: { top: 0.5, bottom: 0.5 } },
      hr: { style: 'line', before: 2.4, width: 0.5, color: 'rgba(31, 35, 41, .2)' },
      link: { style: 'underline', offset: 4, thickness: 0.5, color: 'inherit' },
      lead: null, indentBar: null,
    },
  },
  {
    id: 'note',
    name: '便签',
    tokens: {
      fontFamily: 'sans', fontSize: 15.5, lineHeight: 1.95, letterSpacing: 0, paragraphSpacing: 1.7, textAlign: 'left',
      ...INK, accent: '#1f2329',
      scale: { h1: 20, h2: 16, h3: 15 }, weights: { h1: 600, h2: 600, h3: 600, strong: 600 },
      headingSpacing: { h1: [0, 1.4], h2: [2.2, 0.9], h3: [1.8, 0.6] },
      headingLine: { h1: 1.5 }, headingLetter: { h2: 0.04 }, headingColor: { h3: '#4e5560' },
      quote: { before: 1.8, bar: 2, barColor: '#e5dcc0', color: '#4e5560', padX: 14, padY: 2, pGap: 0.5 },
      listSpacing: 0.5, listIndent: 1.3,
      code: { bg: '#faf6ea', ratio: 0.86, padY: 0.15, padX: 0.35, radius: 0 },
      pre: { bg: '#faf7ee', border: '1px solid #f0e8d4', radius: 3, before: 1.6, padY: 12, padX: 14, codeSize: 12.5, codeLine: 1.75 },
      imgSpacing: 1.8,
      table: { size: 14, padY: 7, padX: 9, ruleWidth: 1, ruleStyle: 'dashed', ruleColor: '#e5ddc9', headRule: null },
      hr: { style: 'dashed', before: 2.4, width: 1, color: 'rgba(31, 35, 41, .18)' },
      link: { style: 'underline', offset: 3, color: 'inherit' },
      lead: null, indentBar: { width: 3, color: '#efe9cf', pad: 18 },
    },
  },
  {
    id: 'magazine',
    name: '杂志',
    tokens: {
      fontFamily: 'sans', fontSize: 15.5, lineHeight: 1.9, letterSpacing: 0, paragraphSpacing: 1.25, textAlign: 'justify',
      ...INK, accent: '#1f2329',
      scale: { h1: 30, h2: 17, h3: 15 }, weights: { h1: 300, h2: 600, h3: 600, strong: 600 },
      headingSpacing: { h1: [0, 1], h2: [2.2, 0.8], h3: [1.7, 0.5] },
      headingLine: { h1: 1.3, h2: 1.5 }, headingLetter: { h1: -0.01 }, headingColor: { h3: '#4e5560' },
      h2Bar: { width: 3, pad: 12 },
      quote: { before: 2.2, bar: 2, barColor: '#1f2329', color: null, padX: 18, font: 'serif', size: 19, lineHeight: 1.7, pGap: 0.5 },
      listSpacing: 0.5, listIndent: 1.3,
      code: { bg: 'rgba(31, 35, 41, .06)', ratio: 0.87, padY: 0.12, padX: 0.32, radius: 0 },
      pre: { bg: '#f4f5f7', bar: 3, barColor: 'rgba(31, 35, 41, .2)', before: 1.8, padY: 14, padX: 16, codeSize: 12.5, codeLine: 1.75 },
      imgSpacing: 2,
      table: { size: 13.5, padY: 8, padX: 10, ruleWidth: 1, ruleStyle: 'solid', ruleColor: 'rgba(31, 35, 41, .1)', headRule: { top: 2, bottom: 1 } },
      hr: { style: 'line', before: 2.6, width: 1, color: '#1f2329' },
      link: { style: 'underline', offset: 4, color: 'inherit' },
      lead: null, indentBar: null,
    },
  },
  {
    id: 'mono',
    name: '黑白',
    tokens: {
      fontFamily: 'sans', fontSize: 13, lineHeight: 2.15, letterSpacing: 0.02, paragraphSpacing: 1.9, textAlign: 'left',
      ink: '#111111', inkSecondary: '#555555', inkTertiary: '#86909c', inkCaption: '#a9b0b8', accent: '#111111',
      scale: { h1: 15, h2: 12.5, h3: 11.5 }, weights: { h1: 500, h2: 500, h3: 500, strong: 600 },
      headingSpacing: { h1: [0, 1.6], h2: [2.6, 0.9], h3: [2, 0.6] },
      headingLine: { h1: 1.8, h2: 1.8, h3: 1.8 }, headingLetter: { h1: 0.5, h2: 0.32, h3: 0.24 }, headingColor: { h3: '#555555' },
      quote: { before: 2, bar: 1, barColor: '#111111', color: '#555555', padX: 16, pGap: 0.5 },
      listSpacing: 0.55, listIndent: 1.1,
      code: { bg: null, color: '#111111', ratio: 0.92, padY: 0, padX: 0, radius: 0 },
      pre: { bg: null, border: '1px solid #111111', before: 2, padY: 12, padX: 14, codeSize: 12, codeLine: 1.8 },
      imgSpacing: 2,
      table: { size: 12, padY: 6, padX: 8, ruleWidth: 1, ruleStyle: 'solid', ruleColor: '#111111', headWeight: 500, headLetter: 0.1, headRule: null },
      hr: { style: 'line', before: 2.8, width: 1, color: '#111111' },
      link: { style: 'border', color: '#111111' },
      lead: null, indentBar: null,
    },
  },
  {
    id: 'column',
    name: '专栏',
    tokens: {
      fontFamily: 'sans', fontSize: 15.5, lineHeight: 1.85, letterSpacing: 0, paragraphSpacing: 1.2, textAlign: 'justify',
      ...INK, accent: '#1f2329',
      scale: { h1: 24, h2: 18, h3: 15 }, weights: { h1: 600, h2: 600, h3: 600, strong: 600 },
      headingSpacing: { h1: [0, 1.1], h2: [2, 0.7], h3: [1.6, 0.5] },
      headingLine: { h1: 1.45, h2: 1.5 }, headingLetter: {}, headingColor: {},
      headingFont: { h1: 'serif', h2: 'serif' },
      h1Rule: { width: 2, pad: 0.55 },
      quote: { before: 1.8, bar: 3, barColor: '#1f2329', color: '#4e5560', bg: '#f4f5f7', padX: 16, padY: 12, pGap: 0.5 },
      listSpacing: 0.45, listIndent: 1.3,
      code: { bg: 'rgba(31, 35, 41, .06)', ratio: 0.88, padY: 0.12, padX: 0.32, radius: 0 },
      pre: { bg: '#1f2329', fg: '#f4f5f7', before: 1.6, padY: 14, padX: 16, codeSize: 12.5, codeLine: 1.75 },
      imgSpacing: 1.6,
      table: { size: 13.5, padY: 7, padX: 9, ruleWidth: 1, ruleStyle: 'solid', ruleColor: 'rgba(31, 35, 41, .12)', headRule: { top: 0, bottom: 1 } },
      hr: { style: 'line', before: 2.2, width: 1, color: 'rgba(31, 35, 41, .2)' },
      link: { style: 'underline', offset: 3, color: 'inherit' },
      lead: { size: 19, lineHeight: 1.65, letterSpacing: 0.01, align: 'left' },
      indentBar: null,
    },
  },
  {
    id: 'handlog',
    name: '手帐拼贴',
    tokens: {
      fontFamily: 'sans', fontSize: 15, lineHeight: 1.85, letterSpacing: 0.013, paragraphSpacing: 1, textAlign: 'left',
      ink: '#4a4036', inkSecondary: '#6b5b4a', inkTertiary: '#a99a88', inkCaption: '#bcae9c', accent: '#c0392b',
      scale: { h1: 24, h2: 17, h3: 15 }, weights: { h1: 800, h2: 700, h3: 700, strong: 700 },
      headingSpacing: { h1: [0.4, 0.7], h2: [1.5, 0.7], h3: [1.4, 0.6] },
      headingLine: { h1: 1.45, h2: 1.5 }, headingLetter: {}, headingColor: { h2: '#b5651d', h3: '#a0522d' },
      h2Bar: { width: 4, pad: 10 }, h2Mark: { color: 'rgba(255, 224, 163, 0.62)', size: 62 },
      quote: { before: 1.4, bar: 0, barColor: 'transparent', color: '#6b5b4a', bg: '#fff8ec', padX: 16, padY: 12, radius: 14, dashed: '#e0b97d', pGap: 0.5 },
      listSpacing: 0.5, listIndent: 1.6,
      code: { bg: '#fff3e0', color: '#c0392b', ratio: 0.88, padY: 0.12, padX: 0.32, radius: 6 },
      pre: { bg: '#fffdf7', border: '2px dashed #e0b97d', radius: 14, before: 1.4, padY: 14, padX: 16, codeSize: 13, codeLine: 1.7 },
      imgSpacing: 1.4, imgCard: { border: 8, borderBg: '#fffdf7', radius: 6, shadow: '0 8px 20px rgba(120, 80, 30, 0.18)', tilt: -1.2 },
      table: { size: 14, padY: 9, padX: 13, ruleWidth: 1, ruleStyle: 'solid', ruleColor: '#e0b97d', headBg: '#fff3e0', headColor: '#8a5a2b', headRule: null },
      hr: { style: 'dotted', before: 2.2, width: 2, color: '#e0b97d' },
      link: { style: 'dotted', color: '#c0392b', offset: 4, thickness: 2 },
      strongColor: '#c0392b',
      lead: null, indentBar: null,
    },
  },
]

const em = (n) => `${n}em`
const px = (n) => `${n}px`

export function compileTokens(tokens) {
  const s = {}
  s.root = {
    'font-family': FONTS[tokens.fontFamily] ?? FONTS.sans,
    'font-size': px(tokens.fontSize),
    'line-height': String(tokens.lineHeight),
    color: tokens.ink,
    'overflow-wrap': 'break-word',
  }
  if (tokens.letterSpacing) s.root['letter-spacing'] = em(tokens.letterSpacing)
  if (tokens.textAlign === 'justify') s.root['text-align'] = 'justify'
  if (tokens.indentBar) {
    s.root['border-left'] = `${tokens.indentBar.width}px solid ${tokens.indentBar.color}`
    s.root['padding-left'] = px(tokens.indentBar.pad)
  }
  const heading = (key) => {
    const [before, after] = tokens.headingSpacing[key]
    const style = {
      margin: `${before}em 0 ${after}em`,
      'font-size': px(tokens.scale[key]),
      'font-weight': String(tokens.weights[key]),
      'text-align': 'left',
    }
    if (tokens.headingLine[key]) style['line-height'] = String(tokens.headingLine[key])
    if (tokens.headingLetter[key]) style['letter-spacing'] = em(tokens.headingLetter[key])
    if (tokens.headingColor[key]) style.color = tokens.headingColor[key]
    if (tokens.headingFont?.[key]) style['font-family'] = FONTS[tokens.headingFont[key]]
    return style
  }
  s.h1 = heading('h1')
  if (tokens.h1Rule) {
    s.h1['border-bottom'] = `${tokens.h1Rule.width}px solid ${tokens.ink}`
    s.h1['padding-bottom'] = em(tokens.h1Rule.pad)
  }
  s.h2 = heading('h2')
  if (tokens.h2Rules) {
    s.h2['border-top'] = `.5px solid ${tokens.h2Rules.color}`
    s.h2['border-bottom'] = `.5px solid ${tokens.h2Rules.color}`
    s.h2.padding = `${tokens.h2Rules.padY}em 0`
    s.h2['text-align'] = 'center'
  }
  if (tokens.h2Mark) {
    s.h2.background = `linear-gradient(transparent ${100 - tokens.h2Mark.size}%, ${tokens.h2Mark.color} ${100 - tokens.h2Mark.size}%)`
    s.h2.display = 'inline-block'
    s.h2['padding-right'] = px(6)
  } else if (tokens.h2Bar) {
    s.h2['border-left'] = `${tokens.h2Bar.width}px solid ${tokens.ink}`
    s.h2['padding-left'] = px(tokens.h2Bar.pad)
  }
  s.h3 = heading('h3')
  s.p = { margin: `0 0 ${em(tokens.paragraphSpacing)}` }
  s.lead = tokens.lead ? {
    'font-size': px(tokens.lead.size),
    'line-height': String(tokens.lead.lineHeight),
    'letter-spacing': em(tokens.lead.letterSpacing),
    'text-align': tokens.lead.align,
  } : null
  const q = tokens.quote
  s.blockquote = {
    margin: `${q.before}em 0`,
    'border-left': `${q.bar}px solid ${q.barColor}`,
    padding: q.padY ? `${px(q.padY)} 0 ${px(q.padY)} ${px(q.padX)}` : `0 0 0 ${px(q.padX)}`,
  }
  if (q.bg) s.blockquote.background = q.bg
  if (q.color) s.blockquote.color = q.color
  if (q.font) s.blockquote['font-family'] = FONTS[q.font]
  if (q.size) s.blockquote['font-size'] = px(q.size)
  if (q.lineHeight) s.blockquote['line-height'] = String(q.lineHeight)
  if (q.radius) s.blockquote['border-radius'] = px(q.radius)
  if (q.dashed) {
    s.blockquote['border-left'] = 'none'
    s.blockquote.border = `2px dashed ${q.dashed}`
    s.blockquote.padding = `${px(q.padY ?? 12)} ${px(q.padX ?? 16)}`
  }
  s.blockquoteP = { margin: `0 0 ${em(q.pGap)}` }
  s.ul = { margin: `0 0 ${em(tokens.paragraphSpacing)}`, 'padding-left': em(tokens.listIndent) }
  s.li = { margin: `0 0 ${em(tokens.listSpacing)}` }
  s.liP = { margin: '0' }
  const c = tokens.code
  s.code = { 'font-family': FONTS.mono, 'font-size': em(c.ratio) }
  if (c.bg) s.code.background = c.bg
  if (c.color) s.code.color = c.color
  if (c.padX) s.code.padding = `${em(c.padY)} ${em(c.padX)}`
  if (c.radius) s.code['border-radius'] = px(c.radius)
  const pr = tokens.pre
  s.pre = { margin: `${pr.before}em 0`, padding: `${px(pr.padY)} ${px(pr.padX)}`, 'overflow-x': 'auto' }
  if (pr.bg) s.pre.background = pr.bg
  if (pr.fg) s.pre.color = pr.fg
  if (pr.border) s.pre.border = pr.border
  if (pr.bar) s.pre['border-left'] = `${pr.bar}px solid ${pr.barColor}`
  if (pr.radius) s.pre['border-radius'] = px(pr.radius)
  s.preCode = {
    'font-family': FONTS.mono,
    background: 'none',
    padding: '0',
    'font-size': px(pr.codeSize),
    'line-height': String(pr.codeLine),
  }
  if (pr.fg) s.preCode.color = pr.fg
  s.img = { 'max-width': '100%', height: 'auto', display: 'block', margin: `${em(tokens.imgSpacing)} auto` }
  if (tokens.imgCard) {
    s.img.border = `${tokens.imgCard.border}px solid ${tokens.imgCard.borderBg}`
    s.img['border-radius'] = px(tokens.imgCard.radius)
    s.img['box-shadow'] = tokens.imgCard.shadow
    if (tokens.imgCard.tilt) s.img.transform = `rotate(${tokens.imgCard.tilt}deg)`
  }
  const tb = tokens.table
  s.table = { width: '100%', margin: `${em(tb.before ?? tokens.imgSpacing)} 0`, 'border-collapse': 'collapse', 'font-size': px(tb.size) }
  const cellBorder = `${tb.ruleWidth}px ${tb.ruleStyle} ${tb.ruleColor}`
  s.th = {
    padding: `${px(tb.padY)} ${px(tb.padX)}`,
    'border-bottom': cellBorder,
    'font-weight': String(tb.headWeight ?? 600),
    'text-align': 'left',
  }
  if (tb.headBg) s.th.background = tb.headBg
  if (tb.headColor) s.th.color = tb.headColor
  if (tb.headLetter) s.th['letter-spacing'] = em(tb.headLetter)
  if (tb.headRule?.top) s.th['border-top'] = `${tb.headRule.top}px solid ${tokens.ink}`
  if (tb.headRule?.bottom) s.th['border-bottom'] = `${tb.headRule.bottom}px solid ${tokens.ink}`
  s.td = { padding: `${px(tb.padY)} ${px(tb.padX)}`, 'border-bottom': cellBorder, 'text-align': 'left' }
  const h = tokens.hr
  s.hr = h.style === 'short'
    ? { margin: `${em(h.before)} auto`, width: '32px', border: '0', 'border-top': `${px(h.width)} solid ${h.color}` }
    : {
        margin: `${em(h.before)} 0`,
        border: '0',
        'border-top': h.style === 'dashed' ? `${px(h.width)} dashed ${h.color}`
          : h.style === 'dotted' ? `${px(h.width)} dotted ${h.color}`
          : `${px(h.width)} solid ${h.color}`,
      }
  s.a = tokens.link.style === 'border'
    ? { 'text-decoration': 'none', 'border-bottom': `1px solid ${tokens.link.color}`, color: tokens.link.color }
    : tokens.link.style === 'dotted'
      ? {
          'text-decoration': 'none',
          'border-bottom': `${px(tokens.link.thickness ?? 2)} dotted ${tokens.link.color}`,
          color: tokens.link.color,
          'padding-bottom': '1px',
        }
      : {
        'text-decoration': 'underline',
        color: 'inherit',
        ...(tokens.link.thickness ? { 'text-decoration-thickness': px(tokens.link.thickness) } : {}),
        'text-underline-offset': px(tokens.link.offset),
        ...(tokens.link.color !== 'inherit' ? { 'text-decoration-color': tokens.link.color } : {}),
      }
  s.strong = { 'font-weight': String(tokens.weights.strong) }
  if (tokens.strongColor) s.strong.color = tokens.strongColor
  return s
}

export function templateOf(id) {
  return TEMPLATES.find(t => t.id === id) ?? TEMPLATES[0]
}


const md = new MarkdownIt({ html: false, linkify: true, breaks: true })

const VOID_TAGS = new Set(['img', 'hr', 'br', 'input'])
const TAG_RE = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)>/g
const ATTR_RE = /([^\s=]+)(?:="([^"]*)")?/g
const BAD_URL_RE = /^\s*(?:javascript|vbscript|data):/i

function inlineStyle(style) {
  const body = Object.entries(style).map(([prop, value]) => `${prop}: ${value} !important`).join('; ')
  return body ? ` style="${body}"` : ''
}

function styleFor(tag, parent, styles, state) {
  if (tag === 'code') return parent === 'pre' ? styles.preCode : styles.code
  if (tag === 'p') {
    if (parent === 'blockquote') return styles.blockquoteP
    if (parent === 'li') return styles.liP
    state.paragraphs += 1
    return state.paragraphs === 1 && styles.lead ? { ...styles.p, ...styles.lead } : styles.p
  }
  if (tag === 'h4' || tag === 'h5' || tag === 'h6') return styles.h3
  if (tag === 'ol') return styles.ul
  return styles[tag] ?? null
}

function inlineTags(html, styles, resolveImage) {
  const stack = ['root']
  const state = { paragraphs: 0 }
  return html.replace(TAG_RE, (match, close, tag, rawAttrs) => {
    if (close) {
      if (stack.length > 1) stack.pop()
      return match
    }
    const kept = []
    const extra = {}
    let attr
    ATTR_RE.lastIndex = 0
    while ((attr = ATTR_RE.exec(rawAttrs))) {
      const [key, value] = [attr[1], attr[2] ?? null]
      if (key === 'class' || key === 'id') continue
      if (key === 'style') {
        for (const decl of String(value ?? '').split(';')) {
          const i = decl.indexOf(':')
          if (i > 0) extra[decl.slice(0, i).trim()] = decl.slice(i + 1).trim()
        }
        continue
      }
      if ((tag === 'a' && key === 'href' && BAD_URL_RE.test(value ?? '')) ||
          (tag === 'img' && key === 'src' && BAD_URL_RE.test(value ?? ''))) continue
      if (tag === 'img' && key === 'src' && resolveImage) {
        kept.push([key, resolveImage(value)])
        continue
      }
      kept.push([key, value])
    }
    const base = styleFor(tag, stack[stack.length - 1], styles, state)
    const style = base ? { ...base, ...extra } : (Object.keys(extra).length ? extra : null)
    const attrs = kept.map(([key, value]) => (value == null ? ` ${key}` : ` ${key}="${value}"`)).join('')
    if (!VOID_TAGS.has(tag)) stack.push(tag)
    return `<${tag}${attrs}${style ? inlineStyle(style) : ''}>`
  })
}

export function renderArticle(markdown, styles, options = {}) {
  const inner = inlineTags(md.render(String(markdown ?? '')), styles, options.resolveImage)
  return `<section id="wd"${inlineStyle(styles.root)}>${inner}</section>`
}

export function renderInline(markdown, themeId) {
  return renderArticle(markdown, compileTokens(templateOf(themeId).tokens))
}

function readerHeader(title, accountName, dateText, avatarUri) {
  const esc = (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  if (!title && !accountName && !dateText) return ''
  return `<header style="margin:0 0 18px;">`
    + `<h1 style="font-size: 20px !important; font-weight: 600 !important; line-height: 1.4 !important; color: rgba(0, 0, 0, 0.88) !important; margin: 0 0 14px !important; text-align: left !important; border: 0 !important; padding: 0 !important; background: none !important;">${esc(title)}</h1>`
    + `<div style="display: flex !important; align-items: center !important; gap: 8px !important; padding-bottom: 12px !important; border-bottom: 1px solid rgba(0, 0, 0, 0.08) !important;">`
    + `<img alt="" src="${esc(avatarUri)}" style="width: 24px !important; height: 24px !important; border-radius: 50% !important; border: 0 !important; box-shadow: none !important; transform: none !important; margin: 0 !important; display: inline-block !important; flex: 0 0 auto !important;" />`
    + `<span id="wd-account" data-account="${esc(accountName)}" style="font-size: 13px !important; color: #576b95 !important; flex: 0 1 auto !important; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${esc(accountName)}</span>`
    + `<span style="margin-left: auto !important; font-size: 12px !important; color: rgba(0, 0, 0, 0.35) !important; flex: 0 0 auto !important;">${esc(dateText)}</span>`
    + `</div></header>`
}

export function renderPage(markdown, themeId, options = {}) {
  const body = renderArticle(markdown, compileTokens(templateOf(themeId).tokens), { resolveImage: options.resolveImage ?? null })
  const header = readerHeader(options.title, options.accountName, options.dateText, options.avatarUri)
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<style>html{scrollbar-width:none}html::-webkit-scrollbar,body::-webkit-scrollbar{display:none;width:0;height:0}</style></head>`
    + `<body style="margin:0;padding:20px 16px 40px;background:#ffffff;">${header}${body}</body></html>`
}

export const THUMB_ARTICLE = [
  '# 排版呀,交给我吧!',
  '',
  '在左侧用 Markdown 写作,右侧**立即成稿**。',
  '',
  '## 这是二级标题',
  '',
  '> 落款含蓄,纸张温热。',
  '',
  '1. 在左侧写作',
  '2. 右侧立即成稿',
  '',
  '---',
].join('\n')

export function renderThumb(themeId, { width = 390, height = 420 } = {}) {
  const body = renderArticle(THUMB_ARTICLE, compileTokens(templateOf(themeId).tokens))
  const scale = width / 390
  return `<!doctype html><html><head><meta charset="utf-8"><style>`
    + `html,body{margin:0;padding:0;background:#ffffff;overflow:hidden;scrollbar-width:none}`
    + `html::-webkit-scrollbar,body::-webkit-scrollbar{display:none;width:0;height:0}`
    + `#thumb-clip{width:${width}px;height:${height / scale}px;transform:scale(${scale});transform-origin:0 0;}`
    + `</style></head>`
    + `<body><div id="thumb-clip" style="padding:16px 14px 24px;box-sizing:border-box;">${body}</div></body></html>`
}
