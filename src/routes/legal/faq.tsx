import { createFileRoute } from '@tanstack/react-router'
import { FaqPage } from '../../components/legal/FaqPage'
import { FREE_DAILY_UPGRADE_ANALYSIS_LIMIT, PLAN_PRICE_LABELS, SNAPSHOT_LIMITS } from '../../lib/billing'
import { createPublicSeoHead } from '../../lib/public-seo-head'
import { GITHUB_URL } from '../../lib/seo'
const faqJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: [
    {
      '@type': 'Question',
      name: 'What is PoE Party?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: "PoE Party is an independent Path of Exile tool for coordinating strategies, planning gear, and tracking your party's economy. You can start a party with just you and add teammates later.",
      },
    },
    {
      '@type': 'Question',
      name: 'Is PoE Party open source?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: `Yes. PoE Party is open source under Apache-2.0, and the source is available on GitHub at ${GITHUB_URL}. The public repo includes the application, Supabase schema/functions, optimizer worker, analyser/scoring logic, local tooling, and validation workflows. Hosted production data, secrets, deploy automation, billing repair tools, and abuse-sensitive operations material stay private.`,
      },
    },
    {
      '@type': 'Question',
      name: 'Does PoE Party support PoE 1 and Path of Exile 2?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Both games support party workspaces, character sync, shared strategies, gear suggestions, and public-league recruitment. PoE2 workspace availability follows the current rollout. When Party Runs is enabled, both games support private timers and manual recaps. PoE1 also supports automatic stash snapshots, group wealth history, Atlas and Thread planning, and upgrade analysis.',
      },
    },
    {
      '@type': 'Question',
      name: 'Can I use PoE Party as a solo player?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: "Yes. Choose Create a party to start with just you. You can organize strategies, plan upgrades, and record private runs in a PoE1 workspace. You can invite teammates to the same party whenever you're ready.",
      },
    },
    {
      '@type': 'Question',
      name: 'How is group wealth calculated?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'PoE Party sums each synced member latest completed priced snapshot for the selected Path of Exile group. Excluded items and members without completed snapshots do not contribute to the total.',
      },
    },
    {
      '@type': 'Question',
      name: 'How is currency per hour calculated on strategies?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'PoE Party estimates strategy currency per hour from strategy-linked group wealth history points. It compares consecutive group wealth values over elapsed time and aggregates the tagged intervals.',
      },
    },
    {
      '@type': 'Question',
      name: 'Can I be in more than one workspace or group?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Yes. Use Create a party or Redeem invitation, then switch between your workspaces in the app. Use Find a party to browse recruitment listings. Joining a workspace after a trial requires a separate invitation.',
      },
    },
    {
      '@type': 'Question',
      name: 'What happens when I reach the max number of snapshots?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'When a new snapshot completes and the account is already at its capacity limit, PoE Party removes the oldest completed raw snapshot automatically while durable summary history can remain available.',
      },
    },
    {
      '@type': 'Question',
      name: 'Why does the Community plan have limits?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'PoE Party is an open-source passion project. Keeping full stash snapshots uses database storage, and running upgrade analyses uses computing time. Community limits keep those costs manageable so the app can stay free to use. The optional Supporter subscription helps cover the extra cost if you need more capacity.',
      },
    },
    {
      '@type': 'Question',
      name: 'What changes if I become a Supporter?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: `PoE Party is an open-source passion project. The optional Supporter subscription costs ${PLAN_PRICE_LABELS.pro} and helps cover additional storage and computing costs. It includes up to ${SNAPSHOT_LIMITS.pro} retained raw snapshots, Mix mode for interval-based snapshots, and no app-enforced daily signed-in upgrade-analysis queue cap. Community includes ${SNAPSHOT_LIMITS.free} retained raw snapshots and ${FREE_DAILY_UPGRADE_ANALYSIS_LIMIT} signed-in upgrade-analysis queues per UTC day.`,
      },
    },
    {
      '@type': 'Question',
      name: 'How does Supporter billing work?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Community accounts can start a Supporter subscription through Stripe Checkout from the Support PoE Party page. Supporters can manage eligible subscriptions through the Stripe billing portal. Supporter access syncs from trusted Stripe billing events or support grants.',
      },
    },
  ],
}

export const Route = createFileRoute('/legal/faq')({
  head: () => createPublicSeoHead('/legal/faq', { jsonLd: faqJsonLd }),
  component: FaqPage,
})
