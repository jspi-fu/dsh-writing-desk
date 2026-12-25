import React from 'react'
import { Wall as HomeView } from './wall.jsx'
import { CapsuleAdd, CapsuleView } from './capsule.jsx'
import { ContentView } from './content.jsx'
import { captureUrl, EMPTY_LIST, flushWork, getDesk, loadDesk, previewUrl, refreshState, report, setDesk, subscribeBridgeRefresh, toast, undo, uploadFile, useDesk, writeCaptureItem } from './desk.js'
import { DockRail } from './dock.jsx'
import { WorkEditor } from './work-editor.jsx'
import { StyleView } from './style.jsx'
import { ScheduleView } from './schedule.jsx'
import { ScheduleBox } from './schedule-form.jsx'
import { mountScheduleReminder } from './reminder.jsx'
import { SettingsDialog } from './settings.jsx'
import { setSessionWorkspace } from './session-link.js'
import { produceTargetOptions, startProduce } from './produce.js'
import { attachTakeIn } from './take-in.js'
import { createTransferBatch, saveFileIdea, showTransferFailures, useTransferRetry } from './transfer-batch.js'
import css from './styles.css'
import { lang, t, useLang, notifyLangChange, setHostLocaleBridge } from './i18n.js'
import { EN } from './en/index.js'
import { updateUrl, useVersionInfo } from './version.js'
import { absoluteUrl, categoryOf, coverOf, extOf, fileTitle } from './util.js'
import { tagShelf } from './tags.js'
import { Dialog, FormDialog, Icon, IconButton, Menu, PickCreateField, PortalScope, Toast, TooltipLayer } from './ui.jsx'

const PANEL_ID = 'writing-desk'

const NAV = [
  { id: 'home', label: '灵感', navKey: '灵感（导航）' },
  { id: 'content', label: '作品', navKey: '作品（导航）' },
  { id: 'schedule', label: '排期' },
  { id: 'style', label: '风格', navKey: '风格（导航）' },
]

const VIEWS = { home: HomeView, content: ContentView, schedule: ScheduleView, style: StyleView }

const TAG_LIMIT = 12
const tagName = row => row.tag

