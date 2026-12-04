# Recipe App — Backlog

Unscheduled ideas for evaluation. Items here are not committed work — they
are things to consider, research, or explicitly decline before they accrete
into the active plan. Move an item out of this file when a decision is
made (into an issue, into the plan, or deleted with a reason).

**Key architectural decisions (2026-04-21)**:
- **Server is source of truth** — not CloudKit. CloudKit becomes optional
  local-only cache for offline access.
- **Cross-platform sharing** — iOS ↔ web via share links.
- **Not real-time** — snapshot sharing; polling/pull-to-refresh is fine.

---

## P0 — High priority (blocks other work)

### Server-canonical sync (sharing prerequisite)
Currently the iOS app writes to SwiftData/CloudKit and the server is a
separate island. To share anything, the server must own the data.

**Status**: Auth complete (2026-04-27). Sync protocol is next.

**Auth (DONE)**:
- ~~Auth on iOS~~ — Native Google Sign-In SDK. Flow: native Google
  sheet → ID token → `POST /auth/mobile/google` → server verifies via
  `google-auth` → JWT. "Continue without signing in" for local-only use.
- Server redeployed to Cloud Run (2026-04-28) with `google-auth` +
  `requests` dependencies. Endpoint live and verified.

**Sync protocol (TODO)**:

*First login flow*:
1. User signs in with Google for the first time.
2. App detects no server-side recipes for this user.
3. All local SwiftData recipes uploaded to server in bulk
   (`POST /api/v1/recipes` per recipe, or batch endpoint).
4. Each local recipe gets a `serverId` stored locally for future sync.

*Ongoing sync*:
- On app launch + pull-to-refresh: fetch server recipe list with
  `updatedAt` timestamps. Compare against local `updatedAt`.
- **Server newer** → pull and overwrite local copy.
- **Local newer** → push to server (`PUT /api/v1/recipes/:id`).
- **New local recipe** (no `serverId`) → push to server, store returned ID.
- **Deleted on server** (server returns 404 for known `serverId`) → mark
  local as deleted (soft-delete, recoverable for 30 days).
- **Deleted locally** → `DELETE /api/v1/recipes/:id` on server.
- **Conflict** (both changed since last sync) → server wins, but stash
  local version as "conflicted copy" the user can review.

*Data safety (critical)*:
- **Never delete without confirmation**: conflicting changes produce a
  recoverable copy, not silent overwrite.
- `needsSync: Bool` + `lastSyncedAt: Date?` + `serverId: String?` on
  local `Recipe` model.
- Offline edits queue locally and push on next connectivity.
- All sync operations are idempotent (PUT with full recipe payload).

*Server-side backup*:
- Weekly automated DB backup (pg_dump or equivalent).
- Keep 4 rolling backups (1 month of coverage).
- Store in Cloud Storage bucket with lifecycle policy to auto-delete
  older backups.
- Manual restore script for disaster recovery.

*Schema alignment*:
- Server `Recipe`/`Ingredient` models already mirror iOS.
- Verify field parity: `isFavorite`, `cuisine`, `course`, `tags`,
  `sourceUrl`, `difficulty`, `isPublished`, `imageData`.
- Add any missing fields to server before starting sync work.

**Research done (2026-04-28)**:
- Web frontend at `recipes.ouryearofwander.com` reads from server
  Postgres via `GET /api/v1/recipes`. Currently shows placeholder data.
- Frontend has full CRUD: `RecipeListPage`, `RecipeDetailPage`,
  `RecipeEditorPage`. Auth-guarded editing. Login page exists at `/login`.
- Server API already has `POST`, `PUT`, `PATCH`, `DELETE` for recipes.
- iOS `Recipe` SwiftData model fields: `name`, `summary`, `instructions`,
  `prepTimeMinutes`, `cookTimeMinutes`, `servings`, `cuisine`, `course`,
  `tags`, `sourceUrl`, `difficulty`, `isFavorite`, `isPublished`,
  ingredients (relationship).
- Server `Recipe` SQLAlchemy model fields: same set, plus `created_at`,
  `updated_at`, `user_id`.

