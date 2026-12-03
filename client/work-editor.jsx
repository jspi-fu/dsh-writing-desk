// 作品编辑器(ADR 0024):摊开的书桌——左边写草稿,右边看样刊。
// 写的地方只放写的工具(文章信息、格式工具条、源码),看的地方只放看的工具
// (手机/桌面形态、样刊);顶栏管「这是哪篇、什么排版、发出去」,动作集中在右上角。
// 保存仍然自动(停笔约 700ms 落一次),带 rev 乐观锁;模板只改 themeId,不重写正文。
import React from 'react'
import { BRIDGE_ADAPTERS } from '../src/platforms.js'
import { workTitle } from '../src/work.js'
import { closeWork, deleteWork, dispatchPublish, EMPTY_LIST, fetchDispatchTargets, getDesk, saveWorkFields, setDesk, setWorkFlush, toast, uploadFile, useDesk } from './desk.js'
import { plural, t, useLang } from './i18n.js'
import { Dialog, Icon, IconButton, Segmented, openMenuAt, useEscapeLayer } from './ui.jsx'
import { absoluteUrl, fmtWhen, textLength } from './util.js'
import { MarkdownEditorPane } from './md-cm.jsx'
import { TEMPLATES, renderPage, renderInline, renderThumb, templateOf } from './template.js'
import { COVER_RATIOS, fitCrop, normalizeCrop, normalizeCrops, resizeCrop, shiftCrop } from './cover-crop.js'
import { AVATAR_URI } from './avatar.js'
import { inspectPublish } from './publish-check.js'
import { openExistingSession, openWritingSession } from './session-link.js'

// 按编辑器自身宽度切两栏:侧栏拉宽才变双栏,窗口再宽也不硬塞(ADR 0024)。
const WIDE_AT = 900
const SAVE_LABEL = { saved: '已保存', saving: '保存中…', dirty: '未保存', conflict: '有冲突' }

// 投递平台从 src/platforms.js 的 BRIDGE_ADAPTERS 派生(唯一来源),不再手工镜像。
// 自建站是动态目标,来自扩展上报的 targets 快照(ADR 0017)。
const DSL_TARGETS = Object.entries(BRIDGE_ADAPTERS).map(([id, label]) => ({ id, label, kind: 'dsl' }))

const HEADING_STRIP = /^#{1,6}\s+/
// 格式工具条:每一项只发一条 CM 命令,回声走 onChange,与打字同一条路。
// 图标即语义(lucide 线形),不用字母/汉字当字形;完整名称进 title 与 aria-label。
const FORMAT_TOOLS = [
  { id: 'bold', label: '加粗', icon: 'bold', cls: 'is-b', run: api => api.wrap('**', '**', '加粗文字') },
  { id: 'italic', label: '斜体', icon: 'italic', cls: 'is-i', run: api => api.wrap('*', '*', '斜体文字') },
  { id: 'strike', label: '删除线', icon: 'strike', cls: 'is-s', run: api => api.wrap('~~', '~~', '删除文字') },
  { id: 'h1', label: '一级标题', icon: 'h1', run: api => api.line('# ', HEADING_STRIP) },
  { id: 'h2', label: '二级标题', icon: 'h2', run: api => api.line('## ', HEADING_STRIP) },
  { id: 'h3', label: '三级标题', icon: 'h3', run: api => api.line('### ', HEADING_STRIP) },
  { id: 'quote', label: '引用', icon: 'quote', run: api => api.line('> ', /^>\s?/) },
  { id: 'code', label: '行内码', icon: 'code', run: api => api.wrap('`', '`', '代码') },
  { id: 'list', label: '列表', icon: 'list', run: api => api.line('- ', /^(?:[-*+]|\d+\.)\s+/) },
  { id: 'task', label: '任务', icon: 'task', run: api => api.line('- [ ] ', /^(?:[-*+]\s\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+)/) },
  { id: 'link', label: '链接', icon: 'link', run: api => api.wrap('[', '](https://)', '链接文字') },
]

function fieldsOf(work, themeId, settings) {
  const current = work?.current ?? {}
  return {
    title: current.title ?? workTitle(work) ?? '',
    coverText: current.coverText ?? '',
    article: current.article ?? '',
    cover: current.cover ?? null,
    themeId: current.themeId || themeId,
    // 昵称回落设置里的默认署名:老作品没存过 accountName,不能显示成空
    accountName: current.accountName ?? settings?.accountName ?? '',
  }
}

const rectKey = rect => [rect.x1, rect.y1, rect.x2, rect.y2].map(n => (Number.isFinite(n) ? n : '')).join(',')

// 保存回来时判断「这段时间里用户又改了没有」——脏标记只认字段本身,不认时间
function fieldsKey(fields) {
  const cover = fields.cover
  const coverKey = cover ? [cover.src, ...COVER_RATIOS.map(({ key }) => rectKey(cover.crops?.[key] ?? {}))].join('|') : null
  return JSON.stringify([fields.title, fields.coverText, fields.article, coverKey, fields.themeId, fields.accountName])
}

/** 作品的模板:自己的 themeId 优先,其次设置里的默认套,最后落第一套。 */
function themeOf(work, settings) {
  return templateOf(work?.current?.themeId || settings?.defaultTheme || TEMPLATES[0].id).id
}

/** 发布状态行:publication.dispatches 里的逐平台结果。 */
function DispatchList({ dispatches, onRetry, busy }) {
  return (
    <ul className="md-dispatch-list">
      {(dispatches ?? []).map((row, index) => (
        <li key={`${row.platform}-${index}`}>
          <span className={`md-dot ${row.ok ? 'is-ok' : 'is-fail'}`} aria-hidden="true" />
          <span className="md-dispatch-platform">{t(row.label ?? DSL_TARGETS.find(target => target.id === row.platform)?.label ?? row.platform)}</span>
          {row.ok
            ? (row.url ? <a href={row.url} target="_blank" rel="noreferrer">{t('打开草稿')}</a> : <span className="md-muted">{t('已到草稿箱')}</span>)
            : <span className="md-dispatch-error">{row.error ?? t('发布失败')}</span>}
          {!row.ok && onRetry ? (
            <button type="button" className="md-dispatch-retry" disabled={busy} onClick={() => onRetry(row.platform)}>{t('重试')}</button>
          ) : null}
          <time>{fmtWhen(row.at)}</time>
        </li>
      ))}
    </ul>
  )
}