function TagField({ value, onChange, suggestions }) {
  const [draft, setDraft] = React.useState('')
  const add = (raw) => {
    const next = [...value]
    for (const part of String(raw).split(/[,，、\s]+/)) {
      const tag = part.trim().replace(/^#/, '')
      if (!tag || next.includes(tag) || next.length >= TAG_LIMIT) continue
      next.push(tag)
    }
    if (next.length !== value.length) onChange(next)
    setDraft('')
  }
  const candidates = React.useMemo(() => suggestions.filter(row => !value.includes(row.tag)), [suggestions, value])
  const commit = (decision) => {
    if (decision.kind !== 'none') add(decision.item ? decision.item.tag : decision.name)
  }
  return (
    <div className="md-field md-tags-field">
      <span>{t('标签')}</span>
      <div className="md-tagchips">
        {value.map(tag => (
          <button type="button" key={tag} className="md-tagchip" onClick={() => onChange(value.filter(row => row !== tag))} data-tooltip={t('移除标签')}>
            #{tag}<Icon name="close" size={10} />
          </button>
        ))}
        <PickCreateField
          value={draft}
          onChange={setDraft}
          onCommit={commit}
          candidates={candidates}
          nameOf={tagName}
          keyOf={tagName}
          renderOption={row => <>#{row.tag}<small>{row.count}</small></>}
          commitKeys={[',', '，']}
          onEmptyBackspace={() => onChange(value.slice(0, -1))}
          disabled={value.length >= TAG_LIMIT}
          placeholder={value.length >= TAG_LIMIT ? t('标签够了，{n} 个上限', { n: TAG_LIMIT }) : t('写一个，回车；或用逗号分开')}
        />
      </div>
    </div>
  )
}

function CoverField({ src, autoSrc, busy, onPick, onAuto }) {
  const shown = src || autoSrc
  return (
    <div className="md-cover-field">
      <span className={shown ? 'md-cover-box' : 'md-cover-box is-void'}>
        {shown ? <img src={absoluteUrl(shown)} alt="" referrerPolicy="no-referrer" /> : <><Icon name="image" size={20} /><small>{t('类型底图')}</small></>}
      </span>
      <div className="md-cover-meta">
        <strong>{t('封面')}</strong>
        <small>{src ? t('自己换的封面') : autoSrc ? (busy ? t('正在读页面…') : t('从页面自动抓到')) : t('没有封面时用类型底图')}</small>
        <div className="md-cover-actions">
          <button type="button" className="md-btn is-mini" disabled={busy} onClick={onPick}>{shown ? t('更换封面') : t('选一张封面')}</button>
          {src ? <button type="button" className="md-btn is-mini" onClick={onAuto}>{t('恢复自动')}</button> : null}
        </div>
      </div>
    </div>
  )
}


function CaptureDialog() {
  const capture = useDesk(s => s.capture)
  const items = useDesk(s => s.state?.items ?? EMPTY_LIST)
  const editing = capture?.mode === 'edit' ? items.find(row => row.id === capture.id) : null
  const [tab, setTab] = React.useState('note')
  const [title, setTitle] = React.useState('')
  const [text, setText] = React.useState('')
  const [url, setUrl] = React.useState('')
  const [cover, setCover] = React.useState(null)
  const [tags, setTags] = React.useState([])
  const [rows, setRows] = React.useState([])
  const [busy, setBusy] = React.useState(false)
  const [fileOver, setFileOver] = React.useState(false)
  const [peek, setPeek] = React.useState(null)
  const [peeking, setPeeking] = React.useState(false)
  const [conflict, setConflict] = React.useState(null)
  const autoTitle = React.useRef('')
  const coverInput = React.useRef(null)
  const fileInput = React.useRef(null)
  const fileSequence = React.useRef(0)
  const savingFiles = React.useRef(false)
  const batch = React.useMemo(createTransferBatch, [capture])
  const shelf = React.useMemo(() => tagShelf(items), [items])

  const seeded = React.useRef(null)
  const baseline = React.useRef(null)
  React.useEffect(() => {
    if (!capture) {
      seeded.current = null
      baseline.current = null
      return
    }
    const key = `${capture.mode}:${capture.id ?? ''}`
    if (seeded.current === key) return
    const row = capture.mode === 'edit' ? items.find(item => item.id === capture.id) : null
    if (capture.mode === 'edit' && !row) return
    seeded.current = key
    baseline.current = [row?.title ?? '', row?.body ?? '', row?.url ?? '', row?.cover?.src ?? null, row?.tags ?? []]
    setTab(capture.tab ?? 'note')
    setTitle(row?.title ?? '')
    setText(row?.body ?? '')
    setUrl(row?.url ?? '')
    setCover(capture.pendingCover ?? row?.cover?.src ?? null)
    setTags([...(row?.tags ?? [])])
    setRows([])
    setPeek(null)
    setConflict(null)
    autoTitle.current = ''
  }, [capture, items])

  const titleRef = React.useRef('')
  titleRef.current = title
  React.useEffect(() => {
    if (!capture || capture.mode === 'edit' || tab !== 'link') return undefined
    const value = url.trim()
    if (!/^https?:\/\/\S+\.\S+/.test(value)) {
      setPeek(null)
      setPeeking(false)
      return undefined
    }
    let alive = true
    setPeeking(true)
    const timer = setTimeout(async () => {
      const info = await previewUrl(value)
      if (!alive) return
      setPeeking(false)
      if (!info) return
      setPeek({ image: info.image, url: info.url })
      if (!titleRef.current.trim() || titleRef.current === autoTitle.current) {
        autoTitle.current = info.title || ''
        setTitle(info.title || '')
      }
      setText(current => current.trim() ? current : (info.description || ''))
    }, 650)
    return () => { alive = false; clearTimeout(timer) }
  }, [capture, tab, url])

  const saveFiles = async keys => {
    if (savingFiles.current || !rows.length || getDesk().capture !== capture) return false
    savingFiles.current = true
    setBusy(true)
    try {
      const { completed, failures, pending } = await batch.run(rows, (row, progress) => saveFileIdea(row, progress, tags), keys)
      if (!batch.resume || getDesk().capture !== capture) return false
      const saved = new Set(completed.map(row => row.key))
      const savedIds = completed.map(row => row.value).filter(Boolean)
      setRows(list => list.filter(row => !saved.has(row.key)))
      if (failures.length) {
        showTransferFailures(batch, failures)
        return null
      }
      if (saved.size) toast(t('已收下'), { undo: true })
      if (!pending.length && saved.size) setDesk({ capture: null })
      return savedIds.length ? savedIds : null
    } finally {
      savingFiles.current = false
      setBusy(false)
    }
  }
  useTransferRetry(batch, capture && tab === 'file' && !editing ? saveFiles : null)

  if (!capture) return null
  if (capture.mode === 'edit' && !editing) return null
  const category = editing ? categoryOf(editing) : null
  const close = () => { if (getDesk().capture === capture) setDesk({ capture: null }) }
  const commit = async (op, label) => {
    try {
      const receipt = await writeCaptureItem(op, label)
      if (getDesk().capture === capture) toast(receipt.text, { undo: true })
      return receipt
    } catch (err) {
      if (getDesk().capture === capture) report(err)
      return null
    }
  }
  const editingCategory = category ?? tab
  const autoCover = editing ? coverOf(editing) : peek?.image ?? null

  const pickCover = () => coverInput.current?.click()
  const takeCover = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const info = await uploadFile(file)
      setCover(info.src)
    } catch (err) {
      report(err)
    }
  }
  const pushFiles = (picked) => {
    if (!picked.length || savingFiles.current) return
    const added = picked.map(file => ({ key: ++fileSequence.current, file, title: fileTitle(file.name), body: '' }))
    setRows(list => [...list, ...added])
  }
  const takeFiles = (event) => {
    const picked = [...(event.target.files ?? [])]
    event.target.value = ''
    pushFiles(picked)
  }
  const takeFileDrop = (event) => {
    event.preventDefault()
    setFileOver(false)
    pushFiles([...(event.dataTransfer?.files ?? [])])
  }
  const patchRow = (key, patch) => setRows(list => list.map(row => row.key === key ? { ...row, ...patch } : row))

  const persist = async () => {
    if (busy || conflict) return null
    if (editing) {
      setBusy(true)
      const fields = { title: title.trim(), body: text.trim(), tags, cover: cover ? { src: cover } : (editing.cover ? null : undefined) }
      if (category === 'link') fields.url = url.trim() || undefined
      const receipt = await commit({ op: 'update_item', id: editing.id, ...fields }, t('改好灵感'))
      setBusy(false)
      return receipt ? editing.id : null
    }
    if (tab === 'link') {
      if (!url.trim()) return null
      const target = url.trim().replace(/\/+$/, '')
      const dup = items.find(row => (row.url || '').replace(/\/+$/, '') === target)
      if (dup) { setConflict(dup); return null }
      setBusy(true)
      const id = await captureUrl(url.trim(), {
        title: title.trim() || undefined,
        note: text.trim() || undefined,
        tags,
        contentOrigin: 'user',
      })
      if (id && getDesk().capture === capture && cover) {
        const receipt = await commit({ op: 'update_item', id, cover: { src: cover } }, t('换封面'))
        if (!receipt && getDesk().capture === capture) {
          setBusy(false)
          setDesk({ capture: { mode: 'edit', id, pendingCover: cover } })
          return null
        }
      }
      setBusy(false)
      return id
    }
    if (tab === 'file') return saveFiles()
    const value = text.trim()
    if (!value) return null
    setBusy(true)
    const auto = value.split(/[。！？\n]|[.!?](?=\s|$)/)[0].slice(0, 40)
    const receipt = await commit({ op: 'add_item', kind: 'note', title: title.trim() || auto, body: value, tags, cover: cover ? { src: cover } : undefined, contentOrigin: 'user' }, t('记下灵感'))
    setBusy(false)
    return receipt?.target ?? null
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (await persist()) close()
  }

  const produce = async () => {
    if (busy || conflict) return
    if (editing) {
      if (dirty && !(await persist())) return
      await startProduce({ itemIds: [editing.id] })
      close()
      return
    }
    const saved = await persist()
    if (!saved) return
    const ids = Array.isArray(saved) ? saved : [saved]
    if (!ids.length) return
    await startProduce({ itemIds: ids })
    close()
  }

  const remove = async () => {
    if (!editing || busy) return
    setBusy(true)
    if (await commit({ op: 'delete_item', id: editing.id }, t('删除灵感'))) close()
    setBusy(false)
  }

  const replace = async (dup) => {
    if (busy) return
    setBusy(true)
    const saved = await commit({
      op: 'update_item',
      id: dup.id,
      title: title.trim() || dup.title,
      body: text.trim() || dup.body,
      url: url.trim(),
      tags,
      cover: cover ? { src: cover } : undefined,
    }, t('替换链接'))
    setBusy(false)
    if (saved) close()
  }

  const tabs = [['note', t('笔记')], ['link', t('链接')], ['file', t('文件')]]
  const wide = 600
  const produceReady = editing ? true : tab === 'file' ? rows.length > 0 : tab === 'link' ? Boolean(url.trim()) : Boolean(text.trim())
  const dirty = editing
    ? JSON.stringify([title, text, url, cover, tags]) !== JSON.stringify(baseline.current ?? [])
    : Boolean(title || text || url || cover || tags.length || rows.length)
  return (
    <Dialog title={editing ? t('编辑灵感') : t('记下一个灵感')} onClose={close} width={wide} className="is-capture" dirty={dirty}>
      {editing ? null : (
        <div className="md-capture-tabs" role="tablist">
          {tabs.map(([id, label]) => <button type="button" role="tab" key={id} aria-selected={tab === id} disabled={busy} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>{label}</button>)}
        </div>
      )}
      <form className="md-form md-capture-form" onSubmit={save}>
        {tab === 'file' && !editing ? (
          <>
            <button
              type="button"
              className={`md-dropzone ${fileOver ? 'is-over' : ''}`}
              onClick={() => fileInput.current?.click()}
              onDragOver={(event) => { event.preventDefault(); setFileOver(true) }}
              onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFileOver(false) }}
              onDrop={takeFileDrop}
            >
              <Icon name="upload" size={22} />
              <span>{t('选择文件，或把文件拖进来')}</span>
              <small>{t('图片、视频、文档都行；个数不限，单个上限 250MB')}</small>
            </button>
            <input ref={fileInput} type="file" hidden multiple onChange={takeFiles} />
            {rows.length ? (
              <div className="md-file-list">
                {rows.map(row => (
                  <div className="md-file-row" key={row.key}>
                    <span className="md-file-badge">{extOf(row.file.name) || <Icon name="folder" size={16} />}</span>
                    <div className="md-file-fields">
                      <input disabled={busy} value={row.title} aria-label={t('标题')} onChange={e => patchRow(row.key, { title: e.target.value })} placeholder={t('标题')} />
                      <textarea disabled={busy} rows={2} value={row.body} aria-label={t('说明')} onChange={e => patchRow(row.key, { body: e.target.value })} placeholder={t('这条素材用在哪里、为什么值得留（可留空）')} />
                    </div>
                    <IconButton icon="close" disabled={busy} label={t('移除')} size={13} onClick={() => setRows(list => list.filter(entry => entry.key !== row.key))} />
                  </div>
                ))}
              </div>
            ) : null}
            <TagField value={tags} onChange={setTags} suggestions={shelf} />
          </>
        ) : (
          <>
            <input ref={coverInput} type="file" hidden accept="image/*" onChange={takeCover} />
            {editingCategory !== 'file' || cover || autoCover ? (
              <CoverField src={cover} autoSrc={autoCover} busy={peeking} onPick={pickCover} onAuto={() => setCover(null)} />
            ) : null}
            {editingCategory === 'link' ? (
              <label className="md-field">
                <span>{t('链接')}</span>
                <input type="url" required value={url} onChange={e => { setUrl(e.target.value); setConflict(null) }} placeholder="https://" />
                {editing ? null : <small>{peeking ? t('正在读页面…') : t('会自动读取页面的标题、简介和封面。')}</small>}
              </label>
            ) : null}
            {conflict ? (
              <div className="md-conflict" role="alert">
                <div>
                  <strong>{t('这个链接已经收过。')}</strong>
                  <small>{conflict.title || conflict.url}</small>
                </div>
                <div className="md-conflict-actions">
                  <button type="button" className="md-btn" onClick={() => setConflict(null)}>{t('保留原有')}</button>
                  <button type="button" className="md-btn is-primary" disabled={busy} onClick={() => replace(conflict)}>{t('替换链接')}</button>
                </div>
              </div>
            ) : null}
            <div className="md-field md-title-field">
              <label htmlFor="md-item-title">{t('标题')}</label>
              <div className="md-title-line">
                <input id="md-item-title" value={title} onChange={e => setTitle(e.target.value)} placeholder={t('留空就自动取名')} />
              </div>
            </div>
            {editingCategory === 'link' ? (
              <label className="md-field">
                <span>{t('简介')}</span>
                <textarea rows={4} value={text} onChange={e => setText(e.target.value)} placeholder={t('页面说了什么，为什么值得留。')} />
              </label>
            ) : (
              <label className="md-field">
                <span>{editingCategory === 'file' ? t('说明') : t('想法')}</span>
                <textarea rows={6} required={!editing && tab === 'note'} value={text} onChange={e => setText(e.target.value)} placeholder={editingCategory === 'file' ? t('这条素材用在哪里、为什么值得留。') : t('想到什么就写什么。')} />
              </label>
            )}
            <TagField value={tags} onChange={setTags} suggestions={shelf} />
            {editing ? (
              <div className="md-field md-schedule-setting">
                <span>{t('排期设置')}</span>
                <ScheduleBox item={editing} />
              </div>
            ) : null}
          </>
        )}
        <div className="md-form-foot">
          {editing ? <button type="button" className="md-btn is-danger" disabled={busy} onClick={remove}><Icon name="trash" size={13} />{t('删除这条灵感')}</button> : null}
          <span className="md-grow" />
          <button type="button" className="md-btn" onClick={close}>{t('取消')}</button>
          <button type="button" className="md-btn" disabled={busy || !!conflict || !produceReady} onClick={produce}>{t('成稿')}</button>
          <button type="submit" className="md-btn is-primary" disabled={busy || !!conflict || (tab === 'file' && !editing && !rows.length)}>
            {busy ? t('保存中…') : editing ? t('保存') : t('收下')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}


