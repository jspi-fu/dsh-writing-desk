import React from 'react'
import { getDesk, harvestText, setDesk, toast, uploadFile, writeCaptureItem } from './desk.js'
import { t } from './i18n.js'
import { fileTitle } from './util.js'

export function createTransferBatch() {
  const records = new Map()
  return {
    resume: null,
    async run(rows, perform, keys) {
      const completed = [], failures = [], pending = []
      for (const row of rows) {
        const { key } = row
        const record = records.get(key) ?? { progress: {} }
        records.set(key, record)
        if (!record.done && (!record.failure || record.failure.retryable) && (!keys || keys.has(key))) {
          try {
            record.value = await perform(row, record.progress)
            record.done = true
            record.failure = null
          } catch (err) {
            record.failure = { key, name: row.name ?? row.file.name, reason: err?.message || String(err), retryable: err?.retryable === true }
          }
        }
        if (record.done) completed.push({ key, value: record.value })
        else if (record.failure) failures.push(record.failure)
        else pending.push(key)
      }
      return { completed, failures, pending }
    },
  }
}

export function useTransferRetry(batch, resume) {
  React.useLayoutEffect(() => { batch.resume = resume })
  React.useLayoutEffect(() => () => {
    batch.resume = null
    if (batch.notice && getDesk().toast === batch.notice) setDesk({ toast: null })
  }, [batch])
}

export function showTransferFailures(batch, failures) {
  const keys = new Set(failures.filter(row => row.retryable).map(row => row.key))
  const details = failures.map(({ name, reason, retryable }) => {
    const detail = reason.startsWith(name) ? reason : `${name}：${reason}`
    return retryable ? detail : t('{detail}。请先核对结果，不会自动重试。', { detail })
  })
  toast(t('{n} 项未完成', { n: failures.length }), {
    error: true, details, retry: keys.size ? () => batch.resume?.(keys) ?? false : null,
  })
  batch.notice = getDesk().toast
}

export async function saveFileIdea(row, progress, tags) {
  progress.upload ??= await uploadFile(row.file)
  const { kind, src } = progress.upload
  const receipt = await writeCaptureItem({
    op: 'add_item', kind, title: row.title.trim() || fileTitle(row.file.name), body: row.body.trim() || undefined, tags,
    media: { src, name: row.file.name },
  }, t('收下 {title}', { title: row.title.trim() || row.file.name }))
  return receipt.target
}

export async function readStyleLink(row) {
  try {
    const data = await harvestText([row.name])
    if (data?.failures?.length || !data?.text?.trim()) throw new Error(data?.failures?.[0] || t('未能读取正文'))
    return data.text
  } catch (err) {
    throw Object.assign(new Error(err?.message || String(err)), { retryable: true })
  }
}
