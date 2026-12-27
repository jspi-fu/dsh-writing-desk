import React from 'react'
import { draftIds, draftLabel, draftOf, GENERAL_DRAFT, hasUnpublishedChange, isArchived, PUBLICATION_LABEL, workHasText, workLatestRev, workState, workTitle } from '../src/work.js'
import { archiveWork, deleteWork, EMPTY_LIST, openWork, seenRevOf, setDesk, useDesk } from './desk.js'
import { startProduce } from './produce.js'
import { Dialog, Icon, IconButton } from './ui.jsx'
import { PLATFORM_ICON_SRC } from './platform-icons.js'
import { siteInitial } from './platform-targets.js'
import { plural, t, useLang } from './i18n.js'
import { fmtFullTime, relativeDay } from './util.js'

const byUpdatedDesc = (a, b) => Date.parse(b.updatedAt ?? b.createdAt ?? 0) - Date.parse(a.updatedAt ?? a.createdAt ?? 0)

function workTooltip(work) {
  const sources = (work.sourceSnapshot ?? []).map(source => source.title || t('（无标题）')).join(' / ')
  return [workTitle(work), sources ? t('来自《{title}》', { title: sources }) : '', !workHasText(work) ? t('还没有正文') : '', fmtFullTime(work.updatedAt ?? work.createdAt)].filter(Boolean).join('\n')
}

function coverOfWork(work) {
  const src = work.current?.cover?.src
  if (src) return src
  for (const source of work.sourceSnapshot ?? []) {
    if (source.poster) return source.poster
  }
  return null
}

function matchesQuery(work, needle) {
  if (!needle) return true
  const fields = [workTitle(work), ...(work.sourceSnapshot ?? []).map(source => source.title)]
  return fields.some(value => String(value ?? '').toLowerCase().includes(needle))
}

function dispatchUrlOf(work, targetId) {
  const target = work.publication?.targets?.[targetId]
  if (typeof target?.url === 'string' && target.url) return target.url
  const rows = work.publication?.dispatches ?? []
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]
    if (row?.platform === targetId && row.ok && row.url) return row.url
  }
  return null
}

function knownTargetsOf(state) {
  return Array.isArray(state?.knownSites) ? state.knownSites : []
}

function targetDisplayName(targetId, rows) {
  return targetId === GENERAL_DRAFT ? t('通用') : t(draftLabel(targetId, rows))
}

function targetIconOf(targetId, state) {
  return PLATFORM_ICON_SRC[targetId] ?? (typeof state?.siteIcons?.[targetId] === 'string' ? state.siteIcons[targetId] : '')
}

function openWorkDraft(workId, draftId) {
  openWork(workId)
  setDesk({ workDraft: { workId, draftId } })
}

function WorkTrailIcon({ id, name, state }) {
  if (id === GENERAL_DRAFT) return <span className="md-work-trail-icon is-general" aria-hidden="true"><Icon name="file-text" size={13} /></span>
  const icon = targetIconOf(id, state)
  if (icon) return <img className="md-work-trail-icon is-logo" src={icon} alt="" loading="lazy" draggable={false} />
  return <span className="md-work-trail-icon is-letter" aria-hidden="true">{siteInitial(name)}</span>
}

function DraftTrail({ work }) {
  const state = useDesk(s => s.state)
  const rows = knownTargetsOf(state)
  return (
    <span className="md-work-trail is-draft-list" role="group" aria-label={t('稿件')}>
      {draftIds(work).map(id => {
        const name = targetDisplayName(id, rows)
        const label = t('打开稿件：{name}', { name })
        return (
          <button type="button" key={id} className="md-work-trail-target is-draft"
            aria-label={label} data-tooltip={label}
            onClick={event => { event.stopPropagation(); openWorkDraft(work.id, id) }}
            onKeyDown={event => event.stopPropagation()}>
            <WorkTrailIcon id={id} name={name} state={state} />
          </button>
        )
      })}
    </span>
  )
}

