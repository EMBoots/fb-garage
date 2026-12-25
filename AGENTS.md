# Agent guide – Peeg

**Read `docs/HANDOFF.md` first.** It has the owner's requests, architecture, data model, API, decisions and roadmap.

## What it is
A car-repair workspace in the browser. You click parts on a low-poly 3D car and get service-manual sections (LEMON manuals), labor times, OEM part numbers, RockAuto / PartsGeek parts, notes, checklists and a shopping list. Each car also has projects (a planner board) and a service history (timeline or board); each account has a toolbox. It supports multiple cars and accounts, and cars can be shared between accounts. It was built around a 1994 Cadillac Fleetwood (5.7L LT1). It runs locally and on the owner's NAS (garage.frankbrown.it, Docker).

## Run
```powershell
python server.py                      # http://localhost:8765 (owner's normal instance, via start_test.bat)
$env:GARAGE_PORT=8766; python server.py   # use another port for your own testing so you don't clash with the owner
```
After a fresh clone the manuals aren't in git. Rebuild them from the LEMON zips with `tools/add_manual.py` (HANDOFF §3).

## Ground rules
- **Browser-only.** The owner plans to host this as a website. No desktop wrappers (pywebview/Electron were rejected).
- **Stack:** Python stdlib only on the server. Vanilla ES modules + Three.js 0.160 in the browser; every library and font is served by
  Peeg under `/lib/` (`libs.py` fetches each file once from jsDelivr / Google Fonts and keeps it in `data/libs/`). No build step, and Node isn't installed. Keep it that way unless the owner asks.
- **Platform:** Windows 11, PowerShell + Git Bash, Python 3.13 (`python`). `gh` CLI isn't installed; git uses Git Credential Manager.
- **Owner's data:** don't touch the real data in `data/users/local/` except through the app. Clean up test cars and test items you create.
- **Shopping sites:** Amazon, Harbor Freight, Summit Racing and most parts stores block automated access (captcha / bot check). Don't scrape or bypass them. Use search links and the clipper bookmarklet. RockAuto and PartsGeek are fine to fetch politely: keep the delays and the caching.
- **Manuals:** don't automate downloads from the LEMON manual site. Zips come from the owner, or from a person using Garage › Manuals ›
  Find on LEMON Manuals… (`/lemon/`, HANDOFF §5): the server fetches only the pages that person opens, and they type LEMON's check word
  themselves for every download. Never fill in or guess that word in code, crawl or prefetch LEMON, or test against the real site from scripts.
