import { useState } from 'react'
import { Button } from '@heroui/react/button'
import { Chip } from '@heroui/react/chip'
import { Coins, Info, Search } from 'lucide-react'
import { useNinjaMarketOverview } from '../../hooks/useNinjaMarketOverview'
import { useCurrencyStore } from '../../store/currency-store'
import { getCurrencyOrb } from '../../lib/currency-orbs'
import {
  formatNinjaMarketAmount,
  formatNinjaMarketPrice,
  getNinjaConversionRate,
  getNinjaMarketPriceDisplay,
  POE2_EXCHANGE_CATEGORIES,
  type NinjaMarketSection,
} from '../../lib/poe-ninja-client'
import { CurrencyOrbIcon } from '../shared/CurrencyOrbIcon'
import { PoeItemImage } from '../shared/PoeItemImage'
import { DashboardEmptyState, DashboardNotice, DashboardPage, DashboardPageHeader } from '../ui/dashboard'
import { FieldInput } from '../ui/heroui-native'
import { QueryFreshnessNotice, QueryStatePanel } from '../ui/QueryStatePanel'

interface Poe2EconomyPageProps {
  league: string | null
}

function MarketPriceTable({ section, displayUnit }: {
  section: NinjaMarketSection
  displayUnit: 'exalted' | 'divine'
}) {
  const category = POE2_EXCHANGE_CATEGORIES[section.type]
  const headingId = `market-category-${section.type}`
  const price = getNinjaMarketPriceDisplay(section, displayUnit)
  const orb = price?.unit === 'exalted' || price?.unit === 'divine'
    ? getCurrencyOrb('poe2', price.unit === 'divine' ? 'divine' : 'chaos')
    : null
  const fallbackLabel = price?.unit === 'chaos' ? 'Chaos Orbs' : price?.label
  const unitLabel = orb ? `${orb.label} Orbs` : fallbackLabel
  const headerLabel = unitLabel ? `Price in ${unitLabel}` : 'Price'

  return (
    <section className="border-divider bg-content1 rounded-medium min-w-0 self-start border only:col-span-full">
      <h3 id={headingId} className="sr-only">{category}</h3>
      <table className="w-full table-fixed border-collapse" aria-labelledby={headingId}>
        <thead>
          <tr className="border-divider border-b">
            <th scope="col" className="px-4 py-3 text-left">
              <span className="text-foreground flex min-h-5 items-center gap-2 text-sm font-semibold">
                <Coins size={16} className="text-currency shrink-0" aria-hidden="true" />
                <span className="min-w-0 wrap-anywhere">{category}</span>
              </span>
            </th>
            <th scope="col" aria-label={headerLabel} title={headerLabel} className="w-28 px-4 py-3 text-right">
              {orb ? <CurrencyOrbIcon orb={orb} className="ml-auto size-5" /> : (
                <span className="text-default-600 text-xs font-medium wrap-anywhere">{unitLabel ?? 'Price'}</span>
              )}
            </th>
          </tr>
        </thead>
        <tbody className="divide-divider divide-y">
          {section.entries.map((entry) => (
            <tr key={entry.id}>
              <td className="px-4 py-2">
                <div className="flex items-center gap-3">
                  <PoeItemImage src={entry.icon} className="size-8 shrink-0" loading="lazy" fallback={<Coins size={20} />} />
                  <span className="text-foreground min-w-0 text-sm font-medium wrap-anywhere">{entry.name}</span>
                </div>
              </td>
              <td className="text-foreground px-4 py-2 text-right text-sm font-semibold tabular-nums wrap-anywhere">
                {(price && formatNinjaMarketAmount(entry.primaryValue * price.rate, price.unit)) ?? 'Price unavailable'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

export function Poe2EconomyPage({ league }: Poe2EconomyPageProps) {
  const [search, setSearch] = useState('')
  const display = useCurrencyStore((state) => state.display)
  const displayUnit = display === 'divine' ? 'divine' : 'exalted'
  const { data, isLoading, isError, isFetching, isUnlisted, refetch } = useNinjaMarketOverview(league)
  const sections = data?.sections ?? []
  const query = search.trim().toLowerCase()
  const visibleSections = sections.map((section) => ({
    ...section,
    entries: query
      ? section.entries.filter((entry) => entry.name.toLowerCase().includes(query))
      : section.entries.slice(0, 10),
  })).filter((section) => section.entries.length > 0)
  const currency = sections.find(({ type }) => type === 'Currency')
  const divineRate = currency && getNinjaConversionRate(currency, 'divine')
  const divinePrice = currency && divineRate && getNinjaConversionRate(currency, 'exalted')
    ? formatNinjaMarketPrice(1 / divineRate, currency, 'exalted')
    : null

  return (
    <DashboardPage className="@container">
      <DashboardPageHeader title="Economy" />

      <DashboardNotice icon={Info}>
        For now, Economy shows public market prices for your league. Stash snapshots and party wealth
        tracking are pending PoE2 stash access in the Grinding Gear Games API.
      </DashboardNotice>

      <section aria-labelledby="market-prices-heading" className="min-w-0 space-y-3">
        <header className="feature-panel flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <h2 id="market-prices-heading" className="text-foreground text-lg font-semibold">Market prices</h2>
          {league && (
            <div className="flex flex-wrap gap-2">
              <Chip variant="soft" className="h-auto max-w-full whitespace-normal">{league}</Chip>
              {divinePrice && <Chip variant="soft">1 div = {divinePrice}</Chip>}
            </div>
          )}
        </header>
        {sections.length > 0 ? (
          <QueryFreshnessNotice refreshFailed={isError} isRefreshing={isFetching} onRetry={refetch} />
        ) : null}
        {!!data?.failedCategories.length && !isError && (
          <div role="status" className="text-default-600 flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>Some market categories could not load.</span>
            <Button size="sm" variant="tertiary" isDisabled={isFetching} onPress={() => void refetch()}>
              Retry prices
            </Button>
          </div>
        )}
        {sections.length > 0 && (
          <FieldInput
            label="Find a currency or exchange item"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
            startContent={<Search size={16} aria-hidden="true" />}
          />
        )}
        {!league ? (
          <DashboardEmptyState icon={Coins} tone="currency">
            Choose a league to load PoE2 market data.
          </DashboardEmptyState>
        ) : isLoading ? (
          <QueryStatePanel kind="loading" title="Loading market prices" description={league} />
        ) : isError && sections.length === 0 ? (
          <QueryStatePanel kind="error" title="Couldn’t load market prices" description="Try again to refresh prices for this league." onRetry={refetch} />
        ) : isUnlisted ? (
          <DashboardEmptyState icon={Coins} tone="currency" action={
            <Button size="sm" variant="tertiary" isDisabled={isFetching} onPress={() => void refetch()}>
              Check again
            </Button>
          }>
            poe.ninja hasn’t published market prices for {league} yet.
          </DashboardEmptyState>
        ) : sections.length === 0 ? (
          <DashboardEmptyState icon={Coins} tone="currency">
            No market prices available for {league}.
          </DashboardEmptyState>
        ) : visibleSections.length === 0 ? (
          <QueryStatePanel kind="empty" title="No matching items" description="Try another item name." />
        ) : (
          <div className="grid gap-3 @min-[46rem]:grid-cols-2">
            {visibleSections.map((section) => (
              <MarketPriceTable key={section.type} section={section} displayUnit={displayUnit} />
            ))}
          </div>
        )}
      </section>
    </DashboardPage>
  )
}
