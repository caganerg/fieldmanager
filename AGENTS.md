# Field Manager — notes for AI agents

## This project uses Bun, not npm

Bun is the package manager, script runner and runtime for this repository, and
the machine it is developed on has **no Node.js installed at all**. Any command
starting with `npm`, `npx`, `yarn` or `pnpm` will fail.

```bash
bun install          # install dependencies (instead of: npm install)
bun add <pkg>        # add a dependency  (instead of: npm install <pkg>)
bun add -d <pkg>     # add a dev dependency
bun remove <pkg>     # remove a dependency
bun run dev          # start the dev server
bun run build        # production build
bun run start        # serve the production build
bun run lint         # eslint
bun run test         # the fixtures in shared/fixtures
bun run typecheck    # tsc, on TypeScript 7
bun run backup <dir> # a consistent copy of both databases
bunx <tool>          # run a one-off CLI (instead of: npx <tool>)
```

The lockfile is `bun.lock` and it is committed. Never generate a
`package-lock.json`; if one shows up, delete it and re-run `bun install`.

`bunfig.toml` sets `[run] bun = true` so that binaries in `node_modules/.bin`
— whose shebang is `#!/usr/bin/env node` — are executed by the Bun runtime
instead of searching for a Node binary that does not exist. Do not remove it.
Next.js 16 (dev, build, start) and ESLint have all been verified to run under
Bun with no Node present.

### Expected warning

`bun install` reports `Blocked 1 postinstall` for `unrs-resolver` (a transitive
dependency of `eslint-config-next`). This is expected and harmless: its
postinstall would run `node postinstall.js`, and the package already ships the
`resolver-binding-linux-x64-*` binaries it would otherwise select. Do not run
`bun pm trust` for it and do not install Node to satisfy it — `bun run lint`
passes as is.

Do not add a `packageManager` field to `package.json` either; that field is a
Corepack convention and Corepack has no Bun shim, so it only breaks CI. The
`engines.bun` field is what documents the requirement here.

Anything you write that documents or automates setup — README, Dockerfiles, CI
workflows — must assume Bun as well. This project deliberately has no install
script: setup and deployment steps live in `README.md` so they can be read
before they are run. Do not add one back.

### Two TypeScripts, on purpose

`bun run typecheck` runs TypeScript 7 from the `typescript-7` alias. The
`typescript` package stays on 6.0.x because `typescript-eslint`, which
`eslint-config-next` loads, needs the JavaScript compiler API that TypeScript 7
no longer ships: on 7, `bun run lint` stops with "typescript-eslint does not
support TS 7.0". Do not move `typescript` to 7 until it does; its support is
tracked in typescript-eslint issue #10940. Keep it inside the `<6.1.0` range
`typescript-eslint` allows, which is why it is pinned with `~`.

`next build` is no longer a reason. Since Next.js 16.5 it type-checks through
the project's `tsc` CLI by default (`experimental.useTypeScriptCli`) rather
than looking for `typescript/lib/typescript.js`, and a build with `typescript`
on 7.0.2 has been verified to pass. Do not set that option to `false`. Once
`typescript-eslint` supports 7, the move is `typescript` to 7 and the
`typescript-7` alias removed, with `typecheck` pointed back at `tsc`.

`tsconfig.json` names `types` because TypeScript 6 stopped including every
`@types` package by default; without it `bun:test` does not resolve.

## Project shape

Next.js 16 App Router with Turbopack, React 19, Tailwind CSS v4 and Leaflet
(`react-leaflet`, and `leaflet-draw` driven directly) for the map. Source lives
in `src/`, the weather proxy route is `src/app/api/weather/route.ts` and needs
`OPENWEATHER_API_KEY` in `.env.local`.

The weather route needs a session like every other route, checked before its
rate limit: the OpenWeather quota is shared by the installation. Its
answer is `no-store` for the same reason, so a proxy in front of the app cannot
hand it to somebody who has not signed in.

The key is read from the server environment only. The route deliberately does
not accept a key from the request, and there is no settings field for one —
that path used to put a secret in `localStorage` and in request URLs. Do not
add it back.

