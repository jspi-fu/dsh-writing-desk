import React from 'react'
import { BRIDGE_ADAPTERS, MAX_DISPATCH_TARGETS, limitsForTarget } from '../src/platforms.js'
import { draftIds, draftLabel, draftOf, draftSessionIds, draftStatus, GENERAL_DRAFT, workTitle } from '../src/work.js'
import { closeWork, createWorkVariant, dispatchPublish, EMPTY_LIST, fetchDispatchTargets, getDesk, saveWorkFields, setDesk, setWorkFlush, toast, uploadFile, useDesk } from './desk.js'
import { plural, t, useLang } from './i18n.js'
import { Dialog, Icon, IconButton, Segmented, openMenuAt, useEscapeLayer } from './ui.jsx'
import { absoluteUrl, fmtWhen, textLength } from './util.js'
import { MarkdownEditorPane } from './md-cm.jsx'
import { openWorkDraft } from './work-save.js'
import { createWorkScroll } from './scroll-sync.js'
import { DEFAULT_TEMPLATE_ID, TEMPLATES, renderPage, renderInline, renderNeutralPage, renderThumb, templateOf } from './template.js'
import { COVER_RATIOS, fitCrop, normalizeCrop, normalizeCrops, resizeCrop, shiftCrop } from './cover-crop.js'
import { platformCatalog } from '../src/platform-catalog.js'
import { AVATAR_URI } from './avatar.js'
import { checkPublishImages, inspectDraftLimits, publishImageKey } from './publish-check.js'
import { acceptDispatchGroup, beginDispatch, canQueueDispatch, isOutstanding, observeDispatchReceipts } from './dispatch-progress.js'
import { dispatchDraftGroups, draftImageCount, draftStyleChanged, draftStyleName, inspectTargetImages, platformTargetRows, switchWorkDraft } from './variant-client.js'
import { openExistingSession, openReviewSession, openRewriteSession, openSelectionSession, openWritingSession } from './session-link.js'
import { startProduce } from './produce.js'
import { DeleteWorkDialog } from './content.jsx'

const WIDE_AT = 900
const SAVE_LABEL = { saved: '已保存', saving: '保存中…', dirty: '未保存', conflict: '有冲突', error: '未保存，重试' }

const INTENT_LABEL = {
  purpose: '发布目的', audience: '受众场景', judgment: '一句话核心判断', mustKeep: '必须保留的素材金句',
  boundary: '争议边界', evidence: '证据尺度', platform: '发布目标', notDo: '明确不做',
}
const INTENT_ORDER = Object.keys(INTENT_LABEL)
const SEVERITY_RANK = { P0: 0, P1: 1, P2: 2 }

function reviewFindings(review) {
  const findings = Array.isArray(review?.findings) ? review.findings.filter(row => row && typeof row === 'object') : []
  return findings
    .map((row, i) => ({ row, i }))
    .sort((a, b) => (SEVERITY_RANK[a.row.severity] ?? 9) - (SEVERITY_RANK[b.row.severity] ?? 9) || a.i - b.i)
}

function IntentDialog({ intent, name, onClose, onSession }) {
  const confirmed = intent?.status === 'confirmed'
  const rows = INTENT_ORDER.map(key => [t(INTENT_LABEL[key]), intent?.[key]]).filter(([, value]) => {
    const text = Array.isArray(value) ? value.join(' ') : value
    return typeof text === 'string' ? text.trim() : Boolean(text)
  })
  return (
    <Dialog title={`${name} · ${t('意图单')}`} onClose={onClose}>
      <div className="md-form md-intent-form">
        <p className={`md-work-review-state ${confirmed ? 'is-ok' : 'is-wait'}`} role="status">
          <span className={`md-dot ${confirmed ? 'is-ok' : ''}`} aria-hidden="true" />
          {confirmed ? t('已确认') : t('待确认·回创作会话里改')}
        </p>
        {rows.length ? rows.map(([label, value]) => (
          <div key={label} className="md-work-review-field">
            <span>{label}</span>
            <p>{Array.isArray(value) ? value.join('、') : String(value)}</p>
          </div>
        )) : <p className="md-muted">{t('会话还没有写回意图单。')}</p>}
        <div className="md-form-foot">
          <span className="md-grow" />
          <button type="button" className="md-btn" onClick={onSession}>{t('在会话里改意图')}</button>
        </div>
      </div>
    </Dialog>
  )
}

function ReviewDialog({ work, draftId, name, latest, onClose, onSession }) {
  const latestState = useDesk(s => (s.state?.works ?? EMPTY_LIST).find(row => row.id === work.id))
  const current = draftOf(latestState ?? latest, draftId)
  const review = current?.review
  const stale = draftStatus(latestState ?? latest, draftId).reviewStale
  const findings = React.useMemo(() => reviewFindings(review), [review])
  const [picks, setPicks] = React.useState(() => new Set())
  const [busy, setBusy] = React.useState(false)
  const latestRef = React.useRef(null)
  latestRef.current = latestState ?? latest
  const toggle = i => setPicks(current => {
    const next = new Set(current)
    if (next.has(i)) next.delete(i)
    else next.add(i)
    return next
  })
  const send = async (mode) => {
    const workNow = latestRef.current
    if (!workNow) return
    const ordered = findings.filter(({ i }) => picks.has(i))
    setBusy(true)
    try {
      const sessionId = mode === 'existing' ? draftSessionIds(workNow, draftId).at(-1) : null
      if (await openReviewSession(work.id, ordered, sessionId, draftId)) onClose()
    } finally {
      setBusy(false)
    }
  }
  const sessions = draftSessionIds(latestState ?? latest, draftId)
  return (
    <Dialog title={`${name} · ${t('审读报告')}`} onClose={onClose} className="md-review-dialog">
      <div className="md-form md-review-form">
        {stale ? <p className="md-muted" role="status">{t('正文已更新，这份报告需要重新审读。')}</p> : null}
        {findings.length ? findings.map(({ row, i }) => (
          <label key={i} className={`md-work-review-row ${picks.has(i) ? 'is-on' : ''}`}>
            <input type="checkbox" checked={picks.has(i)} onChange={() => toggle(i)} />
            <span className="md-work-review-meta">
              <b className={`md-work-review-sev is-${row.severity ?? 'P0'}`}>{row.severity || 'P0'}</b>
              {row.axis ? <i>{row.axis === 'intent' ? t('Intent 轴') : t('Standards 轴')}</i> : null}
              {row.location ? <em>{row.location}</em> : null}
            </span>
            <span className="md-work-review-text">
              {row.quote ? <q>{row.quote}</q> : null}
              {row.suggestion ? <p>{row.suggestion}</p> : null}
            </span>
          </label>
        )) : (
          <div className="md-work-review-empty">
            <p className="md-muted">{t('还没有审读报告。先让会话写完初稿，它会带着发现来。')}</p>
            <button type="button" className="md-btn is-primary" onClick={onSession}>{t('去会话审读')}</button>
          </div>
        )}
        {findings.length ? (
          <div className="md-work-review-actions">
            {sessions.length ? (
              <button type="button" className="md-btn" disabled={busy || !picks.size}
                onClick={() => send('existing')}>{t('回到上次对话处理')}</button>
            ) : null}
            <button type="button" className="md-btn is-primary" disabled={busy || !picks.size}
              onClick={() => send('new')}>{t('交给会话处理')}</button>
          </div>
        ) : null}
      </div>
    </Dialog>
  )
}