function PublishedTrail({ work }) {
  const state = useDesk(s => s.state)
  const rows = knownTargetsOf(state)
  const targetIds = Object.keys(work.publication?.targets ?? {})
  if (!targetIds.length) return null
  return (
    <span className="md-work-trail is-published" role="group" aria-label={t('已发布')}>
      {targetIds.map(targetId => {
        const name = targetDisplayName(targetId, rows)
        const url = dispatchUrlOf(work, targetId)
        const changed = hasUnpublishedChange(work, targetId)
        const label = t('打开 {name} 的已发布稿', { name }) + (changed ? ` · ${t('有改动')}` : '')
        const status = `${name} · ${changed ? t('有改动') : t('已发布')}`
        const body = (
          <>
            <WorkTrailIcon id={targetId} name={name} state={state} />
            <span className="md-dot status-published" aria-hidden="true" />
            {changed ? <span className="md-work-trail-change" aria-hidden="true" /> : null}
          </>
        )
        return url ? (
          <a key={targetId} className="md-work-trail-target" href={url} target="_blank" rel="noreferrer"
            aria-label={label} data-tooltip={label}
            onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
            {body}
          </a>
        ) : (
          <span key={targetId} className="md-work-trail-target" role="img" aria-label={status} data-tooltip={status}>{body}</span>
        )
      })}
    </span>
  )
}

function useWorks() {
  const works = useDesk(s => s.state?.works ?? EMPTY_LIST)
  const settings = useDesk(s => s.settings)
  const query = useDesk(s => s.query).trim().toLowerCase()
  return React.useMemo(() => {
    const flag = { autoArchive: settings?.autoArchive !== false }
    const all = [...works].sort(byUpdatedDesc)
    return {
      unpublished: all.filter(work => !isArchived(work, flag)),
      archive: all.filter(work => isArchived(work, flag)),
      search: list => (query ? list.filter(work => matchesQuery(work, query)) : list),
    }
  }, [works, settings, query])
}

function StateBadge({ work }) {
  const state = workState(work)
  return (
    <span className={`md-work-state is-${state}`}>
      <span className={`md-dot status-${state}`} />
      {t(PUBLICATION_LABEL[state])}
    </span>
  )
}

function WorksTabs({ tab, counts, onChange }) {
  const tabs = [
    { id: 'unpublished', label: t('未发布'), count: counts.unpublished },
    { id: 'archive', label: t('归档'), count: counts.archive },
  ]
  return (
    <div className="md-works-tabs" role="tablist" aria-label={t('作品页签')}>
      {tabs.map(entry => (
        <button
          key={entry.id}
          type="button"
          role="tab"
          aria-selected={tab === entry.id}
          className={`md-works-tab ${tab === entry.id ? 'is-on' : ''}`}
          onClick={() => onChange(entry.id)}
        >
          {entry.label}
          <span className="md-works-tab-count">{entry.count}</span>
        </button>
      ))}
    </div>
  )
}

function WorksSearch({ query }) {
  return (
    <label className="md-search md-works-search">
      <Icon name="search" size={16} />
      <input
        value={query}
        onChange={event => setDesk({ query: event.target.value })}
        placeholder={t('搜索作品标题、来源')}
        aria-label={t('搜索作品')}
      />
      {query ? (
        <button type="button" className="md-search-clear" aria-label={t('清空搜索')} onClick={() => setDesk({ query: '' })}>
          <Icon name="close" size={12} />
        </button>
      ) : null}
    </label>
  )
}

function ArchiveNotes({ work }) {
  return hasUnpublishedChange(work) ? <span className="md-work-change">{t('有改动·未重新发布')}</span> : null
}

function WorkRow({ work, onDelete }) {
  const poster = coverOfWork(work)
  const title = workTitle(work) || t('（无标题）')
  const fresh = workLatestRev(work) > seenRevOf(work.id)
  return (
    <div className={`md-work-row ${fresh ? 'is-fresh' : ''}`}>
      <div
        className="md-work-row-open"
        role="button"
        tabIndex={0}
        onClick={() => openWork(work.id)}
        onKeyDown={event => {
          if (event.target !== event.currentTarget) return
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            openWork(work.id)
          }
        }}
        data-tooltip={workTooltip(work)}
        aria-label={t('打开作品《{title}》', { title })}
      >
        {poster ? <span className="md-work-row-art"><img src={poster} alt="" loading="lazy" draggable={false} /></span> : null}
        {fresh ? <span className="md-work-row-fresh" role="img" aria-label={t('有新写回')} data-tooltip={t('有新写回')} /> : null}
        <span className="md-work-row-copy">
          <strong className="md-work-row-title">{title}</strong>
          <span className="md-work-row-aside">
            <StateBadge work={work} />
            <time dateTime={work.updatedAt ?? work.createdAt} data-tooltip={fmtFullTime(work.updatedAt ?? work.createdAt)}>{relativeDay(work.updatedAt ?? work.createdAt)}</time>
            <span className="md-work-trails">
              <DraftTrail work={work} />
              <PublishedTrail work={work} />
            </span>
          </span>
        </span>
      </div>
      <div className="md-work-row-actions">
        <IconButton icon="archive" label={t('归档《{title}》', { title })} tooltip={t('归档')}
          className="md-work-row-act" size={15} onClick={() => archiveWork(work.id)} />
        <IconButton icon="trash" tone="danger" label={t('删除《{title}》', { title })} tooltip={t('删除')}
          className="md-work-row-act" size={15} onClick={() => onDelete(work)} />
      </div>
    </div>
  )
}