`shared/soil-parameters.json` holds the soil interpretation table; do not copy
the bands or the labels elsewhere, it is what makes "the answer and the screen
cannot disagree about what counts as low" true. `shared/fixtures/` holds
input-and-expected pairs that `bun run test` runs against `src/lib`. A fixture
naming a function the runner does not know *fails*, because a fixture nobody
runs reads like coverage without being any. When you find an edge case, add the
fixture first.

A test that needs a time zone sets `Bun.env.TZ`, not `process.env.TZ`. Several
test files restore the environment by replacing `process.env` with a copy, and
a `TZ` set on the copy no longer reaches the clock, so the test passes alone and
fails in the suite; `tests/today.test.ts` is the example.

The server stays in TypeScript. A move to a separate Rust service was started
and dropped: it kept Next.js and added a second process, for no measured need.
The last state of that work is commit `a817de9`.

## The interface

The interface is in Turkish, all of it, including what the server says: every
visible string is in `src/lib/translations.ts`, the soil bands are in
`shared/soil-parameters.json`, and route errors reach the screen as they are,
read on the client through `readError` and `errorMessage` in `src/lib/http.ts`.
Numbers and dates are written the Turkish way through `src/lib/format.ts` rather
than by hand; its `Intl` formatters are made once, because making one costs more
than using it. The system prompt stays in
English because the model is its reader; the model answers in the language of
the question.

A new record starts on `todayIso()` from `src/lib/records.ts`, the local
calendar day. `toISOString().slice(0, 10)` is the UTC day, which in Turkey is
still yesterday until three in the morning, and three forms used to open on it.
A module's form is mounted with each opening, so it starts on the day it is
opened. The harvest form in the side panel stays mounted, and follows today until
somebody picks a day (`useHarvestDay`).

The look is meant to read as a survey record, not as a SaaS dashboard. There is
one accent, the `brand` scale in `globals.css`, and the shade is decided there
and nowhere else. Amber and rose carry status and nothing decorative; icons and
tool buttons are neutral. Surfaces are separated by hairlines, so no gradients,
no blur, and the shadow scale is deliberately flat. `FIELD_COLORS` in
`map-constants.ts` are earth tones for the same reason.

`src/components/ModuleDialog.tsx` is the one window the six record modules
(`*Module.tsx`) open in, and its `MODULES` table is where a module is added. A
module is its body alone, mounted anew with each opening (`ModuleOpening.key`):
its state starts from its props, and nothing has to reset it. Do not give one an
effect that follows `fields`. The freshness check replaces them whenever somebody
else saves, and such an effect emptied the form being filled in.

What the modules share is in `src/components/RecordControls.tsx`: the inputs
with their labels, `FieldSelect`, `AreaField`, `RecordForm`, the summary card,
and `RecordList` with its rows, which draws fifty at a time. `useModuleField` is
the field a module is on. A new module uses those rather than copying the class
strings again. People are drawn from `src/components/Person.tsx` in the same
way. The short message shown after a change goes through `useNotice` in
`src/lib/use-notice.ts`, which keeps one timer for the message on screen; a
`setTimeout` per message cleared the next message early.

A field's chosen `color` is only the marker beside its name in the side panel.
On the map a parcel is coloured by `harvestColor`, from how close its harvest
is, and a chosen colour does not override that: the map stays readable as a
harvest calendar.

`ParcelDrawing` in `Map.tsx` drives `L.Draw.Polygon` itself, for as long as
`isDrawingMode` is true. There is no toolbar: one used to be hidden, pressed from
code, and stopped by an Escape sent to the whole document, which also closed
whatever dialog was open.

`MapFraming` in `Map.tsx` is what keeps the map on the land: it frames the
fields when they arrive and when a group is picked, goes to a parcel when one is
selected, and watches the container, because the side panel narrows the map
without the window changing and Leaflet cannot see that by itself. The basemap is
OpenStreetMap, turned down in `map.css`, and its theme is a choice of its own:
`theme.ts` puts `map-dark` on `<html>` beside `dark`, and the settings dialog
offers light, dark or the interface's. Both are browser preferences, so they stay
in `localStorage`. There is no satellite layer: Esri's
World Imagery is not free for commercial use, so adding one is a licensing
decision first.

## Field data lives on the server

Fields, groups, soil analyses, the sowing, irrigation, fertilization, crop
protection and harvest records and the activity log are kept in a SQLite
database on the host, `fieldmanager.db`, written through
`src/app/api/data/route.ts` and `src/lib/server/data-store.ts`.
`FIELDMANAGER_DATA_DIR` selects the directory and defaults to `./data`, which is
gitignored.

