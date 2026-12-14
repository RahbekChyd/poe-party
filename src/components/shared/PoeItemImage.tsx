import { useState, type ReactNode } from 'react'
import { Package } from 'lucide-react'
import { normalizePoeItemImageUrl } from '../../lib/poe-item-image'
import { cn } from '../../lib/utils'

export function PoeItemImage({
  src,
  className,
  fallback,
  loading,
}: {
  src?: string | null
  className?: string
  fallback?: ReactNode
  loading?: 'eager' | 'lazy'
}) {
  const url = normalizePoeItemImageUrl(src)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  if (!url || url === failedUrl) {
    return (
      <span aria-hidden="true" className={cn('inline-grid place-items-center text-default-400', className)}>
        {fallback ?? <Package className="h-1/2 w-1/2" />}
      </span>
    )
  }

  return (
    <img
      src={url}
      alt=""
      className={cn('object-contain', className)}
      loading={loading}
      onError={() => setFailedUrl(url)}
    />
  )
}