function WorkCard({ work, index }) {
  const poster = coverOfWork(work)
  const title = workTitle(work) || t('（无标题）')
  const coverText = (work.current?.coverText || '').trim()
  const fresh = workLatestRev(work) > seenRevOf(work.id)
  const sources = work.sourceSnapshot ?? []
  const firstSource = sources[0]?.title || t('（无标题）')
  const open = () => openWork(work.id)
  return (
    <div
      className={`md-work-card ${fresh ? 'is-fresh' : ''}`}
      role="button"
      tabIndex={0}
      data-tooltip={workTooltip(work)}
      aria-label={t('打开作品《{title}》', { title })}
      onClick={open}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          open()
        }
      }}
      style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}
    >
      <span className={`md-work-art ${poster ? '' : 'is-type'}`}>
        {poster
          ? <img src={poster} alt="" loading="lazy" draggable={false} />
          : <strong>{coverText || title}</strong>}
        <span className="md-work-no" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
      </span>
      <span className="md-work-body">
        <strong className="md-work-title">{title}</strong>
        <span className="md-work-meta">
          <StateBadge work={work} />
          {!workHasText(work) ? <span className="md-work-no-text">{t('还没有正文')}</span> : null}
          <time dateTime={work.updatedAt ?? work.createdAt} data-tooltip={fmtFullTime(work.updatedAt ?? work.createdAt)}>{relativeDay(work.updatedAt ?? work.createdAt)}</time>
        </span>
        {sources.length ? (
          <span className="md-work-source-line" data-tooltip={sources.map(s => s.title || t('（无标题）')).join(' / ')}>
            {t('来自《{title}》', { title: firstSource })}{sources.length > 1 ? ` +${sources.length - 1}` : ''}
          </span>
        ) : null}
        <span className="md-work-trails">
          <DraftTrail work={work} />
          <PublishedTrail work={work} />
        </span>
        <span className="md-work-card-foot"><ArchiveNotes work={work} /></span>
      </span>
    </div>
  )
}

function WorkFeature({ work }) {
  const poster = coverOfWork(work)
  const title = workTitle(work) || t('（无标题）')
  const coverText = (work.current?.coverText || '').trim()
  const fresh = workLatestRev(work) > seenRevOf(work.id)
  const sources = work.sourceSnapshot ?? []
  const firstSource = sources[0]?.title || t('（无标题）')
  const open = () => openWork(work.id)
  return (
    <div
      className={`md-work-feature ${fresh ? 'is-fresh' : ''}`}
      role="button"
      tabIndex={0}
      data-tooltip={workTooltip(work)}
      aria-label={t('打开作品《{title}》', { title })}
      onClick={open}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          open()
        }
      }}
    >
      <span className="md-work-feature-copy">
        <strong className="md-work-feature-title">{title}</strong>
        {sources.length ? (
          <span className="md-work-source-line" data-tooltip={sources.map(s => s.title || t('（无标题）')).join(' / ')}>
            {t('来自《{title}》', { title: firstSource })}{sources.length > 1 ? ` +${sources.length - 1}` : ''}
          </span>
        ) : null}
        <span className="md-work-trails">
          <DraftTrail work={work} />
          <PublishedTrail work={work} />
        </span>
        <span className="md-work-feature-foot">
          <StateBadge work={work} />
          <time dateTime={work.updatedAt ?? work.createdAt} data-tooltip={fmtFullTime(work.updatedAt ?? work.createdAt)}>{relativeDay(work.updatedAt ?? work.createdAt)}</time>
          <ArchiveNotes work={work} />
          <span className="md-work-feature-open" aria-hidden="true"><Icon name="chevR" size={15} /></span>
        </span>
      </span>
      <span className="md-work-feature-art">
        <span className={`md-work-art ${poster ? '' : 'is-type'}`}>
          {poster
            ? <img src={poster} alt="" loading="eager" draggable={false} />
            : <strong>{coverText || title}</strong>}
        </span>
      </span>
    </div>
  )
}

