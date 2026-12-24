import { useEffect, useRef } from 'react'
import { attachTooltips } from '@/lib/tooltip'

export function TooltipLayer() {
  const layerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const layer = layerRef.current
    if (!layer) return
    const controller = attachTooltips(document.body, layer)
    return () => controller.dispose()
  }, [])

  return <div ref={layerRef} className="md-tooltip-layer" />
}