`src/lib/server/sqlite.ts` opens both databases, through `bun:sqlite`: that is
why the app needs the Bun runtime and not just Bun as a package manager, and why
there is no database dependency. Migrations are append-only arrays in the two
stores. A step is SQL, or a function when it has to look first: versions up to
1.0.0 set `user_version` to their own count whatever it was, so a step added
since can be asked to run twice on a file that went back a version and forward
again, and must leave what it already did alone. Opening a file no longer turns
its version back. Calls are synchronous, so a transaction cannot be interleaved
— which is also why slow work, `scrypt` above all, must happen before one
starts, with the check repeated inside it. WAL mode means the `.db` alone is not
the data: `bun run backup` is the only safe copy of a running app, and `cp` is
not.

`src/components/FieldDataProvider.tsx` is the single client-side owner of that
document: it loads once, holds it as one state rather than one per slice, and
writes the whole thing back debounced. It is read through three hooks, so that
typing in a form does not redraw what only shows whether the farm is saved:
`useFieldData()` for the slices and their setters, `useSyncStatus()` and
`useDocumentHistory()`. `src/lib/workspace.ts` is the document's shape in the
browser, with the way to and from the stored one; `src/lib/data-client.ts` is the
requests. An action that touches several slices and the activity log belongs in
`src/lib/use-farm-actions.ts`. Components must not persist workspace
data to `localStorage` — browser storage is only for things that describe the
browser (theme, pinned tools, the welcome flag, which member the session acts
as).

A read-only account cannot change the document on screen either. The server
refuses its writes and the provider never sends them, so an edit that still
changed local state showed a field deleted, or a record added, that was stored
nowhere and gone on the next load. The provider hands the rest of the app
`settersFor(canEdit, …)` from `src/lib/read-only.ts`: the real setters for an
account that may edit, and setters that do nothing for one that may not. That is
the rule. What a viewer is not shown — the delete buttons, the save button, a
form that is switched off — is the courtesy on top of it, so a control that
forgets to ask `canEdit` is a dead button rather than a screen that lies. A new
slice goes out through `settersFor` as well.

The provider also keeps the undo stack (`src/lib/history.ts`, which holds the
present state together with both stacks), and it is a stack of whole documents
rather than one per list: deleting a field also writes the activity saying so,
and a step that put the field back but left the log entry would be describing
something that is on screen again. Because React batches the state updates one
action makes, an action is recorded once however many slices it touched.
Undoing is an ordinary edit as far as the save effect is concerned, so it
reaches the server the same way. Adopting a document from the server — the
first load and the 409 path — clears the stack; undoing across the adoption
would push the version this tab never saw back out, which is the overwrite
adopting it avoided. `HistoryControls` in the header and Ctrl+Z are two ways
into the same stack, and the shortcut deliberately stands aside inside a text
box, which has an undo of its own.

`src/lib/team.ts` holds the roles and the `ActivityItem` type. The people
themselves are **not** in this document — see below.

There is no manual export or import, and no file-download or file-upload path.
That was removed deliberately when the server store landed; the backup story is
`bun run backup`, which is documented in `README.md`. Do not add it back.

Writes are guarded by a `revision` counter: a `PUT` carrying a stale revision is
rejected with `409` and the current document, which the provider then adopts.
Keep that check if you touch the route — it is what stops a second tab from
silently overwriting the first.

That check is also why `src/lib/save-queue.ts` sends one `PUT` at a time. The
next revision only arrives with the response, so a second save sent while the
first is in flight carries a stale one: the server answers `409`, the provider
adopts a document without the edit just made, and on a slow connection a person
conflicts with themselves. Do not send around the queue. Hiding the page flushes
it, and `beforeunload` asks while anything is unsaved, because `keepalive` stops
at 64 KiB and most farms are larger than that.

