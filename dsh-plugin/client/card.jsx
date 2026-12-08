import React from 'react'
import { createWork, dispatchOps, openItem, openWork, setDesk, toggleSelect } from './desk.js'
import { t } from './i18n.js'
import { Icon, openMenuAt } from './ui.jsx'
import { absoluteUrl, categoryOf, coverOf, fileExtOf, fileOf, fileNameOf, itemIcon } from './util.js'
import { addReferenceToCurrentSession, copyReferenceForAI, endRefDrag, startRefDrag } from './session-link.js'

const CATEGORY_WORD = { note: '笔记', link: '链接', file: '文件' }

export function openCapture(tab = 'note') {
  setDesk({ capture: { mode: 'create', tab } })
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}

function defaultFace(item) {
  const category = categoryOf(item)
  return {
    icon: itemIcon(item),
    caption: category === 'file' ? fileExtOf(item) || t('文件') : t(CATEGORY_WORD[category]),
  }
}

function bodyPreview(item) {
  let text = String(item.body ?? '').trim()
  const title = String(item.title ?? '').trim()
  if (!text || !title) return text
  const first = text.split('\n', 1)[0].replace(/^#{1,4}\s*/, '').trim()
  if (text.startsWith(title)) text = text.slice(title.length)
  else if (first === title) text = text.slice(text.indexOf('\n') + 1)
  else return text
  return text.replace(/^[\s。！？；：、,.!?;:-]+/, '').trim()
}

export function DefaultCover({ item, compact = false }) {
  const preview = bodyPreview(item)
  if (preview) {
    return (
      <div className={`md-tile-void is-text is-${categoryOf(item)}`} aria-hidden="true">
        <span className="md-tile-excerpt">{preview}</span>
      </div>
    )
  }
  const face = defaultFace(item)
  return (
    <div className={`md-tile-void is-${categoryOf(item)}`} aria-hidden="true">
      <Icon name={face.icon} size={compact ? 20 : 26} />
      <span className="md-tile-voidcap">{face.caption}</span>
    </div>
  )
}

function SiteRow({ item, category }) {
  const host = hostOf(item.url)
  const ext = fileExtOf(item)
  const url = category === 'link' && item.url ? item.url : null
  const file = category === 'file' ? fileOf(item) : null
  const label = category === 'link'
    ? (host || item.source || t('链接'))
    : category === 'file'
      ? (fileNameOf(item) || ext || t('文件'))
      : t('笔记')
  const open = (event) => {
    event.preventDefault()
    event.stopPropagation()
    const target = url || (file ? absoluteUrl(file) : null)
    if (target) window.open(target, '_blank', 'noopener,noreferrer')
  }
  const actionLabel = category === 'link' ? t('打开原网页') : category === 'file' ? t('打开原文件') : t('打开原件')
  const source = <><Icon name={itemIcon(item)} size={12} /><span>{label}</span></>
  return url || file ? (
    <button type="button" className="md-tile-site md-tile-source" aria-label={`${actionLabel}：${label}`} data-tooltip={`${actionLabel}：${url || label}`} onPointerDown={event => event.stopPropagation()} onClick={open}>
      {source}<Icon name="upRight" size={12} />
    </button>
  ) : (
    <span className="md-tile-site is-static" data-tooltip={label}>{source}</span>
  )
}

export function Card({ item: raw, selected = false, compact = false, bare = false, onOpen = openItem, dragIds }) {
  const category = categoryOf(raw)
  const cover = coverOf(raw)
  const pick = (event) => {
    event.preventDefault()
    event.stopPropagation()
    toggleSelect('item', raw.id)
  }
  const remove = (event) => {
    event.preventDefault()
    event.stopPropagation()
    dispatchOps([{ op: 'delete_item', id: raw.id }], { label: t('删除灵感') })
  }
  const compose = async (event) => {
    event.preventDefault()
    event.stopPropagation()
    const workId = await createWork({ itemIds: [raw.id] })
    if (workId) openWork(workId)
  }
  const more = (event) => {
    event.preventDefault()
    event.stopPropagation()
    openMenuAt(event, [
      { label: t('复制给 AI'), icon: 'copy', onSelect: () => copyReferenceForAI({ itemIds: [raw.id] }) },
      { label: t('添加到当前会话'), icon: 'link', onSelect: () => addReferenceToCurrentSession({ itemIds: [raw.id] }) },
    ])
  }
  const open = (event) => {
    if (suppressClickOnButton(event)) return
    event?.stopPropagation?.()
    onOpen(raw.id, event)
  }
  const dragStart = (event) => {
    const ids = dragIds?.length ? dragIds : [raw.id]
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData('application/x-writing-desk-items', JSON.stringify(ids))
    event.currentTarget.classList.add('is-dragging')
    startRefDrag({ itemIds: ids })
  }
  const dragEnd = (event) => {
    event.currentTarget.classList.remove('is-dragging')
    endRefDrag()
  }
  return (
    <article
      className={`md-tile is-${category} ${selected ? 'is-selected' : ''} ${compact ? 'is-compact' : ''} ${bare ? 'is-bare' : ''}`}
      data-card={raw.id}
      data-tooltip={raw.title || t('（无标题）')}
      tabIndex={0}
      role="button"
      draggable={!!dragIds}
      onDragStart={dragStart}
      onDragEnd={dragEnd}
      aria-label={t('{kind}：{title}', { kind: t(CATEGORY_WORD[category]), title: raw.title || String(raw.body || '').trim().slice(0, 24) || t('（无标题）') })}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        open(event)
      }}
    >
      <div className="md-tile-art">
        {cover ? <img className="md-tile-cover" src={absoluteUrl(cover)} alt="" loading="lazy" draggable={false} referrerPolicy="no-referrer" /> : <DefaultCover item={raw} compact={compact} />}
        {raw.kind === 'video' ? <span className="md-tile-play"><Icon name="play" size={12} fill /></span> : null}
        {bare ? null : (
          <>
            <button type="button" className={`md-tile-check ${selected ? 'is-on' : ''}`} aria-pressed={selected} aria-label={selected ? t('取消选择') : t('选择')} onClick={pick}>
              {selected ? <Icon name="check" size={12} /> : null}
            </button>
            <div className="md-tile-tools">
              <button type="button" aria-label={t('删除灵感')} data-tooltip={t('删除灵感')} onClick={remove}><Icon name="trash" size={14} /></button>
            </div>
          </>
        )}
      </div>
      <div className="md-tile-body">
        <h3 className="md-tile-title" data-tooltip={raw.title}>{raw.title || t('（无标题）')}</h3>
        <div className="md-tile-foot">
          <SiteRow item={raw} category={category} />
          {bare ? null : (
            <div className="md-tile-pill">
              <button type="button" className="md-pill-main" onClick={compose} data-tooltip={t('成稿')}>{t('成稿')}</button>
              <button type="button" className="md-pill-caret" aria-label={t('更多操作')} onClick={more}><Icon name="chevD" size={12} /></button>
            </div>
          )}
        </div>
      </div>
    </article>
  )
}

function suppressClickOnButton(event) {
  return Boolean(event?.target?.closest?.('button'))
}