function draftChoiceLabel(draftId, targets) {
  return draftId === GENERAL_DRAFT ? t('通用稿') : t('{draft}稿', { draft: t(draftLabel(draftId, targets)) })
}

function rewriteButtonLabel(picked, rows) {
  if (!picked.length) return t('选择平台后改写')
  if (picked.length > 1) return t('改写 {n} 份平台稿', { n: picked.length })
  const row = rows.find(entry => entry.id === picked[0])
  return t('改写{name}稿', { name: t(row?.name ?? picked[0]) })
}

function RewriteTargetsDialog({ work, targets, state, knownSites, sourceDraftId, onStart, onClose }) {
  const rows = platformTargetRows(targets, state, knownSites).filter(row => row.state !== 'hidden')
  const [picked, setPicked] = React.useState(() => rows.filter(row => draftOf(work, row.id)).map(row => row.id))
  const [busy, setBusy] = React.useState(false)
  const [newSession, setNewSession] = React.useState(false)
  const sessions = draftSessionIds(work, sourceDraftId)
  const toggle = id => setPicked(current => current.includes(id) ? current.filter(row => row !== id) : [...current, id])
  const start = async () => {
    if (busy || !picked.length) return
    setBusy(true)
    try { await onStart(picked, { newSession }) }
    finally { setBusy(false) }
  }
  return <Dialog title={t('按平台改写')} onClose={onClose} width={560}>
    <div className="md-form md-work-rewrite-form">
      <p className="md-muted">{t('从「{draft}」改写到所选平台；已有平台稿会被重写。', { draft: draftChoiceLabel(sourceDraftId, targets) })}</p>
      <div className="md-work-rewrite-targets" role="group" aria-label={t('改写目标')}>
        {rows.map(row => {
          const existing = Boolean(draftOf(work, row.id))
          return <button type="button" key={row.id} className={'md-work-rewrite-target ' + (picked.includes(row.id) ? 'is-on' : '')}
            aria-pressed={picked.includes(row.id)} disabled={busy} onClick={() => toggle(row.id)}>
            <span className="md-work-rewrite-name">{t(row.name)}</span>
            <span className="md-work-rewrite-style">{row.styleName || t('默认文风')}</span>
            <span className={'md-work-rewrite-state ' + (existing ? 'is-rewrite' : 'is-new')}>{existing ? t('将重写现有稿') : t('新建稿')}</span>
          </button>
        })}
      </div>
      {!rows.length ? <p className="md-muted">{t('没有可改写的平台。')}</p> : null}
      {sessions.length ? <label className="md-work-rewrite-session">
        <input type="checkbox" checked={newSession} onChange={event => setNewSession(event.target.checked)} />
        <span>{t('在新会话里改写')}</span>
      </label> : null}
      <div className="md-form-foot">
        <span className="md-muted">{t('已选 {n} 个平台', { n: picked.length })}</span>
        <span className="md-grow" />
        <button type="button" className="md-btn is-primary" disabled={busy || !picked.length} onClick={start}>{rewriteButtonLabel(picked, rows)}</button>
      </div>
    </div>
  </Dialog>
}

function BlankDraftDialog({ work, targets, state, knownSites, onCreate, onClose }) {
  const rows = platformTargetRows(targets, state, knownSites)
    .filter(row => row.state !== 'hidden' && !draftOf(work, row.id))
  const [targetId, setTargetId] = React.useState(rows[0]?.id ?? '')
  const [busy, setBusy] = React.useState(false)
  const create = async () => {
    if (busy || !targetId) return
    setBusy(true)
    try { await onCreate(targetId) }
    finally { setBusy(false) }
  }
  return <Dialog title={t('新建平台稿')} onClose={onClose}>
    <div className="md-form">
      <p className="md-muted">{t('空白稿只记录来源，不带正文；写正文可以在会话里进行。')}</p>
      <div className="md-dispatch-picks" role="group" aria-label={t('选择平台')}>
        {rows.map(row => <button type="button" key={row.id}
          className={'md-chip ' + (row.id === targetId ? 'is-active' : '')} aria-pressed={row.id === targetId}
          disabled={busy} onClick={() => setTargetId(row.id)}>{t(row.name)}</button>)}
      </div>
      {!rows.length ? <p className="md-muted">{t('每个平台已经有一份稿件。')}</p> : null}
      <div className="md-form-foot">
        <span className="md-grow" />
        <button type="button" className="md-btn" onClick={onClose}>{t('取消')}</button>
        <button type="button" className="md-btn is-primary" disabled={busy || !targetId} onClick={create}>{t('新建平台稿')}</button>
      </div>
    </div>
  </Dialog>
}

function DraftBar({ work, draftId, targets, state, disabled, onChange, onCreate, onRewriteTargets }) {
  const rows = platformTargetRows(targets, state, state?.knownSites, draftIds(work))
  const current = rows.find(row => row.id === draftId)
  const loggedOut = draftId !== GENERAL_DRAFT && Boolean(current && current.state !== 'ready')
  const status = draftStatus(work, draftId)
  const items = draftIds(work).map(id => {
    const row = rows.find(entry => entry.id === id)
    const suffix = id !== GENERAL_DRAFT && row && row.state !== 'ready' ? ` · ${t('未登录')}` : ''
    return {
      label: `${draftChoiceLabel(id, rows)} · ${draftStyleName(state, id) || t('默认文风')}${suffix}`,
      icon: draftStatus(work, id).hasArticle ? 'check' : undefined,
      onSelect: () => onChange(id),
    }
  })
  items.push({ label: t('新建平台稿'), icon: 'plus', onSelect: onCreate })
  items.push({ label: t('多平台改写'), icon: 'branch', disabled: loggedOut, onSelect: onRewriteTargets })
  const open = event => openMenuAt(event, items, 'start')
  return <button type="button" className="md-work-draft-select" aria-label={t('选择稿件')} aria-haspopup="menu"
    disabled={disabled} onClick={open}>
    <span className={'md-work-draft-dot ' + (status.hasArticle ? 'is-on' : '')} aria-hidden="true" />
    <span className="md-work-draft-name">{draftChoiceLabel(draftId, rows)}{loggedOut ? ` · ${t('未登录')}` : ''}</span>
    <span className="md-work-draft-style">{draftStyleName(state, draftId) || t('默认文风')}</span>
    <Icon name="chevD" size={12} />
  </button>
}

function DraftNotices({ work, draftId, targets, state, disabled, onRewrite }) {
  const source = work.variants?.[draftId]?.source
  const status = draftStatus(work, draftId)
  const styleChanged = draftStyleChanged(work, draftId, state)
  if (!status.sourceChanged && !styleChanged) return null
  return <div className="md-work-draft-notices">
    {status.sourceChanged ? (
      <p className="md-work-draft-notice" role="status">
        <Icon name="refresh" size={13} />
        <span>{t('来源「{draft}」已更新', { draft: t(draftLabel(source.draftId, targets)) })}</span>
        <button type="button" disabled={disabled} onClick={() => onRewrite('source')}>{t('按最新来源改写')}</button>
      </p>
    ) : null}
    {styleChanged ? (
      <p className="md-work-draft-notice" role="status">
        <Icon name="palette" size={13} />
        <span>{t('平台文风已改为《{name}》', { name: draftStyleName(state, draftId) })}</span>
        <button type="button" disabled={disabled} onClick={() => onRewrite('voice')}>{t('按新文风改写')}</button>
      </p>
    ) : null}
  </div>
}

