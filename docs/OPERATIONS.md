# Operations

Setup and runbooks for the Google Workspace integrations. The app runs
without any of this: leave the variables unset and each integration switches
off.

## Google Workspace user sync

The troop's roster lives in Google Workspace, so Klapi follows it rather than
keeping a second list by hand. `/api/cron/syncWorkspaceUsers` runs nightly (see
`vercel.json`) and reconciles the two:

- a member of the Workspace group with no Klapi account **gets one**, so the
  whole troop is pickable in `/admin` and `LoanerAutocomplete` before they have
  ever logged in;
- a name that changed in the directory **is refreshed**;
- someone deleted, suspended, archived, or removed from the group **is
  soft-deleted** — `deletedAt` is stamped, so their loans and loan history
  survive and `lib/auth.ts` refuses the login;
- someone who comes back **is restored**, but only if the sync is the one that
  deactivated them. `User.deletedBySync` records that provenance: an admin who
  deletes a user by hand in `/admin` stays deleted, instead of being resurrected
  the same night.

`GOOGLE_WORKSPACE_EXCLUDE` drops the robot accounts (`admin@`, `pitvadev@`)
out of scope entirely — neither provisioned nor deactivated. They need it
because the member group carries a whole-organisation member, which puts every
domain user in the group whether or not they were added by hand.

Only accounts Workspace can plausibly own are in scope — a `@$GOOGLE_WORKSPACE_DOMAIN`
email and a group other than KIOSK. The local `admin` account, the shared kiosk
terminal and anyone signed in with a personal Gmail are invisible to it.

Three guards fence the destructive half: an empty roster aborts the run, a run
that would deactivate more than `WORKSPACE_SYNC_MAX_DEACTIVATIONS` accounts
aborts before writing anything (HTTP 409), and the last live ADMIN is never
deactivated.

**Setup.** The cron authenticates as a service account with domain-wide
delegation — the only Google auth flow that works unattended:

1. Create a service account in the project that owns the Klapi OAuth client and
   download a JSON key.
2. In **Admin console → Security → API controls → Domain-wide delegation**, add
   the service account's *client id* (the numeric `uniqueId`, not the email)
   with exactly these scopes:
   `https://www.googleapis.com/auth/admin.directory.user.readonly` and
   `https://www.googleapis.com/auth/admin.directory.group.member.readonly`.
3. Set `GOOGLE_WORKSPACE_SA_KEY` (base64 of the JSON key),
   `GOOGLE_WORKSPACE_SUBJECT`, `GOOGLE_WORKSPACE_DOMAIN` and
   `GOOGLE_WORKSPACE_GROUP` — see `.env.example`.

Verify without writing anything:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" \
  "https://<host>/api/cron/syncWorkspaceUsers?dryRun=1"
```

A `unauthorized_client` error from the token exchange means step 2 is missing or
the scopes don't match exactly.

### Merging duplicate accounts

Members who predate the sync may hold two Klapi accounts — one from a personal
Gmail, one under their work address — with loan history split across the pair.
`scripts/merge-users.ts` folds the personal one into the Workspace one, moving
every loan, email log and audit entry:

```bash
pnpm tsx scripts/merge-users.ts            # dry run — reports, writes nothing
pnpm tsx scripts/merge-users.ts --apply
```

Its pair list is keyed on **email**, not name, and was reviewed by hand — names
are free text and a surname heuristic merging the wrong two people is not
recoverable by looking at the data afterwards. The merged-away row is kept and
soft-deleted with `mergedIntoId` set, so that Google login is refused (rather
than silently creating a third account) and the merge stays reversible.

> The member group carries a `type: CUSTOMER` member ("the whole organisation is
> in this group"). The API returns that entry rather than expanding it, so the
> sync reads it as *every domain user is a member* — which is what it means, and
> what keeps a brand-new member from waiting on someone re-running
> `pitva-calendar-sync.sh` before they get a Klapi account.

## Loans on the shared calendar

Every loan is mirrored onto one shared Google Calendar — "what is out of the
varasto, and until when" — as a single **guestless** event per loan. The event
carries the item list and a link back to the loan in Klapi, and is marked *free*
rather than *busy*: a loan is not a meeting. Nobody is invited to it, so nothing
lands in anyone's personal calendar — the shared calendar is the whole feature,
and the troop subscribes to it to see what is out.

`utils/loanCalendar` owns it. Every route that creates, edits, cancels, rejects
or un-rejects a loan calls the same `syncLoanCalendarInBackground(loanId)`,
which reconciles rather than commands — it reads the loan as it now stands and
makes the calendar agree, creating, updating or removing the event as needed.
`Loan.calendarEventId` is the link between the two. It runs in `after()`, so a
slow or broken Google never delays or fails the request that saved the loan; a
failure is logged and healed by the next edit.

**Setup.** The service account **impersonates `GOOGLE_WORKSPACE_SUBJECT`** —
`admin@`, who owns the calendar — exactly as the user sync does, so the calendar
scope rides on the same domain-wide delegation grant the directory sync already
needs. (Sharing the calendar with the SA's own address would also let it write
these guestless events, but impersonating the owner keeps the setup identical to
the sync and needs no extra sharing step.)

The calendar already exists — **"PitVa – Klapin lainat"**, owned by `admin@`,
`Europe/Helsinki`:

```
c_da0d0879ecccdd2ea46f3ff536a54caeb9b07b864ebc08488188ce7f077a21ca@group.calendar.google.com
```

`klapi-workspace-sync@login-201416.iam.gserviceaccount.com` is a **writer** on
it and the domain is a **reader**; the Calendar API is enabled in the
`login-201416` project. `~/bin/pitva-calendar-sync.sh` subscribes every member
to it, alongside the troop's other shared calendars.

Two things make it live:

1. Add `https://www.googleapis.com/auth/calendar.events` to the SA's client id
   under **Admin console → Security → API controls → Domain-wide delegation**,
   beside the two `admin.directory.*` scopes already granted there. Editing that
   entry means re-entering the *full* scope list — Google replaces it rather
   than appending — so all three go in together.
2. Set the calendar id as `GOOGLE_CALENDAR_ID`.

`GOOGLE_WORKSPACE_SUBJECT` must be an account that can write to the calendar;
`admin@` owns it, so it already can.

To rebuild it from scratch (GAM, as a Workspace admin):

```bash
gam user admin@pitkajarvenvaeltajat.fi create calendar \
  summary "PitVa – Klapin lainat" timezone Europe/Helsinki
gam user admin@pitkajarvenvaeltajat.fi add calendaracls <calId> \
  writer user:klapi-workspace-sync@login-201416.iam.gserviceaccount.com
gam user admin@pitkajarvenvaeltajat.fi add calendaracls <calId> \
  reader domain:pitkajarvenvaeltajat.fi
```

Leave `GOOGLE_CALENDAR_ID` (or `GOOGLE_WORKSPACE_SUBJECT`, or the key) unset and
the mirror switches off cleanly: loans save exactly as before, they just get no
events. That is also why local dev and the test suite need no Google
credentials.

Nothing backfills. `syncLoanCalendar` only ever runs off a route that changed a
loan, so every loan that already existed when the mirror went live has no event
and will not get one unless somebody edits it.

Returning a loan early does **not** shorten its event — the event stands until
the return date the loan was booked for. Cancelling or rejecting removes it.
