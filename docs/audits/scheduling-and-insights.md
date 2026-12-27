# Audit: Instagram scheduling and insights (2026-12-27)

> Read-only audit of the code. **No finding was reproduced**: no test, browser, database or Meta call was made for it. Line numbers refer to commit `2dab271`. This document holds the findings and the plan; each task updates its module document when built (DOC-2). Nothing here is implemented.

## 1. Verdict

- **Scheduling:** automatic publishing cannot work yet. The job runs once a day (09:30 UTC) and fails posts more than 6 hours late, so most planned times are lost.
- **Insights:** not ready to show to a client. Some numbers can be wrong, the portal shows a false label, and there is no "what improved, what got worse, what to do".

## 2. The two dates

| Screen label | Stored in | Real purpose |
|---|---|---|
| "Data de publicação" (planning, day only) | `content_items.publish_date` | Default day for the channel rows; content list column, sort and period filter |
| "Data" (content step, date and time per channel) | `content_channels.planned_at`, `planned_timezone` | **The real schedule**: calendar, board, dashboard, notifications, publishing job, portal |

`publish_date` schedules nothing and can diverge: the calendar reschedule never updates it, moving one of several rows never changes it, and a content without it disappears from the period filter although it is scheduled. Planning asks only for a day and the time silently becomes 09:00.

| Option | What it is | Trade-off |
|---|---|---|
| **A (recommended)** | One "Quando publicar" (date and time) for all channels, with "Horários diferentes por canal". `publish_date` becomes derived (earliest row day) by a trigger | The day is no longer an independent editorial reference. Trigger and backfill; no column dropped |
| B | Keep both, rename them, warn when they differ, sync on reschedule | Cheapest; the confusion stays |
| C | One date per content, no per-channel time | Loses "feed at 10h, story at 18h"; larger migration |

Option A changes documented rules (GOLD-3): [../modules/content.md](../modules/content.md), [../modules/calendar.md](../modules/calendar.md), [../reference/data-model.md](../reference/data-model.md), [../standards/ui-glossary.md](../standards/ui-glossary.md).

## 3. Scheduling findings

Aliases: `PUB` = `src/lib/shared/jobs/publish-due.server.ts`; `AUTO` = `src/components/marketing/content/publish-automation-section.tsx`; `IG-SQL` = `supabase/migrations/20261026100100_instagram_publishing.sql`.

| ID | Severity | Finding |
|---|---|---|
| S1 | Critical | One run a day with a 6-hour window (`PUB:26`, `vercel.json`); publishing needs two runs. "Publicar agora" says it goes out in instants and only sets a flag |
| S2 | Critical | "Publicar agora" accepts unapproved or unpublishable content (`IG-SQL:434-474`). `publish_retry_at` overrides `planned_at` and survives a reschedule, so a post can go out at the wrong moment |
| S3 | High | Rows, formats and times changed during approval are published although the client approved another version (`IG-SQL:120, 195`) |
| S4 | High | When the connection is not active the whole publishing section disappears, with the reason and the retry (`AUTO:86-90`) |
| S5 | High | The two dates contradict each other (section 2) |
| S6 | High | Publishability (JPEG up to 8 MB, MP4, carousel of images, caption 2,200, 30 hashtags) is checked only at publish time |
| S7 | High | A content approved only in planning shows "Sai sozinho em…" but will never be published |
| S8 | High | Moving the date of approved content in the calendar removes the approval, forces the art stage and does not warn that automation stops |
| S9 | High | Approval after the planned time fails with no earlier warning |
| S10 | Medium | The channel option "Publicar automaticamente" has no effect: nothing reads `auto_publish_default` |
| S11 | Medium | The calendar shows no automatic, failed or published state |
| S12 | Medium | The portal can show old dates and never shows the publication result |
| S13 | Medium | Removing a row that has a publish attempt would hit a foreign key (inferred from the schema) |
| S14 | Medium | Retry after an uncertain publication is one click (duplicate post risk); claimed rows not processed stay "Publicando agora" |
| S15 | Medium | Content stays "Aprovado" after automatic publishing until someone closes it |

## 4. Insights findings

Aliases: `MIG` = `supabase/migrations/20261026100200_metrics.sql`; `COL` = `src/lib/shared/jobs/collect-metrics.server.ts`; `BLK` = `src/components/shared/metrics/metrics-blocks.tsx`; `HL` = `src/lib/shared/metrics/highlights.ts`.

| ID | Severity | Finding |
|---|---|---|
| I1 | Critical | The portal strips the title and then labels **every** post "Publicado fora do Aura Creative" (`MIG:952`, `BLK:256`) |
| I2 | Critical | Daily reach is summed into weeks and months and used for the engagement rate (`MIG:307`, `BLK:199`): the same person counted many times |
| I3 | Critical | Posts without metrics count as zero in the format, day and hour averages (`MIG:473`) |
| I4 | Critical | Post metrics are read only inside short windows and only for the last 50 posts; some are never collected |
| I5 | Critical | One channel per run, once a day (`COL:248`): with several brands the data falls behind for good |
| I6 | Critical | Periods are compared whatever their coverage ("+900%" right after connecting) |
| I7 | High | Audience shows the oldest snapshot (`BLK:365`); "best time" combines day and hour independently; a follower sentence is wrong (`HL:91`); feed images and carousels are merged |
| I8 | High | Days are UTC while posts use the brand zone; a day is never refetched; a rejected metric fails silently and can stall the backfill |
| I9 | High | Missing values are drawn as zero or bridged in charts; posts published by hand never link to their content |
| I10 | Medium | "Followers" shows the total with the growth of the gain as percent; percents on tiny bases; "this month" is not compared with last month; the portal receives blocks the manager left out |
| I11 | Medium | Jargon without explanation, raw codes (BR, F, M), no data-health line, no conclusions |

## 5. Target report

No AI is needed: every sentence is a deterministic template, and the manager can edit or remove any line before publishing.