const HEADING_STRIP = /^#{1,6}\s+/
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

function fieldsOf(work, draftId, settings) {
  const current = draftOf(work, draftId) ?? {}
  return {
    title: current.title ?? (draftId === GENERAL_DRAFT ? workTitle(work) : '') ?? '',
    coverText: current.coverText ?? '',
    digest: current.digest ?? '',
    article: current.article ?? '',
    tags: Array.isArray(current.tags) ? [...current.tags] : [],
    cover: current.cover ?? null,
    themeId: templateOf(current.themeId || settings?.defaultTheme || DEFAULT_TEMPLATE_ID).id,
    accountName: current.accountName ?? settings?.accountName ?? '',
  }
}

const saveNotices = new WeakMap()

function clearSaveNotice(id) {
  if (saveNotices.get(getDesk().toast) === id) setDesk({ toast: null })
}
async function writeDraft(id, fields) {
  const result = await saveWorkFields(id, fields)
  const desk = getDesk()
  if (result.ok) clearSaveNotice(id)
  else if (desk.workId !== id || !result.conflict) {
    const title = fields.title || workTitle(desk.state?.works?.find(row => row.id === id)) || t('（无标题）')
    toast(desk.workId === id ? result.message : t('《{title}》未保存，重新打开作品可恢复末稿。', { title }), { error: true })
    saveNotices.set(getDesk().toast, id)
  }
  return result
}

function DispatchList({ progress, dispatches, labelOf, onRetry, busy }) {
  const active = new Map(progress.map(row => [row.platform, row]))
  const latest = new Map(dispatches.map(row => [row.platform, row]))
  const history = dispatches.filter(row => !row.operationId || row.operationId !== active.get(row.platform)?.operationId)
  const result = (row, key, retryable) => (
    <li key={key} data-platform={row.platform} data-status={row.ok ? 'succeeded' : 'failed'}>
      <span className={`md-dot ${row.ok ? 'is-ok' : 'is-fail'}`} aria-hidden="true" />
      <span className="md-dispatch-platform">{t(row.label ?? labelOf(row.platform))}</span>
      {row.ok && <span className="md-muted">{t('已到草稿箱')}</span>}
      {row.url && <a href={row.url} target="_blank" rel="noreferrer">{t('打开草稿')}</a>}
      {!row.ok && <span className="md-dispatch-error">{row.error || t('发布失败')}</span>}
      {row.ok && row.warning && <span className="md-muted">{row.warning}</span>}
      {!row.ok && retryable && <button type="button" className="md-dispatch-retry" disabled={busy} onClick={() => onRetry(row.platform)}>{t('重试')}</button>}
      <time>{fmtWhen(row.at)}</time>
    </li>
  )
  return <>
    {progress.length > 0 && <div role="status" aria-atomic="false">
      <span className="md-dispatch-group-title">{t('本次发布')}</span>
      <ul className="md-dispatch-list md-dispatch-progress" aria-label={t('本次发布')}>
        {progress.map(row => row.receipt ? result(row.receipt, row.platform, true) : (
          <li key={row.platform} data-platform={row.platform} data-status={row.status}>
            <span className="md-dot" aria-hidden="true" />
            <span className="md-dispatch-platform">{t(labelOf(row.platform))}</span>
            <span className="md-muted">{row.status === 'submitting' ? t('正在提交') : row.status === 'pending' ? t('等待平台回执') : row.status === 'not-queued' ? t('未入队，目标已变更') : t('提交未确认，请先核对')}</span>
          </li>
        ))}
      </ul>
    </div>}
    {history.length > 0 && <div>
      <span className="md-dispatch-group-title">{t('发布记录')}</span>
      <ul className="md-dispatch-list md-dispatch-history" aria-label={t('发布记录')}>
        {history.map((row, index) => result(row, `${row.platform}-${index}`, !active.has(row.platform) && latest.get(row.platform) === row))}
      </ul>
    </div>}
  </>
}

const publishDrafts = new Map()

function seedPublishDraft(work, draftId) {
  const memory = publishDrafts.get(work.id)
  const platformDrafts = draftIds(work).filter(id => id !== GENERAL_DRAFT)
  const current = draftId !== GENERAL_DRAFT && draftOf(work, draftId) ? [draftId] : []
  if (!memory) return { picks: current, overrides: {} }
  const fresh = platformDrafts.filter(id => !(memory.knownDrafts ?? []).includes(id))
  const overrides = { ...memory.overrides }
  for (const id of fresh) if (overrides[id] === GENERAL_DRAFT) delete overrides[id]
  return { picks: [...new Set([...memory.picks, ...fresh, ...current])], overrides }
}

function rememberPublishDraft(work, picks, overrides) {
  publishDrafts.set(work.id, {
    picks: [...picks],
    overrides: { ...overrides },
    knownDrafts: draftIds(work).filter(id => id !== GENERAL_DRAFT),
  })
}