function UpdateBadge() {
  const info = useVersionInfo()
  const href = updateUrl(info)
  if (!href) return null
  return (
    <a className="md-update" href={href} target="_blank" rel="noreferrer" data-tooltip={t('新版本 {version} 已发布，点击查看更新说明', { version: info.latest })}>
      ↑ v{info.latest}
    </a>
  )
}

function ProducePicker() {
  const pending = useDesk(s => s.produce)
  const remembered = useDesk(s => (s.produceTargets?.length ? s.produceTargets : s.produceTarget ? [s.produceTarget] : []))
  const options = produceTargetOptions()
  const initial = React.useMemo(() => {
    const rememberedIds = remembered.filter(id => options.some(row => row.id === id))
    if (rememberedIds.length) return [...new Set(rememberedIds)]
    const bound = options.filter(row => !row.general && row.bound).map(row => row.id)
    const fallback = options.find(row => !row.general)?.id
    return bound.length ? bound : fallback ? [fallback] : []
  }, [remembered.join('|'), options.map(row => `${row.id}:${row.bound ? '1' : '0'}`).join('|')])
  const [picked, setPicked] = React.useState(initial)
  React.useEffect(() => { if (pending) setPicked(initial) }, [pending, initial.join('|')])
  if (!pending) return null
  const close = () => setDesk({ produce: null })
  const toggle = (id) => setPicked(current => {
    const row = options.find(entry => entry.id === id)
    if (row?.general) return current.includes(id) ? [] : [id]
    const next = current.filter(entry => entry !== 'general')
    return next.includes(id) ? next.filter(entry => entry !== id) : [...next, id]
  })
  const start = () => {
    if (!picked.length) return
    setDesk({ produce: null })
    startProduce({ ...pending.input, targets: picked })
  }
  return (
    <Dialog title={t('选择成稿目标')} onClose={close} width={460}>
      <div className="md-form">
        <div className="md-picker">
          {options.map(row => (
            <button type="button" key={row.id} className={`md-picker-row ${picked.includes(row.id) ? 'is-on' : ''}`} aria-pressed={picked.includes(row.id)} onClick={() => toggle(row.id)}>
              <span className="md-picker-text">
                <b>{row.label}</b>
                <em>{row.styleName ? t('文风《{name}》', { name: row.styleName }) : t('默认文风')}</em>
              </span>
              <span className="md-picker-mark">{picked.includes(row.id) ? <Icon name="check" size={12} /> : null}</span>
            </button>
          ))}
        </div>
        <p className="md-muted">{t('选中后打开创作会话，请求会放进输入框，不会自动发送。')}</p>
        <div className="md-form-foot">
          <span className="md-muted">{t('已选 {n} 个平台', { n: picked.length })}</span>
          <span className="md-grow" />
          <button type="button" className="md-btn" onClick={close}>{t('取消')}</button>
          <button type="button" className="md-btn is-primary" disabled={!picked.length} onClick={start}>{t('成稿')}</button>
        </div>
      </div>
    </Dialog>
  )
}

