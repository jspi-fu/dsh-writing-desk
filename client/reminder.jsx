// 排期提醒:到点后在应用左下角显示一条细条,8 秒后收敛为今日计数。
// 稍后 1 小时与知道了 3 秒撤销都只放浏览器临时状态,不把 remindedAt 当未来静音时间。
import React from 'react'
import { EMPTY_LIST, dispatchOps, openCapsule, openItem, refreshState, useDesk } from './desk.js'
import { t, useLang } from './i18n.js'
import { Icon } from './ui.jsx'
import { fmtWhen } from './util.js'
import { reminderDue } from '../src/state.js'
import css from './reminder.css'

const TICK_MS = 30_000
const ACK_STORE = 'md.reminder.acked'
const SNOOZE_STORE = 'md.reminder.snoozed'
const ACK_LIMIT = 120
const SNOOZE_MS = 60 * 60 * 1000

function readMap(key) {
  try {
    if (typeof window === 'undefined') return {}
    const raw = JSON.parse(window.localStorage.getItem(key) || '{}')
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  } catch {
    return {}
  }
}

function readAcked() {
  const rows = readMap(ACK_STORE)
  return new Set(Array.isArray(rows) ? rows.filter(row => typeof row === 'string') : [])
}

function saveAcked(acked) {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(ACK_STORE, JSON.stringify([...acked].slice(-ACK_LIMIT)))
  } catch { /* 本地兜底失败就只靠服务端 */ }
}

function ackKey(alert) {
  return `${alert.key}@${alert.at}`
}

