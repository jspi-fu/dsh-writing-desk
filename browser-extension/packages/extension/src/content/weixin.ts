import { htmlToMarkdownNative, type PreprocessConfig } from '@wechatsync/core'
import { preprocessContentDOM, preprocessForPlatform, cloneArticleContent } from '../lib/content-processor'

;(() => {
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'EXTRACT_ARTICLE') {
    const article = extractWeixinArticle()
    sendResponse({ article })
    return true
  }

  if (message.type === 'PREPROCESS_FOR_PLATFORMS') {
    const { rawHtml, platforms, configs } = message.payload as {
      rawHtml: string
      platforms: string[]
      configs: Record<string, PreprocessConfig>
    }
    const platformContents: Record<string, { html: string; markdown: string }> = {}
    for (const platformId of platforms) {
      const config = configs[platformId]
      if (config) {
        platformContents[platformId] = preprocessForPlatform(rawHtml, config)
      }
    }
    sendResponse({ platformContents })
    return true
  }
})

function extractWeixinArticle() {
  const title = document.querySelector('#activity-name')?.textContent?.trim()
  const contentEl = document.querySelector('#js_content')
  const cover = document.querySelector('meta[property="og:image"]')?.getAttribute('content')
  const summary = document.querySelector('meta[property="og:description"]')?.getAttribute('content')

  if (!title || !contentEl) return null

  const rawHtml = contentEl.innerHTML

  const clonedContent = cloneArticleContent(contentEl)
  preprocessContentDOM(clonedContent)
  const htmlContent = clonedContent.innerHTML
  return {
    title,
    html: htmlContent,
    content: htmlContent,
    rawHtml,
    markdown: htmlToMarkdownNative(htmlContent),
    summary: summary || undefined,
    cover: cover || undefined,
    source: { url: window.location.href, platform: 'weixin' },
  }
}
})()