class DeskErrorBoundary extends React.Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  render() {
    if (this.state.error) {
      return (
        <div className="md-page">
          <p className="md-muted">{t('工作台加载失败：{error}', { error: this.state.error.message || String(this.state.error) })}</p>
          <button type="button" className="md-btn" onClick={() => window.location.reload()}>{t('重试')}</button>
        </div>
      )
    }
    return this.props.children
  }
}

function Desk() {
  useLang()
  const ready = useDesk(s => Boolean(s.state))
  const error = useDesk(s => s.error)
  const view = useDesk(s => s.view)
  const canUndo = useDesk(s => s.canUndo)
  const rootRef = React.useRef(null)
  const [width, setWidth] = React.useState(1600)
  const narrow = width < 1020

  React.useEffect(() => { loadDesk() }, [])
  React.useEffect(() => subscribeBridgeRefresh(), [])
  React.useEffect(() => {
    const onFocus = () => { refreshState() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [])
  React.useEffect(() => {
    if (!rootRef.current) return undefined
    return attachTakeIn(rootRef.current)
  }, [])
  React.useEffect(() => {
    const el = rootRef.current
    if (!el) return undefined
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  React.useEffect(() => {
    const onKey = (event) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable
      if ((event.metaKey || event.ctrlKey) && event.key === 'z' && !event.shiftKey && !typing && canUndo) {
        event.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canUndo])

  const Active = VIEWS[view] ?? HomeView
  const go = async (id) => {
    if (getDesk().workId && !(await flushWork())) return
    setDesk({ view: id, workId: null, selection: null, distill: null, distillWorkIds: null })
  }
  return (
    <PortalScope scopeRef={rootRef}>
      <div className={`md-root ${narrow ? 'is-narrow' : ''} ${width < 780 ? 'is-compact' : ''}`} ref={rootRef}>
        <style>{css}</style>
        <div className="md-ambient" aria-hidden="true"><i /><i /><i /></div>
        <div className="md-main">
          <header className="md-topbar" data-window-drag="">
            <nav className="md-nav" aria-label={t('工作台导航')}>
              {NAV.map(entry => (
                <button type="button" key={entry.id} className={view === entry.id ? 'is-on' : ''} aria-current={view === entry.id ? 'page' : undefined} onClick={() => go(entry.id)}>
                  {entry.navKey && lang() === 'en' ? t(entry.navKey) : t(entry.label)}
                </button>
              ))}
            </nav>
            <span className="md-grow" />
            {ready ? <UpdateBadge /> : null}
            <IconButton icon="gear" label={t('设置')} onClick={() => setDesk({ settingsOpen: true })} />
          </header>
          <main className="md-content" key={view}>
            {error ? (
              <div className="md-page"><p className="md-muted">{t('工作台加载失败：{error}', { error })}</p><button type="button" className="md-btn" onClick={loadDesk}>{t('重试')}</button></div>
            ) : ready ? <Active /> : <div className="md-loading"><span className="md-shimmer">{t('正在铺开灵感…')}</span></div>}
          </main>
        </div>
        {ready ? <CaptureDialog /> : null}
        <FormDialog />
        {ready ? <CapsuleView /> : null}
        {ready ? <CapsuleAdd /> : null}
        {ready ? <SettingsDialog /> : null}
        {ready ? <ProducePicker /> : null}
        <WorkEditor />
        <Menu />
        <Toast />
        <TooltipLayer scopeRef={rootRef} />
      </div>
    </PortalScope>
  )
}

export const inject = ['slots', 'layout', 'sidebarRightTabs', 'locale']

export function apply(ctx) {
  ctx.effect(() => {
    const zh = Object.fromEntries(Object.keys(EN).map(key => [key, key]))
    const dispose = ctx.locale.register('writing-desk', { zh, en: EN })
    setHostLocaleBridge({
      translate: ctx.locale.bind('writing-desk'),
      getLocale: ctx.locale.getSnapshot.bind(ctx.locale),
    })
    const unsubscribe = ctx.locale.subscribe(notifyLangChange)
    return () => {
      unsubscribe()
      setHostLocaleBridge()
      dispose()
    }
  }, '@jspi-fu/dsh-writing-desk: locale')
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, () => <DeskErrorBoundary><Desk /></DeskErrorBoundary>))
  mountInputDock(ctx)
  mountWorkspace(ctx)
  mountScheduleReminder(ctx, PANEL_ID)
  mountRightSidebarTab(ctx)
}

function mountRightSidebarTab(ctx) {
  ctx.effect(() => {
    const disposeType = ctx.sidebarRightTabs.register({
      id: 'dsh-writing-desk',
      kind: PANEL_ID,
      title: () => t('图文创作台'),
      guide: [{
        id: PANEL_ID,
        order: 60,
        title: () => t('图文创作台'),
        icon: GuideIcon,
      }],
    })
    const disposeBody = ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
      { name: 'sidebar.right.pane.tab', key: 'dsh-writing-desk' },
      RightTabBody,
    ))
    return () => { disposeBody(); disposeType() }
  }, '@jspi-fu/dsh-writing-desk: right sidebar tab')
}

function GuideIcon(props) {
  return <Icon name="scatter" size={props.size ?? 16} />
}

function RightTabBody() {
  return <DeskErrorBoundary><Desk /></DeskErrorBoundary>
}

function mountInputDock(ctx) {
  if (typeof ctx.slots?.inject !== 'function') return
  const name = 'conversation.input.dock'
  ctx.slots.inject(name, () => ctx.slots.register({ name, id: 'writing-desk-dock' }, DockRail))
}

function mountWorkspace(ctx) {
  const register = (inner) => {
    inner.effect(() => {
      const workspace = inner.uiWorkspace ?? inner.get?.('uiWorkspace')
      const getWorkspaceId = sessionId => {
        const rows = inner.get?.('workspaces')?.list?.getSnapshot?.()?.items
        return rows?.find(row => row.sessionIds?.includes(sessionId))?.workspaceId
      }
      const getActiveWorkspaceId = () => {
        try {
          const sessionId = JSON.parse(localStorage.getItem('dsh.sessions.current') ?? 'null')?.sessionId
          return sessionId ? getWorkspaceId(sessionId) : null
        } catch {
          return null
        }
      }
      return setSessionWorkspace(workspace, getWorkspaceId, getActiveWorkspaceId)
    }, '@jspi-fu/dsh-writing-desk: session workspace')
  }
  try {
    if (typeof ctx.inject === 'function') ctx.inject(['uiWorkspace'], register)
    else register(ctx)
  } catch (error) {
    console.warn('[@jspi-fu/dsh-writing-desk] uiWorkspace unavailable:', error)
    setSessionWorkspace(null)
  }
}