/**
 * 发布:选平台 → 浏览器扩展投递,回执成功即发布(ADR 0023),没有第二个确认步骤。
 * 投递前先刷稿,再把同一份正文按当前模板内联成自包含 HTML 一起送出去——
 * 预览看到的就是公众号收到的。
 */
function PublishDialog({ work, draft, flush, onClose, onDistill }) {
  const [picks, setPicks] = React.useState([])
  const [busy, setBusy] = React.useState(false)
  const [pending, setPending] = React.useState(null)
  const [targets, setTargets] = React.useState(null)
  const [showMore, setShowMore] = React.useState(false)
  const dispatches = work.publication?.dispatches ?? []
  // 只有「草稿 → 已发布」这一次给去提炼的路口:重复发布不打扰(ADR 0028)。
  const firstPublish = React.useRef(work.publication?.status !== 'published')
  const publishedNow = work.publication?.status === 'published'

  React.useEffect(() => {
    let live = true
    fetchDispatchTargets().then(next => { if (live) setTargets(next) })
    return () => { live = false }
  }, [])

  const toggle = (id) => setPicks(current => current.includes(id) ? current.filter(row => row !== id) : [...current, id])
  // 体检条目列表:blocker 禁发布,hint 只是提醒。只依赖字段(ADR 0026):裂图判断按
  // 引用形态查,素材库里文件在不在由宿主导出时硬拦,这层不猜。
  const checkItems = React.useMemo(() => inspectPublish(draft), [draft])
  const blockers = checkItems.filter(row => row.level === 'blocker')
  const dispatch = async (platforms) => {
    if (!platforms.length || busy) return
    setBusy(true)
    const flushed = await flush()
    if (!flushed?.ok) {
      setBusy(false)
      if (flushed?.conflict) onClose()
      return
    }
    const fields = flushed.fields ?? {}
    // 模板只服务公众号；其它平台让扩展按 Markdown 自行转换，避免同一套排版污染所有目标。
    const htmlPlatforms = platforms.filter(id => id === 'weixin')
    const plainPlatforms = platforms.filter(id => id !== 'weixin')
    const html = htmlPlatforms.length ? renderInline(fields.article, fields.themeId) : undefined
    // 封面/摘要不入作品字段,走请求体顶层 extras(ADR 0026):塞进 snapshot 会被宿主
    // 字段白名单剥掉。摘要在宿主侧再截一次 120,这里只管把原文送上去。
    const extras = {
      cover: fields.cover?.src ?? null,
      digest: (fields.coverText ?? '').trim(),
      // 每个封面比例各自的取景框(0~1 归一化);不传则由适配器整图居中裁
      coverCrops: fields.cover?.crops ?? null,
    }
    const calls = []
    if (htmlPlatforms.length) calls.push(dispatchPublish(work.id, htmlPlatforms, html, fields, extras))
    if (plainPlatforms.length) calls.push(dispatchPublish(work.id, plainPlatforms, undefined, fields, extras))
    const results = await Promise.all(calls)
    setBusy(false)
    const sent = results.filter(Boolean)
    if (sent.length) {
      setPending({ operationId: sent[0].operationId, count: dispatches.length })
      if (sent.length === calls.length) toast(t('发布任务已发出，正在等待平台回执'))
    }
  }
  const send = () => dispatch(picks)
  const retry = (platform) => dispatch([platform])
  const waiting = Boolean(pending) && dispatches.length <= pending.count

  // 快照缺失时退回静态表(扩展没连过/还没上报):仍然能发布到 DSL 平台。
  const hidden = new Set(targets?.hidden ?? [])
  const authed = new Map((targets?.platforms ?? []).map(row => [row.id, row.authenticated === true]))
  const dslStatus = (id) => !targets ? 'ready' : authed.get(id) ? 'ready' : 'login'
  const cmsTarget = (site) => ({ id: site.id, label: site.name, kind: 'cms' })
  const mainTargets = [
    ...DSL_TARGETS.filter(target => dslStatus(target.id) === 'ready' && !hidden.has(target.id)),
    ...(targets?.cms ?? []).filter(site => site.connected).map(cmsTarget),
  ]
  const moreTargets = [
    ...DSL_TARGETS.filter(target => !mainTargets.some(row => row.id === target.id))
      .map(target => ({ ...target, disabled: dslStatus(target.id) !== 'ready' })),
    ...(targets?.cms ?? []).filter(site => !site.connected)
      .map(site => ({ ...cmsTarget(site), disabled: true })),
  ]

  const chip = (target) => (
    <button type="button" key={target.id}
      className={`md-chip ${picks.includes(target.id) ? 'is-active' : ''}`}
      aria-pressed={picks.includes(target.id)}
      disabled={target.disabled}
      title={target.disabled ? (target.kind === 'cms' ? t('站点未连接,请在扩展账号页检查') : t('平台未登录,请在扩展账号页登录')) : undefined}
      onClick={() => toggle(target.id)}>{t(target.label)}</button>
  )

  return (
    <Dialog title={t('发布')} onClose={onClose}>
      <div className="md-form">
        <div className="md-field">
          <span>{t('发布到以下平台')}</span>
          <div className="md-dispatch-groups">
            {mainTargets.some(target => target.kind === 'dsl') && (
              <div className="md-dispatch-group">
                <span className="md-dispatch-group-title">{t('平台')}</span>
                <div className="md-dispatch-picks" role="group" aria-label={t('选择平台')}>
                  {mainTargets.filter(target => target.kind === 'dsl').map(chip)}
                </div>
              </div>
            )}
            {mainTargets.some(target => target.kind === 'cms') && (
              <div className="md-dispatch-group">
                <span className="md-dispatch-group-title">{t('自建站')}</span>
                <div className="md-dispatch-picks" role="group" aria-label={t('选择自建站')}>
                  {mainTargets.filter(target => target.kind === 'cms').map(chip)}
                </div>
              </div>
            )}
            {moreTargets.length > 0 && (
              <div className="md-dispatch-group">
                <button type="button" className="md-dispatch-more" aria-expanded={showMore} onClick={() => setShowMore(value => !value)}>
                  {showMore ? t('收起') : t('更多')}
                </button>
                {showMore && (
                  <div className="md-dispatch-picks" role="group" aria-label={t('更多发布目标')}>
                    {moreTargets.map(chip)}
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="md-dispatch-send">
            <button type="button" className="md-btn is-small is-primary" onClick={send}
              disabled={busy || !picks.length || blockers.length > 0}>{busy ? t('发布中…') : t('发布')}</button>
          </div>
          {checkItems.length ? (
            <ul className="md-publish-check" role="list" aria-label={t('发布体检')}>
              {checkItems.map(row => (
                <li key={row.key} className={`md-publish-check-item is-${row.level}`}>
                  <span className="md-publish-check-mark" aria-hidden="true">{row.level === 'blocker' ? '✕' : '!'}</span>
                  <span>{row.text}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {dispatches.length ? <DispatchList dispatches={dispatches} onRetry={retry} busy={busy} /> : null}
          {waiting ? <p className="md-dispatch-pending" role="status">{t('已发出，正在等待平台回执。可以关闭此窗，结果会同步到作品。')}</p> : null}
        </div>
        <p className="md-muted">{t('发布成功后记一笔已发布；可在设置里关掉自动归档。')}</p>
        <div className="md-form-foot">
          <span className="md-grow" />
          {firstPublish.current && publishedNow ? (
            <button type="button" className="md-btn is-primary" onClick={onDistill}>{t('去提炼')}</button>
          ) : null}
          <button type="button" className="md-btn" onClick={onClose}>{t('关闭')}</button>
        </div>
      </div>
    </Dialog>
  )
}

/** 顶栏:整条留给工具——返回、保存态、排版风格、来源、删除、继续创作、发布(≤3 个操作不收菜单)。 */
function WorkHead({ saveState, canSave, publishable, themeName, onSave, onBack, onSources, onDelete, onTheme, onContinue, onPublish }) {
  return (
    <header className="md-work-editor-head">
      <IconButton icon="chevL" label={t('返回')} onClick={onBack} className="md-work-editor-back" />
      <span className="md-grow" />
      <button type="button" className={`md-work-editor-save is-${saveState}`} role="status" aria-live="polite"
        aria-label={t('保存')} title={t('保存')} onClick={onSave} disabled={!canSave}>{t(SAVE_LABEL[saveState])}</button>
      <button type="button" className="md-work-editor-theme" onClick={onTheme}
        title={t('排版风格')} aria-haspopup="dialog">
        <Icon name="palette" size={14} />
        <span>{themeName}</span>
        <Icon name="chevD" size={12} />
      </button>
      <IconButton icon="link" label={t('来源')} onClick={onSources} className="md-work-editor-sources" />
      <IconButton icon="trash" label={t('删除作品')} tone="danger" onClick={onDelete} className="md-work-editor-remove" />
      <IconButton icon="spark" label={t('继续创作')} onClick={onContinue} className="md-work-editor-continue" />
      <button type="button" className="md-btn is-small is-primary md-work-editor-publish"
        onClick={onPublish} disabled={!publishable} title={publishable ? undefined : t('先写正文再发布')}>
        <Icon name="send" size={13} />{t('发布')}
      </button>
    </header>
  )
}

/** 文章信息行:标题顶格,右侧只留封面钮——文案与图都进弹窗收齐(参照公众号「封面和摘要」卡)。 */
function ArticleInfo({ draft, onTitle, onCoverOpen, onCoverPick }) {
  const cover = draft.cover?.src
  return (
    <div className="md-work-article-info">
      <input className="md-work-article-title" value={draft.title} aria-label={t('标题')} placeholder={t('（无标题）')}
        onChange={event => onTitle(event.target.value)} />
      <span className="md-grow" />
      <button type="button" className={`md-work-cover ${cover ? 'is-set' : 'is-empty'}`}
        aria-label={cover ? t('预览封面') : t('加封面')} title={cover ? t('预览封面') : t('加封面')}
        onClick={cover ? onCoverOpen : onCoverPick}>
        {cover ? <img src={cover} alt="" draggable={false} /> : <Icon name="image" size={15} />}
        {cover ? null : <span>{t('加封面')}</span>}
      </button>
    </div>
  )
}

/** 取景舞台的最大高度:框的宽度按图片真实比例算出来,舞台尺寸永远等于画出来的图。 */
const STAGE_MAX_HEIGHT = 340
const HANDLES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']

const rectStyle = rect => ({
  left: `${rect.x1 * 100}%`, top: `${rect.y1 * 100}%`,
  width: `${(rect.x2 - rect.x1) * 100}%`, height: `${(rect.y2 - rect.y1) * 100}%`,
})

/** 比例预览卡:把这块取景框精确放大到整帧(不靠 object-fit 猜,框内即所见),点它即切到该比例取景。 */
function CoverCropPreview({ src, ratio, label, crop, active, onPick }) {
  const w = crop.x2 - crop.x1
  const h = crop.y2 - crop.y1
  return (
    <button type="button" className={`md-work-cover-crop ${active ? 'is-active' : ''}`}
      aria-pressed={active} onClick={onPick}>
      <span className="md-work-cover-crop-label">{label}</span>
      <span className="md-work-cover-crop-frame" style={{ aspectRatio: String(ratio) }}>
        {w > 0 && h > 0
          ? <img src={src} alt="" draggable={false} style={{
              width: `${100 / w}%`,
              left: `${(-crop.x1 / w) * 100}%`,
              top: `${(-crop.y1 / h) * 100}%`,
            }} />
          : null}
      </span>
    </button>
  )
}

/**
 * 封面弹窗:两个真实比例各有自己一块取景框(框锁在自己的比例上),右侧预览卡
 * 点哪张就编辑哪张——框可整体拖动,八个把手拉大小。文案、取景、换图都在弹窗里
 * 攒着,「确定」一次写回作品,「取消」整份丢掉。
 */
function CoverDialog({ cover, coverText, onUpload, onClose, onCommit }) {
  const [src, setSrc] = React.useState(cover?.src ?? '')
  const [text, setText] = React.useState(coverText ?? '')
  const [crops, setCrops] = React.useState(() => normalizeCrops(cover?.crops) ?? {})
  const [active, setActive] = React.useState(COVER_RATIOS[0].key)
  const [aspect, setAspect] = React.useState(null)
  const [busy, setBusy] = React.useState(false)
  const canvasRef = React.useRef(null)
  const fileRef = React.useRef(null)
  const dragRef = React.useRef(null)

  const rowOf = key => COVER_RATIOS.find(row => row.key === key) ?? COVER_RATIOS[0]
  const cropOf = key => normalizeCrop(crops[key]) ?? fitCrop(rowOf(key).ratio, aspect)
  const frames = Object.fromEntries(COVER_RATIOS.map(row => [row.key, cropOf(row.key)]))
  const activeRow = rowOf(active)

  const pointOf = event => {
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) return null
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }
  }

  const onDown = event => {
    const handle = event.target?.dataset?.handle
    const point = pointOf(event)
    if (!point) return
    const crop = frames[active]
    const inside = point.x >= crop.x1 && point.x <= crop.x2 && point.y >= crop.y1 && point.y <= crop.y2
    if (!handle && !inside) return
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    dragRef.current = { handle: handle ?? 'move', crop, point }
  }

  const onMove = event => {
    const drag = dragRef.current
    if (!drag) return
    const point = pointOf(event)
    if (!point) return
    const next = drag.handle === 'move'
      ? shiftCrop(drag.crop, point.x - drag.point.x, point.y - drag.point.y, activeRow.ratio, aspect)
      : resizeCrop(drag.crop, drag.handle, point, activeRow.ratio, aspect)
    setCrops(current => ({ ...current, [active]: next }))
  }

  const onUp = () => { dragRef.current = null }

  const resetActive = () => setCrops(current => ({ ...current, [active]: fitCrop(activeRow.ratio, aspect) }))

  const takeFile = async file => {
    if (!file) return
    setBusy(true)
    try {
      const next = await onUpload(file)
      if (!next) return
      setSrc(next)
      setCrops({})
      setAspect(null)
    } finally {
      setBusy(false)
    }
  }

  const filePicker = (
    <input ref={fileRef} type="file" accept="image/*" hidden
      onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        takeFile(file)
      }} />
  )

  const commit = () => onCommit({
    src,
    text,
    crops: Object.fromEntries(COVER_RATIOS.map(row => [row.key, frames[row.key]])),
  })

  if (!src) {
    return (
      <Dialog title={t('封面')} onClose={onClose} width={520}>
        <div className="md-work-cover-stage">
          <div className="md-work-cover-stage-empty">
            <Icon name="image" size={20} />
            <span>{t('还没有封面。')}</span>
          </div>
        </div>
        <label className="md-field">
          <span>{t('封面文案')}</span>
          <input value={text} maxLength={40} placeholder={t('一句话顶在封面上')}
            onChange={event => setText(event.target.value)} />
        </label>
        <div className="md-form-foot">
          <button type="button" className="md-btn" disabled={busy} onClick={() => fileRef.current?.click()}>{t('选一张封面')}</button>
          <span className="md-grow" />
          <button type="button" className="md-btn" onClick={onClose}>{t('取消')}</button>
          <button type="button" className="md-btn is-primary" disabled>{t('确定')}</button>
          {filePicker}
        </div>
      </Dialog>
    )
  }

  return (
    <Dialog title={t('封面')} onClose={onClose} width={760}>
      <div className="md-work-cover-edit">
        <div className="md-work-cover-stage is-crop">
          <div ref={canvasRef} className="md-work-cover-canvas" role="application"
            style={{ width: `min(100%, ${Math.round(STAGE_MAX_HEIGHT * (aspect ?? 1))}px)`, aspectRatio: String(aspect ?? 1) }}
            aria-label={t('拖动取景框调整封面取景')}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
            <span className="md-work-cover-art">
              <img src={src} alt="" draggable={false} className="md-work-cover-origin"
                onLoad={event => {
                  const img = event.currentTarget
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) setAspect(img.naturalWidth / img.naturalHeight)
                }} />
              <span className="md-work-cover-dim" style={rectStyle(frames[active])} aria-hidden="true" />
            </span>
            <span className="md-work-cover-frame" style={rectStyle(frames[active])}>
              {HANDLES.map(handle => (
                <span key={handle} className={`md-work-cover-handle is-${handle}`} data-handle={handle} />
              ))}
            </span>
          </div>
        </div>
        <div className="md-work-cover-crops">
          {COVER_RATIOS.map(row => (
            <CoverCropPreview key={row.key} src={src} ratio={row.ratio} label={t(row.label)}
              crop={frames[row.key]} active={row.key === active} onPick={() => setActive(row.key)} />
          ))}
          <button type="button" className="md-btn is-mini md-work-cover-reset" onClick={resetActive}>{t('重置取景')}</button>
        </div>
      </div>
      <label className="md-field">
        <span>{t('封面文案')}</span>
        <input value={text} maxLength={40} placeholder={t('一句话顶在封面上')}
          onChange={event => setText(event.target.value)} />
      </label>
      <div className="md-form-foot">
        <button type="button" className="md-btn" disabled={busy} onClick={() => fileRef.current?.click()}>{t('更换封面')}</button>
        <span className="md-grow" />
        <button type="button" className="md-btn" onClick={onClose}>{t('取消')}</button>
        <button type="button" className="md-btn is-primary" onClick={commit}>{t('确定')}</button>
        {filePicker}
      </div>
    </Dialog>
  )
}

/** 格式工具条:只放写的工具,右侧留一段位置给窄屏的写作/预览切换。onMouseDown 挡住默认行为,点按钮不抢编辑器的选区。 */
function FormatBar({ editorRef, children }) {
  return (
    <div className="md-work-formatbar" role="toolbar" aria-label={t('格式工具')}>
      {FORMAT_TOOLS.map(tool => (
        <button type="button" key={tool.id}
          className={`md-work-format ${tool.cls ?? ''}`}
          title={t(tool.label)} aria-label={t(tool.label)}
          onMouseDown={event => event.preventDefault()}
          onClick={() => tool.run(editorRef.current)}>
          <Icon name={tool.icon} size={15} />
        </button>
      ))}
      <span className="md-grow" />
      {children}
    </div>
  )
}

/**
 * 预览栏(ADR 0026):一个渲染内核产出的全内联 HTML 进 iframe srcdoc——
 * 预览与投递共用同一份产物,宿主的深浅主题渗透不进来,iframe 里自己滚自己的。
 * 手机档是公众号文章页阅读视图(390px),桌面档是公众号正文真实全宽(677px);
 * 头部(标题/头像/昵称/日期)在预览文档内部,随正文滚走,像真文章页。
 */
function PreviewPane({ markdown, theme, shape, hidden, stage, onStage, onShape, onBodyReady, title, accountName, onAccountName, avatar }) {
  // 头像:设置里传来的素材库引用转成宿主可加载地址;没设置就回落内置的那张。
  const avatarUri = avatar
    ? (/^images\//.test(avatar)
        ? absoluteUrl(`writing-desk/files/${avatar.slice('images/'.length)}`)
        : absoluteUrl(avatar))
    : AVATAR_URI
  // 预览跟打字走 150ms 防抖(ADR 0026):逐键重挂 iframe 会闪而且贵,停一拍再换内容
  const [deferred, setDeferred] = React.useState(markdown)
  React.useEffect(() => {
    const timer = setTimeout(() => setDeferred(markdown), 150)
    return () => clearTimeout(timer)
  }, [markdown])
  // 头部信息也走防抖:昵称打字时 iframe 不重挂,编辑焦点落在宿主输入框上不受打扰
  const [headInfo, setHeadInfo] = React.useState(() => ({ title, accountName }))
  React.useEffect(() => {
    const timer = setTimeout(() => setHeadInfo({ title, accountName }), 150)
    return () => clearTimeout(timer)
  }, [title, accountName])
  // 头部日期(进预览那一刻定死,像公众号的发表时间):模块加载时算一次。
  // 必须先于 srcDoc 声明——srcDoc 的 useMemo 回调在渲染期读它,后声明就是 TDZ。
  const dateLabel = React.useMemo(
    () => {
      const now = new Date()
      const pad = n => String(n).padStart(2, '0')
      return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
    },
    [],
  )
  const srcDoc = React.useMemo(
    () => renderPage(deferred, theme, {
      resolveImage: src => /^images\//.test(src)
        ? absoluteUrl(`writing-desk/files/${src.slice('images/'.length)}`)
        : src,
      title: headInfo.title,
      accountName: headInfo.accountName,
      dateText: dateLabel,
      avatarUri,
    }),
    [deferred, theme, headInfo, avatarUri],
  )
  const iframeRef = React.useRef(null)
  // srcdoc 换内容要等 load 才有可滚的 body;把 body 抬给宿主 state,滚动同步据此挂监听
  const handleLoad = () => {
    const body = iframeRef.current?.contentDocument?.body
    if (body) onBodyReady(body)
  }
  // 昵称编辑落在文档内部那个昵称槽上:srcdoc 重挂后补一只输入框进去
  React.useEffect(() => {
    if (hidden) return
    const iframe = iframeRef.current
    if (!iframe) return
    const timer = setInterval(() => {
      const doc = iframe.contentDocument
      const slot = doc?.getElementById('wd-account')
      if (!doc || !slot || slot.dataset.wired) return
      slot.dataset.wired = '1'
      const finish = () => {
        const value = (slot.textContent ?? '').trim().slice(0, 60)
        if (value !== headInfo.accountName) onAccountName(value)
      }
      slot.contentEditable = 'plaintext-only'
      slot.textContent = headInfo.accountName
      slot.spellcheck = false
      slot.style.outline = 'none'
      slot.style.cursor = 'text'
      slot.addEventListener('blur', finish)
      slot.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
          event.preventDefault()
          slot.blur()
        }
      })
      clearInterval(timer)
    }, 200)
    return () => clearInterval(timer)
  }, [hidden, headInfo.accountName, onAccountName])
  return (
    <aside className={`md-work-editor-preview ${hidden ? 'is-hidden' : ''}`}>
      <div className="md-work-preview-bar">
        <div className="is-hidden-wide">
          <Segmented value={stage} onChange={onStage} label={t('编辑与预览')}
            options={[{ value: 'edit', label: t('编辑') }, { value: 'preview', label: t('预览') }]} />
        </div>
        <div className="md-work-devices" role="group" aria-label={t('预览形态')}>
          <button type="button" className="md-icon-btn" aria-pressed={shape === 'phone'}
            aria-label={t('手机')} title={t('手机')} onClick={() => onShape('phone')}>
            <Icon name="smartphone" size={15} />
          </button>
          <button type="button" className="md-icon-btn" aria-pressed={shape === 'desktop'}
            aria-label={t('桌面')} title={t('桌面')} onClick={() => onShape('desktop')}>
            <Icon name="monitor" size={15} />
          </button>
        </div>
      </div>
      <div className="md-work-preview-stage" data-shape={shape}>
        <div className={`md-work-device is-${shape}`}>
          <div className="md-work-paper">
            <iframe ref={iframeRef} className="md-work-iframe" title={t('预览')}
              srcDoc={srcDoc} sandbox="allow-same-origin" onLoad={handleLoad} />
          </div>
        </div>
      </div>
    </aside>
  )
}

/** 底栏:只答「写了多少」;发布、模板、切换各归各位,这里不再堆。 */
function WorkFoot({ words }) {
  return (
    <footer className="md-work-editor-foot">
      <div className="md-work-editor-stats">
        <span><b>{words}</b>{t('字', { s: plural(words, '', 's') })}</span>
      </div>
    </footer>
  )
}

/** 排版风格:顶栏按钮唤起,六套即点即换;换套只动 themeId,正文不动。 */
function TemplateDialog({ value, onPick, onClose }) {
  return (
    <Dialog title={t('模板')} onClose={onClose}>
      <div className="md-form">
        <div className="md-work-themes" role="radiogroup" aria-label={t('模板')}>
          {TEMPLATES.map(row => (
            <button type="button" key={row.id} role="radio" aria-checked={value === row.id}
              className={`md-work-theme ${value === row.id ? 'is-on' : ''}`}
              onClick={() => onPick(row.id)}>
              <span className="md-work-theme-thumb" aria-hidden="true">
                <iframe title={t(row.name)} srcDoc={renderThumb(row.id)} sandbox="allow-same-origin" tabIndex={-1} scrolling="no" />
              </span>
              <span className="md-work-theme-name">{t(row.name)}</span>
              {value === row.id ? <span className="md-work-theme-check" aria-hidden="true"><Icon name="check" size={11} /></span> : null}
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  )
}

function WorkPane({ work }) {
  useLang()
  const settings = useDesk(s => s.settings)
  const [draft, setDraft] = React.useState(() => fieldsOf(work, themeOf(work, settings), settings))
  const [rev, setRev] = React.useState(work.current?.rev ?? 0)
  const [dirty, setDirty] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [conflict, setConflict] = React.useState(null)
  const [wide, setWide] = React.useState(true)
  // 窄屏才有意义:编辑与预览互斥;宽屏两栏同时在,这个值不参与渲染
  const [stage, setStage] = React.useState('edit')
  const [shape, setShape] = React.useState('phone')
  const [modal, setModal] = React.useState(null)
  const rootRef = React.useRef(null)
  const editorRef = React.useRef(null)
  const coverFileRef = React.useRef(null)

  // 闭包都是「最近一次渲染」的:保存、卸载兜底与 Esc 都读 ref,不重挂监听
  const revRef = React.useRef(rev)
  revRef.current = rev
  const draftRef = React.useRef(draft)
  draftRef.current = draft
  const dirtyRef = React.useRef(dirty)
  dirtyRef.current = dirty
  const conflictRef = React.useRef(conflict)
  conflictRef.current = conflict
  // 自己关的走「先 save 再关」,卸载兜底只在被别人摘掉时才补写——两者不能各写一次
  const closingRef = React.useRef(false)
  // 所有写入排成一条队列:自动保存、手动保存、发布前 flush 不会用同一个 rev 并发。
  const saveQueueRef = React.useRef(Promise.resolve())
  const pendingSavesRef = React.useRef(0)

  // 按编辑器自身宽度切两栏:侧栏拉宽才变双栏,窗口再宽也不硬塞
  React.useLayoutEffect(() => {
    const el = rootRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const measure = (width) => setWide(width >= WIDE_AT)
    measure(el.getBoundingClientRect().width)
    const observer = new ResizeObserver(entries => measure(entries[0]?.contentRect.width ?? el.getBoundingClientRect().width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // 别处写回(创作会话)时,本地没改动就跟着更新;有未保存的改动则保留本地并亮冲突提示
  React.useEffect(() => {
    const serverRev = work.current?.rev ?? 0
    if (serverRev === revRef.current) return
    if (!dirty) {
      setDraft(fieldsOf(work, themeOf(work, settings), settings))
      setRev(serverRev)
      return
    }
    if (serverRev > revRef.current) {
      setConflict(current => current ?? { rev: serverRev, message: t('这篇作品在别处更新过（你手上是第 {base} 版，现在是第 {rev} 版）', { base: revRef.current, rev: serverRev }) })
    }
  }, [work.current?.rev, dirty])

  // extra 只给「保留我的」用:force 让服务端跳过 rev 校验,口语里叫覆盖
  const save = React.useCallback((extra = {}) => {
    pendingSavesRef.current += 1
    setSaving(true)
    const task = saveQueueRef.current.then(async () => {
      const payload = { ...draftRef.current, rev: revRef.current, ...extra }
      // 没有封面是缺省状态,不该每次保存都发一个 null 把别人的封面清掉
      if (!payload.cover) delete payload.cover
      const result = await saveWorkFields(work.id, payload)
      if (result.ok) {
        setConflict(null)
        if (typeof result.rev === 'number') {
          revRef.current = result.rev
          setRev(result.rev)
        }
        // 保存期间又打了字:脏标记留着,别把新内容当已保存
        if (fieldsKey(draftRef.current) === fieldsKey(payload)) setDirty(false)
        return { ...result, fields: { ...payload, rev: result.rev ?? payload.rev } }
      }
      if (result.conflict) {
        setConflict({ rev: result.rev ?? null, message: result.message ?? t('这篇作品在别处更新过') })
        return result
      }
      if (result.message) toast(result.message, { error: true })
      return result
    }).finally(() => {
      pendingSavesRef.current -= 1
      if (pendingSavesRef.current === 0) setSaving(false)
    })
    saveQueueRef.current = task.catch(() => {})
    return task
  }, [work.id])

  React.useEffect(() => {
    setWorkFlush(save)
    return () => setWorkFlush(null)
  }, [save])

  // 自动保存:停笔 700ms 落一次(ADR 0014),冲突未解决时不覆盖
  React.useEffect(() => {
    if (!dirty || conflict) return undefined
    const timer = setTimeout(() => { save() }, 700)
    return () => clearTimeout(timer)
  }, [draft, dirty, conflict, save])

  // 切页会把 workId 置空、直接摘掉这个组件,700ms 的防抖定时器跟着消失。
  // 卸载时补一次 fire-and-forget 的写(组件已经没了,不 setState):rev 照旧带上,
  // 宁可这次撞 409 也不覆盖会话刚写的正文。
  React.useEffect(() => () => {
    if (closingRef.current || !dirtyRef.current || conflictRef.current) return
    const payload = { ...draftRef.current, rev: revRef.current }
    if (!payload.cover) delete payload.cover
    saveWorkFields(work.id, payload)
  }, [work.id])

  const update = (key, value) => {
    setDraft(current => ({ ...current, [key]: value }))
    setDirty(true)
  }

  // 模板和正文走同一个保存队列,不再用旧 rev 单独发请求制造假 409。
  const chooseTheme = (themeId) => update('themeId', themeId)

  // —— 滚动同步(ADR 0026):编辑器滚动容器与预览 body 按比例互相跟——
  // 一侧在滚时布尔锁挡住对侧回写,rAF 合帧,监听都挂 passive。
  // iframe 的 body 要等 srcdoc load 才存在,所以 PreviewPane 用 onBodyReady 把它抬成 state,
  // effect 以它为依赖:body 每次就绪(换稿、换模板)监听就重挂一次。
  const scrollLockRef = React.useRef(false)
  const [previewBody, setPreviewBody] = React.useState(null)
  const findEditorScroller = React.useCallback(() => {
    const pane = rootRef.current?.querySelector('.md-work-editor-article-pane')
    return pane?.querySelector('.cm-scroller') ?? null
  }, [])

  // 比例换算 + 布尔锁 + rAF + passive,两方向共用:一侧在滚时挡住对侧回写。
  const attachSync = React.useCallback((editorEl, previewEl) => {
    let frame = 0
    const sync = (source, target) => {
      if (scrollLockRef.current) return
      scrollLockRef.current = true
      frame = requestAnimationFrame(() => {
        try {
          const range = source.scrollHeight - source.clientHeight
          const targetRange = target.scrollHeight - target.clientHeight
          if (range > 0 && targetRange > 0) target.scrollTop = (source.scrollTop / range) * targetRange
        } finally {
          scrollLockRef.current = false
        }
      })
    }
    const onEditorScroll = () => sync(editorEl, previewEl)
    const onPreviewScroll = () => sync(previewEl, editorEl)
    editorEl.addEventListener('scroll', onEditorScroll, { passive: true })
    previewEl.addEventListener('scroll', onPreviewScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      editorEl.removeEventListener('scroll', onEditorScroll)
      previewEl.removeEventListener('scroll', onPreviewScroll)
    }
  }, [])

  React.useEffect(() => {
    if (!wide || !previewBody) return undefined
    const editorEl = findEditorScroller()
    if (!editorEl) return undefined
    return attachSync(editorEl, previewBody)
  }, [wide, previewBody, findEditorScroller, attachSync])

  // 编辑器的 .cm-scroller 是 CM 挂载后才出现的:预览侧就绪后短间隔轮询补挂,
  // 2 秒还出不来就认输(主 effect 会在下次 previewBody 变化时再试)。
  React.useEffect(() => {
    if (!wide || !previewBody || findEditorScroller()) return undefined
    let tries = 0
    let detach = null
    const timer = setInterval(() => {
      tries += 1
      const pane = findEditorScroller()
      if (pane) {
        clearInterval(timer)
        detach = attachSync(pane, previewBody)
      } else if (tries >= 20) {
        clearInterval(timer)
      }
    }, 100)
    return () => { clearInterval(timer); detach?.() }
  }, [wide, previewBody, findEditorScroller, attachSync])

  const takeCover = async (file) => {
    try {
      const info = await uploadFile(file)
      update('cover', { src: info.src })
      return info.src
    } catch (err) {
      toast(err.message || String(err), { error: true })
      return null
    }
  }

  // 封面弹窗自己攒着改动,只在「确定」时一次写回;这里只负责把文件传上资产库。
  const uploadCover = async (file) => {
    try {
      return (await uploadFile(file)).src
    } catch (err) {
      toast(err.message || String(err), { error: true })
      return null
    }
  }

  // 粘贴/拖入配图(ADR 0026):走既有上传原语落宿主资产库,光标处插 images/… 相对引用;
  // 源文永不嵌 data URI,预览把相对引用解析成宿主可加载地址。
  const takePicture = async (file) => {
    try {
      const info = await uploadFile(file)
      const name = String(info?.src ?? '').split('/').pop()
      if (!name) throw new Error(t('上传结果没有文件名'))
      editorRef.current?.insert?.(`![${file.name}](images/${name})`)
      return info.src
    } catch (err) {
      toast(err.message || String(err), { error: true })
      return null
    }
  }

  const close = async () => {
    if (conflictRef.current) return false
    closingRef.current = true
    if (dirtyRef.current) {
      const result = await save()
      // 撞上别处写回或网络失败都不关:关掉等于把这半页字静默丢了。
      if (!result?.ok) {
        closingRef.current = false
        return false
      }
    }
    closeWork()
    return true
  }

  // 去提炼(ADR 0028):先把这篇存好、收起编辑器,再带着它的 ID 落到风格页的提炼面板。
  const distillThis = async () => {
    const id = work.id
    setModal(null)
    if (!(await close())) return
    setDesk({ view: 'style', workId: null, selection: null, distill: 'works', distillWorkIds: [id] })
  }

  // Esc 归层栈管:叠着弹窗时只有最上面那层响应(ui.jsx 的 useEscapeLayer)
  useEscapeLayer(() => {
    // 菜单自己收自己的,别顺手把编辑器也关了
    if (getDesk().menu) return
    close()
  })

  // Ctrl/Cmd+S:手比防抖快的时候给人一个立刻落盘的动作
  React.useEffect(() => {
    const onKey = (event) => {
      if (!(event.metaKey || event.ctrlKey) || String(event.key).toLowerCase() !== 's') return
      event.preventDefault()
      save()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [save])

  // 粘贴/拖入图片(ADR 0026):在写作区抢事件,走上传原语,光标处插相对引用
  React.useEffect(() => {
    const writing = rootRef.current?.querySelector('.md-work-editor-writing')
    if (!writing) return undefined
    const onPaste = (event) => {
      const file = [...(event.clipboardData?.files ?? [])].find(row => row.type.startsWith('image/'))
      if (!file) return
      event.preventDefault()
      takePicture(file)
    }
    const onDrop = (event) => {
      const file = [...(event.dataTransfer?.files ?? [])].find(row => row.type.startsWith('image/'))
      if (!file) return
      event.preventDefault()
      takePicture(file)
    }
    const stop = (event) => { if (event.dataTransfer?.types?.includes('Files')) event.preventDefault() }
    writing.addEventListener('paste', onPaste)
    writing.addEventListener('drop', onDrop)
    writing.addEventListener('dragover', stop)
    return () => {
      writing.removeEventListener('paste', onPaste)
      writing.removeEventListener('drop', onDrop)
      writing.removeEventListener('dragover', stop)
    }
  }, [])

  // 作品被删或被撤销掉时收起编辑器,不留空壳
  React.useEffect(() => { if (!getDesk().state?.works?.some(row => row.id === work.id)) closeWork() })

  const ids = { itemIds: work.sourceItemIds ?? [], capsuleIds: work.sourceCapsuleIds ?? [], workId: work.id }
  // 会话指针只存了 id,没有时间戳与次数:最近的排在最后(link_work_session 只追加),
  // 所以倒序就是「按时间倒序」。
  const sessionIds = (work.sessionIds ?? []).filter(id => typeof id === 'string' && id)

  const continueItems = () => [
    ...[...sessionIds].reverse().map((id, index) => ({
      label: index === 0 ? t('回到上次对话') : t('回到更早的对话 {n}', { n: index + 1 }),
      icon: 'clock',
      onSelect: () => openExistingSession(id, ids),
    })),
    { label: t('新建对话'), icon: 'plus', onSelect: () => openWritingSession(ids) },
  ]

  const continueMenu = (event) => openMenuAt(event, continueItems(), 'end')

  const remove = async () => {
    // 删掉的作品不该再补写一次稿子
    closingRef.current = true
    setModal(null)
    closeWork()
    await deleteWork(work.id)
  }

  const words = textLength(draft.article)
  const saveState = conflict ? 'conflict' : saving ? 'saving' : dirty ? 'dirty' : 'saved'
  const sources = work.sourceSnapshot ?? []
  const publishable = Boolean(draft.article.trim())

  return (
    <div className={`md-work-editor ${wide ? 'is-wide' : 'is-narrow'}`} role="dialog" aria-modal="true" aria-label={t('作品编辑器')} ref={rootRef}>
      <WorkHead saveState={saveState} canSave={dirty && !saving && !conflict} publishable={publishable}
        themeName={t(templateOf(draft.themeId).name)}
        onSave={() => save()} onBack={close}
        onSources={() => setModal('sources')} onDelete={() => setModal('delete')}
        onTheme={() => setModal('template')} onContinue={continueMenu}
        onPublish={() => setModal('publish')} />
      {conflict ? (
        <div className="md-work-conflict" role="alert">
          <Icon name="spark" size={13} />
          <span>{conflict.message ?? t('这篇作品在别处更新过')}</span>
          <span className="md-grow" />
          {/* 两条路各写清代价,破坏性那条不做主按钮(ADR 0024) */}
          <button type="button" className="md-btn is-small" onClick={() => {
            const latest = (getDesk().state?.works ?? []).find(row => row.id === work.id)
            setDraft(fieldsOf(latest ?? work, themeOf(latest ?? work, settings), settings))
            setRev(latest?.current?.rev ?? rev)
            setDirty(false)
            setConflict(null)
          }}>{t('载入新版（丢掉我这边的改动）')}</button>
          <button type="button" className="md-btn is-small" onClick={() => { setConflict(null); save({ force: true }) }}>
            {t('保留我的（覆盖会话刚写的）')}
          </button>
        </div>
      ) : null}
      <div className="md-work-editor-body">
        <section className={`md-work-editor-writing ${!wide && stage === 'preview' ? 'is-hidden' : ''}`}>
          <ArticleInfo draft={draft} onTitle={value => update('title', value)}
            onCoverOpen={() => setModal('cover')} onCoverPick={() => coverFileRef.current?.click()} />
          <FormatBar editorRef={editorRef}>
            <div className="is-hidden-wide">
              <Segmented value={stage} onChange={setStage} label={t('编辑与预览')}
                options={[{ value: 'edit', label: t('编辑') }, { value: 'preview', label: t('预览') }]} />
            </div>
          </FormatBar>
          <MarkdownEditorPane ref={editorRef} className="md-work-editor-article-pane"
            mode={wide ? 'source' : 'rich'} minHeight={0}
            value={draft.article} ariaLabel={t('正文')} placeholder={t('正文从这儿开始……也可以先让 AI 起草')}
            onChange={value => update('article', value)} />
        </section>
        <PreviewPane markdown={draft.article} theme={draft.themeId} shape={shape}
          hidden={!wide && stage === 'edit'} stage={stage} onStage={setStage} onShape={setShape}
          onBodyReady={setPreviewBody}
          title={draft.title} accountName={draft.accountName} avatar={settings.accountAvatar}
          onAccountName={value => update('accountName', value)} />
      </div>
      <WorkFoot words={words} />
      {modal === 'publish' ? <PublishDialog work={work} draft={draft} flush={save} onClose={() => setModal(null)} onDistill={distillThis} /> : null}
      {modal === 'cover' ? (
        <CoverDialog cover={draft.cover} coverText={draft.coverText} onUpload={uploadCover} onClose={() => setModal(null)}
          onCommit={({ src, text, crops }) => {
            update('cover', { src, crops })
            update('coverText', text)
            setModal(null)
          }} />
      ) : null}
      {modal === 'template' ? <TemplateDialog value={draft.themeId} onPick={chooseTheme} onClose={() => setModal(null)} /> : null}
      {modal === 'sources' ? (
        <Dialog title={t('来源')} onClose={() => setModal(null)}>
          <div className="md-form">
            {sources.length ? (
              <ul className="md-work-source-list">
                {sources.map(source => (
                  <li key={source.itemId}>
                    <span className="md-work-source">{source.title || t('（无标题）')}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="md-muted">{t('这篇没有登记来源。')}</p>}
          </div>
        </Dialog>
      ) : null}
      {modal === 'delete' ? (
        <Dialog title={t('删除作品')} onClose={() => setModal(null)}>
          <div className="md-form">
            <p>{t('删除《{title}》？来源素材会留着，还能再成稿。', { title: draft.title || workTitle(work) || t('（无标题）') })}</p>
            <div className="md-form-foot">
              <span className="md-grow" />
              <button type="button" className="md-btn" onClick={() => setModal(null)}>{t('取消')}</button>
              <button type="button" className="md-btn is-danger" onClick={remove}>{t('删除作品')}</button>
            </div>
          </div>
        </Dialog>
      ) : null}
      <input ref={coverFileRef} type="file" accept="image/*" hidden
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) takeCover(file)
        }} />
    </div>
  )
}

export function WorkEditor() {
  const open = useDesk(s => Boolean(s.workId))
  const work = useDesk(s => (s.state?.works ?? EMPTY_LIST).find(row => row.id === s.workId))
  if (!open || !work) return null
  return <WorkPane key={work.id} work={work} />
}
