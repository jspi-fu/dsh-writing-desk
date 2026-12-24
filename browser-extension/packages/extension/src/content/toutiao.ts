import { createLogger } from '../lib/logger'

const logger = createLogger('ToutiaoCS')

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'TOUTIAO_PAGE_FETCH') {
    const { url, options } = message.payload
    logger.debug('Received fetch request:', url)

    ;(async () => {
      try {
        const response = await fetch(url, {
          ...options,
          credentials: 'include',
        })
        const text = await response.text()
        let data
        try {
          data = JSON.parse(text)
        } catch {
          data = text
        }
        logger.debug('Fetch response:', data)
        sendResponse({ success: true, data })
      } catch (err: any) {
        logger.error('Fetch error:', err)
        sendResponse({ success: false, error: err.message })
      }
    })()

    return true
  }
})

logger.debug('Toutiao content script loaded')
