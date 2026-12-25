import React from 'react'
import { awaitingSchedule } from '../src/state.js'
import { selectScheduleFocus } from '../src/schedule-focus.js'
import { dispatchOps, EMPTY_LIST, openCapsule, openItem, useDesk } from './desk.js'
import focusCss from './schedule-focus.css'
import { t, useLang } from './i18n.js'
import { takeInFiles } from './take-in.js'
import { isBlessing, monthNotes } from './tips.js'
import { Icon, IconButton, Dialog } from './ui.jsx'
import { nextSlot } from './schedule-time.js'
import { ScheduleBox } from './schedule-form.jsx'
import { STATUS_LABEL, capsuleMembers, categoryOf, computeStreak, coverOf, dayKey, fmtDate, fmtFullTime, fmtTime, isIdea, itemIcon, posterOf, relativeDay, unit } from './util.js'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const TYPE = 'text/writing-desk-item'
const CAPSULE_TYPE = 'text/writing-desk-capsule'

function startDrag(event, id) {
  event.dataTransfer.setData(TYPE, id)
  event.dataTransfer.effectAllowed = 'move'
}

function startCapsuleDrag(event, capsule) {
  event.dataTransfer.setData(CAPSULE_TYPE, capsule.id)
  event.dataTransfer.effectAllowed = 'move'
}

function schedulable(event) {
  const types = Array.from(event.dataTransfer?.types ?? [])
  return types.includes('Files') || types.includes(TYPE) || types.includes(CAPSULE_TYPE)
}

function moveTo(items, id, date) {
  const item = items.find(i => i.id === id)
  if (!item) return
  const target = nextSlot(new Date(), date)
  dispatchOps([{ op: 'schedule_item', id, scheduledAt: target.toISOString() }], { label: t('修改排期') })
}

function scheduleCapsule(items, capsules, id, date) {
  const capsule = capsules.find(row => row.id === id)
  if (!capsule) return
  const byId = new Map(items.map(item => [item.id, item]))
  const members = capsule.itemIds.map(itemId => byId.get(itemId)).filter(Boolean)
  if (!members.length) return
  const when = nextSlot(new Date(), date).toISOString()
  dispatchOps(members.map(item => ({ op: 'schedule_item', id: item.id, scheduledAt: when })), { label: t('排到 {date}', { date: fmtDate(date) }) })
}

function unscheduleInto(items, capsules, event) {
  const id = event.dataTransfer?.getData(TYPE)
  if (id) {
    const item = items.find(row => row.id === id)
    if (!item?.scheduledAt) return false
    dispatchOps([{ op: 'schedule_item', id, scheduledAt: null }], { label: t('取消排期') })
    return true
  }
  const capsuleId = event.dataTransfer?.getData(CAPSULE_TYPE)
  if (!capsuleId) return false
  const capsule = capsules.find(row => row.id === capsuleId)
  const rows = (capsule?.itemIds ?? []).map(itemId => items.find(row => row.id === itemId)).filter(row => row?.scheduledAt)
  if (!rows.length) return false
  dispatchOps(rows.map(row => ({ op: 'schedule_item', id: row.id, scheduledAt: null })), { label: t('取消排期') })
  return true
}

function useDayMap() {
  const items = useDesk(s => s.state.items)
  return React.useMemo(() => {
    const map = new Map()
    for (const item of items) {
      if (!isIdea(item)) continue
      const key = dayKey(item.createdAt)
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(item)
    }
    return map
  }, [items])
}

function TipStamp({ note, onOpen }) {
  const text = t(note.text)
  const face = isBlessing(note.text) ? '宜' : text.slice(0, 1)
  return (
    <span className="md-cal-stamp">
      <button type="button" className={`md-stamp is-type tone-${note.tone}`} data-tooltip={text} aria-label={text} onClick={onOpen}>
        <span>{face}</span>
      </button>
    </span>
  )
}

function TipNote({ note, onClose }) {
  const text = t(note.text)
  const blessing = isBlessing(note.text)
  const vertical = /[\u4e00-\u9fff]/.test(text)
  return (
    <Dialog title={t('小纸条')} onClose={onClose} width={vertical ? 260 : 440} className="md-tip-note">
      <div className={`md-tip-paper ${vertical ? 'is-vertical' : 'is-horizontal'} ${blessing ? 'is-blessing' : 'is-usage'}`}>
        <span className="md-tip-seal" aria-hidden="true">{blessing ? '宜' : '知'}</span>
        <p className="md-tip-verse">{text}</p>
        <span className="md-tip-sign">
          <time>{t('{month}月{day}日', { month: note.month + 1, day: note.day })}</time>
          <span>{t('宜事签')}</span>
        </span>
      </div>
    </Dialog>
  )
}