function Gallery({ works, offset = 0 }) {
  return (
    <div className="md-works">
      {works.map((work, index) => <WorkCard key={work.id} work={work} index={index + offset} />)}
    </div>
  )
}

function CatalogueHead({ count, query }) {
  return (
    <div className="md-works-rubric">
      <span className="md-works-rubric-label">{query ? t('搜索结果') : t('作品目录')}</span>
      <i className="md-works-rubric-rule" aria-hidden="true" />
      <span className="md-works-rubric-count" aria-live="polite">
        {query
          ? t(plural(count, '找到 1 篇', '找到 {n} 篇'), { n: count })
          : t(plural(count, '共 1 篇', '共 {n} 篇'), { n: count })}
      </span>
    </div>
  )
}

function NoResults() {
  return (
    <div className="md-works-nomatch">
      <p>{t('没有找到匹配的作品。')}</p>
      <button type="button" className="md-link-btn" onClick={() => setDesk({ query: '' })}>{t('清空搜索')}</button>
    </div>
  )
}

function EmptyUnpublished() {
  const write = async () => {
    await startProduce({})
  }
  return (
    <div className="md-works-empty">
      <p className="md-works-empty-said">{t('还没有未发布的作品。')}</p>
      <div className="md-works-empty-acts">
        <button type="button" className="md-btn is-primary" onClick={write}>
          <Icon name="pen" size={14} />
          {t('写一篇')}
        </button>
        <button type="button" className="md-btn" onClick={() => setDesk({ view: 'home' })}>
          <Icon name="wall" size={14} />
          {t('去灵感墙')}
        </button>
      </div>
    </div>
  )
}

function EmptyArchive() {
  return (
    <div className="md-works-empty">
      <p className="md-works-empty-said">{t('发布过的作品会收在这里。')}</p>
    </div>
  )
}

export function DeleteWorkDialog({ work, onClose }) {
  useLang()
  const [busy, setBusy] = React.useState(false)
  const close = () => { if (!busy) onClose() }
  const title = workTitle(work) || t('（无标题）')
  const count = draftIds(work).filter(id => draftOf(work, id)).length
  const remove = async () => {
    setBusy(true)
    if (await deleteWork(work.id)) onClose()
    else setBusy(false)
  }
  return (
    <Dialog title={t('删除作品')} onClose={close} width={420}>
      <div className="md-form">
        <p className="md-muted">{t('删除《{title}》？这部作品有 {n} 份稿件；来源素材会留着，还能再成稿。', { title, n: count })}</p>
        <div className="md-form-foot">
          <span className="md-grow" />
          <button type="button" className="md-btn" onClick={close} disabled={busy}>{t('取消')}</button>
          <button type="button" className="md-btn is-danger" onClick={remove} disabled={busy}>{t('删除作品')}</button>
        </div>
      </div>
    </Dialog>
  )
}

export function ContentView() {
  useLang()
  const [tab, setTab] = React.useState('unpublished')
  const [pendingDelete, setPendingDelete] = React.useState(null)
  const { unpublished, archive, search } = useWorks()
  const query = useDesk(s => s.query)
  const pool = tab === 'archive' ? archive : unpublished
  const rows = search(pool)
  return (
    <div className="md-page md-works-page">
      <header className="md-works-head">
        <WorksTabs tab={tab} counts={{ unpublished: unpublished.length, archive: archive.length }} onChange={setTab} />
        {pool.length ? <WorksSearch query={query} /> : null}
      </header>
      {!pool.length ? (
        tab === 'archive' ? <EmptyArchive /> : <EmptyUnpublished />
      ) : !rows.length ? (
        <NoResults />
      ) : tab === 'archive' ? (
        <>
          <CatalogueHead count={rows.length} query={Boolean(query.trim())} />
          <WorkFeature work={rows[0]} />
          {rows.length > 1 ? <Gallery works={rows.slice(1)} offset={1} /> : null}
        </>
      ) : (
        <div className="md-work-list">
          {rows.map(work => <WorkRow key={work.id} work={work} onDelete={setPendingDelete} />)}
        </div>
      )}
      {pendingDelete && <DeleteWorkDialog key={pendingDelete.id} work={pendingDelete} onClose={() => setPendingDelete(current => current === pendingDelete ? null : current)} />}
    </div>
  )
}
