# PoE Party recruitment and run pilot

The pilot serves recurring parties in one active PoE1 PC Softcore Trade challenge
league. Find a party can be browsed anonymously from the homepage, even when
the list is empty. Shared PoE1 workspaces can open Party runs before they
are admitted to the pilot. Recruitment management and private run capture
require separate workspace admission.

## Enable the pilot

Apply migrations 0095–0097 through the [reviewed staging workflow](manual-release-runbook.md)
before releasing the frontend. The tables start empty. Confirm the exact league
and shared group IDs in the target environment. Use the existing restricted
operator workflow to write the following records for those groups:

- Set `party_finder_pilot.league` to the exact league name. The singleton only
  admits shared PoE1 groups with that league.
- Add the confirmed group IDs to `party_finder_pilot_groups` and
  `party_run_pilot_groups`. Admit run groups from the same pilot cohort.
- Assign a moderator to review `party_finder_reports`. The service-only
  `moderate_party_finder_listing` RPC can take down a listing and optionally
  suspend the group from recruiting.

Remove groups from the relevant pilot allowlist to suspend access. Finder
listings stop appearing publicly when their group leaves the recruitment pilot.
Remove run access only after coordinating with the group's recorder if a recap
is pending. Removing admission preserves stored records.

## Validate with recurring groups

Recruit five groups with real openings. Organizers publish their lists on the
site and share the copyable listing links in Discord. An organizer records
whether an accepted trial was played and whether the players ran together again.
Keep workspace invitations separate from recruitment.

Record a regular mapping run with each group. The recorder imports their
`logs/Client.txt` on the game computer and compares the preview to a tally of
distinct maps. Include same-layout runs, portal re-entry, side areas,
disconnects, and incomplete files. Test manual recaps and file picker fallback.
Use consenting participants and redact samples before keeping regression
fixtures. Keep raw logs out of analytics, support submissions, and repository
fixtures.

Use the count of groups that save a shared recap in consecutive weeks as the
primary measure. Review accepted applications, played trials, repeat runs, and
recaps with incomplete map visits. Confirm anonymous users can see only
published listing fields, participants can see only their own application or
group, and group membership changes revoke private run access.

## Promotion criteria

Consider one-way Discord posting when organizers regularly share links and
Discord referrals produce played trials. Keep the web listing authoritative.

Open public map comparisons after at least five groups have eligible sessions in
two weeks and the client-log counts have been checked against pilot tallies.
Future scoring requires separate group consent, second-participant confirmation,
aggregate-only output, and a way to withdraw results. Keep economic comparisons
private during the valuation pilot. The current strategy snapshot benchmark
uses elapsed snapshot time and remains separate from session-derived metrics.