**Client:** period and data coverage; one-paragraph summary; four numbers with a one-line explanation (followers, average daily reach, views, interactions); "O que melhorou"; "O que caiu"; the 3 best posts; "Próximos passos" (approved by the manager); a follower chart and a weekly views chart; what is missing.

**Manager adds:** table with current, previous, change and coverage; daily reach with posting marks; all posts with rates and age of measurement; formats and time bands with post counts; audience in percent; planned against published; data health.

Proposed minimum data (decision D4):

| Comparison | Rule |
|---|---|
| Any change | both periods have at least 80% of the days, else "Ainda não dá para comparar" |
| Percent | previous value of at least 30, else absolute only |
| Relevant change | at least 10%; strong drop at least 20% |
| Followers | difference of at least max(5, 0.5%) |
| Posts | only posts 7+ days old; at least 3 per group and 8 in the period; median, not mean |

Sentences never state a cause, and actions are worded as tests, at most three. Followers before the connection, competitor benchmarks, ad results and sales cannot be obtained.

## 6. Plan

One change per task (GOLD-5), documents and registries first. Build not run and e2e not written, by owner decision (resources).

### Phase 1: stop what is wrong (no decision needed)

| Task | Findings | Accept when |
|---|---|---|
| A1 Guard "Publicar agora"; clear `publish_retry_at` on any date change or reopen | S2 | unapproved or unpublishable is refused with a pt-BR message; SQL tests |
| A2 Publish only rows, formats and times present in the approved version | S3 | a later change is never sent |
| A3 Publishing section always visible, with reason and "Reconectar"; honest row status | S4, S7 | expired and unapproved cases are explained on screen |
| A4 Safe row removal; confirmation on retry; claim only what can be processed | S13, S14 | saving after a failed attempt works |
| A5 Portal flag instead of title; preview equals portal | I1 | no false "outside" label |
| A6 No summed reach; missing is not zero; fix audience, follower sentence, best time, formats | I2, I3, I7, I9 | one failing-first test each |
| A7 Coverage gate and minimum bases in one module (values of D4) | I6, I10 | 2 of 30 days yields no percent |

### Phase 2: make automation and collection work

| Task | Depends on | Accept when |
|---|---|---|
| B1 Trigger every minute (D2) | A1, A2 | a test post goes out within about 2 minutes on a real account |
| B2 Several channels per run within a time budget | B1 | each channel collected daily |
| B3 Post catch-up with pagination; refetch recent days; brand day boundary; per-metric fallback and visible errors | B2 | every post of 90 days has metrics or a recorded reason |
| B4 Shared publishability check in editor, submit and approval | A3 | PNG, MOV, long caption flagged before approval |
| B5 JPEG derivative | B4 | a PNG original publishes |
| B6 Late-approval warnings (D6) | A3 | team and client warned before the time passes |
| B7 Verify metric names and new candidates on a real account | connection working | written result per metric |

### Phase 3: one date (D1)

Documents first; then the trigger and backfill of `publish_date`; then the single "Quando publicar" field in the editor.

### Phase 4: understanding

Calendar-aware comparisons; the rules engine "melhorou, caiu, o que fazer"; client and manager layouts with glossary and translated codes; editable suggested lines and data-health line; calendar badges; portal publication state (D5); channel default applied or removed (S10); closing step (D7).

## 7. Owner decisions

| ID | Question | Recommendation |
|---|---|---|
| D1 | Date model | Option A |
| D2 | Minute trigger | `pg_cron` with `pg_net` |
| D3 | Does a time-only change of approved content need a new approval? | No; a day or file change does |
| D4 | Thresholds of section 5 and headline number | As proposed; views as headline, average daily reach as support, engagement rate per post only |
| D5 | What the client sees about publication and posts made outside the tool | Published state and link; outside posts without label |
| D6 | Approval after the planned time | Ask for a new time; never publish late on its own |
| D7 | Close the content automatically after publishing (closing deletes originals) | No; offer a one-click close |

## 8. Not verified

Real Meta behavior (empty days, delays, stories, demographics, limits), whether any external trigger already calls the job, which migrations are applied remotely, environment variables, and every screen in a browser.

## 9. Product requirements (2026-12-27)

> Scope: **Instagram only**, two areas: **scheduling and publishing** (9.2) and **insights and reports** (9.3). The owner has not answered D1 to D7 (section 7): their recommendations are used as **stated assumptions** and marked "assumed". New open decisions are N1 to N5 (9.6). Nothing here is built. Quoted labels are pt-BR proposals that enter [../standards/ui-glossary.md](../standards/ui-glossary.md) when built (UI-12). Priorities: **MVP** (needed for the first delivery and for Meta App Review), **Next**, **Later**. Anything else is **Out** (9.5).

### 9.1 Users and jobs

| Person | Job to be done | Access (proposal) |
|---|---|---|
| Marketing manager | Decide when each post goes out; see what happened; prepare the conversation with the client | `content.*`, `metrics.view`, `metrics.report` |
| Team (producers, approvers) | See what is scheduled, what failed and what to fix | `content.*` on the brand |
| Client (portal) | Understand in two minutes what happened on Instagram and what comes next | `portal.view`, `metrics.portal_view` (read only) |

### 9.2 Area A: scheduling and publishing

Problem: two dates ("Data de publicação" and "Data" per channel row) and an automatic publishing that cannot yet publish on time (findings S1 to S15).

**Journeys**

- **J-A1 Plan.** The manager sets one "Quando publicar" (day and time) for the content. If channels need different times, it enables "Horários diferentes por canal" and sets a time per channel row.
- **J-A2 Approve.** The approver sees exactly what will be published (day, time, zone, channels, formats, files, caption) and approves it.
- **J-A3 Watch.** The team sees, for each post in the calendar and the content, its publication state and time.
- **J-A4 Recover.** When a post fails, the person sees the reason and one clear next action.
- **J-A5 Client.** The client sees in the portal what was approved and whether it was published, with the link.

