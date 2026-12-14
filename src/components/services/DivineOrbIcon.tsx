import { getCurrencyOrb } from '../../lib/currency-orbs'
import type { PoeGame } from '../../lib/poe-game'
import { cn } from '../../lib/utils'
import { PoeItemImage } from '../shared/PoeItemImage'

export function DivineOrbIcon({
  game,
  size = 14,
  className,
}: {
  game: PoeGame
  size?: number
  className?: string
}) {
  return (
    <span
      role="img"
      aria-label="Divine Orb"
      style={{ width: size, height: size }}
      className={cn('inline-block shrink-0', className)}
    >
      <PoeItemImage
        src={getCurrencyOrb(game, 'divine').url}
        className="size-full"
        loading="lazy"
        fallback={<span className="text-[0.5625rem] font-semibold">div</span>}
      />
    </span>
  )
}

export function DivinePrice({
  game,
  amount,
  className,
  iconSize = 14,
}: {
  game: PoeGame
  amount: number | string
  className?: string
  iconSize?: number
}) {
  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      {amount}
      <DivineOrbIcon game={game} size={iconSize} />
    </span>
  )
}
