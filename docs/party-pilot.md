# PoE Party recruitment and private runs

Use **Create a party** to start with just the founder. Invite teammates to that
workspace, or use **Redeem invitation** to join another. **Find a party** is
available from the homepage and the Party menu.
From the Party menu, browsing, listing details, and recruitment stay inside
the workspace. Shared listing links open the public Finder.

## Import and compare party runs

Party Runs is available in local Vite development. Built deployments hide the
page by default. Set `VITE_PARTY_RUNS_ENABLED=true` on a staging review build
when the recap is ready for pilot feedback.

After mapping in a PoE1 workspace, an admin or editor can open **Runs → Party
runs**, choose **Import log**, and select `logs/Client.txt` on the computer that
recorded it. The browser uses English area messages and map-generation records
to find complete map visits. A gap of more than 30 minutes starts another block.
Review the first and last visit times before saving, or choose from the eight
most recent usable blocks in the file. To set a specific time window or enter a manual
recap, start a timed run before mapping and select the one to six party
members who are playing. Saving opens the recap directly. Use run history
to return to earlier recaps.

Open **Compare teammate logs** on a saved log recap. A current workspace
member can add their own log to the recap. GGG's Account Characters API lists
characters for the authorized account. Party runs use the log for timings
and the signed-in member for attribution. [Account Characters API](https://www.pathofexile.com/developer/docs/reference#account-characters)

The recap graphs observed map visits and shows how the run time breaks down.
Select a map to inspect its individual visits, area level, and returns. Time outside
tracked visits can include hideouts, loading, side areas, or missing evidence.
Area level comes from the generation event. The recap measures time in an
area, and map counts represent detected instances with at least one complete
visit. Loot, boss kills, and map completion need separate evidence. [Mapwatch log notes](https://github.com/mapwatch/mapwatch/blob/master/README-archived.md#the-map-i-just-finished-isnt-included-in-todays-statistics-yet) · [TraXile](https://github.com/dermow/Traxile#-features)

The comparison aligns the recorder and teammate timelines to the same run
window. It pairs same-area visits that overlap in time, checking
area levels when both logs have them. Ambiguous pairs are excluded. Treat
matches as candidate shared visits until real logs establish how reliably
they identify the same instance.

The browser sends the reviewed area IDs, recorded levels, and timestamps. Raw files, chat,
character names, seeds, and instance IDs stay on the selected computer.
Recaps and member comparisons are private to current workspace members.
Apply migrations through `0102` before testing import-first recaps and teammate logs.

## Review weekly maps and compare runs

Apply migrations through `0105` and deploy the updated `poe-snapshot` function
before enabling the combined pilot frontend in staging.

An admin can join the private weekly pilot in **Weekly maps**. The recorder
classifies a complete mapping run and submits a manual count of shared maps.
A second member adds their own log and checks the matched instances against
their tally. The recorder and teammate tallies must agree with the candidate
count before the session contributes to the group's total. Resolve
discrepancies before confirming.
Each run belongs to the UTC week in which it started. Admins can withdraw
scores or leave the pilot.

Record a single tier, farming activity, and actual party size for the whole
run. **Compare runs** shows timing for matching recaps in the same workspace
and league. Median time per map includes re-entry. Maps per hour uses the full
run window.

For an estimated currency result, take two Economy snapshots using dedicated
loot tabs. Finish the first capture before mapping and start the second when
the run ends. Only add loot from that run to the selected tabs, and pay the
recorded costs separately. In the recap, link both captures, select the same
tabs, and enter costs in chaos. The difference in the selected tab values
minus costs gives the estimated net at capture prices. Market movements can
affect the estimate. The linked estimate stays available when routine
retention removes raw captures.

## Recruit by league

Apply migrations through `0103` using the [reviewed staging workflow](manual-release-runbook.md)
before releasing the redesigned Finder. The listing detail uses the viewer's membership
to choose the right application action. Environments adopting league-scoped Finder
also need the updated `poe-public-leagues` Edge Function from the 0099 rollout.
Finder gets public PoE1 leagues from GGG and reuses the existing `account:leagues`
scope to verify each signed-in player's private league access. It opens on the
active workspace's league when available.

Guests can browse public PC leagues that support party play. Private league
listings and their detail links require verified access to that league. Verified
admins post in the party's saved league, including when they are the only member.
Listings expire after seven days unless renewed. Applications are private and
players still redeem a workspace invitation to join after a trial.
Open a listing from the results to see the full farming notes and apply for a
trial. Back returns you to the same league and filters. Use **Recruitment** to
manage listings and review sent or received applications. Current party members
see their membership on the listing. Organizers can share a listing after
publishing or renewing it.

### Listing details

Choose one or more **Open roles**, a region, and the languages your party uses.
Use **Other** for farming plans, map tiers, loot arrangements, or extra languages.
You can keep or remove roles saved before the role picker was simplified.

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
public and a private league. Renew a legacy listing and check that its farming
and loot notes are available under **Other**. Check the private listing link
with an account that has access to the same league, an unrelated account, and a
signed-out session. Verify that the Today recruitment prompt disappears after a teammate
joins. The prior frontend can still call the run eligibility RPC during rollout.

## Validate with recurring groups

Recruit five groups with real openings. Organizers publish their listings on the
site and share them in Discord. Public listings offer **Copy Discord post**, and
private listings offer **Copy listing link**. An organizer records
whether an accepted trial was played and whether the players ran together again.
Keep workspace invitations separate from recruitment.

Record a regular mapping run with each group. At least two members import
`logs/Client.txt` on their respective game computers. Compare the inferred
session bounds, per-player maps, and candidate shared visits against a manual
tally of which instances the members played together. Include repeat maps of
the same layout, staggered arrivals, portal re-entry, different time zones
and clock skew, side areas, disconnects, solo detours, and incomplete files.
Check that the proposal does not join separate sessions or count a shared map
twice. Test the timed run and manual workflows and the file picker fallback.
Use consenting participants and retain only redacted regression fixtures.
Keep raw logs out of analytics, support submissions, and repository fixtures.

For each consecutive pair of UTC weeks, count the distinct pilot groups with
a recap that first became shared in each week. A recap becomes shared when a
second member saves their own log. Use the recap indicators in **Weekly maps**
for each consenting pilot group, excluding smoke and fixture sessions. Record
the count and cohort size privately. Review accepted applications, played
trials, repeat runs, and recaps with incomplete map visits. Confirm anonymous users can see only
published listing fields, participants can see only their own application or
group, and group membership changes revoke private run access.

## Prepare the public follow-ups

The public features start disabled. Apply migrations through `0108` and deploy
`poe-party-finder-discord` before reviewing the complete follow-up build.
Use staging fixtures for review and keep live activation tied to the pilot
results below.

### Weekly maps-played leaderboard

Use the private weekly pilot to validate scoring. Keep public rankings gated until
at least five groups each record eligible sessions across two weeks and the
imported counts and cross-log matches agree with manual run tallies. Validate
same-instance evidence before using matches for rankings. Compare PoE1 sessions
within the same public league, tier, party size, and farming activity. The
operator approves each board in `party_run_public_ranking_boards` with its
Monday UTC start date and exact cohort. Remove the cohort row to close the
board. A workspace admin chooses a public alias
for that week in **Weekly maps**. The public board shows only the alias, rank,
confirmed map total, and session count. Groups can withdraw their public totals
or leave the private weekly pilot to remove their entries.

### Deeper run comparisons

Review whether the pilot collects enough runs with matching tiers, activities,
and party sizes for useful comparisons. Check estimated currency against
consistent loot tabs, pricing, and recorded costs. Keep tracked wealth and
pilot valuations private.
The strategy snapshot benchmark continues to use elapsed snapshot time. Public
strategy popularity uses explicit references to immutable setup versions.
An admin of a public PoE1 strategy freezes a version before play. After saving
a log recap, the running workspace's admin selects the version they played.
An operator can enable results for a verified public league through
`set_party_strategy_popularity_league`. The detail page shows aggregate counts
once a version has opt-in runs from at least three distinct workspaces.
Unpublishing the strategy or removing the run's setup reference withdraws
that evidence from the public count.

### Discord automation

Enable one-way posting once organizers regularly use the existing share
actions and Discord referrals lead to played trials. Configure the approved
recruiting channel's `PARTY_FINDER_DISCORD_WEBHOOK_URL` and the canonical HTTPS
`PARTY_FINDER_DISCORD_LISTING_ORIGIN` in server secrets. Set
`PARTY_FINDER_DISCORD_ENABLED=true` to surface the
organizer's **Post to Discord** action on live public listings.
The organizer confirms each send. A listing gets one attempt and both the
workspace and the organizer have a 24-hour posting cooldown.
The Discord message points to the authoritative web listing. When a send has
an uncertain outcome, check the channel for the existing post.