**Model rules (assumed D1 = option A, D3 = recommendation).** One date model: the day shown for the content is derived from its channel rows (earliest day); there is no separate editorial date. Every row has a time and a zone. Changing only the time of approved content does not need a new approval; changing the day or the files does.

**User stories and acceptance criteria**

| ID | Priority | Story | Acceptance criteria (verifiable) |
|---|---|---|---|
| SA-1 | MVP | As a manager, I set one "Quando publicar" so there is one date to read | One date and time field with the zone shown; "Data de publicação" no longer appears; setting it sets every row without its own time |
| SA-2 | MVP | As a manager, I give each channel its own time when needed | Toggle "Horários diferentes por canal" lists each row with day and time; the derived day equals the earliest row day (SQL test) |
| SA-3 | MVP | As a manager, a reschedule in the calendar is the same date everywhere | After a move, the content list, the period filter, the calendar and the portal show the same value (test) |
| SA-4 | MVP | As an approver, I approve only what will be published | The approval screen shows day, time, zone, files and caption of the approved version; the published result equals that version (S3); a day or file change after approval needs a new approval |
| SA-5 | MVP | "Publicar agora" is refused for content not approved or not publishable | Refused with a pt-BR message naming the reason; SQL test (A1) |
| SA-6 | MVP | Each automatic row shows its state (9.2.1) in the calendar and the content | State is text and icon, not color alone (UI-8); the portal shows the published state and the link (D5 assumed) |
| SA-7 | MVP | An approved post goes out once, at its time, with the approved text and files | Published within 2 minutes of its time on a test account (B1 trigger, D2 assumed); no second post after a forced crash |
| SA-8 | MVP | A failed post says why and what to do next | Each failure has one pt-BR message and one action (9.2.2); no internal code or Meta text shown |
| SA-9 | MVP | The team learns before approval if Instagram will refuse the content | Same check in editor, submit and approval: original not JPEG (until the JPEG derivative exists), caption over 2,200 characters, more than 30 hashtags, video not MP4, carousel outside 2 to 20 images (B4) |
| SA-10 | MVP | The publishing block never disappears | When the channel is not connected, the block shows the reason and "Reconectar o Instagram" (A3) |
| SA-11 | Next | A late approval asks for a new time | If the time has passed, the approval dialog says "Este horário já passou. Escolha um novo horário." and nothing is published late by itself (D6 assumed) |
| SA-12 | Next | The channel default "Publicar automaticamente" works or is removed | The switch applies to new rows, or it is removed from the UI (S10) |
| SA-13 | Next | Closing a published content is one click | After all rows are published, "Encerrar conteúdo" is offered; no automatic close (D7 assumed) |
| SA-14 | Later | Automatic Reels and Stories | Only after Meta limits are read from its reference (module doc section 3) |

**9.2.1 Publication states (pt-BR)**

| State | Label | Next action shown |
|---|---|---|
| Automatic, waiting for its time | "Aguardando horário" | "Publicar agora" (only if approved and publishable) |
| Being sent | "Publicando" | none (disabled, "Aguarde a publicação") |
| Published by Aura Creative | "Publicado" + "Ver no Instagram" | none |
| Recorded by hand | "Publicado manualmente" | none |
| Failed | "Falhou" + reason | "Tentar novamente" or "Publicar manualmente" |
| Result unknown | "Precisa de atenção" | "Conferir no Instagram" before any retry |
| Cancelled | "Cancelado" | none |

**9.2.2 Failure messages (pt-BR; codes must exist in [../reference/error-codes.md](../reference/error-codes.md) or be added first, GOLD-4)**

| Cause | Message | Action |
|---|---|---|
| Connection expired or revoked | "O Instagram desta marca precisa ser reconectado." | "Reconectar o Instagram" |
| File not accepted or not readable | "O arquivo não pode ser publicado no Instagram." | "Trocar o arquivo" (new version, new approval) |
| Instagram refused the post | "O Instagram recusou esta publicação." | "Publicar manualmente" |
| Time passed more than 6 hours | "O horário passou há mais de 6 horas." | "Escolher novo horário" |
| Daily limit reached | "O limite diário de publicações do Instagram foi atingido." | "Será publicado automaticamente" (no action) |

**9.2.3 Screens and states**

- **Editor, step "Quando publicar":** skeleton, error with retry, ready, required time, zone visible. A past time is a warning, not a block.
- **Calendar:** chip with the time, channel logo and state text; the list alternative of the calendar stays (UI-8).
- **Content list:** column "Quando publicar" (earliest time with zone), state of the content.
- **Publishing block:** not connected (reason and button), states of 9.2.1; "Publicar agora" and "Tentar novamente" use `ConfirmDialog` that names the post and warns of a duplicate risk when relevant.
- **Portal approval:** planned day and time with zone; after publication, "Publicado em dd/mm/aaaa às hh:mm" and the link.

### 9.3 Area B: insights and reports

Problem: the data is stored but cannot yet be explained. Defects I1 to I11.

**What Meta provides (names to confirm in B7) and what must never be shown**

| Available | Not available, or not to show |
|---|---|
| Follower count from the connection day (daily snapshots) | Followers before the connection |
| Account insights per day: reach, views, profile visits, accounts engaged | Follows and unfollows until they are collected (module doc section 12) |
| Post insights (lifetime): reach, views, likes, comments, saves, shares | Story metrics until verified (out of MVP) |
| Audience (age, gender, city, country) only with 100+ followers | Audience below 100 followers; online hours (not collected) |
| Post list: caption excerpt, date, type, permalink | Post thumbnails (Meta links expire; not stored) |
| History kept by Meta for user-level metrics: up to 90 days, so collection starts at connection | Competitors, ads, sales, the cause of a drop |

**Journeys**