function Thumb({ item }) {
  const poster = posterOf(item)
  return <span className="md-cal-thumb">{poster ? <img src={poster} alt="" draggable={false} loading="lazy" /> : null}</span>
}

function Chip({ item }) {
  return (
    <button type="button" className={`md-cal-chip status-${item.status}`} draggable data-tooltip={`${item.title}\n${fmtFullTime(item.scheduledAt)}`} onDragStart={event => startDrag(event, item.id)} onClick={() => openItem(item.id)}>
      <Thumb item={item} />
      <span className="md-cal-chip-text"><time>{fmtTime(item.scheduledAt)}</time><span>{item.title}</span></span>
    </button>
  )
}

function CapsuleThumb({ members }) {
  const shown = members.slice(0, 4)
  return (
    <span className="md-cal-thumb md-cal-stack" aria-hidden="true">
      {shown.map(item => {
        const poster = posterOf(item)
        const category = categoryOf(item)
        return poster
          ? <img key={item.id} src={poster} alt="" draggable={false} loading="lazy" />
          : <i key={item.id} className={`is-${category}`}><Icon name={category === 'link' ? 'link' : category === 'file' ? 'folder' : 'pen'} size={8} /></i>
      })}
      {Array.from({ length: 4 - shown.length }, (_, index) => <i className="is-empty" key={`empty-${index}`} />)}
    </span>
  )
}

function CapsuleChip({ capsule, members }) {
  return (
    <button type="button" className="md-cal-chip is-capsule" draggable data-tooltip={`${capsule.name}（${members.length} 张）\n${fmtFullTime(members[0].scheduledAt)}`} onDragStart={event => startCapsuleDrag(event, capsule)} onClick={() => openCapsule(capsule.id)}>
      <CapsuleThumb members={members} />
      <span className="md-cal-chip-text"><time>{fmtTime(members[0].scheduledAt)}</time><span>{capsule.name}</span></span>
      <em className="md-cal-chip-count">{members.length}</em>
    </button>
  )
}