### Share-by-link (read-only)
The simplest sharing primitive. Covers 80% of use cases.

User taps "Share" on a recipe or shopping list → server generates a
stable URL (`/r/<uuid>` or `/list/<uuid>`) → shareable via iOS share
sheet → anyone with the link views on web, no account needed.

**Model changes**:
- `share_token` (UUID, nullable) on `Recipe` and `GroceryList`. Non-null
  = accessible at public URL.
- `GET /api/v1/recipes/shared/<token>` — no auth, read-only.
- `GET /api/v1/grocery/shared/<token>` — same for shopping lists.

**Privacy**: Token generation is explicit. Revoke = null the token.
Tokens are unguessable UUIDs.

### `--dry-run` for destructive scripts (GM-2)
Important scripts must support `--dry-run` to avoid destructive cloud
side effects. See Linear GM-2 for full context (orphaned App Store
Connect cert from a script crash).

---

## P1 — Medium priority (valuable, not blocking)

### Give Recipe App its own Google OAuth config
**Why**: the Recipe App uses Google OAuth clients from the Google Cloud
project it shares with the Good Morning dashboard (the Raspberry Pi app),
project number `972511622379`. The consent screen, quotas, allowed users and
any credential rotation are all coupled to the other app.

**Where the IDs live today**:
- RN app: `recipe-app-rn/src/config.ts` has `IOS_CLIENT_ID` and `WEB_CLIENT_ID`
  (the server client, passed as `webClientId`). `recipe-app-rn/app.json` has the
  google-signin plugin's `iosUrlScheme`, the reversed iOS client ID.
