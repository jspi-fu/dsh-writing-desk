import { MAX_DISPATCH_TARGETS } from '../src/platforms.js'

export const isOutstanding = row => ['submitting', 'pending', 'unconfirmed'].includes(row.status)

export function canQueueDispatch(rows, platforms) {
  const outstanding = new Set(rows.filter(isOutstanding).map(row => row.platform))
  const ids = new Set(platforms)
  return ids.size > 0 && ids.size + outstanding.size <= MAX_DISPATCH_TARGETS && ![...ids].some(id => outstanding.has(id))
}

// One operation per payload format, not per platform. Only WeChat uses the inline template.
export function dispatchGroups(platforms) {
  const ids = [...new Set(platforms)]
  return [ids.filter(id => id === 'weixin'), ids.filter(id => id !== 'weixin')].filter(group => group.length)
}

export function beginDispatch(rows, platforms, retry = false) {
  const ids = new Set(platforms)
  const submitting = platform => ({ platform, status: 'submitting' })
  const next = []
  for (const row of rows) {
    if (ids.delete(row.platform)) next.push(submitting(row.platform))
    else if (retry || isOutstanding(row)) next.push(row)
  }
  return [...next, ...Array.from(ids, submitting)]
}

export function acceptDispatchGroup(rows, group, response) {
  const operationId = typeof response?.operationId === 'string' && response.operationId.trim() ? response.operationId : null
  return rows.map(row => {
    if (!group.includes(row.platform)) return row
    if (!operationId) return { ...row, status: 'unconfirmed' }
    if (Array.isArray(response.platforms) && !response.platforms.includes(row.platform)) return { ...row, status: 'not-queued' }
    return { ...row, operationId, status: 'pending' }
  })
}

// Remember a matching receipt even after it rotates out of the host's bounded history.
export function observeDispatchReceipts(rows, dispatches) {
  let changed = false
  const next = rows.map(row => {
    if (row.status !== 'pending') return row
    const receipt = dispatches.find(entry => entry.operationId === row.operationId && entry.platform === row.platform && typeof entry.ok === 'boolean')
    if (!receipt) return row
    changed = true
    return { ...row, status: receipt.ok ? 'succeeded' : 'failed', receipt }
  })
  return changed ? next : rows
}