function Calendar({ items, capsules }) {
  const [cursor, setCursor] = React.useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [over, setOver] = React.useState(null)
  const [openDay, setOpenDay] = React.useState(null)
  const [openTip, setOpenTip] = React.useState(null)
  const days = useDayMap()
  const y = cursor.getFullYear()
  const m = cursor.getMonth()
  const first = new Date(y, m, 1).getDay()
  const cells = []
  for (let i = 0; i < 42; i += 1) cells.push(new Date(y, m, i - first + 1))
  const rows = cells[28].getMonth() !== m ? cells.slice(0, 28) : cells[35].getMonth() === m ? cells : cells.slice(0, 35)
  const byDay = React.useMemo(() => {
    const capsuleOf = new Map()
    for (const capsule of capsules) for (const id of capsule.itemIds) capsuleOf.set(id, capsule)
    const raw = new Map()
    for (const item of items) {
      if (!item.scheduledAt || item.parentId) continue
      const key = dayKey(item.scheduledAt)
      if (!raw.has(key)) raw.set(key, [])
      raw.get(key).push(item)
    }
    const map = new Map()
    for (const [key, list] of raw) {
      list.sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))
      const seen = new Map()
      const entries = []
      for (const item of list) {
        const capsule = capsuleOf.get(item.id)
        const at = Date.parse(item.scheduledAt)
        if (!capsule) { entries.push({ type: 'item', id: item.id, item, at }); continue }
        const entry = seen.get(capsule.id)
        if (entry) entry.members.push(item)
        else { const fresh = { type: 'capsule', id: capsule.id, capsule, members: [item], at }; seen.set(capsule.id, fresh); entries.push(fresh) }
      }
      entries.sort((a, b) => a.at - b.at)
      map.set(key, entries)
    }
    return map
  }, [items, capsules])
  const today = dayKey(new Date())
  const prefix = `${y}-${String(m + 1).padStart(2, '0')}`
  const notes = React.useMemo(() => {
    const busy = new Set()
    for (const [key, entries] of byDay) if (key.startsWith(prefix) && entries.length) busy.add(Number(key.slice(-2)))
    return monthNotes(prefix, new Date(y, m + 1, 0).getDate(), busy)
  }, [byDay, prefix, y, m])
  const monthIdeas = [...days.entries()].filter(([key]) => key.startsWith(prefix)).reduce((sum, [, list]) => sum + list.length, 0)
  const monthPosts = [...byDay.keys()].filter(key => key.startsWith(prefix)).reduce((sum, key) => sum + byDay.get(key).length, 0)
  const streak = computeStreak(items)
  return (
    <section className="md-tile md-cal-tile">
      <header className="md-cal-head">
        <div className="md-cal-num">{String(m + 1).padStart(2, '0')}</div>
        <div className="md-cal-month"><span>{y}</span><em>{MONTHS[m]}</em></div>
        <dl className="md-cal-stats">
          <div><dt>{t('连续记录')}</dt><dd>{streak}<small>{unit(streak, '天')}</small></dd></div>
          <div><dt>{t('本月灵感')}</dt><dd>{monthIdeas}<small>{t('条')}</small></dd></div>
          <div><dt>{t('本月排期')}</dt><dd>{monthPosts}<small>{t('条')}</small></dd></div>
        </dl>
        <span className="md-grow" />
        <IconButton icon="chevL" label={t('上个月')} onClick={() => setCursor(new Date(y, m - 1, 1))} />
        <button type="button" className="md-pill is-small" onClick={() => setCursor(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>{t('今天')}</button>
        <IconButton icon="chevR" label={t('下个月')} onClick={() => setCursor(new Date(y, m + 1, 1))} />
      </header>
      <div className="md-cal-weeks">{WEEK.map(w => <span key={w}>{t(w)}</span>)}</div>
      <div className="md-cal-grid" role="grid" style={{ '--rows': rows.length / 7 }}>
        {rows.map((date) => {
          const key = dayKey(date)
          const posts = byDay.get(key) ?? []
          const isToday = key === today
          const note = date.getMonth() === m && !posts.length ? notes.get(date.getDate()) : null
          return (
            <div
              key={key}
              role="gridcell"
              className={`md-cal-cell ${date.getMonth() !== m ? 'is-outside' : ''} ${isToday ? 'is-today' : ''} ${over === key ? 'is-over' : ''}`}
              onDragOver={(event) => {
                if (!schedulable(event)) return
                event.preventDefault()
                if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
                setOver(key)
              }}
              onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(o => (o === key ? null : o)) }}
              onDrop={(event) => {
                if (!schedulable(event)) return
                event.preventDefault()
                setOver(null)
                const files = Array.from(event.dataTransfer?.files ?? [])
                if (files.length) {
                  takeInFiles(files, { day: date })
                  return
                }
                const capsuleId = event.dataTransfer.getData(CAPSULE_TYPE)
                if (capsuleId) {
                  scheduleCapsule(items, capsules, capsuleId, date)
                  return
                }
                const id = event.dataTransfer.getData(TYPE)
                if (id) moveTo(items, id, date)
              }}
            >
              <div className="md-cal-cell-top">
                <span className="md-cal-date">{date.getDate()}</span>
                {note ? <TipStamp note={note} onOpen={() => setOpenTip({ ...note, day: date.getDate(), month: m })} /> : null}
              </div>
              <div className="md-cal-posts">
                {posts.slice(0, 2).map(entry => (entry.type === 'capsule' ? <CapsuleChip key={`cap:${entry.id}`} capsule={entry.capsule} members={entry.members} /> : <Chip key={entry.id} item={entry.item} />))}
                {posts.length > 2 ? <button type="button" className="md-cal-more" onClick={() => setOpenDay(key)}>{t('还有 {n} 条', { n: posts.length - 2 })}</button> : null}
              </div>
            </div>
          )
        })}
      </div>
      {openDay ? (
        <Dialog title={t('{date} 的排期', { date: fmtDate(openDay) })} onClose={() => setOpenDay(null)}>
          <div className="md-day-list">
            {(byDay.get(openDay) ?? []).map(entry => (
              <button type="button" key={`${entry.type}:${entry.id}`} onClick={() => { setOpenDay(null); entry.type === 'capsule' ? openCapsule(entry.id) : openItem(entry.id) }}>
                <time>{fmtTime(entry.item?.scheduledAt ?? entry.members?.[0]?.scheduledAt)}</time>
                <span>{entry.type === 'capsule' ? entry.capsule.name : entry.item.title}</span>
              </button>
            ))}
          </div>
        </Dialog>
      ) : null}
      {openTip ? <TipNote note={openTip} onClose={() => setOpenTip(null)} /> : null}
    </section>
  )
}

