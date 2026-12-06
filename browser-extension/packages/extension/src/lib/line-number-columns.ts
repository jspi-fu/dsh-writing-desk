export function findInnerLineNumberColumns(pre: Element): HTMLElement[] {
  const TEXT_NODE = 3
  return Array.from(pre.querySelectorAll<HTMLElement>('*')).filter((el) => {
    const children = Array.from(el.children)
    if (children.length < 2) return false

    const hasTextNode = Array.from(el.childNodes).some(
      node => node.nodeType === TEXT_NODE && node.textContent?.trim(),
    )
    if (hasTextNode) return false

    const isSequential = children.every((child, i) => child.textContent?.trim() === String(i + 1))
    if (!isSequential) return false

    const siblings = Array.from(el.parentElement?.children || [])
    return siblings.some(sibling => sibling !== el && sibling.textContent?.trim())
  })
}