- Server: `server/config.py` reads `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and
  `GOOGLE_IOS_CLIENT_ID` (with a hard-coded default). `server/auth.py` and
  `server/routers/auth_routes.py` verify tokens against these, as do the Cloud
  Run env vars.
- Archived SwiftUI app (`RecipeApp/`: `project.yml`, `Info.plist`,
  `AuthService.swift`, `ServerConfig.swift`). Leave it unless it's revived.
- Docs: root `CLAUDE.md` (iOS Client ID), `docs/ARCHITECTURE.md`,
  `recipe-app-rn/MIGRATION_STATUS.md`.

**Do**:
1. Create a Recipe App project (or at least a separate OAuth consent screen)
   in Google Cloud. Then create OAuth clients: a Web client for the server
   (with the web callback redirect URIs), an iOS client for bundle
   `com.seanick80.recipeapp.rn`, and an Android client for package
   `com.seanick80.recipeapp.rn` plus the signing SHA-1.
2. Server: set the new IDs and secret in the Cloud Run env. To avoid locking out
   existing sessions and builds during cutover, accept **both** old and new
   audiences when verifying ID tokens, then drop the old ones.
3. RN app: update `IOS_CLIENT_ID`, `WEB_CLIENT_ID` and `iosUrlScheme`, then ship a
   TestFlight build.
4. Web frontend: switch the OAuth login and callback to the new Web client.
5. Remove the old clients from the shared project once nothing uses them.

**Decide**: does the Cloud Run backend (`recipe-api-972511622379…run.app`) also
move out of the shared project, or only the OAuth config? Moving the backend
changes the API URL in `recipe-app-rn/src/config.ts` too.

**Done when**: web, iOS and Android sign-in work with the new clients, and
nothing references the dashboard project's OAuth clients.

### Grocery categorization: learn from user corrections
Vocabulary expansion (incl. AU/UK names) and a conservative fuzzy-match
fallback for misspellings landed in `recipe-app-rn/src/lib/groceryCategorizer.ts`
(2026-12-04). Remaining ideas:
- Learn from user corrections: when a user manually re-categorizes an item
  in `GroceryItemEditModal`, store `normalized name → category` locally
  (new SQLite table) and consult it before the classifier at every call site
  (`makeGroceryItem`, the edit modal, generate-from-recipes, recipe import).
- Possibly a "suggest category" prompt when an item lands in Other, to
  collect training data.

### Auto-populated staples from purchase history (top 12)
"Remove Checked" in the store is a natural purchase signal: Nick uses it
while walking the aisles to keep the view clear, so it captures purchases
with no extra taps. Use it to keep the **top 12** most-bought items in
Staples automatically, alongside hand-entered staples. Hand-entered staples
are never removed automatically.

**Prerequisite**: grocery data must be per account on the server (#40/#41,
grocery user scoping). Purchase history and the top 12 are per user.

**Purchase signal**: today `removeChecked` (`GroceryContext.tsx`)
**hard-deletes** checked items, so no history exists. Change it to first
record one purchase event per checked item, then remove the items as before.
Also record events for checked items when a list is archived. Don't record on
check toggles, since check/uncheck is noisy.

**Data**: an append-only `PurchaseEvent` with
`(user_id, name_key, display_name, purchased_at)`. Store it locally in SQLite
and sync it to Postgres; append-only means no merge conflicts. Prune events
older than about 6 months. Keep raw events rather than a running counter, so
the half-life and thresholds can be retuned later and old data rescored.

**Scoring**: a time-decayed frequency histogram. Each event adds
`0.5^(age / half_life)` to its `name_key`'s score (half-life about 6 weeks), so
changing tastes fade out gradually instead of falling off a hard window. Fold
the events into a `Map<nameKey, {score, displayName, count}>`, then sort and take
the top 12. There are a few hundred distinct items, so a plain sort is about a
millisecond and no heap or index is needed. An item needs at least 3 purchases
in the window to qualify, so sparse early data doesn't promote one-offs.

**Normalized key** (`normalizeKey`): lowercase, collapse whitespace, strip
prep notes (`stripPrepNotes`), drop the quantity and unit, and naive singular
("bananas" becomes "banana"). The display name is the most recent spelling.
Today's dedupe is only `name.toLowerCase()` (`groceryLogic.ts`).

**Template model**: `TemplateItem.origin: 'manual' | 'auto'`, plus a per-template
`dismissedKeys` list, and `autoUpdate: boolean` on `ShoppingTemplate`. This is a
schema change across `canonical.yaml`, the server model and DTOs, SQLite, and the
template sync.

| Situation | Result |
|---|---|
| In the top 12, not in the template, not dismissed | Added as `auto` |
| `auto` item drops out of the top 12 | Removed |
| `manual` item, any rank | Never removed automatically |
| User edits an `auto` item (name, qty or unit) | Becomes `manual` |
| User deletes an `auto` item | Key added to `dismissedKeys` and not re-added |
| A `manual` item is also in the top 12 | Stays `manual`, occupies a slot, no duplicate |

**Refresh modes** (per-template toggle "Auto-update suggestions"):
- **Live** (Spotify-style, default): auto items show as a separate, distinctly
  styled **"From your history"** section under the hand-entered staples. It
  recomputes after each "Remove Checked" and after sync. "Add Staples"
  includes them. Swipe to dismiss, or "Keep" to make one `manual`.
- **Manual**: the same section, but frozen until you tap **"Refresh from
  history"**.

Live mode with a hard cutoff can flip an item around rank 12 in and out
between trips. If that's annoying, show a few extra or use manual mode.

**Implementation**: pure functions with unit tests in
`recipe-app-rn/src/grocery/`: `normalizeKey`, `scorePurchases(events, now)`, and
`reconcileAutoStaples(template, topKeys)`. The result is deterministic, so
devices recompute the same set from the same synced events. On the server: a
`purchase_events` table (user-scoped), a batch `POST /grocery/purchases`, and a
`GET` with a since-watermark. Add Settings → "Clear purchase history".

### Server-side recipe backup
Weekly automated backup of the recipe Postgres database. Protects
against sync bugs, accidental deletions, and data corruption.

- `pg_dump` via Cloud Scheduler → Cloud Storage bucket.
- 4 rolling weekly backups (1 month retention).
- Lifecycle policy auto-deletes older backups.
- Manual restore script (`scripts/restore-db-backup.sh`).
- Consider: also export recipes as JSON for human-readable backup.

**Anomaly detection**: Before writing the new backup, compare record
count and file size against the previous week's backup. If either
changes by more than 20%, **fail the backup** and email an alert
(via `$RECIPIENT_EMAIL`). This catches sync bugs, runaway deletes,
or corruption before the good backup gets rotated out. The previous
week's backup is preserved untouched when the check fails.

### Imperial ↔ metric unit toggle on any recipe
Let the user flip a recipe's ingredient units between imperial and metric on
the recipe detail screen (a toggle/segmented control), without mutating the
stored recipe.

- Display-only conversion by default — the canonical stored `quantity`/`unit`
  stays as entered; the toggle is a view-layer transform. (Optionally persist a
  per-user "preferred units" setting so it defaults correctly everywhere.)
- Conversion table for common cooking units: volume (cup/tbsp/tsp/fl oz ↔
  ml/l), weight (oz/lb ↔ g/kg), temperature in instructions (°F ↔ °C).
- Round to sensible cooking precision (e.g. 240 ml, not 236.588 ml) — reuse /
  extend `RecipeDetailView.formatQuantityAsFraction` on the imperial side.
- Non-convertible units (e.g. "1 egg", "to taste", "clove") pass through
  unchanged.
- Consider a pure `UnitConverter` module in `SharedLogic/` (framework-free,
  Windows-testable) so it's covered by the Swift test suites and reusable by
  the web frontend.

**Files to change**: `RecipeDetailView.swift` (toggle + display), new
`SharedLogic/UnitConverter.swift` (+ TestFixtures suite), possibly
`SettingsView.swift` for a global default.

### Recipe photos: hero image, photo management + storage
No recipe surface can show or add a photo today. State as of 2026-12-04:

- RN `Recipe` type (`src/types/recipe.ts`) has no image field.
- `recipeSchemaParser.ts` extracts the JSON-LD `image` URL on import, then
  it is discarded.
- `recipes.image_data` (`LargeBinary`) exists on the server but is marked
  "not exposed in API responses" in `schema/canonical.yaml` — never synced.
- The archived SwiftUI app rendered `imageData` as a hero but had no way to
  set it (no picker).

**Design**: photo states (with photo / no photo / "Add photo" empty slot)
are mocked in all three visual directions on the design canvas
(https://claude.ai/artifact/7V51FqScj6yfDTje8uMgb3). Lists and detail must
still look right with no photo — most recipes won't have one.

**Phase 1 — imported hero (cheap)**: add `image_url` to `canonical.yaml` and
propagate (sql, sqlalchemy, pydantic, typescript, expo-sqlite). Keep the
parsed URL on import and re-import; render via `expo-image` with disk cache.
Hotlinked, so it can break: fall back to the no-photo layout.

**Phase 2 — photo management**: on the edit screen, add / replace / remove
the hero from camera or library (`expo-image-picker`), plus optional step
photos (`HowToStep.image` on import). Resize client-side to ~1200px JPEG
before upload.

**Storage decision (needed before phase 2)**: don't use the Postgres
`image_data` blob — it bloats the Neon free tier and every sync payload.
Store files in object storage (e.g. GCS bucket or Cloudflare R2), keep only
a key/URL on the recipe, upload via a server-issued signed URL. Model:
`RecipeImage` (`id`, `recipe_id`, `storage_key`, `is_hero`, `step_index`
nullable, `display_order`, `source_url`), max 10 per recipe. Offline: queue
uploads in the sync outbox; keep a local file until the upload is
confirmed. Then drop the unused `image_data` column.

**Files to change**: `schema/canonical.yaml`, `server/models/recipe.py` +
API schemas + a migration, `recipe-app-rn/src/types/recipe.ts`, the
expo-sqlite schema and sync layer, `RecipeDetailScreen.tsx`,
`RecipeEditScreen.tsx`, `RecipeListScreen.tsx` (thumbnails), import code.

### Recipe-in-shopping-scan detection
When user photographs a recipe from the "Scan Shopping List" button,
it gets jammed through the shopping-list parser → garbage output.

**Direction**: After OCR, peek at text before choosing a parser.
`QualityGate.sectionFromHeader` already recognizes recipe headers.
If >= 2 recipe markers present, prompt "This looks like a recipe —
switch to Recipe mode?"

### Post-OCR text correction for common misreads
Handwritten-list scans produce "E995" (Eggs), "Milz" (Milk). Pipeline
trusts Vision output verbatim → items land in "Other".

**Direction**: After `parseShoppingListText`, fuzzy match each name
against `GroceryCategorizer`'s vocabulary (edit distance 1-2). Surface
"Did you mean X?" in review sheet rather than auto-replacing.

### Multi-user access (ACL model)
For household collaboration and recipe co-ownership. Depends on
server-canonical sync.

```
RecipeAccess    (recipe_id, user_id, role)
GroceryListAccess (list_id, user_id, role)
```
Roles: `owner` (full control), `editor` (content only), `viewer`
(read-only). Creator is always owner. Multiple owners supported.

### Test consolidation
575 test cases across 15 suites for probably fewer than 100 features.
Many tests are subsets of larger tests — if the bigger test fails, the
smaller one would too.

**Direction**: Audit each suite. Where multiple tests cover the same
function and some are strict supersets, remove the smaller ones. Goal
is fewer, more meaningful tests — not fewer assertions. Keep edge-case
tests that exercise distinct code paths; collapse tests that just repeat
simpler cases of the same path.

**Candidates to audit first** (largest suites):
- ListParser (94 tests), RecipeSchemaParser (87), GroceryCategorizer (70),
  QualityGate (63), OCR (45), Shopping (35)

### Duplicate-payload guard in `scripts/build.sh`
Post-archive step that inspects the IPA and fails if:
- Two source entries resolve to the same file
- Individual resources > 50MB or total payload > 250MB

Triggered by the 330MB IPA incident. Do after any new ML model is added.

---

## P2 — Low priority (nice-to-have)

### Per-tab scan button instead of global Scan tab
Scan tab asks "what are you scanning?" before you've picked a target.
Better: put scan buttons on the views that own the data (shopping list
detail, recipe list, pantry). Scan tab stays as debug surface.

### Public recipe library
`is_public` boolean on Recipe. Public recipes appear in a browseable
web catalog with SEO (Open Graph meta). Optional user profiles
(`/u/<username>`). Only relevant if the app grows beyond household use.

### Web interface for recipes (GM-3)
Desktop recipe creation/editing via web frontend. See Linear GM-3.
Becomes more natural once server-canonical sync is done — the web
frontend and iOS app share the same server API.

---

## Research / evaluation needed

### Food-101 classifier is wrong for pantries
Food-101 ViT classifies *plated dishes*. Pantry shelves show cans and
boxes → nonsense labels. YOLOv3 COCO classes also poor overlap (~8
pantry items). Realistic fix: fine-tuned detector on grocery vocabulary.
Until then, mark pantry scan as experimental.

### BERT-SQuAD — question answering over recipe text
On-device Q&A: "What temperature?" / "How long does this bake?" while
viewing a recipe. ~210MB CoreML model; ~1-3s inference on A17. Would push
IPA to ~500MB with Food-101. Evaluable on Windows via PyTorch.

### YOLOv3 — pantry object detection
COCO 80-class vocabulary has limited pantry overlap. Evaluate on 20-30
pantry photos to decide if useful or if custom training is needed.
Evaluable on Windows via `ultralytics`.

---

## Not planned (documented for context)

### Multi-language recipe support
All OCR, parsing, and categorization hard-codes English. Would need
per-locale keyword tables, section headers, Vision language config,
localized UI, and per-locale test fixtures. Revisit only for public
release.

### Meal planning + calendar
Weekly meal plan UI: pick recipes per day, auto-generate grocery list.
No design yet.

### Spouse voting / meal ideas
Family members vote on candidate meals. Requires shared lists + voting
model + push notifications. Pure idea.

### Recipe ↔ pantry integration
"What can I cook?" (match recipes vs pantry) and "What do I need?"
(diff recipe vs pantry → shopping list). Feasible on-device today.
Not prioritized.

### Cloud vision fallback (Gemini / hosted LLM)
Architecture is explicitly **no cloud LLM calls**. The original Phase 3
proposed a Cloud Run + Gemini proxy for hard OCR cases. Rejected as a
cost/privacy choice. Re-evaluable; design doc in `docs/DESIGN_DECISIONS.md`.