- **J-B1 Understand.** The manager opens the brand's insights for the last 30 days and identifies what grew, what dropped and what to improve, in under five minutes.
- **J-B2 Prepare.** The manager picks the period, reviews the generated sentences, edits them and writes up to three "Próximos passos".
- **J-B3 Publish.** The manager publishes to the portal; the numbers are frozen (metrics.md 7.2).
- **J-B4 Read.** The client opens "Resultados" and understands the summary, the growth, the drop, the best posts and the next steps without help.
- **J-B5 Check data.** The manager sees the data health line: days with data, last collection, data start date.

**Content: client and manager**

| Block | Client (portal) | Manager (internal) |
|---|---|---|
| Period and data health | "Período: 1 a 30 de novembro. Dados de 28 dos 30 dias." | Gaps per day, last collection per channel |
| Summary sentence | Generated, editable | Same, plus alternatives |
| Four headline tiles | "Visualizações" (headline, assumed D4), "Alcance médio por dia" (support), "Seguidores", "Interações", each with a one-line explanation | Same, plus change, coverage and trend line |
| "O que melhorou" and "O que caiu" | Up to three sentences each, from the rules below | Same, plus the figures behind each |
| Best posts | Top three by reach: excerpt, date, "Abrir no Instagram" | Top five with rates and age of measurement |
| "Próximos passos" | Up to three, written by the manager | Same, with the tests proposed |
| Charts | Followers and weekly views (simple lines) | Daily charts with publication marks, formats, time bands, audience in percent |

**Comparison and sentence rules (assumed D4, as proposed in section 5)**

| Rule | Value |
|---|---|
| Coverage | Both periods with at least 80% of the days; else "Ainda não dá para comparar: faltam dados do período anterior." and no percent |
| Percent | Only when the previous value is at least 30; else absolute only |
| Relevant change | At least 10%; a drop is "forte" from 20% |
| Followers | Difference of at least max(5, 0.5%) |
| Posts | Only posts 7 days old or more; at least 3 per group and 8 in the period; median, not mean |
| Wording | Fixed templates. Example: "O alcance médio por dia subiu 32% em relação ao período anterior." Never a cause; at most three actions, each phrased as a test |

**Stories**

| ID | Priority | Story | Acceptance criteria |
|---|---|---|---|
| IN-1 | MVP | As a manager, I read four headline numbers with a plain explanation and the change | Each tile shows value, absolute and percent change, explanation; no tile sums daily reach (A6) |
| IN-2 | MVP | As a manager, a day without data is "Sem dados", never zero | A missing day is a gap; averages ignore it (I3); unit test |
| IN-3 | MVP | As a manager, I am told when a comparison is not fair | Below the coverage rule: no percent, the pt-BR message of the rule above (I6, A7) |
| IN-4 | MVP | Sentences come only from fixed rules | Each template has a threshold and a unit test; none states a cause (I11) |
| IN-5 | MVP | A post made in Aura Creative shows its title; a post made outside shows no false label | Test with one post of each origin in the portal (I1) |
| IN-6 | MVP | Best posts use median and posts of 7 days or more | Posts younger than 7 days are listed as "Ainda medindo", not ranked |
| IN-7 | MVP | Every connected channel is collected every day | Each channel has its daily collection status visible to the manager (B2) |
| IN-8 | MVP | The manager edits sentences and next steps before publishing | Edits saved as a draft with version; publishing freezes the snapshot; a later change creates a new version |
| IN-9 | MVP | The client reads the published report in the portal with no internal data | Only `portal_*` functions; no internal ids; pgTAP; readable at 360 px (N1) |
| IN-10 | MVP | Every report has a data health line and the data start date | "Dados a partir de dd/mm/aaaa"; "Dados parciais: o Instagram ainda está atualizando" for the last days |
| IN-11 | Next | Format and time-of-day patterns | Hidden below 3 posts per group ("Poucos posts para comparar") |
| IN-12 | Next | Comparison with the same period last year | Shown only when data exists for that period |
| IN-13 | Next | Manager marks on the charts (campaign, viral post) | Marks listed and drawn on the time axis |
| IN-14 | Next | Posts made outside Aura Creative in the client report | Only when the manager includes the block (N4) |
| IN-15 | Later | Suggested text by AI, goals, client comments on a report, benchmarks | Benchmarks are not available from Meta; do not promise them |

**Pt-BR wording (proposal)**

| Situation | Text |
|---|---|
| Reach | "Quantas pessoas diferentes viram seu conteúdo" |
| Views | "Quantas vezes seu conteúdo foi visto" |
| Interactions | "Curtidas, comentários, salvamentos e compartilhamentos" |
| No data | "Sem dados para este dia" |
| Not connected | "Conecte o Instagram desta marca para ver os resultados" |
| Collecting | "Estamos coletando os primeiros dados. Volte em um dia." |
| Disclaimer | "Os números vêm do Instagram e podem diferir de outros relatórios por data de corte e fuso." |

### 9.4 Meta App Review: what the MVP must show

Meta needs a screencast of each permission in use, recorded on the real flow with a test account, and rejects permissions that the product does not use. Only what the MVP shows is requested.

| Permission | Used by | Screencast must show |
|---|---|---|
| `instagram_basic` | Connection: account name, username and followers in the channel panel (SA-6 and the connection panel); post links and previews (IN-5, IN-6) | "Conectar ao Instagram" → Meta authorization → return to Aura Creative → @username and followers shown |
| `instagram_content_publish` | SA-7: approved post published at its time; SA-6: published state and link | Approved content with "Quando publicar" → "Aguardando horário" → "Publicado" with link → the post open on Instagram |
| `instagram_manage_insights` | IN-1, IN-2, IN-6, IN-10: analysis screen and report built from the account's data | Analysis screen with the test account's numbers, the data health line, a report prepared and published |

Also needed (module doc section 4, M3 and M4): a Business or Creator test account inside a portfolio the owner controls; privacy policy, terms and data-deletion URLs live before submission; a written explanation for each permission, using the screens above. A permission whose only screen is "Later" cannot be used as its evidence. Nothing goes live for a client before approval. This section commits to no date.