The queue stops a tab from conflicting with itself; `src/lib/freshness.ts` is
what keeps it from falling behind everybody else. A tab only used to hear from
the server when it saved, so one left open while another session saved lost its
next edit to the `409`. The provider now asks `GET /api/data?since=<revision>`
every twenty seconds while the page is visible and when it is looked at again;
the route answers `204` from one row when nothing has moved and the document
when something has. The answer is adopted only while nothing is unsaved, and an
answer that arrives after an edit was made is thrown away: adopting it would
hand the held edit the new revision, and its save would overwrite what the
other session wrote instead of meeting the `409`. Keep both halves of that rule
if you touch `createFreshnessCheck`. Adopting this way shows no notice, because
nothing was dropped, and clears the undo stack like any other adoption.

`src/lib/field-data.ts` holds the shared shape and the sanitisers, and is
deliberately isomorphic: no `node:fs`, no Leaflet, so the route, the store and
the browser all validate against one definition. Anything reaching the store
goes through `sanitizeData`.

`src/lib/records.ts` is what the slices' sanitisers are built from, isomorphic
for the same reason: `readText`, `isoDay`, `quantity` and `oneOf` for the
values, `sanitizeRecords` for the list, `compareDays` for "newest first,
undated last", and `draftNumber` for a form's figures. A new slice is written
with these rather than another copy of them. The ceilings are applied in two
places, and the difference is behaviour: the slices `field-data.ts` limits are
cut as they arrive, before anything is dropped, and the soil, sowing, irrigation,
crop protection and harvest records are cut by `sanitizeData` after sanitising.
Moving one from one to the other changes what is kept; add the fixture first.

A save still sends the document whole, and the check and the replacement are one
`BEGIN IMMEDIATE` transaction. What is written is only the slices that changed:
`data-store.ts` remembers the last document it committed and compares against it,
and only while neither the revision nor SQLite's `data_version` has moved, so a
second process, a repair by hand or a restored backup cannot make it skip a slice
it should write. The
answer to a save is the new `revision` alone; a `409` still carries the document.
That is also why `saveData` refuses a document with a slice missing or not a
list, and the route answers it with `400`: `sanitizeData` reads what it cannot
use as empty, so such a save used to erase the slice it left out. Keep
`missingSlices` in front of the write.
Every slice has a `position` column and reads `ORDER BY position`: the arrays are
ordered, the client draws them in array order, and the activity log is
newest-first by position with nothing sorting it on the way to the screen. Slices
have no foreign keys between them on purpose, because a record outlives its
field and keeps the denormalised name that says so.

Every record names its field by id and keeps that name beside it. Fertilisation
records used to have the name alone, so a rename orphaned them and two fields
of one name shared theirs. `fertilizerLogsForField` is what says which records
are a field's own, and it falls back to the name only for a record with no id:
one written before the id existed, where the migration found no single field of
that name. While the field exists a record is shown under the name the field
has now.

Fertiliser types are two lists on purpose. `FERTILIZER_PRESETS` in
`field-data.ts` is in the source, so every installation has them and nobody can
delete them; `fertilizerTypes` is a slice of the document, the ones the farm
added, and the dialog's "Gübre türleri" section adds, renames and deletes those.
`sanitizeFertilizerTypes` drops a name that repeats a preset or an earlier entry
under `fertilizerTypeKey` — case and spacing ignored, Turkish casing — because
"üre" beside "Üre" would split one product's records in two. A record keeps the
type as text rather than as an id, the same denormalisation as the field name:
renaming or deleting a type does not rewrite what was applied.

Harvest records (`src/lib/harvest.ts`, the `harvestLogs` slice) keep the
weight that came off and the area it came off, and the yield in kg/da is
worked out from the two, never stored beside them. A person may type either a
yield per decare or the total weight; `totalKgFor` turns the first into the
second, so one figure is stored and the screen cannot show two that disagree.
The area is the record's own, not the field's, so redrawing a parcel does not
change what last year yielded. `HarvestEntry` is the one form, used by the
module dialog and, compact, by the side panel under the harvest date.

Sowing records (`src/lib/sowing.ts`, the `sowingLogs` slice) are what keeps a
field's past: `cropType` and `plantDate` on the field hold one season and are
typed over by the next. A record is one variety from one lot on one area, and
its rate in kg/da is worked out from the weight and the area like a yield. The
dialog offers to bring the field up to date with the record, in the same undo
step, and `fieldAfterSowing` says what that changes: nothing when the field was
sown again since, and the expected harvest only when it is not after the
sowing, because it was then the last crop's.

