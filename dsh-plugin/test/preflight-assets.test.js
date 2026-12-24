import test from 'node:test'
import assert from 'node:assert/strict'
import { publishImages } from '../src/image-refs.js'
import { checkPublishImages, inspectPublish } from '../client/publish-check.js'

const fields = {
  title: '稿', cover: { src: 'writing-desk/files/a.jpg' },
  images: [{}, { src: 'writing-desk/files/b.png', caption: '图' }],
  article: '![](images/cover.jpg) ![](images/figure-2.png) ![](images/a.jpg) ![](images/other.png) ![](https://example.org/p.png)',
}
const blockers = (draft, result) => inspectPublish(draft, result).filter(item => item.level === 'blocker')

test('图还没查到不能发布；纯文字和外链稿不发本地文件请求，也不等待', async () => {
  assert.deepEqual(blockers(fields).map(item => item.key), ['images-pending'])
  for (const article of ['纯文字', '![](https://example.org/away.png)']) {
    const draft = { article }
    let calls = 0
    const result = await checkPublishImages(publishImages(draft), undefined, () => { calls++ })
    assert.deepEqual(blockers(draft), [])
    assert.deepEqual(blockers(draft, result), [])
    assert.equal(calls, 0)
  }
})

test('预检只对实际文件发无缓存 HEAD；封面、配图别名、重复引用均对应导出源', async () => {
  const calls = []
  const check = async (url, init) => {
    assert.equal(init.method, 'HEAD')
    assert.equal(init.cache, 'no-store')
    assert.equal(init.redirect, 'error')
    calls.push(url)
    return { status: url.endsWith('other.png') ? 404 : 200 }
  }
  const result = await checkPublishImages(publishImages(fields), undefined, check)
  assert.deepEqual(calls.sort(), ['a.jpg', 'b.png', 'other.png'].map(file => `/writing-desk/files/${file}`))
  const [bad] = blockers(fields, result)
  assert.equal(bad.key, 'broken-image')
  assert.match(bad.text, /other\.png/)
  assert.doesNotMatch(bad.text, /cover|figure|a\.jpg/)
})

test('仅非法本地路径直接阻断；拒绝/网络故障和真实缺图分开，恢复后重查解禁', async () => {
  const draft = { article: '![](images/nested/file.png) ![](images/down.jpg) ![](images/no.png) ![](images/login.png)' }
  const urls = []
  const result = await checkPublishImages(publishImages(draft), undefined, async url => {
    urls.push(url)
    if (url.endsWith('down.jpg')) throw new Error('offline')
    return { status: url.endsWith('login.png') ? 403 : 404 }
  })
  assert.ok(urls.every(url => !url.includes('nested')))
  const errors = blockers(draft, result)
  assert.match(errors.find(row => row.key === 'broken-image').text, /images\/nested\/file\.png.*images\/no\.png/)
  const unknown = errors.find(row => row.key === 'images-unverified').text
  assert.match(unknown, /down\.jpg/)
  assert.match(unknown, /login\.png/)
  const repaired = { article: '![](images/down.jpg) ![](images/no.png) ![](images/login.png)' }
  const ok = await checkPublishImages(publishImages(repaired), undefined, async () => ({ status: 200 }))
  assert.deepEqual(blockers(repaired, ok), [])
})

test('中止一次预检后不再请求下一批文件', async () => {
  const controller = new AbortController()
  let count = 0
  const plan = publishImages({ article: Array.from({ length: 12 }, (_, i) => `![](images/f${i}.png)`).join(' ') })
  await checkPublishImages(plan, controller.signal, async (url, { signal }) => {
    assert.equal(signal, controller.signal)
    count++
    controller.abort()
    return { status: 200 }
  })
  assert.ok(count > 0 && count < plan.length)
})

test('新旧文件 URL 前缀都能进发布图片计划', () => {
  const plan = publishImages({ cover: { src: '/writing-desk/files/new.png' }, images: [{ src: 'writing-desk/files/old.png' }] })
  assert.deepEqual(plan.map(row => row.file), ['new.png', 'old.png'])
})

test('absoluteUrl 把本插件路径钉到服务根，兼容旧数据的相对写法', async () => {
  const previous = globalThis.window
  globalThis.window = { location: { href: 'http://127.0.0.1:4311/app/', origin: 'http://127.0.0.1:4311' } }
  try {
    const { absoluteUrl } = await import('../client/util.js')
    assert.equal(absoluteUrl('writing-desk/assets/hills.jpg'), 'http://127.0.0.1:4311/writing-desk/assets/hills.jpg')
    assert.equal(absoluteUrl('/writing-desk/files/a.jpg'), 'http://127.0.0.1:4311/writing-desk/files/a.jpg')
    assert.equal(absoluteUrl('https://example.org/p.png'), 'https://example.org/p.png')
  } finally {
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  }
})