function PublishDialog({ work, draftId, draft, targets, state, flush, busy, setBusy, progress, setProgress, onClose, onDistill }) {
  const [picks, setPicks] = React.useState(() => seedPublishDraft(work, draftId).picks)
  const [overrides, setOverrides] = React.useState(() => seedPublishDraft(work, draftId).overrides)
  const [showMore, setShowMore] = React.useState(false)
  const dispatches = work.publication?.dispatches ?? EMPTY_LIST
  const firstPublish = React.useRef(work.publication?.status !== 'published')
  const publishedNow = work.publication?.status === 'published'

  React.useEffect(() => { rememberPublishDraft(work, picks, overrides) }, [])

  const remember = (nextPicks, nextOverrides) => rememberPublishDraft(work, nextPicks, nextOverrides)
  const toggle = (id) => {
    const next = picks.includes(id) ? picks.filter(row => row !== id) : [...picks, id]
    setPicks(next)
    remember(next, overrides)
  }
  const setOverride = (targetId, value) => {
    const next = { ...overrides }
    if (value === null) delete next[targetId]
    else next[targetId] = value
    setOverrides(next)
    remember(picks, next)
  }

  const planned = dispatchDraftGroups(work, picks, overrides, { draftId, fields: draft })
  const imageKey = JSON.stringify(planned.map(group => [group.draftId, publishImageKey(group.snapshot)]))
  const [attempt, recheck] = React.useReducer(n => n + 1, 0)
  const [verified, setVerified] = React.useState(null)
  React.useEffect(() => {
    const controller = new AbortController()
    Promise.all(JSON.parse(imageKey).map(async ([id, key]) => [id, await checkPublishImages(JSON.parse(key), controller.signal)]))
      .then(rows => { if (!controller.signal.aborted) setVerified({ key: imageKey, attempt, results: new Map(rows) }) })
    return () => controller.abort()
  }, [imageKey, attempt])
  const labelOf = id => BRIDGE_ADAPTERS[id] ?? targets?.cms?.find(site => site.id === id)?.name ?? id
  const targetChecks = (snapshot, targetId, verifiedImages) => [
    ...inspectDraftLimits(snapshot, limitsForTarget(targetId, targets)),
    ...inspectTargetImages(snapshot, verifiedImages),
  ]
  const checkItems = planned.flatMap(group => group.platforms.flatMap(targetId =>
    targetChecks(group.snapshot, targetId, verified?.key === imageKey && verified.attempt === attempt ? verified.results.get(group.draftId) : undefined)
      .map(row => ({ ...row, key: `${targetId}:${row.key}`, text: `${t(labelOf(targetId))} · ${t(draftChoiceLabel(group.draftId, targets))}：${row.text}` }))))
  const blockers = checkItems.filter(row => row.level === 'blocker')
  const blocked = blockers.length > 0
  const dispatch = async (platforms, retrying = false) => {
    if (!canQueueDispatch(progress, platforms) || busy) return
    setBusy(true)
    try {
      const flushed = await flush()
      if (!flushed?.ok) {
        if (flushed?.conflict) onClose()
        return
      }
      const savedWork = getDesk().state?.works?.find(row => row.id === work.id)
      if (!savedWork) return
      const groups = dispatchDraftGroups(savedWork, platforms, overrides)
      for (const group of groups) {
        const checked = await checkPublishImages(JSON.parse(publishImageKey(group.snapshot)))
        for (const targetId of group.platforms) {
          const failure = targetChecks(group.snapshot, targetId, checked).find(row => row.level === 'blocker')
          if (failure) {
            toast(`${t(labelOf(targetId))}：${failure.text}`, { error: true })
            return
          }
        }
      }
      setProgress(rows => beginDispatch(rows, platforms, retrying))
      setPicks(rows => {
        const next = rows.filter(id => !platforms.includes(id))
        remember(next, overrides)
        return next
      })
      const results = []
      for (const group of groups) {
        const fields = group.snapshot
        const extras = {
          cover: fields.cover?.src ?? null,
          digest: (fields.digest ?? '').trim(),
          coverCrops: fields.cover?.crops ?? null,
        }
        const html = group.format === 'html' ? renderInline(fields.article, fields.themeId) : undefined
        const response = await dispatchPublish(work.id, group.platforms, html, fields, extras, group.draftId)
        setProgress(rows => acceptDispatchGroup(rows, group.platforms, response))
        results.push(response)
      }
      if (results.every(response => typeof response?.operationId === 'string' && response.operationId.trim())) toast(t('发布任务已发出，正在等待平台回执'))
    } finally {
      setBusy(false)
    }
  }
  const send = () => dispatch(picks)
  const retry = (platform) => dispatch([platform], true)
  const writePlatformDraft = async (targetId) => {
    if (busy) return
    remember(picks, overrides)
    setBusy(true)
    try {
      const flushed = await flush()
      if (!flushed?.ok) {
        if (flushed?.conflict) onClose()
        return
      }
      if (await startProduce({ workId: work.id, targets: [targetId], sourceDraftId: draftId })) onClose()
    } finally {
      setBusy(false)
    }
  }
  const outstanding = new Set(progress.filter(isOutstanding).map(row => row.platform))
  const atLimit = outstanding.size + picks.length >= MAX_DISPATCH_TARGETS

  const catalog = platformCatalog({ targets, styles: state?.styles, siteIcons: state?.siteIcons, knownSites: state?.knownSites })
  const targetRow = row => ({ id: row.id, label: row.name, kind: row.kind === 'platform' ? 'dsl' : 'cms' })
  const visibleRows = catalog.filter(row => row.state !== 'hidden')
  const mainTargets = visibleRows.filter(row => row.canPublish).map(targetRow)
  const moreTargets = visibleRows.filter(row => !row.canPublish).map(row => ({ ...targetRow(row), disabled: true }))

  const chip = (target) => {
    const limited = !picks.includes(target.id) && atLimit
    const disabled = target.disabled || busy || outstanding.has(target.id) || limited
    const reason = target.disabled
      ? (target.kind === 'cms' ? t('站点未连接,请在扩展账号页检查') : t('平台未登录,请在扩展账号页登录'))
      : busy ? t('正在提交')
        : outstanding.has(target.id) ? t('等待平台回执')
          : limited ? t('最多同时发布 {n} 个目标（含待确认）', { n: MAX_DISPATCH_TARGETS }) : undefined
    return (
      <button type="button" key={target.id}
        className={`md-chip ${picks.includes(target.id) ? 'is-active' : ''}`}
        aria-pressed={picks.includes(target.id)} aria-disabled={disabled || undefined}
        data-tooltip={reason}
        onClick={() => { if (!disabled) toggle(target.id) }}>
        <span>{t(target.label)}</span>
      </button>
    )
  }

  return (
    <Dialog title={t('发布')} onClose={onClose}>
      <div className="md-form">
        <div className="md-field">
          <span>{t('发布到以下平台')}</span>
          {targets === undefined ? (
            <p className="md-muted md-publish-waiting" role="status">{t('正在读取发布目标…')}</p>
          ) : (
            <>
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
              {planned.length ? (
                <div className="md-publish-draft-groups" role="group" aria-label={t('发布到以下平台')}>
                  {planned.map(group => (
                    <div key={`${group.draftId}:${group.format}`} className="md-publish-draft">
                      <div className="md-publish-draft-head">
                        <strong>{draftChoiceLabel(group.draftId, targets)}</strong>
                        <span>{draftStyleName(state, group.draftId) || t('默认文风')}</span>
                      </div>
                      <div className="md-publish-draft-targets">
                        {group.platforms.map(targetId => {
                          const platformDraft = draftOf(work, targetId)
                          const usingGeneral = group.draftId === GENERAL_DRAFT
                          return (
                            <span key={targetId} className="md-publish-draft-target">
                              <span>{t(labelOf(targetId))}</span>
                              {usingGeneral && targetId === 'weixin' ? <small className="md-publish-format-note">{t('将按所选模板转公众号排版')}</small> : null}
                              {platformDraft ? (
                                <button type="button" className="md-publish-inline" disabled={busy}
                                  onClick={() => setOverride(targetId, usingGeneral ? null : GENERAL_DRAFT)}>
                                  {usingGeneral ? t('改回平台稿') : t('改用通用稿')}
                                </button>
                              ) : (
                                <button type="button" className="md-publish-inline" disabled={busy} onClick={() => writePlatformDraft(targetId)}>
                                  {t('写平台稿')}
                                </button>
                              )}
                            </span>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          )}
          {atLimit && <small className="md-muted">{t('最多同时发布 {n} 个目标（含待确认）', { n: MAX_DISPATCH_TARGETS })}</small>}
          <div className="md-dispatch-send">
            <button type="button" className="md-btn is-small is-primary" onClick={send}
              disabled={busy || !canQueueDispatch(progress, picks) || blocked}>{busy ? t('发布中…') : t('发布')}</button>
            {verified?.key === imageKey && blockers.some(row => /:(?:broken-image|images-unverified)$/.test(row.key)) && (
              <IconButton icon="refresh" label={t('重新检查配图')} onClick={recheck} disabled={busy} />
            )}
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
          <DispatchList progress={progress} dispatches={dispatches} labelOf={labelOf} onRetry={retry} busy={busy || outstanding.size >= MAX_DISPATCH_TARGETS} />
          {firstPublish.current && publishedNow ? (
            <button type="button" className="md-link-btn md-publish-distill" onClick={onDistill}>{t('去提炼这篇的腔调')}</button>
          ) : null}
        </div>
      </div>
    </Dialog>
  )
}

function WorkHead({ saveState, canSave, publishable, themeName, children, onSave, onBack, onSources, onDelete, onTheme, onContinue, onPublish }) {
  return (
    <header className="md-work-editor-head">
      <IconButton icon="chevL" label={t('返回')} onClick={onBack} className="md-work-editor-back" />
      <span className="md-grow" />
      <button type="button" className={`md-work-editor-save is-${saveState}`} role="status" aria-live="polite"
        aria-label={saveState === 'error' ? t('未保存，重试') : t('保存')} onClick={onSave} disabled={!canSave}>{t(SAVE_LABEL[saveState])}</button>
      {children}
      {themeName ? <button type="button" className="md-work-editor-theme" onClick={onTheme}
        aria-haspopup="dialog" data-tooltip={t('排版风格')}>
        <Icon name="palette" size={14} />
        <span>{themeName}</span>
        <Icon name="chevD" size={12} />
      </button> : null}
      <IconButton icon="link" label={t('来源')} onClick={onSources} className="md-work-editor-sources" />
      <IconButton icon="trash" label={t('删除作品')} tone="danger" onClick={onDelete} className="md-work-editor-remove" />
      <button type="button" className="md-work-editor-continue" onClick={onContinue} aria-haspopup="menu">
        <Icon name="spark" size={13} />
        <span>{t('交给会话')}</span>
      </button>
      <button type="button" className="md-btn is-small is-primary md-work-editor-publish"
        onClick={() => { if (publishable) onPublish() }} aria-disabled={!publishable} data-tooltip={publishable ? undefined : t('先写正文再发布')}>
        <Icon name="send" size={13} />{t('发布')}
      </button>
    </header>
  )
}

function ArticleInfo({ draft, intent, review, reviewStale, sourceLabel, onTitle, onCoverOpen, onIntent, onReview }) {
  const cover = draft.cover?.src
  const findings = reviewFindings(review)
  return (
    <div className="md-work-article-info">
      <input className="md-work-article-title" value={draft.title} aria-label={t('标题')} placeholder={t('（无标题）')}
        onChange={event => onTitle(event.target.value)} />
      <span className="md-grow" />
      {sourceLabel ? <span className="md-work-article-source">{t('来源：{draft}', { draft: sourceLabel })}</span> : null}
      {intent ? (
        <button type="button" className={`md-work-info-chip ${intent.status === 'confirmed' ? '' : 'is-wait'}`}
          onClick={onIntent}>
          <Icon name="compass" size={13} />
          <span>{t('意图单')}</span>
          {intent.status !== 'confirmed' ? <i className="md-work-info-dot" aria-hidden="true" /> : null}
        </button>
      ) : null}
      <button type="button" className="md-work-info-chip" onClick={onReview}>
        <Icon name="quote" size={13} />
        <span>{reviewStale ? t('审读已过期') : findings.length ? t('{n} 条审读发现', { n: findings.length }) : t('审读')}</span>
      </button>
      <button type="button" className={`md-work-cover ${cover ? 'is-set' : 'is-empty'}`}
        aria-label={cover ? t('预览封面') : t('加封面')} data-tooltip={cover ? t('预览封面') : undefined}
        onClick={onCoverOpen}>
        {cover ? <img src={cover} alt="" draggable={false} /> : <Icon name="image" size={15} />}
        {cover ? null : <span>{t('加封面')}</span>}
      </button>
    </div>
  )
}

function WorkTags({ value, max, onChange }) {
  const [draft, setDraft] = React.useState('')
  const tags = Array.isArray(value) ? value : []
  const add = raw => {
    const next = [...tags]
    for (const part of String(raw).split(/[,，、\s]+/)) {
      const tag = part.trim().replace(/^#/, '')
      if (!tag || next.includes(tag) || next.length >= max) continue
      next.push(tag)
    }
    if (next.length !== tags.length) onChange(next)
    setDraft('')
  }
  return (
    <div className="md-work-tags md-tagchips">
      {tags.map(tag => (
        <button type="button" key={tag} className="md-tagchip" onClick={() => onChange(tags.filter(row => row !== tag))} data-tooltip={t('移除标签')}>
          #{tag}<Icon name="close" size={10} />
        </button>
      ))}
      <input value={draft} disabled={tags.length >= max} placeholder={tags.length >= max ? t('标签够了，{n} 个上限', { n: max }) : t('写一个，回车；或用逗号分开')}
        onChange={event => setDraft(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' || event.key === ',' || event.key === '，') { event.preventDefault(); add(draft) } }}
        onBlur={() => { if (draft.trim()) add(draft) }} />
    </div>
  )
}

const STAGE_MAX_HEIGHT = 340
const HANDLES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']

const rectStyle = rect => ({
  left: `${rect.x1 * 100}%`, top: `${rect.y1 * 100}%`,
  width: `${(rect.x2 - rect.x1) * 100}%`, height: `${(rect.y2 - rect.y1) * 100}%`,
})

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

function CoverDialog({ cover, coverText, onUpload, onClose, onCommit }) {
  const [src, setSrc] = React.useState(cover?.src ?? '')
  const [text, setText] = React.useState(coverText ?? '')
  const [crops, setCrops] = React.useState(() => normalizeCrops(cover?.crops) ?? {})
  const [active, setActive] = React.useState(COVER_RATIOS[0].key)
  const [aspect, setAspect] = React.useState(null)
  const [size, setSize] = React.useState(() => Number(cover?.w) > 0 && Number(cover?.h) > 0 ? { w: cover.w, h: cover.h } : null)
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
      setSize(null)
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
    crops: src ? Object.fromEntries(COVER_RATIOS.map(row => [row.key, frames[row.key]])) : null,
    w: src ? size?.w ?? 0 : 0,
    h: src ? size?.h ?? 0 : 0,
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
          <button type="button" className="md-btn is-primary" onClick={commit}>{t('确定')}</button>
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
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setAspect(img.naturalWidth / img.naturalHeight)
                    setSize({ w: img.naturalWidth, h: img.naturalHeight })
                  }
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

function FormatBar({ editorRef, children }) {
  return (
    <div className="md-work-formatbar" role="toolbar" aria-label={t('格式工具')}>
      <div className="md-work-format-tools">
        {FORMAT_TOOLS.map(tool => (
          <button type="button" key={tool.id}
            className={`md-work-format ${tool.cls ?? ''}`}
            data-tooltip={t(tool.label)} aria-label={t(tool.label)}
            onMouseDown={event => event.preventDefault()}
            onClick={() => tool.run(editorRef.current)}>
            <Icon name={tool.icon} size={15} />
          </button>
        ))}
      </div>
      {children}
    </div>
  )
}

function SelectionSend({ editorRef, onSend }) {
  const [picked, setPicked] = React.useState('')
  const refresh = () => setPicked(String(editorRef.current?.selection?.() ?? '').trim())
  React.useEffect(() => {
    const host = editorRef.current?.pane
    if (!host) return undefined
    const onUp = () => refresh()
    const onKey = () => refresh()
    host.addEventListener('pointerup', onUp, true)
    host.addEventListener('keyup', onKey, true)
    return () => {
      host.removeEventListener('pointerup', onUp, true)
      host.removeEventListener('keyup', onKey, true)
    }
  }, [editorRef])
  if (!picked) return null
  return (
    <button type="button" className="md-work-selection-send" onMouseDown={event => event.preventDefault()}
      onClick={() => { onSend(picked); setPicked('') }}>
      <Icon name="spark" size={12} />
      <span>{t('交给会话')}</span>
    </button>
  )
}

function PreviewPane({ markdown, theme, shape, hidden, onShape, onDocumentReady, title, accountName, onAccountName, avatar, neutral, weixin }) {
  const avatarUri = avatar
    ? (/^images\//.test(avatar)
        ? absoluteUrl(`/writing-desk/files/${avatar.slice('images/'.length)}`)
        : absoluteUrl(avatar))
    : AVATAR_URI
  const [deferred, setDeferred] = React.useState(markdown)
  React.useEffect(() => {
    const timer = setTimeout(() => setDeferred(markdown), 150)
    return () => clearTimeout(timer)
  }, [markdown])
  const [headInfo, setHeadInfo] = React.useState(() => ({ title, accountName }))
  React.useEffect(() => {
    const timer = setTimeout(() => setHeadInfo({ title, accountName }), 150)
    return () => clearTimeout(timer)
  }, [title, accountName])
  const dateLabel = React.useMemo(
    () => {
      const now = new Date()
      const pad = n => String(n).padStart(2, '0')
      return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
    },
    [],
  )
  const srcDoc = React.useMemo(
    () => (neutral ? renderNeutralPage : renderPage)(deferred, theme, {
      resolveImage: src => /^images\//.test(src)
        ? absoluteUrl(`/writing-desk/files/${src.slice('images/'.length)}`)
        : src,
      title: headInfo.title,
      accountName: neutral ? '' : headInfo.accountName,
      dateText: dateLabel,
      avatarUri,
    }),
    [deferred, theme, headInfo, avatarUri, neutral],
  )
  const handleLoad = event => {
    const doc = event.currentTarget.contentDocument
    onDocumentReady(doc)
    const slot = doc?.getElementById('wd-account')
    if (neutral || !slot) return
    slot.contentEditable = 'plaintext-only'
    slot.spellcheck = false
    slot.style.outline = 'none'
    slot.style.cursor = 'text'
    slot.onblur = () => {
      const value = (slot.textContent ?? '').trim().slice(0, 60)
      if (value !== slot.dataset.account) onAccountName(value)
    }
    slot.onkeydown = event => {
      if (event.key === 'Enter') {
        event.preventDefault()
        slot.blur()
      }
    }
  }
  return (
    <aside className={`md-work-editor-preview ${hidden ? 'is-hidden' : ''}`}>
      {weixin ? <div className="md-work-preview-bar">
        <div className="md-work-devices" role="group" aria-label={t('预览形态')}>
          <button type="button" className="md-icon-btn" aria-pressed={shape === 'phone'}
            aria-label={t('手机')} data-tooltip={t('手机')} onClick={() => onShape('phone')}>
            <Icon name="smartphone" size={15} />
          </button>
          <button type="button" className="md-icon-btn" aria-pressed={shape === 'desktop'}
            aria-label={t('桌面')} data-tooltip={t('桌面')} onClick={() => onShape('desktop')}>
            <Icon name="monitor" size={15} />
          </button>
        </div>
      </div> : null}
      <div className="md-work-preview-stage" data-shape={shape}>
        <div className={'md-work-device ' + (neutral ? 'is-neutral' : 'is-' + shape)}>
          <div className="md-work-paper">
            <iframe className="md-work-iframe" title={t('预览')}
              srcDoc={srcDoc} sandbox="allow-same-origin" onLoad={handleLoad} />
          </div>
        </div>
      </div>
    </aside>
  )
}

function budgetClass(value, min, max) {
  if (Number.isFinite(max) && value > max) return 'is-over'
  if (Number.isFinite(min) && value < min) return 'is-under'
  return ''
}

function WorkFoot({ draft, limits }) {
  const words = textLength(draft.article)
  const title = String(draft.title ?? '')
  const tags = Array.isArray(draft.tags) ? draft.tags.filter(tag => typeof tag === 'string' && tag.trim()).length : 0
  const images = draftImageCount(draft)
  const bodyMax = limits?.bodyMax
  const titleMax = limits?.titleMax
  const tagsMax = limits?.tagsMax
  const imagesMin = limits?.imagesMin
  const imagesMax = limits?.imagesMax
  const coverRatios = Array.isArray(limits?.coverRatios) ? limits.coverRatios.filter(ratio => Number.isFinite(ratio) && ratio > 0) : []
  return (
    <footer className="md-work-editor-foot">
      <div className="md-work-editor-stats">
        {Number.isFinite(bodyMax) ? (
          <span className={'md-work-budget ' + budgetClass(words, null, bodyMax)}>{t('正文')} <b>{words}</b>/{bodyMax}</span>
        ) : (
          <span><b>{words}</b>{t('字', { s: plural(words, '', 's') })}</span>
        )}
        {Number.isFinite(titleMax) ? (
          <span className={'md-work-budget ' + budgetClass(title.length, null, titleMax)}>{t('标题')} <b>{title.length}</b>/{titleMax}</span>
        ) : null}
        {Number.isFinite(tagsMax) ? (
          <span className={'md-work-budget ' + budgetClass(tags, null, tagsMax)}>{t('话题')} <b>{tags}</b>/{tagsMax}</span>
        ) : null}
        {Number.isFinite(imagesMin) || Number.isFinite(imagesMax) ? (
          <span className={'md-work-budget ' + budgetClass(images, imagesMin, imagesMax)}>
            {t('图片')} <b>{images}</b>{Number.isFinite(imagesMax) ? '/' + imagesMax : ''}{Number.isFinite(imagesMin) && images < imagesMin ? '（' + t('至少 {min} 张', { min: imagesMin }) + '）' : ''}
          </span>
        ) : null}
        {coverRatios.length ? <span>{t('封面')} {coverRatios.map(ratio => `${ratio}:1`).join('、')}</span> : null}
      </div>
    </footer>
  )
}

function TemplateDialog({ value, onPick, onClose }) {
  return (
    <Dialog title={t('模板')} onClose={onClose}>
      <div className="md-form">
        <div className="md-work-themes" role="group" aria-label={t('模板')}>
          {TEMPLATES.map(row => (
            <button type="button" key={row.id} autoFocus={value === row.id} aria-pressed={value === row.id}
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

function WorkPane({ work, draftId, onDraftChange, busy, setBusy, progress, setProgress }) {
  useLang()
  const settings = useDesk(s => s.settings)
  const state = useDesk(s => s.state)
  const current = draftOf(work, draftId)
  const [session] = React.useState(() => openWorkDraft(work.id,
    fieldsOf(work, draftId, settings), current?.rev ?? 0, writeDraft,
    { draftId, contentRev: current?.contentRev ?? 0 }))
  const { draft, dirty, saving, conflict, error } = React.useSyncExternalStore(session.subscribe, session.getSnapshot)
  const { edit: update, save } = session
  const [wide, setWide] = React.useState(true)
  const [stage, setStage] = React.useState('edit')
  const [shape, setShape] = React.useState('phone')
  const [modal, setModal] = React.useState(null)
  const [switching, setSwitching] = React.useState(false)
  const [variantTargets, setVariantTargets] = React.useState(() => getDesk().dispatchTargets ?? undefined)
  const name = t(draftLabel(draftId, variantTargets))
  const targetRows = platformTargetRows(variantTargets, state, state?.knownSites, draftIds(work))
  const draftRow = targetRows.find(row => row.id === draftId)
  const draftLoggedOut = draftId !== GENERAL_DRAFT && Boolean(draftRow && draftRow.state !== 'ready')
  const ids = { itemIds: work.sourceItemIds ?? [], capsuleIds: work.sourceCapsuleIds ?? [], workId: work.id, draftId }
  const rootRef = React.useRef(null)
  const editorRef = React.useRef(null)

  React.useLayoutEffect(() => {
    const el = rootRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const measure = (width) => setWide(width >= WIDE_AT)
    measure(el.getBoundingClientRect().width)
    const observer = new ResizeObserver(entries => measure(entries[0]?.contentRect.width ?? el.getBoundingClientRect().width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  React.useEffect(() => {
    const latest = draftOf(work, draftId)
    if (latest) session.observe(fieldsOf(work, draftId, settings), latest.rev ?? 0, latest.contentRev ?? 0)
  }, [session, work, draftId, settings, saving])

  React.useEffect(() => {
    clearSaveNotice(work.id)
    setWorkFlush(async () => (await save()).ok)
    return () => {
      setWorkFlush(null)
      if (getDesk().state?.works?.some(row => row.id === work.id) && !session.getSnapshot().error) save()
    }
  }, [session, save, work.id, draftId])
  React.useEffect(() => {
    if (!dirty || saving || conflict || error || switching) return
    const timer = setTimeout(save, 700)
    return () => clearTimeout(timer)
  }, [draft, dirty, saving, conflict, error, save, switching])

  React.useEffect(() => {
    let live = true
    fetchDispatchTargets().then(next => { if (live) setVariantTargets(next) })
    return () => { live = false }
  }, [])

  const chooseTheme = (themeId) => update('themeId', themeId)

  const [scroll] = React.useState(createWorkScroll)
  React.useEffect(() => {
    scroll.setWide(wide)
    return () => scroll.setWide(false)
  }, [wide, scroll])

  const uploadCover = async (file) => {
    try {
      return (await uploadFile(file)).src
    } catch (err) {
      toast(err.message || String(err), { error: true })
      return null
    }
  }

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
    if (!(await save()).ok || getDesk().workId !== work.id) return false
    closeWork()
    return true
  }

  const changeDraft = async nextDraftId => {
    if (nextDraftId === draftId || switching) return
    setSwitching(true)
    try {
      const result = await switchWorkDraft(session, nextDraftId, onDraftChange)
      if (!result.ok) toast(result.message || t('保存失败，仍停留在当前稿。'), { error: true })
    } finally {
      setSwitching(false)
    }
  }

  const createBlank = async targetId => {
    if (!(await save()).ok) return
    const latest = getDesk().state?.works?.find(row => row.id === work.id)
    const source = draftOf(latest, draftId)
    if (!latest || !source) return
    if (!(await createWorkVariant(work.id, targetId, draftId, source.rev ?? 0))) return
    setModal(null)
    onDraftChange(targetId)
  }

  const rewriteTargets = async (targetIds, options = {}) => {
    if (draftLoggedOut) return false
    if (!(await save()).ok) return false
    const opened = await startProduce({ workId: work.id, targets: targetIds, sourceDraftId: draftId, intent: 'platform', newSession: options.newSession })
    const latest = getDesk().state?.works?.find(row => row.id === work.id)
    const next = targetIds.find(id => draftOf(latest, id))
    if (next && next !== draftId) onDraftChange(next)
    if (opened) setModal(null)
    return opened
  }

  const rewriteNotice = async intent => {
    if (!(await save()).ok) return
    const sourceDraftId = work.variants?.[draftId]?.source?.draftId ?? GENERAL_DRAFT
    openRewriteSession(work.id, draftId, sourceDraftId, { intent })
  }

  const openDraftSession = () => {
    setModal(null)
    openWritingSession(ids)
  }

  const distillThis = async () => {
    const id = work.id
    setModal(null)
    if (!(await close())) return
    setDesk({ view: 'style', workId: null, selection: null, distill: 'works', distillWorkIds: [id] })
  }

  useEscapeLayer(() => {
    if (getDesk().menu) return
    close()
  })

  React.useEffect(() => {
    const onKey = (event) => {
      if (!(event.metaKey || event.ctrlKey) || String(event.key).toLowerCase() !== 's') return
      event.preventDefault()
      save()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [save])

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

  React.useEffect(() => { if (!getDesk().state?.works?.some(row => row.id === work.id)) closeWork() })

  const legacySessionIds = new Set(work.sessionIds ?? [])
  const sessionIds = draftSessionIds(work, draftId).filter(id => !legacySessionIds.has(id)).slice(-3).reverse()

  const continueItems = () => [
    ...sessionIds.map((id, index) => ({
      label: index === 0 ? t('回到上次对话') : t('回到更早的对话 {n}', { n: index + 1 }),
      icon: 'clock',
      onSelect: () => openExistingSession(id, ids),
    })),
    { label: t('新对话改这份稿'), icon: 'plus', onSelect: () => openWritingSession(ids) },
  ]

  const continueMenu = (event) => openMenuAt(event, continueItems(), 'end')
  const saveState = saving ? 'saving' : conflict ? 'conflict' : error ? 'error' : dirty ? 'dirty' : 'saved'
  const publishable = !draftLoggedOut && (Boolean(draft.article.trim()) || draftIds(work).some(id => id !== draftId && draftOf(work, id)?.article?.trim()))
  const reviewStale = draftStatus(work, draftId).reviewStale
  const source = work.variants?.[draftId]?.source
  const sourceLabel = source ? t(draftLabel(source.draftId, variantTargets)) : ''
  const limits = limitsForTarget(draftId === GENERAL_DRAFT ? GENERAL_DRAFT : draftId, variantTargets)

  return (
    <div className={`md-work-editor ${wide ? 'is-wide' : 'is-narrow'}`} role="dialog" aria-modal="true" aria-label={t('作品编辑器')} ref={rootRef}>
      <WorkHead saveState={saveState} canSave={dirty && !saving && !conflict} publishable={publishable}
        themeName={draftId === 'weixin' ? t(templateOf(draft.themeId).name) : ''}
        onSave={() => save()} onBack={close} onSources={() => setModal('sources')} onDelete={() => setModal('delete')}
        onTheme={() => setModal('template')} onContinue={continueMenu} onPublish={() => setModal('publish')}>
        <DraftBar work={work} draftId={draftId} targets={variantTargets} state={state} disabled={saving || switching}
          onChange={changeDraft} onCreate={() => setModal('blank')} onRewriteTargets={() => setModal('rewriteTargets')} />
      </WorkHead>
      <DraftNotices work={work} draftId={draftId} targets={variantTargets} state={state}
        disabled={saving || switching} onRewrite={rewriteNotice} />
      {!wide ? <div className="md-work-stage-switch">
        <Segmented value={stage} onChange={setStage} label={t('编辑与预览')}
          options={[{ value: 'edit', label: t('编辑') }, { value: 'preview', label: t('预览') }]} />
      </div> : null}
      {conflict ? (
        <div className="md-work-conflict" role="alert">
          <Icon name="spark" size={13} />
          <span>{conflict.message ?? t('这篇作品在别处更新过')}</span>
          <span className="md-grow" />
          <button type="button" className="md-btn is-small" disabled={saving} onClick={() => {
            const latest = (getDesk().state?.works ?? []).find(row => row.id === work.id) ?? work
            const latestCurrent = draftOf(latest, draftId)
            session.reset(fieldsOf(latest, draftId, settings), latestCurrent?.rev ?? 0, latestCurrent?.contentRev ?? 0)
          }}>{t('载入新版（丢掉我这边的改动）')}</button>
          <button type="button" className="md-btn is-small" disabled={saving} onClick={() => save({ overwrite: true })}>
            {t('保留我的（覆盖会话刚写的）')}
          </button>
        </div>
      ) : null}
      <div className="md-work-editor-body">
        <section className={`md-work-editor-writing ${!wide && stage === 'preview' ? 'is-hidden' : ''}`}>
          <ArticleInfo draft={draft} intent={current?.intent} review={current?.review} reviewStale={reviewStale} sourceLabel={sourceLabel}
            onTitle={value => update('title', value)} onCoverOpen={() => setModal('cover')}
            onIntent={() => setModal('intent')} onReview={() => setModal('review')} />
          {draftId !== GENERAL_DRAFT ? <WorkTags value={draft.tags} max={Number.isFinite(limits.tagsMax) ? limits.tagsMax : 24} onChange={value => update('tags', value)} /> : null}
          {draftId === 'weixin' ? (
            <label className="md-work-digest">
              <span>{t('摘要')}</span>
              <input value={draft.digest ?? ''} maxLength={120} placeholder={t('公众号摘要，最多 120 字')} onChange={event => update('digest', event.target.value)} />
            </label>
          ) : null}
          <FormatBar editorRef={editorRef}>
            <div className="md-work-format-end">
              <span className="md-grow" />
              <SelectionSend editorRef={editorRef} onSend={text => openSelectionSession(work.id, text, draftId)} />
            </div>
          </FormatBar>
          <MarkdownEditorPane ref={editorRef} className="md-work-editor-article-pane" onScrollDOM={scroll.setEditor}
            mode={wide ? 'source' : 'rich'} minHeight={0}
            value={draft.article} ariaLabel={t('正文')} placeholder={t('正文从这儿开始……也可以先让 AI 起草')}
            onChange={(value, meta) => update('article', value, meta)} />
        </section>
        <PreviewPane markdown={draft.article} theme={draft.themeId} shape={shape}
          hidden={!wide && stage === 'edit'} onShape={setShape}
          onDocumentReady={scroll.setDocument}
           title={draft.title} accountName={draft.accountName} avatar={settings.accountAvatar} neutral={draftId !== 'weixin'}
          weixin={draftId === 'weixin'}
          onAccountName={value => update('accountName', value)} />
      </div>
      <WorkFoot draft={{ ...draft, tags: current?.tags, images: current?.images }} limits={limits} />
      {modal === 'publish' ? <PublishDialog work={work} draftId={draftId} draft={draft} targets={variantTargets} state={state} flush={save} busy={busy} setBusy={setBusy} progress={progress} setProgress={setProgress} onClose={() => setModal(null)} onDistill={distillThis} /> : null}
      {modal === 'intent' ? <IntentDialog intent={current?.intent ?? draft.intent} name={name} onClose={() => setModal(null)} onSession={openDraftSession} /> : null}
      {modal === 'review' ? <ReviewDialog work={work} draftId={draftId} name={name} latest={work} onClose={() => setModal(null)} onSession={openDraftSession} /> : null}
      {modal === 'rewriteTargets' ? <RewriteTargetsDialog work={work} targets={variantTargets} state={state}
        knownSites={state?.knownSites} sourceDraftId={draftId} onStart={rewriteTargets} onClose={() => setModal(null)} /> : null}
      {modal === 'blank' ? <BlankDraftDialog work={work} targets={variantTargets} state={state}
        knownSites={state?.knownSites} onCreate={createBlank} onClose={() => setModal(null)} /> : null}
      {modal === 'cover' ? (
        <CoverDialog cover={draft.cover} coverText={draft.coverText} onUpload={uploadCover} onClose={() => setModal(null)}
          onCommit={({ src, text, crops, w, h }) => {
            update('cover', src ? { src, crops, ...(w > 0 && h > 0 ? { w, h } : {}) } : null)
            update('coverText', text)
            setModal(null)
          }} />
      ) : null}
      {modal === 'template' ? <TemplateDialog value={draft.themeId} onPick={chooseTheme} onClose={() => setModal(null)} /> : null}
      {modal === 'sources' ? (
        <Dialog title={t('来源')} onClose={() => setModal(null)}>
          <div className="md-form">
            {Array.isArray(work.sourceSnapshot) && work.sourceSnapshot.length ? (
              <ul className="md-work-source-list">
                {work.sourceSnapshot.map(source => (
                  <li key={source.itemId}><span className="md-work-source">{source.title || t('（无标题）')}</span></li>
                ))}
              </ul>
            ) : <p className="md-muted">{t('这篇没有登记来源。')}</p>}
          </div>
        </Dialog>
      ) : null}
      {modal === 'delete' ? <DeleteWorkDialog work={work} onClose={() => setModal(null)} /> : null}
    </div>
  )
}

function WorkSurface({ work }) {
  const requested = useDesk(s => s.workDraft)
  const last = useDesk(s => s.lastProduce)
  const [draftId, setDraftId] = React.useState(() => (
    requested?.workId === work.id && draftIds(work).includes(requested.draftId) ? requested.draftId
      : last?.workId === work.id && draftIds(work).includes(last.draftId) ? last.draftId
        : GENERAL_DRAFT
  ))
  const [busy, setBusy] = React.useState(false)
  const [progress, setProgress] = React.useState([])
  const dispatches = work.publication?.dispatches ?? EMPTY_LIST
  React.useEffect(() => {
    setProgress(rows => observeDispatchReceipts(rows, dispatches))
  }, [progress, dispatches])
  React.useEffect(() => {
    if (!work || !draftIds(work).includes(draftId)) setDraftId(GENERAL_DRAFT)
  }, [work, draftId])
  React.useEffect(() => {
    if (!requested) return
    if (requested.workId === work.id && draftIds(work).includes(requested.draftId)) setDraftId(requested.draftId)
    setDesk({ workDraft: null })
  }, [requested, work])
  return <WorkPane key={draftId} work={work} draftId={draftId} onDraftChange={setDraftId}
    busy={busy} setBusy={setBusy} progress={progress} setProgress={setProgress} />
}

export function WorkEditor() {
  const open = useDesk(s => Boolean(s.workId))
  const work = useDesk(s => (s.state?.works ?? EMPTY_LIST).find(row => row.id === s.workId))
  if (!open || !work) return null
  return <WorkSurface key={work.id} work={work} />
}