### 9.5 Scope summary

| Priority | Items |
|---|---|
| **MVP, scheduling** | SA-1 to SA-10; publication states 9.2.1; failure messages 9.2.2; trigger every minute (B1, D2 assumed); collection of the state of each post |
| **MVP, insights** | IN-1 to IN-10 (analysis screen, client report, data health, editable sentences); per-channel collection (IN-7) |
| **MVP, Meta review** | The three permissions of 9.4 each with a visible screen |
| **Next** | SA-11 to SA-13; IN-11 to IN-14; JPEG derivative for PNG originals (B5) if SA-9 is not enough |
| **Later** | SA-14; IN-15; other platforms; server-side PDF (print first, metrics.md M-4) |
| **Out** | Automatic Stories and Stories insights until verified; video above Meta limits and carousels with video; competitor benchmarks; ads and sales results; causes of a drop; followers before the connection; audience below 100 followers; online hours; a public share link (metrics.md 7.3); AI-written text in MVP; client comments on reports; other platforms in this scope |

### 9.6 Decisions

**Assumed (owner has not answered):** D1 option A (one "Quando publicar", per-row time available); D2 trigger every minute with `pg_cron` + `pg_net`; D3 time-only change needs no approval, day or file change does; D4 thresholds of 9.3 and visible headline "Visualizações"; D5 published state and link, outside posts without a false label; D6 ask for a new time, never publish late by itself; D7 no automatic closing, one-click close.

**New decisions**

| ID | Question | Assumed answer and cost |
|---|---|---|
| N1 | Is the client report in the portal (IN-9) in the MVP, or only the internal analysis screen? | Assumed MVP, because the client is the user who must understand it. Moving it to Next gives a smaller first delivery but no client view until then |
| N2 | Is `public_profile` requested? Module doc 13.4 mentions it, no MVP story uses it | Not requested unless Meta's Unified Login setup requires it; check before submission |
| N3 | Headline "Visualizações" depends on Meta's name (`views` or `impressions`; third-party source) | If the account returns no views, the headline becomes "Alcance médio por dia". Decide after B7 |
| N4 | Does the client see posts made outside Aura Creative? | Assumed: not in the MVP report (IN-14 Next); still collected |
| N5 | Per-channel time in the MVP, or one time per content only? | Assumed per-channel time (option A). One time only is simpler but loses "feed às 10h, story às 18h" |

**Rules and documents this changes (GOLD-3, decided before code):** [../modules/content.md](../modules/content.md) (publication date rule, plan step), [../modules/calendar.md](../modules/calendar.md) (what appears, rescheduling), [../modules/instagram-publishing.md](../modules/instagram-publishing.md) (sections 5.3, 5.5, 6), [../modules/metrics.md](../modules/metrics.md) (sections 4.2, 6, 8, 9), [../reference/data-model.md](../reference/data-model.md) (`publish_date` becomes derived), [../standards/ui-glossary.md](../standards/ui-glossary.md) (labels of 9.2 and 9.3). Implementation order follows section 6 (Phase 1 first, Phase 3 for the single date).

## 10. Implementation plan

> Supersedes section 6 (kept as history). Scope: MVP of section 9, Instagram only, assuming D1 to D7 and N1 to N5 as recorded. Built from reading the code; nothing was run. Task IDs A1 to B7 refer to section 6.

### 10.1 Rules for every batch

- One batch per developer run, in the order below. Documents and registries first (GOLD-3, GOLD-4), then SQL, then code. Add the batch to [../implementation-plan.md](../implementation-plan.md) when taken.
- New forward migrations only (`20261228…` or later, one concern each); never edit a committed one. A replaced function is redefined whole from its **latest** definition. Each migration must work with the code already deployed.
- Release order: apply the migration, regenerate types (`db:types`, or `db:types:offline`), deploy the code.
- Verify: `lint`, `typecheck`, `format:check`, `test`, `db:verify`, `check:consistency`, `check:docs`. Build not run and E2E not written, by owner decision (resources).
- Update the "Implementation status" of each module touched.
- **P0, a person, before B01:** confirm whether `20261227100000` and `20261227110000` are applied remotely (the module document says not) and apply them; update `.env.example` (instagram-publishing 13.3); start Meta setup (M1 to M4) and a Business test account.

Module aliases: **IP** = instagram-publishing.md, **MT** = metrics.md, **CT** = content.md (all in `../modules/`); `content/`, `metrics/` are the folders under `src/`.

### 10.2 Order

| Batch | Delivers | Stories | Depends | D1 approval |
|---|---|---|---|---|
| B01 | Publish only what was approved | SA-4, SA-5 | P0 | no |
| B02 | Safe row removal, claims, retries | SA-7 | B01 | no |
| B03 | States and failure messages in the editor | SA-8, SA-10 | B02 | no |
| B04 | Publishability before approval | SA-9 | B01 | no |
| B05 | Minute trigger | SA-7 | B01, B02 | no (D2) |
| B06 | Correct numbers and portal label | IN-2, IN-5 | P0 | no |
| B07 | Comparison and sentence rules | IN-3, IN-4 | B06 | no (D4) |
| B08 | Complete daily collection | IN-7 | B05 helps | no |
| B09 | Derived publication date (database) | SA-2, SA-3 | B02 | **yes** |
| B10 | "Quando publicar" and time-only reschedule | SA-1, SA-2, SA-3 | B09 | **yes** (and D3) |
| B11 | State in calendar, approval and portal | SA-4, SA-6 | B03 | no (D5) |
| B12 | Manager analysis screen | IN-1, IN-6, IN-10 | B07, B08 | no |
| B13 | Editable report and client view | IN-8, IN-9 | B12 | no |
| B14 | Real account verification and App Review | section 9.4 | all | no |

### 10.3 Scheduling batches

