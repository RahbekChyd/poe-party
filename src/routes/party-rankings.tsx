import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { FinderLayout, finderFieldClass, finderLinkClass, finderPanelClass } from '../components/party-finder/FinderShared'
import { usePartyFinderLeagueDirectory } from '../components/party-finder/usePartyFinder'
import { usePartyRunPublicRankings, usePartyRunRankingBoards, type PartyRunRankingBoard } from '../components/party-runs/usePartyRunRankings'
import { DashboardPageHeader } from '../components/ui/dashboard'
import { createSeoHead } from '../lib/seo'

export const Route = createFileRoute('/party-rankings')({
  head: () => createSeoHead({
    title: 'Weekly party rankings',
    description: 'Compare confirmed maps played by Path of Exile parties.',
    path: '/party-rankings',
    noIndex: true,
  }),
  component: PartyRankingsPage,
})

const weekDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const count = new Intl.NumberFormat()

function boardLabel(board: PartyRunRankingBoard) {
  return `${weekDate.format(new Date(board.week_start))} · ${board.activity} · ${board.league} · T${board.map_tier} · ${board.party_size} players`
}

function PartyRankingsPage() {
  const directory = usePartyFinderLeagueDirectory(null)
  const boards = usePartyRunRankingBoards(!directory.isPending)
  const options = boards.data ?? []
  const [choice, setChoice] = useState<string>()
  const board = options.find(option => JSON.stringify(option) === choice) ?? options[0]
  const rankings = usePartyRunPublicRankings(board)

  return <FinderLayout>
    <Link to="/party-finder" className={`inline-flex min-h-11 items-center text-sm ${finderLinkClass}`}>Find a party</Link>
    <DashboardPageHeader title="Weekly party rankings"
      description="Confirmed maps played by participating PoE1 parties. Weeks start on Monday in UTC." />
    {boards.isPending && <p role="status" className="text-sm text-default-600">Loading ranking boards…</p>}
    {boards.isError && <p role="alert" className="text-sm text-danger">
      Ranking boards could not be loaded.{' '}
      <button className="inline-flex min-h-11 items-center text-brand-readable underline" onClick={() => void boards.refetch()}>Try again</button>
    </p>}
    {boards.isSuccess && !board && <p className={`${finderPanelClass} text-sm text-default-600`}>There are no published ranking boards yet.</p>}
    {board && <section className={`${finderPanelClass} space-y-4`} aria-label="Rankings board">
      <label className="grid max-w-xl gap-1 text-sm font-medium">
        Ranking board
        <select className={`${finderFieldClass} min-h-11`} value={JSON.stringify(board)} onChange={event => setChoice(event.target.value)}>
          {options.map(option => <option key={JSON.stringify(option)} value={JSON.stringify(option)}>{boardLabel(option)}</option>)}
        </select>
      </label>
      <p className="text-sm text-default-600 wrap-anywhere">
        {board.league} · {board.activity} · Tier {board.map_tier} · {board.party_size} players
      </p>
      {rankings.isPending && <p role="status" className="text-sm text-default-600">Loading rankings…</p>}
      {rankings.isError && <p role="alert" className="text-sm text-danger">
        Rankings could not be loaded.{' '}
        <button className="inline-flex min-h-11 items-center text-brand-readable underline" onClick={() => void rankings.refetch()}>Try again</button>
      </p>}
      {rankings.isSuccess && (rankings.data.length ? (
        <table className="w-full table-fixed text-left text-sm">
          <caption className="sr-only">Confirmed maps and sessions by party</caption>
          <thead className="text-default-600">
            <tr className="border-b border-divider">
              <th scope="col" className="w-12 py-2">Rank</th>
              <th scope="col" className="px-2 py-2">Party</th>
              <th scope="col" className="w-14 py-2 text-right sm:w-24">Maps</th>
              <th scope="col" className="w-16 py-2 text-right sm:w-24">Sessions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-divider">
            {rankings.data.map((row, index) => <tr key={`${row.rank}:${row.public_alias}:${index}`}>
              <td className="py-3 tabular-nums text-default-600">{count.format(row.rank)}</td>
              <th scope="row" className="wrap-anywhere px-2 py-3 font-medium">{row.public_alias}</th>
              <td className="py-3 text-right font-semibold tabular-nums">{count.format(row.maps)}</td>
              <td className="py-3 text-right tabular-nums">{count.format(row.sessions)}</td>
            </tr>)}
          </tbody>
        </table>
      ) : <p className="text-sm text-default-600">No parties have published confirmed totals for this board.</p>)}
    </section>}
  </FinderLayout>
}