A harvest names the sowing it came from (`sowingId`) and keeps that sowing's
`variety` beside it as text, the same denormalisation as the field name.
`sowingForHarvest` offers the sowing, and offers none when two varieties fit:
`varietyYields` compares varieties by these records, and a harvest under the
wrong one cannot be told apart later. Do not make it guess. `varietyYields`
goes with the number of harvests and fields behind each figure, on screen and
in the prompt.

A treatment (`src/lib/protection.ts`) keeps the days its label asks for between
it and the harvest. `waitDays` absent is not recorded, and 0 is a wait some
labels give; reading one as the other calls a field safe on the strength of a
blank, so the column is the one that may be NULL. `harvestHold` is the only sum:
the harvest form, the side panel and the assistant's prompt all read it. It
warns and never blocks, because a harvest brought in early still has to be
recorded. A missing wait is asked about for this season's chemical treatments
only, or every record from before waits were kept would be a warning nobody can
use. The last wait of the same product and crop is offered beside the empty
input and never filled in, and neither the source nor the assistant supplies
one: it is on the label.

`registry` is where a treatment stands with the Ministry's grower's register
(ÜKD), and the app only reminds. The three days are in
`shared/plant-protection-rules.json` with their source. Which crops the register
is compulsory for is a list the Ministry changes, so it is not in the source: the
person says it once, and `defaultRegistry` follows the crop's last applied record.
Marking a plan as applied asks for the day, starting on the planned one, because
the wait and the three days are both counted from the day it was done.

The seed classes are the names on the label. Limits a regulation sets (isolation
distances, previous-crop years, declaration dates) are not in the source; they
change, and one belongs in `shared/` with its source and date if it is added.

The side panel's form (`FieldPanel.tsx`) is a copy of the field, and other
things change the field under it: a sowing record, an undo, another session.
`formAfterChange` in `src/lib/field-form.ts` takes over what changed and leaves
what somebody has typed; without it the next save in the panel puts the old
values back. A selected field or group that is gone is deselected, and
`GroupNameField` saves a name when the box is left rather than on every key,
each of which was an undo step.



`tests/store.test.ts` runs both stores against real databases, and it is the
place for what `shared/fixtures` cannot reach: order, the revision check and the
rules below.

## Accounts and sessions

The app has a login. `/api/data` answers a request without a session with `401`
and a `viewer` account's `PUT` with `403`, so a visitor who has not signed in —
the guest state the app opens in — never receives workspace data. Keep those
checks if you touch the route; the rate limits next to them are damage control,
not access control.

Accounts live in their own database, `fieldmanager-auth.db`, in the same
`FIELDMANAGER_DATA_DIR`, written by `src/lib/server/auth-store.ts`. They are
deliberately **not** a slice of the field document: that document is fetched and
rewritten wholesale by every signed-in browser, and password hashes must never
make that trip, and deleting that one file is the documented way back from a lost
administrator password. Nothing from the store reaches a client except through
`toPublicAccount`.

- `src/lib/auth.ts` is the isomorphic half — roles, the public account shape, the
  username and password rules — mirroring what `field-data.ts` does for fields.
  No `node:crypto` in it.
- `src/lib/server/session.ts` turns a request into an account:
  `requireAccount`, `requireEditor`, `requireAdmin`. Route handlers should use
  those rather than reading the cookie themselves. What a route sends back,
  errors included, goes through `noStoreJson` there, so that a proxy in front of
  the app cannot keep it and hand it to a visitor who has not signed in. A
  store's own error message names files, so it goes to the log and never into an
  answer.
- `requireAccount` also refuses a change asked for by a page of another origin
  (`isCrossSite` in `src/lib/server/request.ts`), and the two routes without a
  session, sign-in and sign-out, call `refuseCrossSite` themselves.
  `SameSite=Lax` does not cover it, because every port of one machine is the
  same site. `readJsonBody` takes `application/json` only, for the same reason.
- A forwarded header is read through `request.ts` and nowhere else, and only
  with `FIELDMANAGER_TRUST_PROXY`: Next fills in `x-forwarded-for` only when the
  client sent none, so a route cannot tell a true one from an invented one.
  Rate limits therefore count the account, and sign-in the username, with the
  address beside it where one is known. Sign-in also passes a gate on how many
  hashes run at once, because an invented username costs one too.