**B01. Publish only what was approved** (A1, A2; S2, S3)
- Also fixes, inferred from the code and not reproduced: reopening or rescheduling a sibling row while one is `publishing` clears `approved_revision_id`; `publish_payload` then returns null, the job rejects the whole work list and every channel stops publishing.
- Docs first: IP 5.3, 5.5, 6; CT (rescheduling and reopening during publication); [../reference/functions.md](../reference/functions.md); [../reference/error-codes.md](../reference/error-codes.md): add `publish_version_mismatch` ("O conteúdo mudou depois da aprovação. Envie para nova aprovação."). Reuse `not_approved` and `publish_in_progress`.
- Migration `…_publishing_approved_only.sql`: `channel_row_publish_now` requires content approved, not cancelled, with `approved_revision_id`; `publish_work` fails a row whose `row_id`, channel, format or local day is not in the approved snapshot, and never returns a null payload; `content_channels_guard` clears `publish_retry_at` on any `planned_at` change; new trigger on `content_items` refuses removing the approval while a row is `publishing`, and clears retry and failure state otherwise.
- Code: `lib/shared/social/publish-codes.ts`, `lib/shared/auth/errors.ts`; move `checkRequest` to a pure `lib/shared/social/publishability.ts` (one implementation, GOLD-2) used by the job and by `publishNow` in `content/publishing.functions.ts`.
- Tests: pgTAP 27: refused for unapproved, planning-only approval, cancelled, other brand; reschedule drops the retry time; added row, changed format or day is not claimed; same day, other time is claimed; reopen during `publishing` refused. Vitest for `publishability`.
- Accept: SA-5 (approval by SQL, files and caption by Vitest and the server function); SA-4 "published equals the approved version" except the time on the same day (D3).
- Risk: rows already planned and divergent will start failing with the new code. Count them before release.

**B02. Safe rows, claims and retries** (A4; S13, S14)
- Docs first: IP 5.5 and 6; CT rule 8 (a removed row with attempts becomes cancelled).
- Migration `…_publishing_row_removal.sql`: `before delete` trigger on `content_channels`: with attempts, set `cancelled` and skip the delete (attempts are never deleted, GOLD-8). Do not rewrite `content_item_save`.
- Code: `publish-due.server.ts` releases, with `publish_row_release`, rows claimed but not processed within the time budget; `publish-automation-section.tsx` uses `ConfirmDialog` for "Publicar agora" and "Tentar novamente", warning of a duplicate for `publish_uncertain` and `publish_stuck`.
- Tests: pgTAP 27 (save after a failed attempt works; the cancelled row stays out of the approval signature); Vitest of the job with a faked adapter and admin client: budget release, crash after container creation gives one `media_publish`, container `PUBLISHED` ends uncertain.
- Accept: SA-7 "no second post after a forced crash".

**B03. States and failure messages** (A3; S4, S7)
- Docs first: IP 5.5, 6 (states of 9.2.1, derived, no new column); [../reference/enums.md](../reference/enums.md) (`PublicationState`); [../standards/ui-glossary.md](../standards/ui-glossary.md); error-codes messages aligned to 9.2.2.
- No migration (`content_publish_info` already returns what is needed; an expired connection reads as `connected: false`).
- Code: one pure `publicationStateOf` in `lib/shared/social/` (state, label, message, action), reused by B11; the section always shows for Instagram rows, with reason and "Reconectar o Instagram"; "Sai sozinho em" only for approved art; "Publicar manualmente" opens the existing "Registrar publicação".
- Tests: Vitest table over every state and every `PublishErrorCode`.
- Accept: SA-8, SA-10. No internal code or Meta text on screen.

**B04. Publishability before approval** (B4; S6)
- Docs first: IP 5.2, 5.3; CT (warnings in editor, submit, approval).
- Code: `publishability.ts` returns a list of reasons (not JPEG or over 8 MB, not MP4, carousel outside 2 to 20, caption over 2,200, over 30 hashtags). Warn in the editor, `submit-dialog.tsx` and the team approval screen; `submitForApproval` blocks only rows already `automatic`. New codes `publish_caption_too_long`, `publish_too_many_hashtags` (error-codes first); files keep `media_not_ready`.
- Tests: Vitest per limit, at and above it.
- Accept: SA-9. Reels and Stories: see question Q1 in 10.6.

**B05. Minute trigger** (B1; S1; D2 assumed)
- Docs first: IP 5.4; [../pending-external-setup.md](../pending-external-setup.md) I5 with the exact steps.
- Migration `…_publishing_minute_trigger.sql`: function `publish_trigger_tick()` reads the URL and bearer secret from Supabase Vault (names `publish_due_url`, `cron_secret`, added to IP first) and calls `net.http_get` with an explicit timeout; it returns silently if Vault, `pg_net` or the secrets are missing. Schedule with `cron.schedule` only when `pg_cron` and `pg_net` are available (same guard as `20261018100400`). Execute revoked from every role. **No URL or secret in the file.** The daily Vercel cron stays as backup.
- Tests: PGlite has no `cron`, `net` or Vault: pgTAP proves only that the function is a no-op and not callable by `anon` or `authenticated`.
- Person: enable extensions, create the two Vault secrets, check `net._http_response`, deployment protection and the function duration limit (publishing, expiry and collection share one request).
- Accept: SA-7 "within 2 minutes" for images, **provable only on the real account**; video processing can take longer.

### 10.4 Insights batches (correctness)

**B06. Correct numbers** (A5, A6; I1, I2, I3, I7, I9)
- Docs first: MT 3, 4.2, 6, 8 (section 8 today forbids the content title in the portal; IN-5 needs it: keep ids stripped, send the title and a `from_app` flag).
- Migration `…_metrics_correct_aggregates.sql`: `metrics_overview` reach per week or month is the daily average, never a sum; `metrics_breakdown` ignores posts without the metric and splits feed image from carousel; `metrics_store_media` also links manual publications by permalink; `metrics_snapshot_for_portal` sends title and `from_app`.
- Code: `metrics-blocks.tsx` (no "Alcance somado", engagement rate per post only, gaps instead of `?? 0`, newest audience snapshot, translated codes), `highlights.ts` (follower sentence, no combined day and hour claim), `compute.ts`, `dto.ts`.
- Tests: one failing-first case per finding (pgTAP 28, Vitest); old published snapshots still parse.
- Accept: IN-2, IN-5 (both origins, internal and portal).