- **Design:** Blender/CAD look (tokens in `app/css/style.css` `:root`). Post-its stay yellow for notes/checklists and green for shopping.
  The app is called **Peeg** (logo + icons from the owner's artwork in `docs/brand/`); the selection / accent colour is Peeg yellow `#FFCD05`
  (`--orange` for fills, `--orange-t` for text, which is darker in the light theme).
  There's a light theme too: use the CSS variables for every gray/border/accent (never a literal gray) so both themes work.
  From the day after Thanksgiving to New Year's the Christmas theme (`:root[data-xmas]`, `ui/xmas.js`) goes over either one: check new pages without it too.
  **No emojis in the UI**: use the line icons in `I` (main.js; `ic(key)` puts one inline with text) and add a new one there when needed.
- **New 3D models:** a whole brand or generation = lines in `app/js/models/<brand>.js` (row format at the top of `app/js/catalog.js`;
  a new brand file also goes in `BRANDS` there). Use the maker's dimensions, then check every model builds and look at it in `/gallery.html`.
  A hand-built model for one specific car is a `TEMPLATES` entry in `app/js/car.js` (it wins over the catalog for that car).
- **New parts:** add an entry in `app/js/parts.js` and geometry with the same id in `app/js/car.js`. Coordinates: +x front, +y up, +z passenger side.
- **Accounts & sharing:** `store.py` (accounts, roles/permissions, sessions, cars with owner/shares, workspace merge). New permissions go in `store.PERMISSIONS`; check them server-side with `Handler.need(user, perm)`. Every API write needs the `X-Garage: 1` header and a signed-in session. Never commit `data/accounts.json` / `sessions.json`.
- **Security:** every stored value that goes into HTML goes through `esc()` (ids and enum fields too: people a car is shared with can save
  anything through the API); outside HTML (manual pages, markdown) through `cleanHtml()`. App pages run under a Content-Security-Policy
  (`server.app_csp`): no inline `on…=` handlers, and a new library (or version) goes in `libs.LIBS` and is loaded from `/lib/npm/…` (never straight from a CDN). Server-side fetches go through `http_get`
  (store hosts only) or `fetch_page` (public addresses only). HANDOFF §6 Security headers, §13 Security.
- **Manual uploads:** chunked upload → `tools/add_manual.py` (`inspect_zip`, `suggest`, `install_zip`, `remove_manual`) in a background thread; the CLI uses the same functions. Bulk: upload jobs with `auto` install themselves (HANDOFF §5).
- **Fun stuff** (`fun.py`, Help › Fun stuff, permission `fun.blackjack` / role Blackjack): play money only. Never add anything that
  buys, sells, cashes out or trades funnybucks. Game state stays on the server (the client never gets the shoe or the hole card).
- **Testing with accounts:** run a second server on a *copy* of the data (`GARAGE_DATA`, `GARAGE_PORT=8767`), never on the owner's real data folder; read the setup code from its log.
- **Deployment:** Docker (`Dockerfile`, `docker-compose.yml` with Cloudflare Tunnel), image built by `.github/workflows/docker.yml` to ghcr.io; owner guide in `docs/HOSTING.md`.
- **Testing:** `python -m unittest discover -s tests -v` (stdlib unittest, about a minute; CI runs it before building the image). `tests/_env.py`
  points `GARAGE_DATA` at a temp folder before anything is imported, so tests never touch real data; add tests there for server / store
  changes. The UI has no automated tests: verify in a browser (HANDOFF §13), and hard-reload (Ctrl+F5) after JS changes. The Claude app's
  browser pane can't register service workers, so test `app/sw.js` another way (HANDOFF §11).
- **Offline / trash:** `app/sw.js` keeps copies of GET answers (network first); add new private or polling endpoints to its `SKIP` list.
  Deletes go to the car's trash (`ws._trash`); files of deleted things are only removed when they leave the trash (`dropTrashFiles`).
- **Front-end modules:** `app/js/main.js` is the core (boot, chrome, tabs, menus, shared helpers); each page lives in `app/js/ui/<name>.js`
  (HANDOFF §7 Module map). Put new UI code in a ui module, not main.js. Imports are circular (ui ↔ main.js): never use another module's
  bindings at load time (only inside functions), and imported `let`s (`car`, `ws`, `me`, `garage`…) are read-only: add a setter in main.js
  (like `setGarage`). A new doc tab is wired in main.js `tabInfo`, `renderDoc`, `validTab` and the `refreshAfterChange` list.
- **Toolbox / locations** (owner request 40): sharing of tools and spare parts goes by **location** (`locations.py`, `data/locations.json`;
  HANDOFF §5 Locations): members of a location see everything kept there. Tools keep `loc` / `bin` in their owner's toolbox.json; spare parts
  stay on their car's shopping list with `place` / `bin` / `fits`. Rights are checked server-side (`locations.update` / `patch_part` /
  `place_tool`); keep the client's `can` hints in step. Groups are admin-only role bundles now.
- **Details inspector:** the Properties panel's Details tab shows whatever a page selects (`inspect(key, draw)` in main.js; the Toolbox and
  the Accounts page use it). Accounts is a doc tab (`accounts`, `ui/accounts.js`), not a dialog; don't use `prompt()` / `alert()` there.
- **Discord reminders** (owner request 41, `notify.py`, `ed25519.py`, `ui/notify.js`; HANDOFF §5 Discord reminders): the server talks to
  Discord's REST API with urllib (no library); secrets only from `GARAGE_DISCORD_*` environment variables, never in the data folder.
  `/api/discord/interactions` is public: it must stay behind `ed25519.verify` of Discord's signature. You can't reach discord.com from the
  owner's work laptop: test with the stand-in in `tests/test_notify.py` (`GARAGE_DISCORD_API`). Keep `notify.status` in step with
  `schedStatus` in ui/maint.js (and `_season_status` with `seasonStatus` for winter / summer tires), and `notify.fuel_rows` with `fuelRows` in ui/fuel.js (fuel threads, request 42). Discord's buttons write
  workspaces on the server (`_write_ws`), so open tabs only see them on their next poll (`syncMileage` picks up the odometer).
