import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  ChartNoAxesCombined,
  Github,
  Menu,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
} from 'lucide-react'
import logo from '../../assets/poe-party-logo.png'
import { getLoginHref } from '../../lib/auth-redirect'
import { trackPublicEvent } from '../../lib/analytics'
import { featuredLeagueTheme, leagueThemeDetails, useLeagueTheme } from '../../lib/league-theme'
import { previewStrategies } from '../../lib/preview-fixtures'
import { GITHUB_URL } from '../../lib/seo'
import { formatCurrencyAmount } from '../../lib/utils'
import { Footer } from '../layout/Footer'
import { usePartyFinderListings } from '../party-finder/usePartyFinder'
import { EntryScene } from '../shared/EntryScene'

const loop = [
  {
    title: 'Get the party together',
    description: 'Invite teammates to your league workspace and see the characters everyone is bringing.',
    icon: Users,
  },
  {
    title: 'Pick a strategy',
    description: 'Keep the active strategy and setup notes where the whole party can find them.',
    icon: Target,
  },
  {
    title: 'Review the results',
    description: 'In PoE1, link stash snapshots to the strategy and see how your tracked group wealth changed.',
    icon: ChartNoAxesCombined,
  },
  {
    title: 'Plan the next upgrades',
    description: 'Share gear suggestions so teammates know which upgrades to work toward.',
    icon: Sparkles,
  },
] as const

const productLinks = [
  { to: '/preview' as const, label: 'Sample party' },
  { to: '/preview/strategies' as const, label: 'Strategies' },
  { to: '/preview/economy' as const, label: 'Group economy' },
] as const

const sampleStrategy = previewStrategies.find((strategy) => strategy.is_active)

function SignInLink({
  placement,
  className,
  label,
  testId,
}: {
  placement: string
  className: string
  label: string
  testId?: string
}) {
  const href = getLoginHref('/dashboard')

  return (
    <a
      href={href}
      className={className}
      data-testid={testId}
      onClick={() =>
        trackPublicEvent('public_sign_in_click', {
          source: '/',
          placement,
        })
      }
    >
      {label}
    </a>
  )
}

