import { parseHTML } from 'linkedom/worker'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ZhihuAdapter } from '../zhihu'
import type { RuntimeInterface } from '../../../runtime/interface'
import type { Article, HeaderRule } from '../../../types'

const EQUATION_URL = '//www.zhihu.com/equation?tex='

function createRuntime() {
  const fetch = vi.fn(async (url: string, options?: RequestInit): Promise<Response> => {
    if (url === 'https://zhuanlan.zhihu.com/api/articles/drafts' && options?.method === 'POST') {
      return new Response(JSON.stringify({ id: '123' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url === 'https://zhuanlan.zhihu.com/api/articles/123/draft' && options?.method === 'PATCH') {
      return new Response(null, { status: 204 })
    }
    throw new Error(`Unexpected request: ${url}`)
  })
  const headerRules = {
    add: vi.fn(async (_rule: HeaderRule) => 'rule-test'),
    remove: vi.fn(async (_id: string) => {}),
    clear: vi.fn(async () => {}),
  }
  const runtime = { type: 'extension', fetch, headerRules } as unknown as RuntimeInterface
  return { runtime, fetch }
}

async function saveDraft(html: string) {
  const { runtime, fetch } = createRuntime()
  const adapter = new ZhihuAdapter()
  await adapter.init(runtime)
  const article: Article = { title: '公式', html }
  const result = await adapter.publish(article, { draftOnly: true })

  expect(result).toMatchObject({ success: true, draftOnly: true })
  expect(fetch).toHaveBeenCalledTimes(2)
  const body = JSON.parse(String(fetch.mock.calls[1][1]?.body))
  return { document: parseHTML(body.content).document, fetch }
}

describe('ZhihuAdapter 草稿公式', () => {
  beforeEach(() => vi.clearAllMocks())

  it('把提取出的 KaTeX 文本转成知乎原生行内与独立公式', async () => {
    const ucb = String.raw`A_{t}=\arg \max _{a}\left[Q_{t}(a)+c\sqrt{\frac{\ln t}{N_{t}(a)}}\right]`
    const html = `<p>公式 <span class="katex">$${ucb}$</span> 之后</p>`
      + '<p>$$ \nx &lt; y &amp; z = &quot;1&quot;\n $$</p>'
    const { document } = await saveDraft(html)
    const formulas = Array.from(document.querySelectorAll('img[eeimg]'))

    expect(formulas.map(image => image.getAttribute('eeimg'))).toEqual(['1', '2'])
    const latex = [ucb, ' \nx < y & z = "1"\n ']
    expect(formulas.map(image => image.getAttribute('alt'))).toEqual(latex)
    expect(formulas.map(image => image.getAttribute('src'))).toEqual(
      latex.map(formula => `${EQUATION_URL}${encodeURIComponent(formula)}`),
    )
    expect(document.querySelector('p')?.textContent).toBe('公式  之后')
    expect(document.querySelector('figure')).toBeNull()
  })

  it('代码、属性、价格和转义美元号保持文本', async () => {
    const line = String.raw`<p title="$attribute$">价格 $5 或 $10，字面量 \$x\$，公式 $\text{\$5}$。</p>`
    const { document } = await saveDraft(
      line + '<pre><code>$$x^2$$</code></pre><p><code>$value$</code></p>',
    )

    expect(document.querySelector('p')?.getAttribute('title')).toBe('$attribute$')
    expect(document.querySelector('p')?.textContent).toBe(String.raw`价格 $5 或 $10，字面量 \$x\$，公式 。`)
    expect(Array.from(document.querySelectorAll('code'), code => code.textContent))
      .toEqual(['$$x^2$$', '$value$'])
    expect(Array.from(document.querySelectorAll('img'), image => image.getAttribute('alt')))
      .toEqual([String.raw`\text{\$5}`])
  })

  it('已有原生公式不上传图片，普通图片仍加 figure 包裹', async () => {
    const { document, fetch } = await saveDraft(
      '<p>行内 <img eeimg="1" src="//www.zhihu.com/equation?tex=x" alt="x"> 公式</p>'
      + '<p><img src="https://pic1.zhimg.com/example.png"></p>',
    )

    expect(document.querySelector('p > img[eeimg]')?.getAttribute('alt')).toBe('x')
    expect(Array.from(document.querySelectorAll('figure img'), image => image.getAttribute('src')))
      .toEqual(['https://pic1.zhimg.com/example.png'])
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