- **Patch notes** (owner request 43): every update you push to main adds an entry at the **top** of `patches.json`
  (`{ "id": "YYYY-MM-DD-short-name", "date", "text" }`; ids must be new, never reuse or edit an old one). The bot posts it in
  #peeg_patches after the new image starts (`notify.post_patches`). Write it the way the owner talks: very casual, short, a sentence or
  three about what changed for the people using it, no technical detail, no emojis, no file or function names. Several features in one
  push = one entry. Small internal fixes nobody would notice can skip it.
- **Discord reminders per item** (request 43): `users[].watch` in notify.json is the per-person list of maintenance items; `run()` only
  sends those. The Maintenance page's bell / the form's Remind me on Discord PUT `/api/notify/watch` (a confirmation when turned on).
- **Shared threads** (request 44): `cars[carId]` in notify.json. A car with one `on` gets its reminders in that thread (`_run_shared`,
  keys `@car|item` in `sent` / `snooze`) and is skipped in each person's own pass; confirmations / examples for it go there too
  (`_send_to(…, car)`). Members = `_members` (can open the car, linked, mode not off), brought up to date before each post (`_sync_members`).
- **Glovebox / quote checker / Peeg Wrapped** (request 45): `ws.glovebox` (`ui/glovebox.js`) and `ws.quotes` (`ui/quotes.js`, the
  "dealership BS checker": it only reads the car's data and the manual, it never contacts a shop) are workspace collections. Peeg Wrapped
  is `wrapped.py` + `/api/wrapped` + `ui/wrapped.js`: worked out on request, nothing stored; out in December / January from 2027
  (`wrapped.FIRST`, `GARAGE_WRAPPED_TODAY` fakes the date on a scratch server); a new stat goes in `compute()` and a card in `cards()`.
- **Narrow layouts** (request 46): pages live in the size container `doc` (`#view-doc`); wide tables go in `.tbl-wrap`, and tables that
  must work on a phone become cards under `@container doc` with `data-l` labels (`.mt-table`, `.shop-table`). Check new pages with both
  side panels open and at 375 px. A new page also gets a line in `PAGES` (`ui/goto.js`) so Spotlight (`/`, `ui/spotlight.js`) can find it. Due text is said the same way in `dueText` (ui/maint.js) and `notify.due_text`: keep them in step.
- **New workspace collection:** add it to `COLLECTIONS` in both store.py and workspace.js, plus `TRASHABLE` / `ACTIVITY_KINDS` if it
  can be deleted / should show in the activity feed (`orders`, request 52, is the latest example).
- **Project board columns** (request 52): a car's columns are `car.pjCols` (own columns are new project statuses). Show a status with
  `stName`, count it with `stLike`, place a card with `colOf` (ui/projects.js), never `PSTATUS[p.status]`; `done` always exists.
- **Package tracking** (request 52 follow-ups, `track.py`): UPS / FedEx numbers go to the carriers' own APIs with the site's keys, which
  an admin pastes in Accounts › Package tracking (owner's choice: not in the compose file; `GARAGE_UPS_*` / `GARAGE_FEDEX_*` env still
  win), everything else to **Ship24** with **each person's own key** (owner's choice; your name › Package tracking…, `ui/tracking.js`).
  This is the one exception to "secrets only in env": these keys live in the data folder **sealed** (`seal`, with `GARAGE_SECRET_KEY` or
  the server's own `data/secret.key`, which must stay out of backups: backup.py `SKIP_FILES`), and never go back to the browser. Never scrape UPS / FedEx / USPS pages (they
  block bots, and USPS's own API is shipper / paid-contract only), and never pool or rotate Ship24 keys to get past a person's free plan.
  Each new Ship24 number costs that person's quota, reading it again doesn't: keep the "only fresh orders on the way, never after
  delivered" rules and the payer order (`_payers`: who added the order, the viewer, the owner, the shares) in `refresh` / `_route`. The
  browser marks packages delivered (`applyLive` in ui/orders.js), so the shopping-list rules stay in one place. Test with the stand-ins in
  `tests/test_track.py` (`GARAGE_TRACK_API`, `GARAGE_UPS_API`, `GARAGE_FEDEX_API`).
- **Money counted once** (request 52 follow-up): a history job's `shop` = shopping items it used; `jobMoney` (workspace.js) is the one rule
  for its cost with them (`shopIn`: the typed cost includes them). Every total that adds jobs and shopping (project stats, history page,
  spending report, service record, Wrapped's `_job_extra`) goes through it: a new total must too.
- **Note page** (request 53, `ui/noteeditor.js`; HANDOFF §7 Note editor): notes stay **Markdown** in `n.body`; the page edits it in place
  through `mdHtml` (Markdown → blocks) and `toMd` (blocks → Markdown). A new block type needs both directions plus `decorate`, and the
  round trip must give the same Markdown back (check with `toMd(document.querySelector('.nb'))`). Don't use Chrome's list / formatBlock
  commands (they nest blocks in paragraphs); conversions run after the input event (microtask). Pictures pasted into a note live in the
  car's files and go when the note leaves the trash (`noteFiles` / `stillUsed`). Link cards come from `/api/unfurl` (public sites only,
  never the `NO_FETCH` stores); videos only from youtube-nocookie.com, the one frame host in the CSP, loaded when someone presses play.
- **Request 54** (HANDOFF §1): note history (`store.record_note_versions`, `ui/notehistory.js`), note templates (`ui/templates.js`), the
  calendar feed (`calfeed.py`, `/cal/<token>.ics` is public: the token is the key), torque specs (`car.torque`, `ui/torque.js`), receipts
  (`ui/receipts.js`, `shopping[].receipt` files cleaned up through the trash), hand over (`carshare.py`: export never includes the
  glovebox / people's names unless ticked, import always makes a new car of the importer's). The server stops cleanly on SIGTERM: keep
  slow work out of the main thread's shutdown path. A new server `.py` module goes on the Dockerfile's COPY line (a test checks it).
- **Request 55** (HANDOFF §1, §5): anything that reads parts in (receipts, orders) matches them to the list through `matchLines`
  (`ui/match.js`), never its own matching, so nothing lands on it twice. **Odometer**: every form that logs a mileage goes through
  `ui/odo.js` (`odoWarn` before saving, `odoFields` + `bumpMileage` after, `odoBack` on delete, `odoRestored` on Undo / Restore); keep
  `odoWarn`'s limits in step with `notify.odo_jump`. Core charges (`shopping[].core`, `ui/cores.js`), part warranties
  (`shopping[].warranty`, `ui/warranty.js`), wear log (`ws.wear`, `ui/wear.js`), Discord mileage check-in (`notify._run_checkins`).
  Syntax-check browser files as modules (`node --input-type=module --check < file`): plain `node --check` misses a name declared twice.
- **Request 56** (HANDOFF §6, §7): pages redraw themselves with `redrawDoc`, never `renderDoc` (keeps half-typed forms and the scroll); call
  `fitText(el)` after putting text in a textarea. A record's new list / object field goes in `REC_LISTS` / `REC_DICTS` in store.py. New
  fonts = `libs.FONTS` + the `<link>`s. Never click export / download / file buttons from a browser test: it opens windows on the owner's screen.
- **Request 57** (HANDOFF §1, §5): read typed money and mileage only with `moneyOf` / `milesOf` (`app/js/num.js`; `store.money_of` /
  `miles_of` on the server), never `parseFloat` / a regex of your own. Keep in step: num.js ↔ store.py, `fittedOn` ↔ `locations.fitted_on`,
  `paperStatus` ↔ `notify.paper_status`, `roughDate` / `milesPerDay` ↔ `notify.rough_date` / `pace`, `pjCols` ↔ `overview.columns`.
  Numbers from a record go through `esc()` too (qty, miles): the API can store any text there.
- **Request 58** (HANDOFF §5 Saving, §7): records in `ws.data` keep their identity when a newer copy comes in (`into()`): never swap `ws.data` or a
  record for a new object. Take `car.id` before the first `await` of anything slow, and check it (and `state.active`) before drawing or
  saving after it. Photos on a new kind of thing: `photoGrid` (ui/photos.js), then trash.js (files leave with it) and carshare.py `_subset`.
- **Commits** are the owner's alone: no `Co-Authored-By` or other Claude lines in commit messages.
- **Docs:** update `docs/HANDOFF.md` when you change architecture, data formats or decisions.
