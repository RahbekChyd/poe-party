import type { getCurrencyOrb } from '../../lib/currency-orbs'
import { cn } from '../../lib/utils'
import { PoeItemImage } from './PoeItemImage'

export function CurrencyOrbIcon({ orb, className }: {
  orb: ReturnType<typeof getCurrencyOrb>
  className?: string
}) {
  return (
    <span aria-hidden="true" className={cn('inline-grid size-6 shrink-0 place-items-center text-[0.6875rem] font-semibold', className)}>
      <PoeItemImage
        src={orb.url}
        className="size-full forced-colors:hidden"
        loading="eager"
        fallback={orb.abbreviation}
      />
      <span className="hidden forced-colors:inline">{orb.abbreviation}</span>
    </span>
  )
}