function TrayCapsule({ capsule, members, pending, merge, drop }) {
  return (
    <button type="button" draggable className={`md-tray-item is-capsule ${merge ? 'is-merge' : ''}`} onDragStart={event => startCapsuleDrag(event, capsule)} onClick={() => openCapsule(capsule.id)} {...drop}>
      <span className="md-capsule-mini" aria-hidden="true">
        {members.slice(0, 3).map((member, index) => {
          const poster = posterOf(member)
          const category = categoryOf(member)
          return (
            <span key={member.id} className={`md-capsule-mini-sheet is-${category}`} style={{ '--i': index }}>
              {poster
                ? <img src={poster} alt="" loading="lazy" draggable={false} />
                : <Icon name={category === 'link' ? 'link' : category === 'file' ? 'folder' : 'pen'} size={13} />}
            </span>
          )
        })}
      </span>
      <span className="md-tray-pile">
        <span className="md-tray-pile-name">{capsule.name}</span>
        <span className="md-tray-pile-meta">
          <em className="md-tray-count">{pending < members.length ? `${pending}/${members.length}` : t('{n} 张', { n: members.length })}</em>
          <span>{t('胶囊')}</span>
        </span>
      </span>
    </button>
  )
}

function FocusArtwork({ focus }) {
  const isCapsule = focus.type === 'capsule'
  const shown = isCapsule ? focus.members.slice(0, 4) : [focus.item]
  return (
    <span className="md-schedule-focus-media" aria-hidden="true">
      <span className={`md-schedule-focus-art ${isCapsule ? 'is-capsule' : 'is-single'}`}>
        {shown.map(member => {
          const cover = coverOf(member)
          return (
            <span key={member.id} className={`md-schedule-focus-sheet is-${categoryOf(member)}`}>
              {cover ? <img src={cover} alt="" draggable={false} loading="lazy" /> : <Icon name={itemIcon(member)} size={isCapsule ? 20 : 34} />}
            </span>
          )
        })}
        {isCapsule ? Array.from({ length: Math.max(0, 4 - shown.length) }, (_, index) => <span className="md-schedule-focus-sheet is-empty" key={`empty-${index}`} />) : null}
        {isCapsule ? <span className="md-schedule-focus-count">{focus.members.length}</span> : null}
      </span>
    </span>
  )
}

