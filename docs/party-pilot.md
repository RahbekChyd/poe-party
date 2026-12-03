# PoE Party recruitment and private runs

Use **Create a party** to start with just the founder. Invite teammates to that
workspace, or use **Redeem invitation** to join another. **Find a party** is
available from the homepage and the Party menu.

In a PoE1 workspace, open **Runs → Party runs** before mapping. Select one to
six current members, then import `logs/Client.txt` afterward to see maps played
and time in maps. Manual entry is also available. Saved recaps are private to
workspace members.

## Recruit by league

Apply migrations through 0100 using the [reviewed staging workflow](manual-release-runbook.md)
before releasing the updated form. Environments adopting league-scoped Finder
also need the updated `poe-public-leagues` Edge Function from the 0099 rollout.
Finder gets public PoE1 leagues from GGG and reuses the existing `account:leagues`
scope to verify each signed-in player's private league access. It opens on the
active workspace's league when available.

Guests can browse public PC leagues that support party play. Private league
listings and their detail links require verified access to that league. Verified
admins post in the party's saved league, including when they are the only member.
Listings expire after seven days unless renewed. Applications are private and
players still redeem a workspace invitation to join after a trial.
Open a listing by clicking anywhere on its card. Current party members cannot
apply to their own party. Organizers see a link to their Finder activity from
their listing.

### Listing details

Choose one or more **Open roles**, your usual play times, a region, and the
languages your party uses. Leave **Flexible** on in **Play times** to arrange
hours with applicants. To publish regular hours, turn it off, set the time
zone for the week, and select each weekday to edit its hours. A check mark
shows which days have configured hours. If a day ends earlier than it starts,
its time window continues into the following day.
Use **Other** for farming plans, map tiers, loot arrangements, or extra languages.
Older listings keep their original details until you save them in the updated
form. You can keep or remove roles saved before the role picker was simplified.

The role picker uses terms from PoE1 duo and larger group builds. Players can
cover several roles, and the builds that fill them change by league.
[Haloplasm and Seik’s party builds](https://gist.github.com/Haloplasm/d648824707c5bed104469ff8aec8d800),
[Snap’s Keepers party builds](https://www.youtube.com/watch?v=ZtVTQzE5NPM),
[Snap’s Secrets of the Atlas party builds](https://www.youtube.com/watch?v=XWTrLa0YplA)

| Roles | What to recruit for |
| --- | --- |
| Carry | Main damage for the party, including map clear or boss damage. |
| Aurabot, cursebot, Mana Guardian | Allied auras, enemy curses, or mana-based defensive support. |
| Crybot, banner/Fortify | Warcry buffs or banner and Fortify support. |
| Culler | Finishes enemies with culling and may also use magic find. |
| 5-way resetter, map prep, trader | Resets in Domain of Timeless Conflict, map setup and Atlas coordination, or handling trades for the group. |
| Flexible | Open to players who can fill several roles or want to work out the team setup together. |

Assign a moderator to review `party_finder_reports`. The service-only
`moderate_party_finder_listing` RPC can take down a listing and record an explicit
group suspension that prevents republishing. The migration carries forward
suspensions for groups that previously published and lost their prior admission.
Existing takedowns stay closed.

On staging, save a recap in a one-member workspace and publish listings in a
public and a private league. Renew a legacy listing and check that its old notes
are available under **Other**. Check the private listing link with an account
that has access to the same league, an unrelated account, and a signed-out
session. Verify that the Today recruitment prompt disappears after a teammate
joins. The prior frontend can still call the run eligibility RPC during rollout.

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