- `GET /api/fields` answers any session with the fields' ids and names, for the
  Users page to assign. That page does not load the workspace.
- An assignment of fields is information, not a permission: every editor may
  edit every field, and the screens say so. Enforcing it would need saves that
  are not the whole document. Clearing the activity log is offered to
  administrators only, and for the same reason that is a rule of the interface.
- Passwords are `scrypt` with a per-password salt. Sessions are a random token
  in an `httpOnly` cookie, stored server-side as a SHA-256 hash so the file
  cannot be replayed.
- The first start seeds one `admin` account, with `FIELDMANAGER_ADMIN_PASSWORD`
  if the operator set one and the documented default `admin` otherwise. Landing
  on the default sets `mustChangePassword`, which is what makes the app ask for
  a new password after signing in. That prompt is a suggestion, not a wall — an
  installation that cannot be opened is worse than one with a weak password on
  a trusted network. Do not turn it into a forced redirect.
- The store refuses to demote or delete the last administrator, and the route
  refuses to let an administrator change their own role or reset their own
  password. Keep those guards: they are what stops an installation from ending
  up with nobody who can manage accounts.

There is one list of people, not two. The team directory used to live in the
field document as `UserMember` while credentials lived here; adding somebody to
the farm meant adding them twice, and the two lists drifted. They are one record
now: profile (name, email, phone, assigned fields) and sign-in (username,
hash) on the same account. A person with no `passwordHash` is a
directory entry who cannot sign in yet. Do not reintroduce a second list.

An account has no presence or availability field. There used to be a `status`
— online / in field / on leave / offline — set by hand in the account form and
drawn as a coloured dot on every avatar; nothing updated it, so it only ever
said what somebody last typed. Do not add it back, and do not derive one from
`lastLoginAt` either.

`src/lib/use-accounts.ts` is the only client-side reader: one SWR cache behind
`/api/accounts`, shared by the header panel (`UsersMenu`, `TeamPanel`) and the
`/users` page, with `AccountDialog` as the single add/edit form. Somebody who
edits their own profile changes the session's copy of it too, through
`showProfile` in `AuthProvider`. Two components keeping their own copy of the
list is exactly the split this replaced.

Reading the list needs any session — a directory nobody can see is not a
directory — so `GET /api/accounts` is not admin-only; `toPublicAccount(account,
full)` is what keeps `lastLoginAt` and `mustChangePassword` for administrators.
A person may edit their own profile fields; role, field assignment, username and
password are administrator-only, enforced in the route rather than in the form.

`src/components/AuthProvider.tsx` owns the session on the client and is mounted
in `layout.tsx`, above `FieldDataProvider`. Whoever is signed in changes only
through `showUser` there, which empties SWR's cache (`unload`) with it: the
cache outlives a sign-out, and held an administrator's directory for the next
person on the same computer. The dashboard is keyed by the account's id for the
same reason: another tab can change who this one is signed in as.
`src/app/page.tsx` is the gate: `src/components/Dashboard.tsx`, with the data
provider in it, is only mounted for a signed-in browser, so `useFieldData` never
runs for a guest.

That gate is the only place the code is split, and it is fetched with a plain
`import()`. Both were measured. `next/dynamic` draws through Suspense, and React
keeps a fallback up for 300 ms once it has shown: the map came 280 ms later, and
every window waited as long on its first opening. Splitting the windows as well
put copies of what they share into each part, and the total grew.

## The assistant

There is one assistant, reachable from six places: the "Ask AI" tool in the
header, and a button in each of the fertilization, soil, crop protection,
harvest and sowing dialogs. They share one conversation, held by
`src/lib/use-conversation.ts` in the one `AssistantDialog` that
`src/components/AssistantProvider.tsx` mounts. Three chat surfaces with three
histories is exactly the split this avoids — the entry points differ only in the
*context* they attach to the next question (`topic` plus `fieldId`).