function dueAlerts(items, capsules, now) {
  const seen = new Set()
  const alerts = []
  for (const item of items) {
    if (!reminderDue(item, now)) continue
    const capsule = capsules.find(row => (row.itemIds ?? []).includes(item.id))
    const key = capsule ? `capsule:${capsule.id}` : `item:${item.id}`
    if (seen.has(key)) continue
    seen.add(key)
    const members = capsule
      ? (capsule.itemIds ?? []).map(id => items.find(row => row.id === id)).filter(Boolean)
      : [item]
    alerts.push({ key, capsule, item, members, at: item.scheduledAt })
  }
  return alerts.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

function ReminderBanner({ panelId, layout }) {
  useLang()
  const items = useDesk(state => state.state?.items ?? EMPTY_LIST)
  const capsules = useDesk(state => state.state?.capsules ?? EMPTY_LIST)
  const [tick, setTick] = React.useState(0)
  const [acked, setAcked] = React.useState(readAcked)
  const [snoozed, setSnoozed] = React.useState(() => readMap(SNOOZE_STORE))
  const [collapsed, setCollapsed] = React.useState(false)
  const [undoAck, setUndoAck] = React.useState(null)

  React.useEffect(() => {
    const timer = setInterval(() => {
      setTick(n => n + 1)
      refreshState()
    }, TICK_MS)
    return () => clearInterval(timer)
  }, [])

  const now = new Date()
  const alerts = React.useMemo(() => dueAlerts(items, capsules, now).filter(alert => {
    if (acked.has(ackKey(alert))) return false
    const until = Number(snoozed[ackKey(alert)] ?? 0)
    return !Number.isFinite(until) || until <= now.getTime()
  }), [items, capsules, tick, acked, snoozed])
  const alert = alerts[0]
  const alertKey = alert ? ackKey(alert) : ''

  React.useEffect(() => {
    setCollapsed(false)
    if (!alertKey) return undefined
    const timer = setTimeout(() => setCollapsed(true), 8000)
    return () => clearTimeout(timer)
  }, [alertKey])

  React.useEffect(() => {
    if (!undoAck) return undefined
    const timer = setTimeout(() => setUndoAck(null), 3000)
    return () => clearTimeout(timer)
  }, [undoAck])

  if (!alert && !undoAck) return null
  const title = alert?.capsule?.name || alert?.item?.title || t('（无标题）')
  const open = () => {
    layout?.selectPanel?.(panelId)
    if (alert.capsule) openCapsule(alert.capsule.id)
    else openItem(alert.item.id)
  }
  const ack = () => {
    if (!alert) return
    const key = ackKey(alert)
    const next = new Set(acked)
    next.add(key)
    saveAcked(next)
    setAcked(next)
    setUndoAck({ key, title: alert.capsule?.name || alert.item.title || t('（无标题）'), itemId: alert.item.id })
    dispatchOps([{ op: 'ack_reminder', id: alert.item.id }], { label: t('知道了'), undoable: false, silent: true, quiet: true })
  }
  const undo = () => {
    if (!undoAck) return
    const next = new Set(acked)
    next.delete(undoAck.key)
    saveAcked(next)
    setAcked(next)
    dispatchOps([{ op: 'unack_reminder', id: undoAck.itemId }], { label: t('撤销'), undoable: false, silent: true, quiet: true })
    setUndoAck(null)
  }
  const snooze = () => {
    if (!alert) return
    const next = { ...snoozed, [ackKey(alert)]: Date.now() + SNOOZE_MS }
    setSnoozed(next)
    try {
      if (typeof window !== 'undefined') window.localStorage.setItem(SNOOZE_STORE, JSON.stringify(next))
    } catch { /* 隐私模式下只收起当前会话 */ }
  }

  return (
    <>
      <style>{css}</style>
      {undoAck ? (
        <div className={`md-reminder is-undo ${alert ? '' : 'is-undo-only'}`} role="status" aria-live="polite">
          <span className="md-reminder-icon" aria-hidden="true"><Icon name="check" size={15} /></span>
          <span className="md-reminder-title">{t('已收起「{title}」', { title: undoAck.title })}</span>
          <button type="button" className="md-reminder-btn" onClick={undo}>{t('撤销')}</button>
        </div>
      ) : null}
      {alert ? (collapsed ? (
        <div className="md-reminder is-compact" role="status" aria-live="polite">
          <span className="md-reminder-icon" aria-hidden="true"><Icon name="clock" size={15} /></span>
          <span className="md-reminder-title">{t('今天 {n} 条提醒', { n: alerts.length })}</span>
          <button type="button" className="md-reminder-btn is-primary" onClick={open}>{t('去处理')}</button>
          <button type="button" className="md-reminder-btn" onClick={snooze}>{t('稍后 1 小时')}</button>
          <button type="button" className="md-reminder-close" aria-label={t('关闭提醒')} title={t('关闭提醒')} onClick={ack}><Icon name="close" size={14} /></button>
        </div>
      ) : (
        <div className="md-reminder" role="status" aria-live="polite">
          <span className="md-reminder-icon" aria-hidden="true"><Icon name="clock" size={16} /></span>
          <div className="md-reminder-main">
            <span className="md-reminder-title">{title}</span>
            <span className="md-reminder-meta">
              {t('排期到点')} · {fmtWhen(alert.item.scheduledAt)}
              {alert.capsule ? t(' · 整张胶囊 {n} 张素材', { n: alert.members.length }) : ` · ${t('该写这条了')}`}
              {alerts.length > 1 ? t(' · 还有 {n} 条提醒', { n: alerts.length - 1 }) : ''}
            </span>
          </div>
          <div className="md-reminder-actions">
            <button type="button" className="md-reminder-btn is-primary" onClick={open}>{t('去处理')}</button>
            <button type="button" className="md-reminder-btn" onClick={snooze}>{t('稍后 1 小时')}</button>
            <button type="button" className="md-reminder-link" onClick={ack}>{t('知道了')}</button>
            <button type="button" className="md-reminder-close" aria-label={t('关闭提醒')} title={t('关闭提醒')} onClick={ack}><Icon name="close" size={14} /></button>
          </div>
        </div>
      )) : null}
    </>
  )
}

export function mountScheduleReminder(ctx, panelId) {
  if (typeof ctx.slots?.inject !== 'function') return
  const layout = ctx.layout
  try {
    ctx.slots.inject('shell.overlay', () =>
      ctx.slots.register({ name: 'shell.overlay', id: 'writing-desk-reminder' }, () => (
        <ReminderBanner panelId={panelId} layout={layout} />
      )),
    )
  } catch (error) {
    console.warn('[dsh-writing-desk] reminder banner skipped:', error)
  }
}
