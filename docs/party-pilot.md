# PoE Party recruitment and private runs

Use **Create a party** to start with just the founder. Invite teammates to that
workspace, or use **Redeem invitation** to join another. **Find a party** is
available from the homepage and the Party menu.

In a PoE1 workspace, open **Runs → Party runs** before mapping. Select one to
six current members, then import `logs/Client.txt` afterward to see maps played
and time in maps. Manual entry is also available. Saved recaps are private to
workspace members.

## Configure recruitment

Apply migrations through 0098 using the [reviewed staging workflow](manual-release-runbook.md)
before releasing the frontend. Use the restricted operator workflow to set
`party_finder_pilot.league` to the exact name of the active PoE1 PC Softcore Trade
challenge league. Verified admins of parties in that league can explicitly
publish a listing with a public name, including when they are the only member.
Listings expire after seven days unless renewed. Applications are private and an
accepted trial requires a separate invitation to join the workspace.

Assign a moderator to review `party_finder_reports`. The service-only
`moderate_party_finder_listing` RPC can take down a listing and record an explicit
group suspension that prevents republishing. The migration carries forward
suspensions for groups that previously published and lost their prior admission.
Existing takedowns stay closed.

On staging, save a recap in a one-member workspace, publish a test listing,
and verify that the Today recruitment prompt disappears after a teammate joins.
The prior frontend can still call the run eligibility RPC during rollout.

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