**B07. Comparison and sentences** (A7; I6, I10; D4)
- Docs first: MT 6 (table of section 9.3); ui-glossary.
- Code: one module `lib/shared/metrics/comparison.ts` with coverage 80%, percent base 30, relevant 10%, strong drop 20%, followers max(5, 0.5%), 7-day posts, 8 in period, 3 per group, median. `deltaOf`, tiles and `highlights.ts` use it; remove the old thresholds. Sentences grouped as "O que melhorou" and "O que caiu", up to three each.
- Tests: boundary cases per rule; a test that no template states a cause. 2 of 30 days yields no percent.
- Accept: IN-3, IN-4.

**B08. Complete collection** (B2, B3; I4, I5, I8)
- Docs first: IP 5.6; [../reference/data-model.md](../reference/data-model.md) (`channel_connections.last_metrics_error`), functions.md.
- Migration `…_metrics_collection_catchup.sql`: that column; `metrics_media_due` returns every post of the last 90 days still missing its current age bucket.
- Code: `collect-metrics.server.ts` loops over due channels within the budget, refetches the last 3 days, cuts the day in the brand zone (`dates.ts`); `instagram-insights.server.ts` paginates the media list and falls back metric by metric, recording what was refused. Show last collection and error in the connection panel.
- Tests: Vitest with faked `fetch` (pagination, one refused metric, budget, zone boundary); pgTAP 28 (due list).
- Accept: IN-7. Risk: Meta rate limits and its own day boundary are unread; confirm in B14.

### 10.5 Date, states and report

**B09. Derived publication date** (Phase 3, database). **Needs the owner's D1 approval.**
- Docs first: CT (publication date rule), [../modules/calendar.md](../modules/calendar.md), data-model.
- Migration `…_content_publish_date_derived.sql`: `before insert or update` trigger on `content_items` sets `publish_date` to the earliest local day of its non-cancelled planned rows, keeping the given value when there are none (calendar ideas with no channel); `after` trigger on `content_channels` recomputes without bumping `version`; backfill. No column dropped.
- Tests: new pgTAP `31_publication_date`: several rows and zones, move, cancel, remove, no rows, published content.
- Accept: SA-2 (SQL test), SA-3 for list and period filter. Person: list items whose stored day differs before the backfill; the old value is overwritten.

**B10. "Quando publicar"** (S5, S8). **Needs D1 and D3.**
- Docs first: CT (plan step, content step, list, rule 4), calendar.md (rescheduling), ui-glossary (drop "Data de publicação").
- Migration `…_content_time_only_reschedule.sql`: `reschedule_channel` on approved or awaiting content, same local day, changes the time and keeps the approval; a day change behaves as today.
- Code: `plan-section.tsx`, `channel-rows-section.tsx`, `use-content-draft.ts`, `content/publish-date.ts` and tests (replace `followPublishDate`), `schemas.ts`, `content-page.tsx` column, `reschedule-dialog.tsx` (says when approval and automation are lost). "Horários diferentes por canal" is interface state (on when rows differ), no new column.
- Tests: Vitest (toggle off copies the time to every row, past time warns); pgTAP 11 or 31 (time only versus day).
- Accept: SA-1, SA-2, SA-3.

**B11. State everywhere** (S11, S12)
- Docs first: calendar.md, [../modules/portal.md](../modules/portal.md), IP 5.5, functions.md.
- Migration `…_publication_state_reads.sql`: add publication fields to the calendar list function; `portal_list_calendar` and `portal_get_approval` return current day, time, zone, published time and link only (no error, no attempts).
- Code: `calendar.functions.ts`, `entry-chip.tsx`, `entry-details.tsx`, portal calendar and approval pages; reuse `publicationStateOf`; approval shows day, time, zone, files and caption.
- Tests: pgTAP 11 and 27: portal isolation by brand, no internal field.
- Accept: SA-6, SA-4 (approval screen), state as text and icon (UI-8).

**B12. Manager analysis** (I10, I11)
- Docs first: MT 4, 9; ui-glossary (wording of 9.3).
- Migration `…_metrics_posts_median.sql`: top posts and breakdown use median and posts of 7 days or more, marking younger ones; overview returns days with data per period.
- Code: `metrics-page.tsx`, `metrics-blocks.tsx`, `stat-tile.tsx`: four tiles (views headline, average daily reach, followers, interactions) with explanation, absolute, percent and coverage; data health line and start date; "Ainda medindo"; partial-days notice.
- Tests: pgTAP 28, Vitest.
- Accept: IN-1, IN-6, IN-10, IN-2.

**B13. Report and client view** (IN-8, IN-9; N1, N4)
- Docs first: MT 7, 8, 11; data-model, functions.md.
- Migration `…_metrics_report_sentences.sql`: `metric_reports.sentences jsonb` (null = generated), saved by `metrics_report_save`, immutable after publish (extend `metric_reports_guard`); portal projection adds `sentences` and `health`, and ranks only posts made in the tool (N4).
- Code: `report-builder-page.tsx` (edit summary, improved, dropped; up to three "Próximos passos"), `report.ts` (snapshot `version` 2, still reading 1), `metrics.functions.ts`, `report-view.tsx`, portal report pages (tiles, sentences, top three, next steps, followers and weekly views).
- Tests: pgTAP 28 (draft version conflict, immutability, projection per brand, no ids); Vitest (snapshot 1 and 2).
- Accept: IN-8, IN-9, IN-10. Readable at 360 px is **not proven** without a browser.