function capsuleSituation(focus) {
  const counts = new Map()
  for (const member of focus.members) {
    const label = STATUS_LABEL[member.status] ?? STATUS_LABEL.idea
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return [...counts].map(([label, count]) => `${t(label)} ${count}`).join(' · ')
}

function ScheduleFocus({ items, capsules }) {
  const [now, setNow] = React.useState(() => new Date())
  const focusCardRef = React.useRef(null)
  const [rippleActive, setRippleActive] = React.useState(false)
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const focus = React.useMemo(() => selectScheduleFocus(items, capsules, now), [items, capsules, now])
  React.useEffect(() => {
    const node = focusCardRef.current
    if (!node || !focus?.id) {
      setRippleActive(false)
      return undefined
    }
    let inView = true
    const sync = () => setRippleActive(inView && !document.hidden)
    const observer = typeof window.IntersectionObserver === 'function'
      ? new window.IntersectionObserver(([entry]) => {
        inView = entry.isIntersecting
        sync()
      }, { threshold: 0.08 })
      : null
    if (observer) {
      inView = false
      observer.observe(node)
    }
    document.addEventListener('visibilitychange', sync)
    sync()
    return () => {
      observer?.disconnect()
      document.removeEventListener('visibilitychange', sync)
    }
  }, [focus?.id])
  const isCapsule = focus?.type === 'capsule'
  const title = isCapsule ? focus.capsule.name : focus?.item.title
  const status = focus ? t(STATUS_LABEL[focus.item.status] ?? STATUS_LABEL.idea) : ''
  const dayMark = focus ? String(new Date(focus.timestamp).getDate()).padStart(2, '0') : ''

  return (
    <section className={`md-schedule-focus ${focus ? 'has-focus' : 'is-empty'}`} aria-label={t('下一条')}>
      {focus ? (
        <button ref={focusCardRef} type="button" className={`md-schedule-focus-card${rippleActive ? ' is-ripple-active' : ''}`} data-tooltip={`${title || t('未命名')}\n${fmtFullTime(focus.scheduledAt)}`} onClick={() => isCapsule ? openCapsule(focus.id) : openItem(focus.id)}>
          <span className="md-schedule-focus-day" aria-hidden="true">{dayMark}</span>
          <span className="md-schedule-focus-ripple" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => <span key={index} style={{ '--ripple-index': index }} />)}
          </span>
          <span className="md-schedule-focus-head">
            <span><Icon name="calendar" size={14} />{t('下一条')}<span className="md-schedule-focus-edition" aria-hidden="true">SCHEDULE</span></span>
            <span className={`md-schedule-focus-relative ${focus.timestamp <= now.getTime() ? 'is-due' : ''}`}>{relativeDay(focus.scheduledAt, { now, due: focus.timestamp <= now.getTime() })}</span>
          </span>
          <FocusArtwork focus={focus} />
          <span className="md-schedule-focus-body">
            <strong>{title || t('未命名')}</strong>
            <span className="md-schedule-focus-time"><Icon name="clock" size={13} /><time dateTime={focus.scheduledAt}>{fmtDate(focus.scheduledAt)} · {fmtTime(focus.scheduledAt)}</time></span>
            <span className="md-schedule-focus-meta">
              <span>{isCapsule ? `${t('胶囊')} · ${t('{n} 张', { n: focus.members.length })}` : (focus.item.platform ? t(focus.item.platform) : t('灵感'))}</span>
              <span>{isCapsule ? `${focus.scheduledCount}/${focus.members.length} ${t('已排期')} · ${capsuleSituation(focus)}` : status}</span>
            </span>
          </span>
        </button>
      ) : (
        <div className="md-schedule-focus-empty">
          <header className="md-schedule-focus-head">
            <span><Icon name="calendar" size={14} />{t('下一条')}</span>
          </header>
          <div className="md-schedule-focus-empty-content">
            <Icon name="calendar" size={24} />
            <div>
              <p>{t('还没有有效排期')}</p>
              <span>{t('把灵感或胶囊拖到日历上，最近的一条会留在这里。')}</span>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

function Rail({ state, items, capsules }) {
  const [over, setOver] = React.useState(false)
  const [mergeOver, setMergeOver] = React.useState(null)
  const byId = new Map(items.map(item => [item.id, item]))
  const capsuleById = new Map(capsules.map(row => [row.id, row]))
  const memberOf = new Set()
  for (const capsule of capsules) for (const id of capsule.itemIds) memberOf.add(id)
  const waiting = items.filter(item => awaitingSchedule(state, item))
  const loose = waiting.filter(i => !memberOf.has(i.id))
  const ideas = loose
  const pendingCapsules = []
  for (const capsule of capsules) {
    const members = capsuleMembers(capsule, items)
    if (members.length < 2) continue
    const queue = members.filter(item => awaitingSchedule(state, item))
    if (!queue.length) continue
    pendingCapsules.push({ capsule, members, pending: queue.length })
  }

  const dragSource = (event) => {
    const itemId = event.dataTransfer?.getData(TYPE)
    if (itemId) return { kind: 'item', id: itemId }
    const capsuleId = event.dataTransfer?.getData(CAPSULE_TYPE)
    if (capsuleId) return { kind: 'capsule', id: capsuleId }
    return null
  }
  const combine = (event, target) => {
    const source = dragSource(event)
    if (!source) return
    event.preventDefault()
    event.stopPropagation()
    setMergeOver(null)
    if (source.kind === target.kind && source.id === target.id) return
    if (unscheduleInto(items, capsules, event)) return
    if (source.kind === 'item') {
      const sourceItem = byId.get(source.id)
      if (!sourceItem) return
      const targetCapsule = target.kind === 'capsule' ? capsuleById.get(target.id) : null
      if (targetCapsule) {
        if (targetCapsule.itemIds.includes(sourceItem.id)) return
        dispatchOps([{ op: 'update_capsule', id: targetCapsule.id, itemIds: [...targetCapsule.itemIds, sourceItem.id] }], { label: t('并入胶囊') })
        return
      }
      const targetItem = byId.get(target.id)
      if (!targetItem) return
      dispatchOps([{ op: 'add_capsule', itemIds: [targetItem.id, sourceItem.id] }], { label: t('合成胶囊') })
      return
    }
    const sourceCapsule = capsuleById.get(source.id)
    if (!sourceCapsule) return
    if (target.kind === 'item') {
      const targetItem = byId.get(target.id)
      if (!targetItem || sourceCapsule.itemIds.includes(targetItem.id)) return
      dispatchOps([{ op: 'update_capsule', id: sourceCapsule.id, itemIds: [...sourceCapsule.itemIds, targetItem.id] }], { label: t('收进胶囊') })
      return
    }
    const targetCapsule = capsuleById.get(target.id)
    if (!targetCapsule) return
    const merged = [...targetCapsule.itemIds]
    for (const id of sourceCapsule.itemIds) if (!merged.includes(id)) merged.push(id)
    dispatchOps([
      { op: 'update_capsule', id: targetCapsule.id, itemIds: merged },
      { op: 'delete_capsule', id: sourceCapsule.id },
    ], { label: t('合并胶囊') })
  }
  const dropFor = (kind, id) => ({ kind, id, key: `${kind}:${id}` })
  const hasInternal = (event) => {
    const types = Array.from(event.dataTransfer?.types ?? [])
    return types.includes(TYPE) || types.includes(CAPSULE_TYPE)
  }
  const dropProps = (target) => ({
    onDragOver: (event) => {
      if (!hasInternal(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      setMergeOver(target.key)
    },
    onDragLeave: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMergeOver(current => current === target.key ? null : current) },
    onDrop: (event) => combine(event, target),
  })

  return (
    <aside className="md-rail-col">
      <ScheduleFocus items={items} capsules={capsules} />
      <section
        className={`md-tile md-tray ${over ? 'is-over' : ''}`}
        aria-label={t('待排期')}
        onDragOver={(event) => {
          if (!schedulable(event)) return
          event.preventDefault()
          if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
          setOver(true)
        }}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(false) }}
        onDrop={(event) => {
          if (!schedulable(event)) return
          event.preventDefault()
          setOver(false)
          const files = Array.from(event.dataTransfer?.files ?? [])
          if (files.length) {
            takeInFiles(files, { origin: 'drop' })
            return
          }
          unscheduleInto(items, capsules, event)
        }}
      >
        <header className="md-tile-head">
          <h2>{t('待排期')}</h2>
          <span className="md-tile-meta">{t('拖到日历或点 +')}</span>
          <span className="md-grow" />
          <span className="md-tile-meta">{ideas.length + pendingCapsules.length}</span>
        </header>
        <div className="md-tray-scroll">
          {!ideas.length && !pendingCapsules.length ? <p className="md-tray-empty">{t('记下灵感或做好稿子后，从这里拖到日历上，或点右侧 + 排期。')}</p> : null}
          <div className="md-tray-list">
            {pendingCapsules.map(({ capsule, members, pending }) => {
              const target = dropFor('capsule', capsule.id)
              return (
                <div className="md-tray-entry" key={capsule.id}>
                  <div className="md-tray-entry-main">
                    <TrayCapsule capsule={capsule} members={members} pending={pending} merge={mergeOver === target.key} drop={dropProps(target)} />
                    <ScheduleBox item={members[0]} variant="plus" />
                  </div>
                </div>
              )
            })}
            {ideas.map(item => {
              const target = dropFor('item', item.id)
              return (
                <div className="md-tray-entry" key={item.id}>
                  <div className="md-tray-entry-main">
                    <button type="button" draggable className={`md-tray-item ${mergeOver === target.key ? 'is-merge' : ''}`} onDragStart={event => startDrag(event, item.id)} onClick={() => openItem(item.id)} {...dropProps(target)}>
                      <Thumb item={item} />
                      <span>{item.title}</span>
                    </button>
                    <ScheduleBox item={item} variant="plus" />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </section>
    </aside>
  )
}

export function ScheduleView() {
  useLang()
  const state = useDesk(s => s.state)
  const items = useDesk(s => s.state.items)
  const capsules = useDesk(s => s.state?.capsules ?? EMPTY_LIST)
  return (
    <div className="md-board-page">
      <style>{focusCss}</style>
      <div className="md-schedule">
        <Calendar items={items} capsules={capsules} />
        <Rail state={state} items={items} capsules={capsules} />
      </div>
    </div>
  )
}