export function ProductHomePage() {
  useLeagueTheme(featuredLeagueTheme)
  const featuredSeason = featuredLeagueTheme ? leagueThemeDetails[featuredLeagueTheme] : null
  const { data: finderListings } = usePartyFinderListings()

  return (
    <div className="entry-home bg-background min-h-dvh">
      <a
        href="#main-content"
        className="button button--primary sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
      >
        Skip to main content
      </a>

      <header className="entry-home-header entry-ink">
        <div className="entry-wrap flex min-h-16 items-center gap-3 md:gap-9">
          <Link
            to="/"
            activeOptions={{ exact: true }}
            aria-label="PoE Party home"
            className="entry-wordmark flex min-h-11 shrink-0 items-center gap-2.5"
          >
            <img src={logo} alt="" width={34} height={34} className="rounded-md" />
            <span>PoE Party</span>
          </Link>

          <nav aria-label="Explore PoE Party" className="hidden items-center gap-4 md:flex lg:gap-6">
            {productLinks.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                activeOptions={{ exact: true }}
                className="entry-nav-link inline-flex min-h-11 items-center px-2 text-sm font-medium"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <details className="relative md:hidden">
              <summary
                className="button button--tertiary button--icon-only min-h-11 min-w-11 list-none"
                aria-label="Open explore menu"
              >
                <Menu size={17} aria-hidden="true" />
              </summary>
              <nav
                aria-label="Explore PoE Party on mobile"
                className="entry-home-menu absolute top-12 right-0 flex w-48 flex-col p-2"
              >
                {productLinks.map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    activeOptions={{ exact: true }}
                    className="entry-nav-link flex min-h-11 items-center px-3 text-sm font-medium"
                  >
                    {item.label}
                  </Link>
                ))}
              </nav>
            </details>
            <SignInLink placement="header" label="Sign in" className="button button--outline min-h-11" />
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        <section className="entry-hero entry-ink" aria-labelledby="home-headline">
          <div className="entry-wrap entry-hero-stage">
            <div className="entry-hero-copy">
              <h1 id="home-headline" className="entry-display entry-hero-title">
                A workspace for <span>your PoE party.</span>
              </h1>
              <p className="entry-hero-summary">
                Share a strategy, plan upgrades, and track your group’s stash value in PoE1.
              </p>
              <div className="entry-hero-actions" data-testid="home-hero-ctas">
                <SignInLink
                  placement="hero"
                  label="Create or join a party"
                  className="button button--lg button--primary min-h-12 justify-center"
                  testId="home-hero-connect-cta"
                />
                <Link
                  to="/preview"
                  activeOptions={{ exact: true }}
                  className="button button--lg button--outline min-h-12 justify-center"
                  data-testid="home-hero-sample-cta"
                  onClick={() =>
                    trackPublicEvent('public_home_cta_click', {
                      target: 'sample_party',
                    })
                  }
                >
                  Explore a sample party
                  <ArrowRight size={17} aria-hidden="true" />
                </Link>
              </div>
              {!!finderListings?.length && (
                <Link to="/party-finder" className="entry-nav-link mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-medium">
                  Find a party <ArrowRight size={16} aria-hidden="true" />
                </Link>
              )}
            </div>

            <figure className="entry-hero-art">
              <div className="entry-hero-image">
                <EntryScene />
              </div>
              {featuredSeason && <figcaption>{featuredSeason.label}</figcaption>}
            </figure>

            <section aria-labelledby="sample-today" className="entry-sample">
              <h2 id="sample-today">Sample party</h2>
              {sampleStrategy && (
                <dl>
                  <div>
                    <dt>Active strategy</dt>
                    <dd>{sampleStrategy.name}</dd>
                  </div>
                  <div>
                    <dt>Estimated chaos per hour</dt>
                    <dd className="tabular-nums">
                      {formatCurrencyAmount(sampleStrategy.benchmark_chaos_per_hour, 'chaos')}
                    </dd>
                  </div>
                </dl>
              )}
              <Link to="/preview/economy" hash="strategy-results" className="entry-sample-link inline-flex min-h-11 items-center gap-2">
                See sample results <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </section>
          </div>
        </section>

        <section aria-labelledby="workflow-title" className="entry-home-band">
          <div className="entry-wrap">
            <h2 id="workflow-title" className="entry-display entry-section-title">How a party uses PoE Party</h2>
            <div className="entry-workflow">
              {loop.map(({ title, description, icon: Icon }) => (
                <div key={title}>
                  <h3 className="text-foreground flex items-center gap-2 font-semibold">
                    <Icon size={16} className="text-brand-readable" aria-hidden="true" /> {title}
                  </h3>
                  <p className="text-default-500 mt-2 text-sm leading-relaxed">{description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section aria-labelledby="game-support-title" className="entry-home-band entry-home-band--raised">
          <div className="entry-wrap grid gap-6 lg:grid-cols-[0.8fr_1.2fr]">
            <h2 id="game-support-title" className="entry-display entry-section-title">Party tools by game</h2>
            <div className="entry-game-support">
              <div>
                <h3 className="font-semibold">Path of Exile 1</h3>
                <p className="text-default-500 mt-2 text-sm leading-relaxed">
                  Coordinate characters and strategies, track group wealth with stash snapshots,
                  and plan Atlas setups and build upgrades.
                </p>
              </div>
              <div>
                <h3 className="flex flex-wrap items-baseline gap-2 font-semibold">
                  Path of Exile 2 <span className="text-info text-xs font-medium">Beta</span>
                </h3>
                <p className="text-default-500 mt-2 text-sm leading-relaxed">
                  Sync your characters, share strategy notes, and exchange gear suggestions in a
                  league workspace where beta access is available.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="entry-home-band" aria-labelledby="home-trust-title">
          <div className="entry-wrap flex flex-wrap items-center justify-between gap-6">
            <div className="flex items-start gap-4">
              <ShieldCheck size={24} className="text-success mt-1 shrink-0" aria-hidden="true" />
              <div>
                <h2 id="home-trust-title" className="entry-display entry-section-title">Independent and open source</h2>
                <p className="text-default-500 mt-2 max-w-3xl text-sm leading-relaxed">
                  Inspect the Apache-2.0 source and see how PoE Party handles your workspace data.
                </p>
              </div>
            </div>
            <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="button button--outline min-h-11">
              <Github size={17} aria-hidden="true" /> View on GitHub
            </a>
          </div>
        </section>

        <section className="entry-home-band entry-home-band--raised px-4 text-center">
          <div className="mx-auto max-w-2xl">
            <h2 className="entry-display entry-section-title">Ready for your next party run?</h2>
            <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
              <SignInLink
                placement="final"
                label="Set up your party"
                className="button button--primary min-h-11 justify-center"
              />
              <Link to="/preview/analysis" activeOptions={{ exact: true }} className="button button--tertiary min-h-11 justify-center">
                Try public analysis
              </Link>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  )
}