**B14. Verification and App Review** (B7). **Only a person with a real Meta account.**
- Connect, publish image and carousel at a set time, force a failure, collect for several days, check metric names (N3), demographics parameters, the day boundary, presigned R2 URLs, limits; check screens at 360 px and by keyboard; publish privacy, terms and deletion pages; Business Verification; record the three screencasts of 9.4; keep `public_profile` out unless Meta requires it (N2). Fixes found become new small batches.

After the MVP: B5 (JPEG derivative), B6 (D6, SA-11), SA-12, SA-13 (D7), IN-11 to IN-14.

### 10.6 Risks and open points

- Until B14 nothing about Meta is proven; App Review time is outside the team's control.
- Until the JPEG derivative (B5), PNG and WebP originals cannot publish: B04 only warns early. Move B5 into the MVP if the designers export PNG.
- Migrations redefine large SQL functions: copy the latest definition and rely on the existing pgTAP files.
- Blocking: D1 (B09, B10), D3 (B10), D2 and the Supabase extensions (B05), Meta app and test account (B14). D4 and D5 are used as assumed.
- **Q1:** Reels and Stories automatic publishing exists in code, but SA-14 and 9.5 put it out of the MVP. Recommended: refuse automatic mode for `story` and `reel` in B04 until B14 verifies them (this also covers video posts, published as Reels).
- **Q2:** N4 hides outside posts from the client report, so a brand that posts mostly by hand shows few or no best posts. Confirm.

## 11. Owner decisions of 2026-12-27 (override sections 9 and 10 where they differ)

| ID | Decision | Effect on the plan |
|---|---|---|
| O1 | The minute trigger is **the owner's own API**, not `pg_cron`. It calls `GET /api/cron/publish-due` with `Authorization: Bearer <CRON_SECRET>` every minute; the daily Vercel run stays as backup | B05 adds no migration, extension or Vault secret: it documents the call and checks that a tick every minute is safe (no double claim) |
| O2 | **Every format can be scheduled**: post (image or video), carousel, reel and story | Reels and Stories are in the MVP; B04 does not force them to manual. Carousels with videos and MOV files join B04 (Meta accepts both; the code does not) |
| O3 | PNG and WebP must be schedulable | The JPEG derivative (B5 of section 6, I8) moves into the MVP, before B04 |
| O4 | D1 to D7 (section 7) and N1 to N5 (section 9.6) are **confirmed as recommended** | They are decisions, no longer assumptions; B09 and B10 have their D1 and D3 approval |

### 11.1 Meta media rules (official pages read 2026-12-27)

| Format | Image | Video |
|---|---|---|
| Feed post and carousel image | **JPEG only**, up to 8 MB, ratio 4:5 to 1.91:1, width 320 to 1440 (scaled by Meta) | |
| Reel (also a video post) | cover JPEG | MP4 or MOV, H264 or HEVC, AAC, 3 s to 15 min, up to 300 MB |
| Story | JPEG, up to 8 MB, 9:16 recommended | MP4 or MOV, 3 to 60 s, up to 100 MB |
| Carousel | up to 20 items, images and videos mixed; reels cannot be items; cropped to the first item | the child video specification is not stated |

Stories take **no caption**. The publishing limit is stated as 100 and as 50 per 24 hours on the same page: read `content_publishing_limit`. Sources: [content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing), [IG User media](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media). Not verified against a real account.

## 12. Progress (updated in place)

| Batch | Status |
|---|---|
| B01, B02, B03 | done (2026-12-27) |
| B5 of section 6 (JPEG copy) and B04 with decisions O2 and O3 | done (2026-12-27), never run against Meta or in a browser; detail and limits in [../modules/instagram-publishing.md](../modules/instagram-publishing.md) section 12. Q1 of section 10.6 is closed by O2 |
| B05 (decision O1) | done (2026-12-27): no extension, Vault or `pg_cron`; call documented in instagram-publishing 5.4, lease on open attempts, pause after the daily limit, Meta timeout. The owner's caller is not set up (I5); overlap tested only in sequence |
| B06, B07 (I1, I2, I3, I6, I7, I9, I10, IN-2 to IN-5) | done (2026-12-27), not checked in a browser; decisions and limits in [../modules/metrics.md](../modules/metrics.md) section 16. I10 closed with B13 |
| B08 (I4, I5, I8, IN-7) | done (2026-12-27), never run against Meta; detail in [../modules/instagram-publishing.md](../modules/instagram-publishing.md) section 12 |
| B09, B10, B11 (decisions D1, D3, D5) | done (2026-12-27): one "Quando publicar", `publish_date` derived by the database with backfill, time-only reschedule of approved content without a new approval, publication state in calendar, approval and portal. Not checked in a browser; detail and limits in [../modules/instagram-publishing.md](../modules/instagram-publishing.md) section 12 |
| B12 (IN-1, IN-6, IN-10) | done (2026-12-27): four headline tiles, data health line, comparison table, best posts against the median with "Ainda medindo", suggested tests. Not checked in a browser; detail and limits in [../modules/metrics.md](../modules/metrics.md) section 16 |
| B13 (IN-8, IN-9, I10) | done (2026-12-27): editable sentences and three next steps, snapshot version 2, client view with translated codes and percentages, portal limited to the chosen blocks and without internal ids. Readability at 360 px not proven |
| B14 | not started: needs a person with a real Meta account |
| Review fixes | done (2026-12-27), except the backfill of `20261230100000` (see [../modules/instagram-publishing.md](../modules/instagram-publishing.md) section 12) |

Release order for what is done: apply the migrations `20261228100000` to `20261230140000` (and `20261231100000` to `20261231140000`, and the two of 2026-12-27 if missing), regenerate the types with the real CLI, deploy the code, then set up the minute call. The new code needs the new migrations, so the database goes first. Before the backfill of `20261230100000`, list the contents whose stored `publish_date` differs from the day of their rows: it is overwritten.