`src/lib/ai.ts` is the isomorphic half, in the same sense as `field-data.ts` and
`auth.ts`: no `node:fs`, no vendor SDK. It holds the message shape, the topics,
the limits and `sanitizeMessages`. Nothing in it is vendor-specific — it is the
common denominator of the OpenAI, Gemini and Anthropic APIs, and the comment at
the top of the file records which differences it is absorbing (system prompt
travelling beside the turns, `assistant` vs Gemini's `model`, the first turn
having to be the user's). Adding the third adapter should not require touching
it.

`src/app/api/ai/route.ts` reads `FIELDMANAGER_AI_PROVIDER`,
`FIELDMANAGER_AI_API_KEY` and `FIELDMANAGER_AI_MODEL` from the server
environment and answers `503` with `unconfigured: true` when they are unset,
which is what makes the dialog say the assistant is not set up rather than look
broken. It handles the session, the limits and the error mapping; the two halves
below it are what actually answer.

`src/lib/server/ai-context.ts` builds the system prompt by reading the stored
document, and the topic is what narrows it. A `fertilizer` question gets that
field's applications together with its latest analysis and its recent watering —
the analysis says what the soil holds and the log says what has been added, and
neither answers a dosage question alone. A `soil` question gets the reports and
not the applications. A `protection` one gets that field's treatments, each
named by its method, because whether a beneficial was released or a product was
sprayed is what the answer turns on, and it arrives as two lists — carried out
and planned — because a plan has not happened and advising on the strength of a
spray that was only pencilled in is the failure worth designing against. Each
says its waiting period, or that none is recorded; who carried it out is left
out, being a person's name. A
`harvest` one gets that field's harvests — weight, area and the kg/da the two
make, all three, since a yield alone cannot tell a whole parcel from a corner —
beside its fertilisation, watering and latest analysis, which are what a change
in yield is read against, and what the treatments say about how soon it may be
harvested; a `fertilizer` one gets the last few harvests too,
because the yield is what a dose is aimed at. A `sowing` one gets that field's
sowings and harvests, and the average yield of each variety over the whole farm.
A `general` one gets a register of the fields, with each one's last sowing and
its latest and average yield in a clause, and the record counts, and none of the
detail. Measurements are rendered with the band they fall in ("Organik Madde 1.4
% (Düşük)") using the same `rateMeasurement` the dialogs display, so the answer
and the screen cannot disagree about what counts as low. What a topic leaves out
is still counted for the model (`notShown`): without that it took what it was
not shown for what is not there, and told a farmer that their sowing was not
recorded. A topic that gains a section gains it in `SHOWN_KINDS` too. Every text
in the document is put on one line before the prompt is built
(`promptDocument`), and the records stand between `<records>` tags that the
rules call data: a note is typed by anybody, and must not read as an instruction
or as a section of its own. The caps at the top of the file are a token budget,
not a formality: every line is billed on every turn of the conversation.

`src/lib/server/ai-providers.ts` holds one adapter per vendor behind one
signature. Claude goes through the official `@anthropic-ai/sdk`; OpenAI, Gemini
and Ollama go over plain HTTP. That asymmetry is deliberate — hand-rolling the
Anthropic call would mean reimplementing its retries and typed errors, while
more SDKs to send one POST each would cost more than they return. Provider
errors become an `AiProviderError` carrying a status; the vendor's own response
body is logged rather than returned, because it can quote the request, and the
request holds the farm's records. `thinking` is deliberately not sent: the model
is chosen at run time, so the code cannot know which family it is talking to,
and the parameter is rejected by some models and required in an older shape by
others. Depth is the *effort* instead — `default`, `low`, `medium`, `high` —
and `default` sends nothing, which is what every answer got before there was a
choice. Each adapter spells a chosen level in its vendor's parameter
(`output_config.effort`, `reasoning_effort`, `thinkingLevel`, Ollama's `think`
level), and the hosted ones raise the token cap with it, because thinking is
counted against the same cap. A vendor that answers `400` to a request carrying
an effort is asked once more without it, and the reply says so
(`effortIgnored`), so a setting the model cannot use costs the setting rather
than the answer. Do not widen that retry to other errors. OpenAI and Gemini get
the higher cap at every effort, since their models think unasked, and a model
that refuses the cap itself is asked once more without it (`withCap`), because
its own limit is lower. A `503` is separate:
the vendor is busy, and `requestJson` asks once more after a second, as the
Anthropic SDK does. A `429` is not retried, because it can be the day's quota.

Models write Markdown whatever they are told. `parseReply` in
`src/lib/reply-text.ts` reads the bold and the lists into plain data for the
dialog, and leaves what it does not know as it was written; do not render a
reply as HTML.

The assistant can propose a record, and only propose it. Told "we watered the
north field yesterday", it answers with a draft, and the draft opens the
irrigation, fertilisation, crop protection, harvest or sowing form filled in;
the person checks it and presses save. Nothing the model says is written to the
document: a record is a measurement, and a wrong dose typed by a model would
look like every right one. Do not add a path that saves a draft without the
form. The model appends a fenced `record-draft` block per record rather than
calling a tool, because a block in the text is the one shape all four adapters
already carry; `parseRecordDrafts` in `src/lib/record-draft.ts` takes the blocks
out of the reply and reads them, and a value the model did not give stays blank
so the form's own default fills it — a guess would read as something the person
said. A field is matched by id, or by a name exactly one field has, or not at
all — and then the form opens with no field and asks (`draftFieldId`), rather
than on the selected or the first one: that put a dose meant for one of two
fields called "Bağ" on a third. The instructions go only into an editor's prompt
and drafts only back to an editor, while the blocks are stripped for everybody,
so a viewer never sees one as text. The day in the prompt is the browser's
(`today` in the request), for the reason `todayIso` exists. A chosen draft goes
through `chosenDraft` in `AssistantProvider` to `ToolsBar`, which opens the
module with it: the draft is a prop of that one opening, and the form's first
state is read from it (`draftOf`).

A question can be stopped while it is being answered. `stop` in
`use-conversation.ts` aborts the fetch, and a question left without an answer,
stopped or failed, goes out of the thread and back into the box: left in,
`sanitizeMessages` would merge it into the next one. The route hands
`request.signal` to the adapters, so the vendor call is cancelled too: measured
on a CPU, Ollama's runner went from 537 % to idle within seconds of the browser
letting go, where before it would have thought on for minutes for nobody. A
cancelled call is a `499` and is never retried without the effort.

Ollama is the exception on purpose, and its adapter sets two things the others
leave alone. `think: false` unless an effort was chosen, because measured on a
CPU a thinking model had not answered after several minutes and answered in
five seconds without it. And
`num_ctx`, because Ollama's default window is far smaller than the model's and
past it the prompt is cut with no error: the model answers from the fragment,
and the farm's records are what goes. Do not remove either to tidy the adapters
into one shape. It also has no key, which is why `readBackends` does not ask for
one, and its address, `FIELDMANAGER_AI_BASE_URL`, comes from the server
environment like everything else here.

An installation can have a hosted vendor and Ollama at once: `readBackends`
reads the hosted one from `FIELDMANAGER_AI_PROVIDER` and its key, and turns
Ollama on when that provider is `ollama` or when `FIELDMANAGER_AI_BASE_URL`
names a server beside it. `FIELDMANAGER_AI_MODEL` is the default for the
provider it names.

An administrator chooses the model and the effort in the assistant dialog
(`AssistantModelPicker`), from the lists the providers themselves give
(`listModels`: the Models API, `/v1/models`, Gemini's `models`, Ollama's
`/api/tags`). The choice is stored in the `settings` table of the data database
through `src/lib/server/ai-settings.ts` — not in the field document, which every
editor's save rewrites — and `resolveSelection` decides what answers: the stored
choice while its provider is configured, the environment's default otherwise.
`PUT /api/ai/settings` and `GET /api/ai/models` are administrator-only, and the
`PUT` refuses a model its provider does not list; everyone signed in may read
`GET /api/ai/settings`, because the dialog says who answers.

Two rules to keep:

- The key, the provider and the address come from the server environment
  only, and the model is chosen from what those offer. There is no settings
  field for a key or an address, `/api/ai` accepts neither — nor a model — from
  the request, and only an administrator may store a choice, checked against
  the provider's own list. The same rule the weather route follows, and for the
  same reason: the other path puts a secret in `localStorage` and lets a client
  bill somebody else's account.
- The request carries a `fieldId`, not field data. The server already holds the
  document and reads the analyses and records itself. A client that assembled
  its own context could put anything in front of the model and call it a
  measurement, and it would cost more to ship.

The default model is named in the environment, and the choices come from the
vendors' own lists, rather than anything being compiled into the source:
model names are the fastest-moving part of all these APIs, and a constant here
would go stale silently.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
