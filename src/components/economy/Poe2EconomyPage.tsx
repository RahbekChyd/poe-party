import { Chip } from '@heroui/react/chip'
import { Coins } from 'lucide-react'
import { useNinjaMarketOverview } from '../../hooks/useNinjaMarketOverview'
import { useNinjaPrices } from '../../hooks/useNinjaPrices'
import { useCurrencyStore } from '../../store/currency-store'
import { formatCurrencyAmount } from '../../lib/utils'
import { DashboardEmptyState, DashboardPage, DashboardPageHeader } from '../ui/dashboard'
import { QueryFreshnessNotice, QueryStatePanel } from '../ui/QueryStatePanel'
interface Poe2EconomyPageProps {
  league: string | null
}

export function Poe2EconomyPage({ league }: Poe2EconomyPageProps) {
  const display = useCurrencyStore((state) => state.display)
  const { data: ninjaData } = useNinjaPrices(league, 'poe2')
  const { data: sections = [], isLoading, isError, isFetching, refetch } = useNinjaMarketOverview(league, 'poe2')
  const divinePrice = ninjaData?.divinePrice
  const fmt = (chaos: number) => formatCurrencyAmount(chaos, display, divinePrice ?? Number.NaN)

  return (
    <DashboardPage className="@container">
      <DashboardPageHeader
        title="Economy"
        description="Follow PoE2 market prices. Stash snapshots are available in PoE1."
      />

      <section aria-labelledby="market-prices-heading" className="min-w-0 space-y-3">
        <header className="border-divider flex flex-wrap items-center justify-between gap-2 border-b pb-3">
          <h2 id="market-prices-heading" className="text-foreground text-lg font-semibold">Market prices</h2>
          {league && (
            <div className="flex flex-wrap gap-2">
              <Chip variant="soft" className="h-auto max-w-full whitespace-normal">{league}</Chip>
              {divinePrice && <Chip variant="soft">1 div = {divinePrice.toFixed(1)}c</Chip>}
            </div>
          )}
        </header>
        {sections.length > 0 ? (
          <QueryFreshnessNotice refreshFailed={isError} isRefreshing={isFetching} onRetry={refetch} />
        ) : null}
        {!league ? (
          <DashboardEmptyState icon={Coins} tone="currency">
            Choose a league to load PoE2 market data.
          </DashboardEmptyState>
        ) : isLoading ? (
          <QueryStatePanel kind="loading" title="Loading market prices" description={league} />
        ) : isError && sections.length === 0 ? (
          <QueryStatePanel kind="error" title="Couldn’t load market prices" description="Try again to refresh prices for this league." onRetry={refetch} />
        ) : sections.length === 0 ? (
          <DashboardEmptyState icon={Coins} tone="currency">
            No market prices available for {league}.
          </DashboardEmptyState>
        ) : (
          <div className="grid gap-3 @min-[46rem]:grid-cols-2">
            {sections.map((section) => (
              <section key={section.type} className="border-divider bg-content1 rounded-medium min-w-0 self-start border only:col-span-full">
                <h3 className="border-divider text-foreground flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold">
                  <Coins size={16} className="text-currency shrink-0" aria-hidden="true" />
                  {section.type}
                </h3>
                <ul className="divide-divider divide-y">
                  {section.entries.slice(0, 10).map((entry) => (
                    <li
                      key={`${section.type}:${entry.id}`}
                      className="flex items-center gap-3 px-4 py-2"
                    >
                      {entry.icon ? (
                        <img
                          src={entry.icon}
                          alt=""
                          className="h-8 w-8 shrink-0 bg-transparent object-contain"
                        />
                      ) : (
                        <Coins size={20} className="text-default-400 mx-1.5 shrink-0" aria-hidden="true" />
                      )}
                      <p className="text-foreground min-w-0 flex-1 text-sm font-medium wrap-anywhere">{entry.name}</p>
                      <p className="text-foreground shrink-0 text-sm font-semibold tabular-nums">
                        {fmt(entry.primaryValue)}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </section>
    </DashboardPage>
  )
}
