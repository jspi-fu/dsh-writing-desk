// 模板渲染：Markdown → 带 #wd 外壳的 HTML + 一段完整 CSS；投递前再内联成自包含 HTML。
// 模板 CSS 会随文章离开宿主发到公众号，那里没有 --dsw-alias-* 令牌，
// 所以只写死 DESIGN.md 的中性灰阶（墨色四级与纸白），不引入品牌色与状态色。
import MarkdownIt from 'markdown-it'
import juice from 'juice'

const SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif'
const SERIF = '"Songti SC", "STSong", "Noto Serif SC", Georgia, serif'
const MONO = '"SFMono-Regular", Menlo, Consolas, "Liberation Mono", "Courier New", monospace'

// 作者常常不空行分段，公众号读者也习惯这种排法，所以 breaks 打开
const md = new MarkdownIt({ html: false, linkify: true, breaks: true })

export const TEMPLATES = [
  {
    id: 'plain',
    name: '素纸',
    // 无装饰的默认套：层级全靠字号与间距，引用只留一条发丝线
    css: [
      `#wd { font-family: ${SANS}; font-size: 16px; line-height: 1.8; color: #1f2329; overflow-wrap: break-word; }`,
      '#wd p { margin: 0 0 1.3em; }',
      '#wd h1 { margin: 1.7em 0 .7em; font-size: 22px; font-weight: 700; line-height: 1.4; }',
      '#wd h2 { margin: 1.6em 0 .6em; font-size: 19px; font-weight: 700; line-height: 1.45; }',
      '#wd h3 { margin: 1.4em 0 .5em; font-size: 16.5px; font-weight: 700; line-height: 1.5; }',
      '#wd blockquote { margin: 1.6em 0; padding-left: 14px; border-left: 1px solid rgba(31, 35, 41, .18); color: #4e5560; }',
      '#wd blockquote p { margin: 0 0 .6em; }',
      '#wd ul, #wd ol { margin: 0 0 1.3em; padding-left: 1.4em; }',
      '#wd li { margin: 0 0 .4em; }',
      '#wd li > p { margin: 0; }',
      `#wd code { font-family: ${MONO}; font-size: .88em; background: rgba(31, 35, 41, .06); padding: .15em .35em; border-radius: 3px; }`,
      '#wd pre { margin: 1.5em 0; padding: 14px 16px; background: #f4f5f7; border-radius: 4px; overflow-x: auto; }',
      '#wd pre code { background: none; padding: 0; font-size: 13px; line-height: 1.7; }',
      '#wd img { max-width: 100%; height: auto; display: block; margin: 1.6em auto; }',
      '#wd table { width: 100%; margin: 1.6em 0; border-collapse: collapse; font-size: 14px; }',
      '#wd th, #wd td { padding: 8px 10px; border-bottom: 1px solid rgba(31, 35, 41, .1); text-align: left; }',
      '#wd th { font-weight: 600; background: rgba(31, 35, 41, .03); }',
      '#wd hr { margin: 2.2em auto; width: 32px; border: 0; border-top: 1px solid rgba(31, 35, 41, .2); }',
      '#wd a { color: inherit; text-decoration: underline; text-decoration-color: rgba(31, 35, 41, .3); text-underline-offset: 3px; }',
      '#wd strong { font-weight: 600; }',
    ].join('\n'),
  },
  {
    id: 'serif',
    name: '衬线',
    // 宋体给中文的仪式感；小标题上下压两道发丝线，牵着读者往下读
    css: [
      `#wd { font-family: ${SERIF}; font-size: 16px; line-height: 1.95; color: #1f2329; letter-spacing: .01em; overflow-wrap: break-word; }`,
      '#wd p { margin: 0 0 1.55em; }',
      '#wd h1 { margin: 0 0 1.3em; font-size: 23px; font-weight: 600; line-height: 1.5; letter-spacing: .05em; }',
      '#wd h2 { margin: 2.4em 0; padding: .6em 0; border-top: .5px solid rgba(31, 35, 41, .2); border-bottom: .5px solid rgba(31, 35, 41, .2); font-size: 17px; font-weight: 600; line-height: 1.6; letter-spacing: .1em; text-align: center; }',
      '#wd h3 { margin: 2em 0 .7em; font-size: 15.5px; font-weight: 600; letter-spacing: .04em; }',
      '#wd blockquote { margin: 2em 0; padding-left: 16px; border-left: .5px solid rgba(31, 35, 41, .25); color: #4e5560; }',
      '#wd blockquote p { margin: 0 0 .6em; }',
      '#wd ul, #wd ol { margin: 0 0 1.5em; padding-left: 1.35em; }',
      '#wd li { margin: 0 0 .55em; }',
      '#wd li > p { margin: 0; }',
      `#wd code { font-family: ${MONO}; font-size: .84em; background: #f3f2ee; padding: .12em .3em; }`,
      '#wd pre { margin: 1.7em 0; padding: 13px 15px; background: #f7f6f2; border-radius: 2px; overflow-x: auto; }',
      '#wd pre code { background: none; padding: 0; font-size: 12.5px; line-height: 1.8; }',
      '#wd img { max-width: 100%; height: auto; display: block; margin: 1.8em auto; }',
      '#wd table { width: 100%; margin: 1.8em 0; border-collapse: collapse; font-size: 14px; }',
      '#wd th, #wd td { padding: 7px 9px; border-bottom: .5px solid rgba(31, 35, 41, .14); text-align: left; }',
      '#wd th { border-top: .5px solid #1f2329; border-bottom: .5px solid #1f2329; font-weight: 600; }',
      '#wd hr { margin: 2.4em 0; border: 0; border-top: .5px solid rgba(31, 35, 41, .2); }',
      '#wd a { color: inherit; text-decoration: underline; text-decoration-thickness: .5px; text-underline-offset: 4px; }',
      '#wd strong { font-weight: 600; }',
    ].join('\n'),
  },
  {
    id: 'note',
    name: '便签',
    // 左缘一条麦黄竖条把整篇串成一页便签，段距放大到可以随手批注
    css: [
      `#wd { font-family: ${SANS}; font-size: 15.5px; line-height: 1.95; color: #1f2329; border-left: 3px solid #efe9cf; padding-left: 18px; overflow-wrap: break-word; }`,
      '#wd p { margin: 0 0 1.7em; }',
      '#wd h1 { margin: 0 0 1.4em; font-size: 20px; font-weight: 600; line-height: 1.5; }',
      '#wd h2 { margin: 2.2em 0 .9em; font-size: 16px; font-weight: 600; letter-spacing: .04em; }',
      '#wd h3 { margin: 1.8em 0 .6em; font-size: 15px; font-weight: 600; color: #4e5560; }',
      '#wd blockquote { margin: 1.8em 0; padding: 2px 0 2px 14px; border-left: 2px solid #e5dcc0; color: #4e5560; }',
      '#wd blockquote p { margin: 0 0 .5em; }',
      '#wd ul, #wd ol { margin: 0 0 1.6em; padding-left: 1.3em; }',
      '#wd li { margin: 0 0 .5em; }',
      '#wd li > p { margin: 0; }',
      `#wd code { font-family: ${MONO}; font-size: .86em; background: #faf6ea; padding: .15em .35em; }`,
      '#wd pre { margin: 1.6em 0; padding: 12px 14px; background: #faf7ee; border: 1px solid #f0e8d4; border-radius: 3px; overflow-x: auto; }',
      '#wd pre code { background: none; padding: 0; font-size: 12.5px; line-height: 1.75; }',
      '#wd img { max-width: 100%; height: auto; display: block; margin: 1.8em auto; }',
      '#wd table { width: 100%; margin: 1.6em 0; border-collapse: collapse; font-size: 14px; }',
      '#wd th, #wd td { padding: 7px 9px; border-bottom: 1px dashed #e5ddc9; text-align: left; }',
      '#wd th { font-weight: 600; }',
      '#wd hr { margin: 2.4em 0; border: 0; border-top: 1px dashed rgba(31, 35, 41, .18); }',
      '#wd a { color: inherit; text-decoration: underline; text-underline-offset: 3px; }',
      '#wd strong { font-weight: 600; }',
    ].join('\n'),
  },
  {
    id: 'magazine',
    name: '杂志',
    // 大字号轻字重的一级标题立起版面，二级标题用左竖条当编号，正文两端对齐
    css: [
      `#wd { font-family: ${SANS}; font-size: 15.5px; line-height: 1.9; color: #1f2329; text-align: justify; overflow-wrap: break-word; }`,
      '#wd p { margin: 0 0 1.25em; }',
      '#wd h1 { margin: 0 0 1em; font-size: 30px; font-weight: 300; line-height: 1.3; letter-spacing: -.01em; text-align: left; }',
      '#wd h2 { margin: 2.2em 0 .8em; padding-left: 12px; border-left: 3px solid #1f2329; font-size: 17px; font-weight: 600; line-height: 1.5; text-align: left; }',
      '#wd h3 { margin: 1.7em 0 .5em; font-size: 15px; font-weight: 600; color: #4e5560; text-align: left; }',
      `#wd blockquote { margin: 2.2em 0; padding-left: 18px; border-left: 2px solid #1f2329; font-family: ${SERIF}; font-size: 19px; line-height: 1.7; }`,
      '#wd blockquote p { margin: 0 0 .5em; }',
      '#wd ul, #wd ol { margin: 0 0 1.3em; padding-left: 1.3em; }',
      '#wd li { margin: 0 0 .5em; }',
      '#wd li > p { margin: 0; }',
      `#wd code { font-family: ${MONO}; font-size: .87em; background: rgba(31, 35, 41, .06); padding: .12em .32em; }`,
      '#wd pre { margin: 1.8em 0; padding: 14px 16px; background: #f4f5f7; border-left: 3px solid rgba(31, 35, 41, .2); overflow-x: auto; }',
      '#wd pre code { background: none; padding: 0; font-size: 12.5px; line-height: 1.75; }',
      '#wd img { max-width: 100%; height: auto; display: block; margin: 2em auto; }',
      '#wd table { width: 100%; margin: 1.8em 0; border-collapse: collapse; font-size: 13.5px; }',
      '#wd th, #wd td { padding: 8px 10px; border-bottom: 1px solid rgba(31, 35, 41, .1); text-align: left; }',
      '#wd th { border-top: 2px solid #1f2329; border-bottom: 1px solid #1f2329; font-weight: 600; }',
      '#wd hr { margin: 2.6em 0; border: 0; border-top: 1px solid #1f2329; }',
      '#wd a { color: inherit; text-decoration: underline; text-underline-offset: 4px; }',
      '#wd strong { font-weight: 600; }',
    ].join('\n'),
  },
  {
    id: 'mono',
    name: '黑白',
    // 只有黑白灰：字号压到极小、行距拉到极大，标题的字距就是唯一的装饰
    css: [
      `#wd { font-family: ${SANS}; font-size: 13px; line-height: 2.15; color: #111; letter-spacing: .02em; overflow-wrap: break-word; }`,
      '#wd p { margin: 0 0 1.9em; }',
      '#wd h1 { margin: 0 0 1.6em; font-size: 15px; font-weight: 500; line-height: 1.8; letter-spacing: .5em; }',
      '#wd h2 { margin: 2.6em 0 .9em; font-size: 12.5px; font-weight: 500; line-height: 1.8; letter-spacing: .32em; }',
      '#wd h3 { margin: 2em 0 .6em; font-size: 11.5px; font-weight: 500; line-height: 1.8; letter-spacing: .24em; color: #555; }',
      '#wd blockquote { margin: 2em 0; padding-left: 16px; border-left: 1px solid #111; color: #555; }',
      '#wd blockquote p { margin: 0 0 .5em; }',
      '#wd ul, #wd ol { margin: 0 0 1.9em; padding-left: 1.1em; }',
      '#wd li { margin: 0 0 .55em; }',
      '#wd li > p { margin: 0; }',
      `#wd code { font-family: ${MONO}; font-size: .92em; color: #111; }`,
      '#wd pre { margin: 2em 0; padding: 12px 14px; border: 1px solid #111; overflow-x: auto; }',
      '#wd pre code { font-size: 12px; line-height: 1.8; }',
      '#wd img { max-width: 100%; height: auto; display: block; margin: 2em auto; }',
      '#wd table { width: 100%; margin: 2em 0; border-collapse: collapse; font-size: 12px; }',
      '#wd th, #wd td { padding: 6px 8px; border-bottom: 1px solid #111; text-align: left; }',
      '#wd th { font-weight: 500; letter-spacing: .1em; }',
      '#wd hr { margin: 2.8em 0; border: 0; border-top: 1px solid #111; }',
      '#wd a { color: #111; text-decoration: none; border-bottom: 1px solid #111; }',
      '#wd strong { font-weight: 600; }',
    ].join('\n'),
  },
  {
    id: 'column',
    name: '专栏',
    // 报刊专栏：首段放大当导语，引用块铺一层极浅底与粗左线，像版面里的引文框
    css: [
      `#wd { font-family: ${SANS}; font-size: 15.5px; line-height: 1.85; color: #1f2329; text-align: justify; overflow-wrap: break-word; }`,
      '#wd p { margin: 0 0 1.2em; }',
      '#wd p:first-of-type { font-size: 19px; line-height: 1.65; letter-spacing: .01em; text-align: left; }',
      `#wd h1 { margin: 0 0 1.1em; padding-bottom: .55em; border-bottom: 2px solid #1f2329; font-family: ${SERIF}; font-size: 24px; font-weight: 600; line-height: 1.45; text-align: left; }`,
      `#wd h2 { margin: 2em 0 .7em; font-family: ${SERIF}; font-size: 18px; font-weight: 600; line-height: 1.5; text-align: left; }`,
      '#wd h3 { margin: 1.6em 0 .5em; font-size: 15px; font-weight: 600; text-align: left; }',
      '#wd blockquote { margin: 1.8em 0; padding: 12px 16px; background: #f4f5f7; border-left: 3px solid #1f2329; color: #4e5560; }',
      '#wd blockquote p { margin: 0 0 .5em; }',
      '#wd ul, #wd ol { margin: 0 0 1.3em; padding-left: 1.3em; }',
      '#wd li { margin: 0 0 .45em; }',
      '#wd li > p { margin: 0; }',
      `#wd code { font-family: ${MONO}; font-size: .88em; background: rgba(31, 35, 41, .06); padding: .12em .32em; }`,
      '#wd pre { margin: 1.6em 0; padding: 14px 16px; background: #1f2329; color: #f4f5f7; overflow-x: auto; }',
      '#wd pre code { background: none; padding: 0; font-size: 12.5px; line-height: 1.75; }',
      '#wd img { max-width: 100%; height: auto; display: block; margin: 1.6em auto; }',
      '#wd table { width: 100%; margin: 1.6em 0; border-collapse: collapse; font-size: 13.5px; }',
      '#wd th, #wd td { padding: 7px 9px; border-bottom: 1px solid rgba(31, 35, 41, .12); text-align: left; }',
      '#wd th { border-bottom: 1px solid #1f2329; font-weight: 600; }',
      '#wd hr { margin: 2.2em 0; border: 0; border-top: 1px solid rgba(31, 35, 41, .2); }',
      '#wd a { color: inherit; text-decoration: underline; text-underline-offset: 3px; }',
      '#wd strong { font-weight: 600; }',
    ].join('\n'),
  },
]

/** 找不到就落默认套：会话里存下的旧 id 不该让正文渲染不出来。 */
export function templateOf(id) {
  return TEMPLATES.find(t => t.id === id) ?? TEMPLATES[0]
}

/** 预览与投递共用一份输出：外层 #wd 让 CSS 的作用域只在这个内容块上。 */
export function renderBody(markdown, themeId) {
  const theme = templateOf(themeId)
  const html = `<section id="wd">${md.render(String(markdown ?? ''))}</section>`
  return { html, css: theme.css }
}

/** 公众号只收一段自包含 HTML，所以把 CSS 内联进每个元素，类名与外部样式都不可依赖。 */
export function renderInline(markdown, themeId) {
  const { html, css } = renderBody(markdown, themeId)
  return juice.inlineContent(html, css, { preserveImportant: true })
}
