# Peeg – full handoff

This file is meant to let a new Claude / Codex / human session pick the project up cold.
It covers what the owner asked for, what exists, how every piece works, the decisions made (and why),
known gotchas, and what's next. Keep it updated when you change something important.

---

## 1. What this is

A **local web app, "Peeg" (called "Garage" until Dec 2026), for organizing car repair information**, built for the owner's
**1994 Cadillac Fleetwood (5.7L LT1 V8, VIN code P, 4L60-E auto)**, designed to grow to
**multiple cars (owner has 3)** and **a few friends with their own garages** (accounts + car sharing, done).

Besides the 3D car it has per-car **projects** (planner board), **service history** (timeline or board), notes, checklists, a shopping
list with live RockAuto / PartsGeek lookups, and a per-account **toolbox**.

Core idea: a stylized **low-poly 3D model of the car** where you click a part (or peel away layers like
body panels) and get everything about that part: service-manual sections, labor times, OEM part numbers,
parts lookups, and your own notes / checklists / shopping items.

Runs on the owner's Windows laptop (`python server.py` → http://localhost:8765) and, deployed with Docker, on their NAS at
**https://garage.frankbrown.it** (see `docs/HOSTING.md`). Pure Python standard library on the server, vanilla JS + Three.js in the browser (the libraries are fetched once by the server and served
by Peeg, `libs.py`). No build step.

### Owner's requests so far (chronological)
1. Turn two LEMON manual zips into an Obsidian-like app; 3D low-poly Fleetwood with clickable parts and
   selectable layers (remove body panels to reach hidden parts); notes section, checklists, shopping list
   with links, and pull tools/parts from **Harbor Freight** or **RockAuto**.
2. Make the design less "vibe-coded": **Blender / AutoCAD style UI**.
   - **Multiple cars** in a garage; later **local login** so buddies can store their own garages.
   - **Body panel color changes** to match real cars.
   - **Amazon support** on the shopping page.
   - Asked whether a **Harbor Freight catalog view like RockAuto** is possible (answer: no, see §9).
   - **Collapsible side panels.**
   - **Post-it notes next to the 3D view** when a clicked part has notes/lists (owner supplied a mockup:
     a yellow sticky with a red push-pin reading "Fix brake lines" in the viewport's top-right);
     **shopping list post-it in a different color**.
   - Hypothetical (no change requested): could a prompt like "make a page for a 2006 Honda Civic" build the
     model, pull manuals from lemon-manuals.la and match RockAuto? (answer in §12).
3. Restart the server for them. (Done.)
4. Put it on GitHub (`EMBoots/fb-garage`, private) and write this handoff.
5. Add a **Summit Racing catalog like RockAuto** and **compare prices for a part without bouncing to external links**;
   ideally Amazon / Harbor Freight without external links too. Then, mid-task: a **service history** section – previous jobs from
   shops / previous owners plus my own jobs and projects, with timestamps.
   - Summit (and most stores) block automated lookups → added **PartsGeek** (readable) and a **price compare** view instead.
   - A desktop wrapper with a built-in store browser pane (pywebview/WebView2) was started and then **dropped at the owner's request:
     the app must stay browser-based because the plan is to host it as a website.** Don't reintroduce a desktop app.
6. A service-history post-it under the shopping one (done). Asked about Harbor Freight / Summit API keys (none exist; see §9).
7. **Local logins + Docker**: run the server via Portainer on the owner's NAS, reachable at **garage.frankbrown.it** (owner owns
   frankbrown.it); accounts (names + passwords) stored on the NAS; share cars with other accounts. → login/sharing/sync, Dockerfile,
   compose with a Cloudflare Tunnel container, GHCR image workflow, and `docs/HOSTING.md` (step-by-step owner guide).
8. Deployed on the NAS. Then: **upload manuals through the web UI** (the Python tool was "basically inaccessible"), **custom roles** to
   give and take away the ability to upload manuals, and the account menu was cut off at the right edge (fixed: menus open leftwards
   when they'd run off-screen). Also fixed: with no manuals, `/data/tree.json` 404'd and the app failed to start.
9. Asked how to request more car models token-efficiently (answer: a parametric body builder first, then 1-3 cars per request in
   fresh sessions). Then: **a planner / projects tab to track what's being worked towards** → per-car projects with a status board.
10. A buddy testing it wanted a RockAuto kit link to fill itself in → **paste any product link** (Find box, add form, a row) and a searchable
    **part picker**; manual breadcrumbs made clickable; a **light theme** (View › Light theme).
11. **Add manual pages to projects** ("add to project" button on the manual page), a **phone version** for Chrome on their phone, and a way to
    **share a link from the phone's Share button** to the Garage like the clipper → installable web app with a Web Share Target (Android) and
    an iOS Shortcut recipe (iOS has no share target for websites).
12. **A 2022 Subaru WRX** from a photo (World Rally Blue, hood scoop, black cladding, dark wheels). The builder had no boxer engine, scoop or
    cladding; the owner chose to **add builder options** rather than a plain template → `engine: 'boxer'`, `turbo`, `hoodScoop`, `cladding`,
    `wheelColor` and the `wrx-vb` template (§7), plus parts `rocker-panels`, `turbocharger`, `intercooler`.
13. Three more cars from photos: **2003 Volkswagen GTI** (Mk4 3-door, grey), **2002 Subaru WRX wagon** (WR Blue, gold wheels) and
    **2007 Subaru WRX STI** (white, wing, gold wheels) → templates `gti-mk4`, `wrx-gg`, `sti-gd`, plus builder options `spoiler`
    (`wing` / `lip` / `roof`) and `intercooler: 'side'` (the GTI's bumper-corner intercooler). GTI engine assumed 1.8T (the photo
    doesn't show whether it's the VR6). (Held back at first at the owner's request; pushed since.)
14. **"If there are different engine/transmission options, please add all"** → templates got `engines` / `transmissions` lists (by year) and
    Add car / Car settings show them as dropdowns with "Other…" (§7). Options added (US market): Civic 8th gen (R18, Si K20Z3 from 2007 with
    rear discs, Hybrid, GX CNG; 5AT, 5MT, Si 6MT, Hybrid CVT), E36 328is (5MT, 4AT), S5 (2012 = 4.2 V8 with 6MT / 6-speed Tiptronic; 2013-17
    = 3.0T with 6MT / 7-speed S tronic), Park Avenue (3800 II, Ultra supercharged L67 to 2003 / L32 2004-05; 4T65-E, 4T65-E HD), WRX VB
    (6MT, SPT CVT), GTI Mk4 (2.0 8v 1999-2001, 1.8T 2000-05, VR6 12v 1999-2002, VR6 24v 2002-05; 5MT, 6MT, 4AT to 2002, 5-speed Tiptronic
    from 2002), WRX wagon (EJ205 2002-05, EJ255 2006-07; 5MT, 4AT). Fleetwood, Roadmaster and STI had one engine/transmission per year.
    Year boundaries come from mixed web sources; the GTI and E36 automatic details are the least certain.
15. With 8+ manuals installed, the **Manuals** list in Add car showed all of them → it now shows only the manuals that fit the car
    (make + model words in the manual's name, its year within the 3D model's generation), plus any already ticked, with "Show all N manuals" (§7).
16. Bugs: notes' Read view showed the raw text one letter per line beside the preview (fixed in CSS); many open tabs pushed the page off the
    screen (tabs now shrink, then the bar scrolls); middle click closes a tab.
17. **Brake lines** weren't a part → `brake-lines` ("Brake lines & hoses", every car). **Every part list grouped by category** like the shopping
    list's "For part… type to search" → the checklist's part, a note's "+ link part", the history form's and the project's "+ part" all use
    `partPicker()` now. **Toolbox**: tools you own plus tools bought on shopping lists, so a project that needs them later doesn't pay again;
    projects add tools from it; a tool bought *for* a project still counts in that project's spending (§5 Toolbox).
18. **Expand a checklist or note inside a project** (▸ on its row; open state in localStorage `garage:pjExp`; note `- [ ]` boxes are tickable).
19. **Total spent on the project board** (stat + per-column totals) and **a board for the service history** like the projects one, with a total
    spent counter. Total spent there counts done + in-progress jobs; planned jobs' costs are shown apart as "planned (estimate)".
20. **Sharing, part 2**: share a tool (or the whole toolbox) with another account, and label who bought a shared tool; on a **shared car**,
    label who bought each shopping item / paid for each history job, and split every "total spent" into who spent what (+ the total) (§5).
21. After the other session's work: fixed one account's malformed toolbox breaking everyone's toolbox (HTTP 502) and limited every stored
    link to http(s). Then: **co-owners for tools** ("certain things are shared when working on a project"), and **scan photos / PDFs of
    service reports into the service history**, formatted like a normal entry and **searchable**. The owner is fine with storing the images on
    the NAS and using compute. → `coowners` (§5 Toolbox), `data/cars/<car>/files/` + `scan.js` (§5 Service report files).
22. Scan fixes on a real invoice (shop / advisor, totals, dates, junk words, matched parts) and two buttons in the job form (Scan a report /
    Add photos). Then: **shopping items shared between people** ("bought by me but lives at X's garage, it's our part", or "floats
    between us"), **groups** with a group toolbox ("me and the guys use each other's tools all the time"), and the timeline line ran through
    the year labels (fixed: `.tl-year` covers it). The owner chose to list shared parts in a **Parts** section of the toolbox (§5 Toolbox).
    Later: filter the shopping list by project(s).
23. **Renamed to Peeg** with the owner's logo (transparent, `docs/brand/peeg-logo.png`) and icon (radial purple → green gradient,
    `docs/brand/peeg-icon.webp`), and **the orange selection / accent colour became Peeg yellow `#FFCD05`** (§7 Styling). Kept as "Garage":
    the **Garage** menu (it lists your cars), the "3D Garage" tab, the `X-Garage` header, `GARAGE_*` variables, `garage:` localStorage keys and
    the repo / Docker names, so nothing has to be migrated.
24. "Boring stuff" before sharing it beyond friends: **a privacy policy and the legally needed disclaimers** → public `app/legal.html`
    (privacy policy, cookies, terms of use, disclaimers; who runs it from Manage accounts › Site); **a last-login log** in the admin panel →
    sign-in log + last sign-in / last active columns; **roles and groups with the existing permissions** → Manage accounts got tabs
    (Accounts / Roles / Groups / Sign-in log / Site) and groups can carry roles (§5 Accounts). The legal text is a template, not legal advice.
25. **Bulk 3D models** for testers whose exact car isn't known ("Audis from 1990-present … a difference between an S5, an A4 Avant and a TT
    … without blowing through tokens … about 10 major brands"); the 3D shape needn't change much between generations. Agreed plan: three
    tiers (§7 Model catalog). Brands: **BMW, Audi, Buick, Subaru, Mercedes, Chevrolet, GMC, Pontiac, Volkswagen, Cadillac**, US market,
    1990 to today, one line per generation (414 rows → 579 models). Also a VIN lookup (NHTSA vPIC) and a gallery page.
26. Then: **the manuals tool** (bulk manual install) and **mid-engine cars with the engine "in the vaguely right spot"** →
    Garage › Manuals… takes many zips / a folder / a drop, installs each with its suggested name and links it to every car it fits
    (§5 Manual uploads); `add_manual.py` takes several zips or a folder; `engineMount: 'mid'` (R8, C8) in car.js (§7 Model catalog).
27. **LEMON Manuals inside Peeg**: browse lemon-manuals.la in the app when a manual isn't installed, and have its download go **to the
    server** and install itself instead of to your computer. I first suggested a bookmarklet (LEMON's "type human" check is there to stop
    automated downloads); the owner answered that a person still types the word for every download, it just lands on the NAS, and wanted
    it without a bookmarklet → `/lemon/` pass-through (§5 LEMON pass-through). Rules kept: the person types the check word themselves
    (Peeg never fills it in), the server only fetches pages the person opens (no crawling), one download at a time per account, only
    accounts with `manuals.upload`. Then: LEMON **beside** the manuals list rather than under it, and Add car's manual checkboxes replaced
    by a plain **yes, it has a manual / no, add it with the manual adder** (§7 Manuals per car).
28. **Split the manual role**: "Manual management" (add and remove manuals) and "Manual adder" (add only, can't remove them from Peeg)
    → permission `manuals.remove` next to `manuals.upload`; replacing an installed manual counts as removing (§5 Accounts).
29. **Security / pen test before sharing it more widely** (Dec 2026). Attacked a scratch copy (93 checks: signed-out access, CSRF, path
    traversal, other people's cars / files, privilege escalation, sessions, SSRF, sign-in limits, stored XSS, headers) and read the live
    site's headers. Fixed: stored XSS from a shared car's editor (unescaped `by` / `status` / `kind` / ids in main.js), script in an uploaded
    or LEMON manual (in-app page and raw `/m/` files), the car's RockAuto / PartsGeek link reaching the home network, an open redirect on
    `login.html?next=/\…`, X-Forwarded-For dodging the sign-in limit, strangers locking an account out, plain http through the tunnel,
    hanging requests. Added a Content-Security-Policy and HSTS (§6 Security headers).
30. Bugs: clicking beside "+ part" in the history form removed parts (the row was a `<label>`, so a click "clicked" the first chip's ✕); a text
    box dragged taller went back to its size when you switched tabs or left it (pages redraw) → `bindTextSizes()`. Then: **a troubleshooting
    checklist**, "a set of decisions or possible things it could be … in sort of a flow chart style" (example: dead cluster backlight: bulb,
    fuse, bad cap or relay). The owner picked **both** a decision tree and a suspect list beside it → checklists with `kind: 'diag'` (§5).
31. Troubleshooting, part 2: **categories** of box, an **action** ("I can check the fuses and relays just by pulling the cover; for the bulbs,
    harness and caps I have to take the cluster out of the dash"), **groups** of checks done in one place ("the relays are right next to the
    fuses, so one group of checks but technically one thing"), and **dragging boxes around the chart** ("steps move in the real timeline");
    also drag the steps of a normal checklist → node types `action` / `group`, `moveNode`, drag and drop + Move menu (§5, §7).
32. **Link a part to a possible cause**, "as I may already have the part in the shopping list or I want to add it directly to the cause" →
    a cause's `shop` (shopping item ids: link one from the list or add one in the cause's panel) and `part` (car part) (§5, §7).
33. Design cleanup: **"get rid of the emojis and use line icons"** like the ones beside the project page's section titles → every emoji in
    the UI is now a line icon from `I` (§7 Styling); AGENTS.md says so too.
34. **Parts on an action too**, "not just only causes" → actions get the same `shop` / `part` and panel section ("Parts & tools for it",
    with a Part / Tool / Supply type when adding) (§5, §7).
35. **Reorder / sort projects within each board column**, and **a checklist / troubleshooting board like the project board ("effectively a
    catalog")** → `rank` on projects and checklists, a Sort menu, drag up / down a column; tab `ckboard` grouped by status (from the
    ticks / answers), type, project or car part (§5, §7).
36. **"Fun stuff" at the bottom of Help with bot blackjack**: every user gets 1000 play-money **funnybucks**, can claim 100 once an hour,
    the balance travels with the account, and **a role for access to blackjack** → `fun.py`, `/api/fun*`, permission `fun.blackjack`,
    ready-made role Blackjack, doc tab `fun` (§5 Fun stuff, §7). Then: **a leaderboard of funnybucks with a win %, only for people with
    the Blackjack role** → `fun.board()` (accounts with the `fun.blackjack` permission, which includes admins and group roles).
37. **"All of those would be great"**: the ten improvements Claude suggested (RockAuto ordering was asked about first and parked: "Not now"):
    automatic **backups** (`backup.py`, Manage accounts › Backups), a **maintenance schedule** with due soon / overdue (`ws.schedule`, tab
    `maint`), **safety recalls** from NHTSA (`/api/cars/<id>/recalls`, tab `recalls`, `car.recalls`), a printable **job sheet** (projects,
    checklists), **photos** on parts, notes and checklist steps (`ws.photos`), a **trash** with Undo (30 days, `ws.trash`), **offline at
    the car** (`app/sw.js` + edits kept in localStorage), an **activity feed** per car (`activity.json`), **invite links** (Manage accounts
    › Invites, `login.html?invite=`) and **automated tests** (`tests/`, run by CI before the image build) (§2, §5, §6, §7, §13).
38. **"Build all of those except for number 6 and the two step sign-in"** (the next round of Claude's suggestions; MFA and **reminders**
    later: the owner wants to expand on reminders once the rest is built; Google Drive backups parked: "I can deal with that at a later
    date"). Built: **garage mode** for checklists (`ui/garagemode.js`), **quick specs** card (`car.specs`, `ui/specs.js`), **fuel / mileage log**
    (`ws.fuel`, `ui/fuel.js`), printable **service record** (`ui/records.js`), **spending report** with CSV (`ui/spending.js`), **trouble-code
    lookup** with OBD-I GM codes for the 1994 Fleetwood (`obd.js`, `ui/codes.js`), **spare parts shelf** (`ui/shelf.js`) and **main.js split
    into modules** (`app/js/ui/*.js`, §7 Module map) (§2, §5, §7, §11, §13).
39. **Easier navigation**: a **Quick items** dashboard in the left panel, just above Full-text search, holding Maintenance schedule,
    Safety recalls, Quick specs, Fuel & mileage and Trouble codes; **Spending report** and **Service record (print / PDF)** under the
    maintenance tab (buttons on the Maintenance page and under the Maintenance card in Quick items); the **spare parts shelf merged into
    the Toolbox** (a section of the Toolbox page + the left Toolbox panel). Those items left the Garage menu, which got a Quick items entry
    (`ui/quick.js`, §7).
40. **Toolbox by location + a new user-management page.** The owner wanted the toolbox graphical, with sharing by **location** ("me and
    the guys use each other's tools", a friend's shop, a storage unit) instead of person by person, and roles / permissions to stop being
    "very clunky" (plus its visual bugs: the dialog jumped between tabs, ragged checkbox rows, misaligned row buttons, squashed permission
    columns, tables running off phones, Set password through `prompt()`, the admin box changing with no confirmation). Answers: locations
    can have **no owner**; spare parts stay **tied to their car** but say when they fit another car in the garage; the old sharing is
    **converted** automatically; non-admins can make **up to 5** locations; any member adds people, renames and edits bins; with an owner
    only the owner or an admin takes people out. UI from Peeg-styled mocks the owner approved (the first, generic ones "looked like slop").
    → `locations.py` + `data/locations.json`, the Toolbox page as location cards + a board of bins + a **Details** inspector tab
    (`ui/toolbox.js`), spare parts with `place` / `bin` / `fits`, and an **Accounts** doc tab (`ui/accounts.js`) with a people table, a
    person inspector, role cards; groups became admin-only role bundles (§2, §5 Locations, §6, §7).
    The first image after it crashed on start (the Dockerfile copies `.py` files by name and `locations.py` wasn't listed; §11).
41. **Maintenance reminders on Discord** ("for service intervals … notifications either via DM or a ping in a private discord thread";
    the owner has a private server and an app in the developer portal). Answers: **Mark done + Snooze** buttons on the messages, a
    **Link Discord** button (OAuth) to connect accounts, and for threads "a channel called like maintenance alerts … open a thread per
    user that all alerts would go into". → `notify.py` (reminder thread, Discord REST client, OAuth, buttons), `ed25519.py` (Discord's
    request signatures, stdlib only), `ui/notify.js` (your name › Notifications…, Accounts › Discord) (§2, §5 Discord reminders, §6, §7).
    No new container: the bot lives in the `garage` service, configured by four environment variables (HOSTING.md).
42. After it worked on the real Discord: **a personal thread for logging fuel**, "ideally … just a quick form they could type into
    therefore making it easy on a phone" → a private fuel thread per person (fuel channel, or the alerts channel) with a button per car;
    the button opens a Discord form (odometer, gallons, cost or price per gallon, full tank?, station / notes) → the car's fuel log,
    the answer shows the MPG and has Undo + the car buttons again (§2, §5 Discord reminders › Fuel threads, §7). Found on the way: a tab
    open during a Discord Mark done / fill-up would save its old odometer back with the next car change → `syncMileage` (§7).
43. "An immediate thing or two for the discord bot": **a checkbox per maintenance item for getting notifications in Discord**, a
    **confirmation** when one is ticked, a **button to send a test / example** notification; and **patch notes in #peeg_patches**: "a
    quick little blurb of whatever was updated in a given Peeg update … whenever it's applied. Keep it very casual, almost as if I wrote
    it." → per-person `watch` lists (seeded from the old car choice, so nobody went quiet), the bell / Remind me on Discord, Send an
    example (buttons greyed out); `patches.json` + `notify.post_patches` (§2, §5 Discord reminders, AGENTS.md Patch notes).
44. "Shared threads that tag the people the car is shared with for maintenance" → a shared thread per car (anyone who can edit it turns
    it on): everyone who can open the car, has linked Discord and has reminders on is in it; the car's reminders go there instead of to
    each person and tag whoever has that item's bell on (the bells stay per person); Snooze there is for everybody, view-only people
    can't; people unshared / unlinked / turned off are taken out at the next check (§2, §5 Discord reminders › Shared threads, §7).
45. Three additions: **a spot for owner's-manual information** "like a radio code or anything that would typically be thrown in the owner's
    manual that isn't the actual owner's manual" → the **Glovebox** (`ws.glovebox`, codes / paperwork / how-tos with steps, hidden on
    screen, photos); **Peeg Wrapped** "at the end of the year like a Spotify Wrapped (start this at the end of 2027)" → `wrapped.py`,
    story cards, out December - January from 2027; and "if there was a way … a **dealership bullshit checker** against the manual, service
    records, etc" → the **Quote checker** (`ws.quotes`): an estimate's lines against the history, schedule, recalls, warranty, labor book,
    spare parts and a list of known upsells (§2, §5, §6, §7).
46. **A bug / design sweep** ("design flaws/visual bugs, any boxes that may be scaled incorrectly for where to click, any kind of general
    inconsistencies in menus, and generally just clean up some verbiage"). Every page, menu and dialog was gone through on a scratch copy
    (desktop with and without the side panels, 375 px, light theme). Fixed: the viewport's button bar cut Post-its / Pins / Grid off on a
    narrow viewport (it scrolls sideways now, wheel too, with a fade at the cut side); the Maintenance, Shopping and Fuel tables pushed the
    whole page sideways (`.tbl-wrap`), and Maintenance / Shopping rows become labelled cards when the page is narrow (container `doc`, §7
    Styling); a spare part with no place showed under Elsewhere instead of your own garage; overdue items read "in 6,588 mi or 333 days
    late" (now only the late part, in the app and on Discord: `dueText` / `notify.due_text`); the Quick items badge said "1 due" for an
    overdue item; "0 of 0 steps done" on a project with no checklist; the activity feed said "fill-up Fill-up …"; "projects in progress"
    on the service history counted jobs; costs typed as "$64" now show as "$64.00" (`costText`); note task boxes had a bullet too; the
    Part tab's store buttons ran off the panel and its Labor badge stayed on "…" without manuals; project / checklist / note titles were
    squeezed to a few letters by their buttons; spending subtotals looked like categories; the part picker's ✕ was a 14 px tap target on
    phones. Wording: the clipper said "orange button" (it's yellow), save errors say "Couldn't …", page titles match the buttons that open
    them (Maintenance schedule, Spending report), one style for menu items (no icons).
47. **"/" to start searching for different tools / boards** → `/` opens the search box with a **Go to** list of every page and board,
    narrowed as you type (by name or keywords: "mpg" → Fuel & mileage), plus projects, checklists and the other cars by name (`ui/goto.js`,
    §7). Isolate keeps `I` and the numpad's `/`. Found on the way: the search box's own magnifier style (`.tb-search svg`) also caught every
    icon inside the results.
48. **"Can we make it more like Apple Spotlight?"** → the search moved out of the top-bar dropdown into a floating panel
    (`ui/spotlight.js`): big field, Top hit, results grouped by kind with a kind label, a preview pane of the highlighted row (what a
    page is plus a live line such as the next maintenance due; project / checklist / part / note / history / glovebox details), Recent
    picks when empty, Esc clears then closes, a Cancel button on phones (§7 Search). Then: "make sure that it follows the Peeg design
    language" → it's styled as a Peeg dialog, not a Mac one: header strip with a normal field, flat `--area` list and `--panel` preview
    with its own header strip, list rows with line icons, the selected row in `--sel-row` with a yellow edge, status-bar footer.
49. **Updates without downtime + a staging site** ("an update is put into a new version on Github and applied to the docker but it's not
    pushed to production till I check the box for that feature … spit me back a list or a prompt to send back to you for fixing").
    Planned, then **tabled by the owner** ("for now I'll just be doing patches and what not at night"): the plan and the owner's answers
    are in §12 item 6. Nothing was built.
50. **"In the accounts tab … a little indicator for who is active on Peeg and when they last did any edits (just in case I patch when
    someone is on)"** → Accounts › People: a line on top ("bob is on Peeg now · last edit 3m ago by bob on Bob's WRX" + Wait to update if
    you can / Someone edited in the last 10 minutes / Good time to update), an On now dot in Last active, a Last edit column (when + car),
    the same in the person's panel; the page refreshes every 20 s (`store.presence`, §5 Presence).
51. Four things: **"fix the alignment with custom quick specs boxes"** (an own row's name was a boxed field, offset from the preset labels
    → it looks like a label now, a field on hover / focus); **"make the shopping list collapsable by project on the side bar"** (grouped
    by project, click to fold, localStorage `shopClosed`); **winter / summer tires in maintenance**, "a way to specify if your car has
    winter or summer tires then have it as a maintenance item to switch them or to specify that they have been switched" → a schedule
    item with `season` (§5 Maintenance); **"a reorder / order more button … its own independent status box … just have it as another item
    in the shopping list"** → Order more on ordered / have rows makes a new `need` item (`orderMore`, `more` = the item it came from).
52. **"A tab in the shopping list section for past / current RockAuto orders. Whatever the best way to upload them would be."** RockAuto has
    no export or API (checked: only its Order Status & Returns page and the confirmation emails), so an order is **read from text**: the
    confirmation email or the order page pasted in (a pasted web page keeps its table cells), or a dropped .eml / .html / PDF / screenshot
    (OCR like a scanned report); the person checks the lines before saving. Its parts can go on the shopping list as Ordered / Have it and
    follow the order's status → `ws.orders`, ui/orders.js (§5 RockAuto orders). **Note:** no real RockAuto email was available while
    building it; `parseOrder` was tested on made-up text in the usual shapes (one line per part, table cells, one value per line).
    Then: **"within the project dashboard … change what columns are there and make custom columns"** → the board's columns are
    `car.pjCols` (rename, move, hide built-in ones, own columns that count as one of them; Columns… on the board, §5 Board columns).
    Then: **"when linking to parts already in the shopping list … the ability to also pick … a few in my order are not matching
    properly"** → a per-line **On your list** picker in the order form and on saved orders (§5 RockAuto orders › Picking).
    Then, before that was pushed: **"a little menu for tracking number tracking … paste … the order page so we know what's in what
    carrier"** → packages (§5 RockAuto orders › Packages): tracking numbers with the parts in each, read from a pasted shipping email /
    order page, Mark delivered per package, and a Tracking menu of everything on the way. Then: **"I need USPS, so you gotta figure out a
    way … to check"** → live status through **Ship24** (`track.py`, §5 Live tracking): the carriers' sites block bots, UPS / FedEx's free
    APIs need a carrier account each, and USPS's tracking API is only for the shipper or paid contracts since April 2026, so one tracking
    service is the legitimate way to get USPS. Packages the carrier says came are marked delivered by themselves. Then: **"I will also
    need FedEx and UPS … unlimited calls to USPS for free … could I not just connect like 5 accounts?"** (answer: there's no free unlimited
    USPS API for a recipient; rotating several free accounts dodges Ship24's per-person limit, so no) and **"use Route as a backbone?"**
    (no: Route has no public API for people, only its own app). Then: **"go ahead with the Ship24, FedEx, and UPS building in. For Ship24,
    make that user specific so each user can link their own Ship24 account"** → UPS / FedEx straight from their APIs with the site's keys,
    Ship24 with **each person's own key** (your name › Package tracking…, stored sealed), §5 Live tracking. Tested against
    stand-ins only (no real keys yet). Then: **"make it so I can update those in the admin portal as I don't exactly want that in the
    docker compose yml"** → Accounts › Package tracking (UPS / FedEx keys checked and kept sealed in `data/tracking-config.json`; the
    sealing secret is made by the server itself, `data/secret.key`, not in backups; env variables still win). And: **"in the service history you can link parts in Peeg to those items and it'll make the total
    spent accurate and not doubled up"** → a job's **From your list** (`shop`, `shopIn`, `jobMoney`; §5 Money counted once).
53. **Notes "more Notion or Confluence adjacent"**: "consolidating down the write and read into one all encompassing area, the ability to
    add link embeds, the ability copy and paste photos into the text area, etc." → the note page is one page that is read and written in
    place (`ui/noteeditor.js`, §7 Note editor): a toolbar, a **/** menu of blocks, Markdown shortcuts while typing, to-dos ticked on the
    page, note / tip / warning / danger boxes, tables, code; **pasted / dropped / picked photos and PDFs** go in the car's files; a link on
    an empty line becomes a **card** (title, description, picture from `/api/unfurl`) and a **YouTube link plays in the note**
    (youtube-nocookie.com, only after you press play). Notes are still Markdown, so nothing else had to change. Markdown text is one
    click away (the M↓ button) for anyone who wants it.
54. A **bug sweep**, then **"Do the fixes and add those features"** (Claude's suggestions, Dec 2026). Fixes: note typing rules on phone
    keyboards (they go by how the typed text ends and run on `compositionend`), the quote checker's date in UTC (`localDay`), a **clean
    stop on SIGTERM** (an update was ~15 s down: python as PID 1 ignored SIGTERM until Docker killed it) and the **browser libraries served
    by Peeg** (`libs.py`: fetched once from jsDelivr / Google Fonts, kept in `data/libs/`; the owner's work firewall blocks unrated sites,
    and the pages no longer need any CDN). Features: **note history** with Restore, **note templates**, a **calendar feed** (a private
    .ics link), **torque specs per part**, **scan a store receipt** into the shopping list, and **hand a car over** (a zip with the
    printable record, the data and the files; import it as a new car on any Peeg) (§2, §5, §6, §7).
55. **"Go ahead and do all of that"** (Claude's list of small improvements + features, Dec 2026), plus **"when importing receipts and what
    not, can we have a way to match them to items that were on the shopping list so there aren't duplicates"** → one matcher for receipts
    and RockAuto orders (`ui/match.js`), **Merge duplicates**, a **core charge** tracker, **part warranties**, a **wear log**, the
    **mileage check-in** on Discord, **odometer typos** caught everywhere (and the mileage put back when the entry goes), Spotlight finds
    shopping items / tools / maintenance / torque / orders, the receipt table fits the window, note history's Restore hidden on Now.
    Fixed on the way (all from request 54): receipt lines like OFF-ROAD LIGHT BAR / OIL CHANGE KIT / IGNITION POINTS / CORE RETURN misread,
    and the list not showing what a receipt added until it was opened again (§2, §5, §7).
56. **"Get some testing going of the text boxes alongside mobile scaling … a bit buggy with going back to their original size when tabbing
    over"**, then **"a pen test … it has been a while"** (Dec 2026). Text boxes are as tall as their text and keep a dragged height; half-typed
    forms and the scroll position survive a tab switch; a second pass over the phone layout (§7 Text boxes, Styling). The pen test (570
    checks on a scratch copy + every page opened on two cars full of hostile text) found and fixed, none of it usable without an account
    except the fonts: a manual's page served without its sandbox at `/%6d/…`, files of a neighbouring manual folder, one person's odd record
    or car name breaking other people's toolbox / car list, calendar feed lines added by a car's editor and a date that broke the feed,
    `/lib/` keeping any Google font a stranger asked for, no limit on guessing the current password, a damaged import leaving half a car,
    an unescaped part id on the history page, an impossible date stopping the Maintenance page (§6 Security headers and limits).
57. **"Find some more small improvements alongside a few more features … it's just polish and tweaking"** (Dec 2026; the owner took all seven
    fixes and five of six features: **lent-out tools were turned down**). Fixes: typed money and mileage are read by one rule (`$40-60` was
    counted as $4,060), the odometer boxes on the Maintenance page and the Car tab ask about typos, Shopping and Maintenance fit with both
    side panels open, a part linked to a finished job counts as fitted, the shopping list starts higher (find box; the store search folds
    away), Close others / Reopen for tabs, wording. Features: **All cars at once**, **expiry dates** in the Glovebox (page, Discord,
    calendar), **rough dates** for mileage items ("around May"), **Store run**, **fuel charts** with an MPG heads-up. Found on the way: a
    shopping item's quantity went into the page unescaped (the CSP stopped it from running), and an unreadable date on a job stopped the app
    from starting (§2, §5, §6, §7).
58. **"There needs to be a way to add photos to a project without being in a note. Ideally you'd be able to throw a little caption on it
    too"**, then another round of bug fixing, and **blackjack that collects the hourly 100 by itself under 1,000** (Dec 2026) → a Photos
    section on projects. The bugs worth knowing about: what was typed while a save was on its way was lost when the server had merged that
    save; a page left open with the cursor in a box changed an old copy after somebody else's change arrived; toolbox changes made without a
    connection were never sent; scans and photos went to the wrong car when another one was opened meanwhile (§5, §7).
59. **"Can we add/make a christmas theme that's enabled until Jan 1?"** → on for everybody, gone on January 1 by itself, off switch in
    the View menu (§ Light / dark theme). Then: "a candy cane type pattern at the top and then have some lights on it" and "turn on
    automatically the day after Thanksgiving and then turn off at the start of the new year", every year. The live OBD2 reader was shelved until the owner buys an adapter.

### Owner preferences observed
- Likes the app; wants it to look like a pro tool (Blender/CAD), not a generic dark dashboard.
- Practical, hands-on: notes like "Tires after brake lines", checklists for jobs.
- Windows 11 work laptop, PowerShell + Git Bash, Python 3.13 (`python`), **no Node/npm**, no `gh` CLI.
  Git Credential Manager is set up for github.com.
- Starts the app with **`start_test.bat`** (their renamed copy of the original launcher).

---

## 2. Current status (each feature was checked in a browser when it was built; last full review of this file: Dec 2026)

| Feature | State |
|---|---|
| Manual indexing (both LEMON manuals, ~21.6k pages, FTS5 search) | done |
| 3D low-poly Fleetwood, clickable parts in 14 layers (118 in the `PARTS` catalog; each car shows the ones its layout builds) | done |
| Layers: outliner eye toggles, presets (Full / Body off / Engine bay / Chassis / Interior), X-ray, Explode, Isolate | done |
| Part → manual sections matching, labor times (both table formats), OEM GM part numbers | done |
| Reader for manual pages; "Make checklist from steps"; "Add to note" | done |
| Notes (Markdown, `[[part:…]]` / `[[page:…]]` / `[[Note title]]` links, #tags, backlinks, pin) | done |
| **Note page** (request 53): read and written in one place (no Edit / Split / Read), toolbar, / menu, Markdown shortcuts, to-dos, callouts, tables, code, photos / PDFs pasted / dropped / picked, link cards and YouTube players, its own undo, Markdown view | done (scratch server: typing every shortcut, / menu, [[ links, tables, paste of a picture / link / Markdown / a web page, undo / redo, view only, project page view, trash removing pasted pictures, both side panels, 375 px, light theme). Not yet on a real phone keyboard |
| Checklists (per part, progress, reorder, paste many lines) | done |
| **Troubleshooting checklists**: flowchart of checks (answers), actions (tick done), groups of checks (OK / Bad each, a cause per check) and possible causes; pick the answer you got (path lit, other branches ruled out), suspect list with status (auto / likely / ruled out / found), drag boxes (onto a box / into a line / to Start) or Move menu, symptom, Log in history, parts / tools per cause and per action (link from the shopping list or add there; cart badge with total); in Checklists, project pages, the Part tab and post-its | done |
| Checklist steps: drag by the ⠿ grip to reorder (↑ ↓ still there) | done |
| **Checklist board** (tab `ckboard`): every checklist / troubleshooting chart as cards; columns by status (derived), type, project or car part; drag to another project / part, up and down for your own order; sort, find, show done | done |
| Project board: drag up / down a column for your own order (`rank`), Sort menu (My order / priority / target / progress / changed / name) | done |
| **Board columns** (request 52): Columns… on the project board: rename, move, hide built-in columns (not Done), add own ones that count as planned / in progress / blocked; a column with projects asks where they go; same for everyone on the car | done (scratch server: add / rename / hide with a move / drag into an own column / project page select, desktop, 375 px, light theme) |
| **RockAuto orders** (request 52): second view of the shopping list (+ a row on top of the left panel): paste the confirmation email / order page or drop .eml / .html / PDF / screenshot → check the lines → saved order; parts onto the list (matched by part number, or picked by hand), status follows the order, edit / read again / delete; **packages** (tracking numbers with their parts, Paste shipping info, Mark delivered) and a **Tracking** menu; **live status** from UPS / FedEx (site keys) and Ship24 (each person's own key; `track.py`, `ui/tracking.js`) with packages marking themselves delivered | done with made-up order text (four shapes, an .eml with an HTML part, four package layouts, a shipping email without the order number); **not yet tried on a real RockAuto email or page**; tracking tested against stand-ins of Ship24 / UPS / FedEx only |
| **Fun stuff › bot blackjack** (Help, role Blackjack): play-money funnybucks per account (1000 to start, +100 claim per hour), server-side game (hit / stand / double / split), stats | done |
| Shopping list (status, qty, price totals, sources, thumbnails, copy "to buy" list) | done |
| PartsGeek live catalog per car (derived from year/make/model) | done |
| **Price compare**: RockAuto + PartsGeek listings for a part in one table (sort, filter brand/notes, front/rear, per-store part type, OEM reference, saved items from other stores) | done |
| Summit Racing: search link + clipper (no live catalog – blocked) | done |
| **Service history** per car: shop / dealer / previous-owner / my jobs; date, time, end date, mileage, cost, type, status, parts, notes, timestamped progress log; timeline or board page (Planned / In progress / Done, drag to change status), total spent, left list, per-part "last done", log from checklist, copy as text; **From your list**: shopping items used in a job, counted once in every total | done |
| RockAuto live lookup per car (part types → listings with price/brand/image; part-number search) | done |
| Amazon: search links, pasted-link cleanup (→ `/dp/ASIN`), clipper | done |
| Harbor Freight: search links, clipper | done |
| Browser clipper bookmarklet → `clip.html` → per-car inbox → merged into shopping list | done |
| **Paste a link** (Find box, add form's link field, a row's link): server reads RockAuto `moreinfo.php` pages (brand, part #, price, picture, specs, part type), RockAuto / PartsGeek catalog pages (pick one of the listings), other stores' JSON-LD / OpenGraph; suggests Part/Tool/Supply and the car part | done |
| Searchable **part picker** (`partPicker()`: type to filter, grouped by layer, suggestions first, keyboard) for **every** part list: shopping add form + rows, checklist part, note "+ link part", history and project "+ part" | done |
| **Manual pages on projects**: "+ Add to project" on a manual page (tick projects / new project with the page), "Manual pages" section on the project page | done |
| **Phone layout** (≤ 760 px): one area at a time with a bottom bar (Browse / Car & pages / Details), search behind a button, post-its in a bottom row, full-screen dialogs, bigger touch targets | done (checked at 375 px in the browser pane; not yet on a real phone) |
| **Installable web app + Share to Garage**: `manifest.json` (icons, `share_target` → `/clip.html?url=&title=&text=`), `sw.js`, `clip.html` reads shared links via `/api/link`; iOS Shortcut recipe in Help › Send links from your phone | done; share flow tested by opening `clip.html?text=…`; install + Android Share menu not yet tried on a real phone |
| Multi-car garage (add/switch/remove), per-car manuals/RockAuto/template/paint/workspace | done |
| Paint: body color+finish, vinyl top, interior, per-panel overrides (incl. primer finish) | done |
| Blender-style UI: top menus, outliner, properties tabs, viewport header, nav gizmo, status bar w/ coords | done |
| Collapsible (T / N) + resizable side panels | done |
| Post-its in viewport with leader lines (notes & checklists yellow, shopping green, service history pale blue) + Pins overlay | done |
| **Accounts**: sign-in page, first-run setup with a one-time code from the server log (or `GARAGE_ADMIN_USER/PASSWORD`), scrypt hashes, 30-day sessions, login throttling, admin **Accounts** page, change password | done |
| **Car sharing**: owner + shares (edit / view); shared cars in the Garage menu; view-only enforced server-side; leave a shared car | done |
| **Multi-user sync**: workspace revisions, server-side merge (union by id, newest wins, tombstones), tabs poll every 8 s | done |
| **Docker**: Dockerfile, docker-compose.yml (app + cloudflared), GitHub Actions → ghcr.io/emboots/fb-garage (amd64+arm64), `docs/HOSTING.md` | done; image builds on GitHub Actions; deployed on the owner's NAS via Portainer (manuals volume must be writable for uploads) |
| `tools/add_manual.py` to add any LEMON zip | done; same code behind the web upload |
| **Manual upload in the app** (Garage › Manuals…): chunked upload, zip check, name suggestion (matches already-registered manuals by folder name), background unpack + index, optional link to the open car; accounts with `manuals.remove` (admins, Manual management) can remove manuals | done (tested with synthetic LEMON-style zips) |
| **LEMON Manuals inside Peeg** (Garage › Manuals… › Find on LEMON Manuals…): their site in a frame through `/lemon/`, scripts removed; its Download manual goes to the server, installs itself and links to the cars it fits | done (tested against a local stand-in with LEMON's page shapes; not yet against the real site) |
| **Bulk manual install**: many zips / a folder / drag and drop in Garage › Manuals…, uploaded one at a time, installed straight away with the suggested name (already installed or duplicate → skipped), then linked to every car of yours each manual fits; `tools/add_manual.py <zips or folders>` does the same from a terminal | done (tested with 6 synthetic zips: 4 installed, a duplicate skipped, a non-manual failed; re-upload skipped; CLI batch) |
| **Roles & permissions**: admin-defined roles (Accounts › Roles, as cards), per-account role checkboxes (the person's Details panel), roles on groups (every member gets them); permissions `manuals.upload` (Add manuals) and `manuals.remove` (Remove or replace installed manuals); ready-made roles Manual adder and Manual management; admins have all | done |
| **Sign-in log**: every sign-in attempt (time, name, ok, IP, user-agent; 90 days) + last sign-in / last active per account on the Accounts page | done |
| **Privacy & terms** page (`/legal.html`, public; operator / contact from Accounts › Site), linked from sign-in and Help | done |
| **Toolbox** per account (all cars): add tools by hand (link lookup), bought tools (shopping kind Tool, ordered/have) imported into the **buyer's** toolbox, project Tools section (add from toolbox = $0, bought for the project = counted), "you already have it" hints on the shopping list, project form and the Part tab's tool chips | done |
| **Tool sharing**: by location since request 40 (below); the older per-tool `shares` / `shareAll` / group shares still count for what the conversion left in them | replaced |
| **Who spent what** on shared cars: "bought by" on shopping items (auto = whoever marks it Ordered / Have it), "paid by" on history jobs, per-person split under the total spent of the shopping list, project board, project page and service history | done |
| **Scanned service reports**: Scan a report (photos / PDFs → OCR / PDF text in the browser → a filled-in history entry), attachments in the job form, previews + scanned text on entries, search over the text (history search box, left filter, Ctrl+K) | done (tested with a canvas-drawn invoice photo and a generated text PDF; not yet with real phone photos) |
| **Tool co-owners**: Share… › Co-owner; co-owners edit the tool's details through the owner's file and can leave | done |
| **Parts owned together**: the people button on a shopping item (owners + the location it's kept in); co-owners see and move it wherever it is | done (request 40: no longer copied into the toolbox) |
| **Groups**: admin-only bundles of roles (Accounts › Groups); their tool sharing became locations | done |
| **Projects / planner** per car: board (Ideas / Planned / In progress / Blocked / Done, drag to move; total spent + per-column spent), project page (goal, priority, target, budget, parts, progress log), linked checklists / shopping / notes / history (checklists and notes expand in place with ▸), progress + spend from linked items, Mark done → history entry; Part tab lists open projects on that part | done |
| RockAuto vehicle finder (year/make/model → engine catalogs) | done (tested with 2006 Civic) |
| Parametric 3D models (one `TEMPLATES` entry per car: dimensions, body style, drive/engine/brake/suspension layout) | done; templates: `fleetwood94`, `compact-fwd` (generic demo), `civic-8g` (2006-11 Civic sedan), `e36-328is` (BMW E36 328is M Sport coupe), `s5-b85` (Audi S5 B8.5 coupe), `parkave-97` (1997-2005 Buick Park Avenue), `roadmaster-91` (1991-96 Buick Roadmaster sedan), `wrx-vb` (2022- Subaru WRX sedan: boxer, turbo + top-mount intercooler, hood scoop, cladding), `gti-mk4` (1999-2005 VW GTI 3-door, 1.8T with side-mount intercooler), `wrx-gg` (2002-07 Impreza WRX wagon; EJ255 from 2006), `sti-gd` (2004-07 Impreza WRX STI sedan with wing); engine / transmission choices per year on most templates (§7) |
| **Brake lines & hoses** part on every car (hard lines master cylinder → ABS → wheels, flex hoses at each wheel) | done |
| **Model catalog (3 tiers)**: 3D model "Automatic" = hand-built template → generation row of 10 brands (BMW, Audi, Buick, Subaru, Mercedes, Chevrolet, GMC, Pontiac, VW, Cadillac; 1990-2026, every body) → generic body in the brand's look; convertible + van styles; **VIN lookup** (NHTSA vPIC via `/api/vehicle/vin`); `/gallery.html` | done (every model builds; hood clearance checked for all; spot-checked visually per brand). Dimensions approximate; no EVs. Mid-engine cars (R8, C8) have the engine behind the seats (`engineMount: 'mid'`), the body is still a normal coupe shape |
| **Backups**: a zip of the data folder about once a day (`backup.py`; not the search index, store caches or sessions), kept `GARAGE_BACKUP_DAYS` (30, newest 3 always), Accounts › Backups (Back up now, Download) | done (unit tests; Back up now in the browser) |
| **Maintenance schedule** (tab `maint`): items with miles / months intervals, presets for the car's parts, Log done → history entry that "counts as" the item, due soon / overdue on the page, the history page and the part's post-it; **winter / summer tire swap** by dates (request 51: which set is on, Log switch, Discord too) | done |
| **Safety recalls** (tab `recalls`, Car settings panel): NHTSA recalls by year / make / model, part match, Fixed / Doesn't apply / Log the fix | done (with stubbed NHTSA answers: api.nhtsa.gov is blocked on the work laptop's network, so the live call is untested) |
| **Job sheet**: printable sheet from a project (Job sheet) or a checklist (Print), optional full manual pages | done |
| **Photos** on parts (Part tab › Photos), notes and checklist steps, viewer with caption / delete | done (canvas-made JPEGs; not yet real phone photos) |
| **Trash**: deletes go to `ws.trash` for 30 days, Undo in the message, Garage › Trash… (restore / delete forever / empty); files go when the entry leaves | done |
| **Offline at the car**: `sw.js` network-first copies of pages / API reads / files, edits kept in localStorage and sent when back online | done for the app side (failed save → kept → sent on reload, in the browser); `sw.js` tested with a mocked worker in Node, because the app's browser pane can't register service workers. Not yet tried on a phone in a dead zone |
| **Activity feed** per car (Garage › Activity…, Car settings › Recent activity on shared cars) | done (two accounts) |
| **Invite links** (Accounts › Invites → `login.html?invite=`) with roles | done |
| **Garage mode** (checklist › Garage mode): full screen, one step at a time, big Back / Skip / Done, step photos + camera, dots, swipe / keys, screen kept on (Wake Lock), specs overlay, end screen → Log in history | done (wake lock / full screen refused in the browser pane, handled; not yet on a real phone) |
| **Quick items** (left tab `quick`, above Full-text search): cards for maintenance (+ spending report, service record), recalls, specs, fuel, trouble codes | done (desktop, 375 px, light theme) |
| **Quick specs** (Quick items, Car tab panel, garage mode, service record): preset rows + own rows, fill in from the manuals (suggestions with their page) | done (manual search stubbed for the Fleetwood's numbers) |
| **Fuel & mileage** (Quick items): fill-ups, MPG between full tanks, cost per mile, odometer bump | done |
| **Service record** (Maintenance page, Quick items › Maintenance, history page): printable / Save as PDF history with totals, specs, VIN, receipts | done (print page checked in an iframe: the pane blocks pop-ups from scripted clicks) |
| **Spending report** (Maintenance page, Quick items › Maintenance): history + shopping + fuel by category / year / month, all cars, CSV | done |
| **Trouble codes** (Quick items): OBD-II P-codes by range + common GM OBD-I two-digit codes, causes in check order, manual hits, → troubleshooting chart | done |
| **Spare parts**: on the Toolbox board with their car, in a location / bin (`place` / `bin`), "also fits" other cars (ticked, or the same part number on that car), Bought not put away yet (Put in / Fitted), Fitted lately (Back in the toolbox), "You already have … in <location>" on the shopping list | done |
| **Locations** (request 40): your garage + shared places (owner or none, members, bins); Toolbox page = location cards, stats, filter row, a board of bins (drag between bins / onto a location card), Details inspector (where it is, owned by, details, also fits, projects, delete); Location settings; up to 5 per non-admin; old sharing converted once at start (`locations.migrate`) | done (scratch copy with seeded people / groups / shares; desktop, 375 px, light theme; rights checked through the API) |
| **Accounts page** (request 40, doc tab `accounts`): sections People / Roles / Groups / Invites / Sign-in log / Backups / Site; people table (On now, Last edit, a "good time to update?" line on top, request 50) + person inspector (roles with what each allows, what they can do, password form with Make one, Admin with a confirmation, recent sign-ins, Delete); role cards | done (desktop, 375 px) |
| **Discord reminders** (request 41): Link Discord (OAuth `identify`), DM or a private thread per person in the alerts channel, which cars; a message when a maintenance item is due soon / overdue (weekly while overdue, 9-21 h); Mark done (odometer pop-up → history entry, mileage bump) and Snooze a week buttons; Open in Peeg (`/?car=&open=maint`); Accounts › Discord setup page | done against a stand-in Discord (unit tests + the browser: link, test DM, channel check, thread message, signed Mark done over HTTP, the deep link, 375 px); **the owner set it up on the real Discord and confirmed it works** (Dec 2026) |
| **Fuel threads on Discord** (request 42): Notifications › Make my fuel thread, which cars; a private thread per person in the fuel channel (Accounts › Discord, empty = alerts channel) with a button per car → a form → a fill-up in the car's fuel log + odometer; answer with miles / MPG, Undo (to the trash, odometer back) and the car buttons again; daily keep-open | done against the stand-in (unit tests; signed form submits over HTTP → the Fuel page, Undo, an open tab following the odometer both ways; 375 px); **not yet against the real Discord** |
| **Discord reminders per item** (request 43): a bell per row on the Maintenance page and Remind me on Discord in the item's form (on for new items while your reminders are on); a confirmation when turned on (when it's next due); Send an example (the item's reminder with Mark done / Snooze greyed out); Notifications shows N of M items per car with All / None | done against the stand-in (unit tests; the browser: bell off / on, form add + example, All / None, the page following the dialog, 375 px); **not yet against the real Discord** |
| **Patch notes** (request 43): `patches.json` (newest first); after a start the bot posts the ones not posted yet in #peeg_patches (found by name, or Accounts › Discord › Patch notes channel ID); the first time only the newest; Accounts › Discord › Patch notes (last posted, problem, Post it now) | done against the stand-in (unit tests; a scratch server posted the note by itself after start) |
| **Shared threads on Discord** (request 44): Make a shared thread on a shared car's Maintenance page (or Notifications › the car's checkbox): one private thread in the alerts channel for everyone with the car and reminders on; its reminders tag whoever has the item's bell on; shared Snooze; Turn off (a note, thread archived, reminders back to each person); Accounts › Discord › Shared threads | done against the stand-in (unit tests; the browser: make / turn off / on again, the check posting one tagged message, the dialog, Accounts, 375 px); **not yet against the real Discord** |
| **Glovebox** (request 45; Quick items, Garage menu): radio / key / wheel lock / alarm / paint codes, warranty, roadside, insurance, how-tos with steps; presets, hide on screen + Show / Copy, photos per entry, in the search box | done (scratch server: presets, hidden code, steps, Quick items card, a view-only person reading it, 375 px) |
| **Quote checker / dealership BS checker** (request 45): paste or scan an estimate → lines with price / hours; checks against history, schedule, open recalls, glovebox warranty, the manual's labor book, the spare shelf and known upsells; verdicts, Do / Later / Skip, totals, copy questions, log the approved lines as a planned job | done (scratch server with a seeded history / schedule / shelf: an 8-line dealer quote flagged as expected, 375 px). **Labor-book comparison and Scan not tried in the browser** (no manuals on the scratch copy; the scan uses the history's reader) |
| **Peeg Wrapped** (request 45): your name › Peeg Wrapped (December - January from 2027, a note when it comes out; admins can preview), story cards (work, most worked on, road + fuel, shopping, finished, written down, when, personality, summary + Copy) | done (unit tests; the browser: admin preview, a faked December 2027 with the note and menu item, 375 px) |
| **Note history** (request 54): the clock button on a note: versions newest first (one per person per sitting, 10 min; last 40), preview, Copy text, Restore (keeps what it replaced) | done (unit tests; scratch server: list, preview, restore, view only, 375 px) |
| **Note templates** (request 54): Job write-up / Diagnosis log / Parts run / Road test + notes tagged #template, offered on an empty note and in the / menu; {{date}} {{car}} {{odometer}} | done (scratch server: both ways in, own template, light theme) |
| **Calendar feed** (request 54): your name › Calendar feed…: a private `/cal/<token>.ics` link (maintenance due / overdue on today, tire swaps, project targets, planned jobs, deliveries), per car and kind, new link / off | done (unit tests; the dialog and the feed from a scratch server). **Not yet subscribed from a real Google / Apple calendar** |
| **Torque specs per part** (request 54): Part tab card (`car.torque`), Find in the manual (reads torque values from the part's manual pages), garage mode specs overlay, job sheet | done with a stand-in manual page (no manuals on the scratch copy); **not tried on the real Fleetwood manuals** |
| **Scan a receipt** (request 54): shopping list › Scan a receipt: photo / PDF / pasted text → store, date, lines (part # / SKU, qty, price, discounts, core) → check → Have it items or tick off ones to buy; the receipt kept with the items | done (made-up AutoZone / Harbor Freight receipts, one OCR'd from a canvas photo; receipt file cleanup through the trash). **Not yet a real receipt photo** |
| **Hand over a car** (request 54): Garage › Hand over this car… (zip: record.html, peeg-car.json, files/), Garage › Import a car from a Peeg zip… | done (unit tests; export → import round trip on the scratch server) |
| **Libraries served by Peeg** (request 54, `libs.py`): three, marked, DOMPurify, pdf.js, Tesseract (+ its English data), heic-to and the fonts under `/lib/`, fetched once and kept; the CSP allows no outside scripts / styles / fonts | done (scratch server: 3D, fonts, Markdown, OCR and a PDF with zero outside requests) |
| **Clean stop** (request 54): SIGTERM finishes the request in flight, waits for a save, writes presence, prints "Peeg stopped." | done (unit test, skipped on Windows; tried in-process) |
| **Matching to the list** (request 55): receipt and RockAuto lines find the item they belong to (part number, else name with receipt shorthand), have-it items included; what saving does is said under each; Merge duplicates | done (scratch server: a receipt read twice adds nothing, an order, a merge; 375 px). **Not yet a real receipt photo / RockAuto email** |
| **Core charges** (request 55): Cores tab of the shopping list, filled in by receipts and orders, Got it back / Keeping it | done (scratch server, light theme, 375 px) |
| **Part warranties** (request 55): shield button on an item; warnings on the list, Part tab, quote checker | done (scratch server) |
| **Wear log** (request 55; Quick items, tab `wear`): pads / tread / rotors per corner, miles left + month, own limits | done (scratch server, light theme, 375 px) |
| **Odometer check** (request 55): asks before saving an implausible reading, puts the mileage back on delete, forward again on Undo | done (scratch server: fill-ups and jobs; unit tests for Discord's side) |
| **Mileage check-in on Discord** (request 55): asks a car's owner for the odometer after a month without a change | done against the stand-in (unit tests; the dialog's checkbox); **not yet against the real Discord** |
| **Text boxes + phone layout, second pass** (request 56): boxes fit their text, dragged heights kept, half-typed forms kept over a tab switch; phone cards, chip rows, fields | done (scratch server, 375 px, desktop with both panels). **Not yet on a real phone** |
| **Pen test** (request 56) | done: 570 checks, 0 open; repeat after changes to auth, sharing, imports or public addresses (§13) |
| **All cars at once** (request 57, tab `cars`): per car what's due, to buy, on the way and in progress; click through to the car | done (scratch server, both panels, light theme, 375 px) |
| **Expiry dates** (request 57): Glovebox entries with a date: due strip, badges, Discord reminder with Renewed, calendar feed | done (unit tests against the stand-in Discord; scratch server). **Not yet on the real Discord** |
| **Rough dates** (request 57): "in 3,000 mi (around May)" from how much the car is driven; Maintenance, Discord, calendar feed | done (unit tests, scratch server) |
| **Store run** (request 57): full-screen list of what's to buy on every car, by store; tick, price paid, works without a signal | done (scratch server, 375 px, failed requests → sent later). **Not yet on a real phone in a store** |
| **Fuel charts** (request 57): MPG per tank with the usual line, gas price; a note when the last two tanks are 15 % or more down | done (scratch server, both themes, 375 px) |
| **Project photos** (request 58): Photos on a project's page: add, drop or paste several, a caption under each, a count on the board card | done (scratch server, 375 px, light theme; canvas-made JPEGs) |
| **Blackjack collects by itself** (request 58) every hour under 1,000 funnybucks, by hand from there | done (unit tests, scratch server) |
| **Christmas theme** (request 59): the day after Thanksgiving to December 31 on every page that loads `js/theme.js`, over the dark or light theme; View › Christmas theme turns it off | done (scratch server, both themes, 375 px, the dates for every day of 2023-2059) |
| Automated tests | `tests/` (169, stdlib unittest, ~1 min) + CI step; UI still tested by hand |

---

## 3. Setup on a new machine / after cloning

The repo deliberately does **not** contain the extracted manuals (≈260 MB, ~26k files) or the generated
index (61 MB). Rebuild them from the two LEMON zips (the owner had them in `Downloads`):

- `LEMON 1994 Cadillac Fleetwood V8-5.7L VIN P.zip` (≈56 MB) → manual key **`v8`**
- `LEMON 1994 Cadillac Fleetwood Base.zip` (≈81 MB) → manual key **`base`**

```powershell
cd <repo>
python tools/add_manual.py "$HOME\Downloads\LEMON 1994 Cadillac Fleetwood V8-5.7L VIN P.zip" --key v8 --label "1994 Fleetwood V8-5.7L (LT1)" --short LT1
python tools/add_manual.py "$HOME\Downloads\LEMON 1994 Cadillac Fleetwood Base.zip" --key base --label "1994 Fleetwood Base" --short Base
python server.py      # or start_test.bat
```
Many manuals at once: `python tools/add_manual.py "<folder of LEMON zips>"` (or several zip paths). Each is named from its own folder name
(`suggest()`); manuals already installed are skipped unless `--replace`; same manual twice in one batch → the second is skipped. Exit code 1
if any failed.
`add_manual.py` extracts to `manuals/<key>/`, detects the manual's sections from its `index.html`,
writes the entry into `data/manuals.json` (already committed with the same keys/paths, so it just
re-confirms them) and indexes that manual into `data/manual.db` + `data/tree.json`.
If the extracted folders already exist, just run `python tools/build_index.py` (≈30 s for both).
`server.py` also auto-runs the indexer on start if `data/manual.db` is missing (needs `manuals/` present).

Without manuals the app still runs: the 3D model, notes, lists, paint and RockAuto all work; manual panels say
"No manuals linked".

The browser libraries (three.js 0.160.0, marked 12.0.2, DOMPurify 3.1.6, and when scanning pdf.js 4.10.38 + Tesseract.js 5.1.1 with
its English data, heic-to 1.6.7 for HEIC photos; Inter + JetBrains Mono) are served by Peeg under `/lib/` (`libs.py`, request 54): the
**server** fetches each file once from jsDelivr / Google Fonts and keeps it in `data/libs/`, so the server needs internet the first time
(and for RockAuto); browsers never talk to those sites.

Port: 8765 by default; override with env `GARAGE_PORT` (or `PORT`). The server refuses to start if the port is
taken (prints a message) – this is intentional, see §11.

Environment variables: `GARAGE_PORT`, `GARAGE_HOST` (default 127.0.0.1; Docker 0.0.0.0), `GARAGE_DATA` (default ./data),
`GARAGE_MANUALS` (default ./manuals), `GARAGE_ADMIN_USER` + `GARAGE_ADMIN_PASSWORD` (create the admin on first start),
`GARAGE_SECURE_COOKIE=1` (force Secure cookies; normally automatic via `X-Forwarded-Proto: https`), `GARAGE_LEMON_URL` (default
`https://lemon-manuals.la`; point it at a local stand-in for testing).
Package tracking (HOSTING.md › Package tracking; normally set in Accounts › Package tracking, these override it): `GARAGE_UPS_ID` +
`GARAGE_UPS_SECRET`, `GARAGE_FEDEX_ID` + `GARAGE_FEDEX_SECRET` (the carriers' APIs), `GARAGE_SECRET_KEY` (≥ 16 characters, instead of the
server's own `data/secret.key`; seals the keys, so changing it means pasting / linking them again), `GARAGE_TRACK_HOURS` (2),
`GARAGE_TRACKING=off`; stand-ins / test servers: `GARAGE_TRACK_API` (Ship24), `GARAGE_UPS_API` (`https://wwwcie.ups.com` = UPS's test
server), `GARAGE_FEDEX_API` (`https://apis-sandbox.fedex.com`).

**First start / sign-in:** with no accounts the server prints `First-time setup: … setup code: XXXX-XXXX`. The setup page
(`/login.html`) needs that code; the first account is admin and the old single-user garage (`data/users/local/…`) is moved into it
(`store.claim_legacy`). Deployment on the NAS: follow `docs/HOSTING.md`.

---

## 4. Repository layout

```
README.md                 user guide (features, how to use them)
AGENTS.md / CLAUDE.md     working rules for agents (CLAUDE.md just includes AGENTS.md + this file)
docs/HANDOFF.md           this file
docs/HOSTING.md           owner's step-by-step NAS / Portainer / Cloudflare Tunnel guide
server.py                 HTTP server + all API endpoints (stdlib only)
store.py                  accounts, roles, sessions, cars (owner/shares), workspaces + toolbox with merge
notify.py                 Discord maintenance reminders: the check thread, Discord API client, Link Discord (OAuth), the buttons
ed25519.py                Ed25519 signature check (RFC 8032 reference code) for Discord's button requests
locations.py              locations (where tools / spare parts are kept, who sees them), spare parts across cars, the one-time conversion
wrapped.py                Peeg Wrapped: a person's year in the garage, worked out on request (owner request 45)
track.py                  live package status for RockAuto orders: UPS / FedEx APIs, Ship24 with each person's key (data/tracking.json)
libs.py                   the browser libraries and fonts under /lib/: fetched once from jsDelivr / Google Fonts, kept in data/libs/
calfeed.py                the calendar feed: a private .ics link per person (data/calendars.json)
carshare.py               hand a car over: export a car as a zip, import such a zip as a new car
overview.py               All cars at once and Store run: what's due / to buy / on the way / in progress on every car you can open
start_test.bat            owner's launcher: opens browser, runs server.py, pauses
Dockerfile, docker-compose.yml, .dockerignore   container image + stack (app + cloudflared)
.github/workflows/docker.yml                    builds ghcr.io/emboots/fb-garage on every push to main
tools/build_index.py      indexes registered manuals -> data/manual.db (FTS5) + data/tree.json
tools/add_manual.py       extract + register + index a LEMON zip
app/index.html            app shell (top bar, 3 areas, viewport overlays, status bar)
app/login.html            sign-in + first-run setup page
app/legal.html            Privacy & terms (public)
app/clip.html             "Send to Garage" form: bookmarklet (#json) or a phone share (?url=&title=&text=)
app/manifest.json         web app manifest (install + share_target); public
app/sw.js                 service worker (needed to install; only an offline page, caches nothing); public
app/icons/                favicon-32/64, icon-180/192/512, icon-maskable-512 (from docs/brand/peeg-icon.webp) and logo-128 (top bar, sign-in;
                          from docs/brand/peeg-logo.png, cropped); public
docs/brand/               the owner's original Peeg artwork (1024 px)
app/js/theme.js           applies the saved light/dark theme before first paint
app/js/ui/xmas.js         Christmas theme: the 3D snow, tree and presents, the switch, going away on January 1
app/css/style.css         Blender-like theme (all styling)
app/js/ui/*.js            UI modules split out of main.js (owner request 38; §7 Module map), plus the request 38 pages
app/js/num.js             the one place typed money and mileage are read (store.money_of / miles_of are the Python copies)
app/js/obd.js             trouble codes: OBD-II ranges, GM OBD-I codes, causes in check order, codeTree() for troubleshooting charts
app/js/main.js            UI core: boot, chrome, outliner, properties, tabs, post-its, gizmo, shared helpers (esc, ic, toast, modals, part names)
app/js/viewer.js          Three.js viewport: scene, picking, layers, x-ray, explode, paint, camera views, gizmo math
app/js/car.js             parametric low-poly car builder + TEMPLATES (one parameter set per model) + shared edge materials + resolveAuto (tiers)
app/js/catalog.js         model catalog: BODY / LAYOUTS / generic bodies, derive() (row → build parameters), parseEngine, body/drive words
app/js/models/<brand>.js  one line per generation for each brand (audi, bmw, buick, cadillac, chevrolet, gmc, mercedes, pontiac, subaru,
                          volkswagen; gm.js = the shared GM look)
app/gallery.html          3D model gallery (every model of a brand as pictures + "Try a car"); signed in only; Help › 3D model gallery
app/js/parts.js           LAYERS + PARTS catalog (manual match terms, RockAuto query, tools) + partName()
app/js/manual.js          tree loading, per-car manual filter, part→manual matching, search, extractSteps()
app/js/workspace.js       per-car store (notes, checklists, shopping, history, projects), autosave + sync, clipper inbox, URL helpers
app/js/toolbox.js         per-account toolbox store (tools you own; bought tools imported from shopping lists; co-owned / shared tools)
fun.py                    Fun stuff: play-money balance, hourly claim and the server-side blackjack game (§5 Fun stuff)
app/js/scan.js            reads photos / PDFs of service reports (pdf.js text, Tesseract OCR) and guesses the history fields
data/manuals.json         registry of installed manuals (committed)
data/rockauto/<code>.json cached RockAuto part types per vehicle (committed for the Fleetwood: 1027381)
data/partsgeek/<y>_<make>_<model>.json  cached PartsGeek part types (committed for the Fleetwood)
data/users/local/garage.json                    legacy single-user garage (committed; claimed by the first admin at setup)
data/users/local/cars/fleetwood94/workspace.json the owner's original notes etc. (committed; private repo)
data/cars/, data/accounts.json, data/sessions.json, data/groups.json, data/locations.json, data/logins.json, data/site.json, data/users/<user>/  live multi-user data, git-ignored (never commit)
data/tracking.json, data/tracking-config.json, data/secret.key   package tracking cache, the site's sealed UPS / FedEx keys, the sealing secret (git-ignored; secret.key not in backups)
data/manual.db, data/tree.json                  generated, git-ignored
manuals/                                        extracted LEMON sites, git-ignored
.claude/launch.json        Claude Code preview config (runs on 8766 so it doesn't clash with the owner's 8765)
```

---

## 5. Data model

### `data/manuals.json` (registry)
```json
{ "v8": { "dir": "manuals/v8/1994 Cadillac Fleetwood V8-5.7L VIN P", "label": "1994 Fleetwood V8-5.7L (LT1)",
          "short": "LT1", "roots": [["2", "Repair and Diagnosis"], ["3", "Parts and Labor"]] },
  "base": { "dir": "manuals/base/1994 Cadillac Fleetwood Base", "label": "1994 Fleetwood Base",
            "short": "Base", "roots": [["3", "Repair and Diagnosis"], ["4", "Labor Times"]] } }
```
`roots` = `[page number, label]` of the top-level tree pages. Server reloads this file when its mtime changes.

### `data/tree.json` (generated)
`{ "manuals": { key: { label, short, roots: [Node] } }, "sub": { key: { "<page>": [Node] } } }`
Node = `{ t: title, p?: pageNumber, c?: [Node] }`. A node with `p` but no `c` may still be a folder: if
`sub[key][p]` exists, that page is itself a tree page ("split tree") and those are its children.
`Manual.children(m, node)` handles both.

### `data/manual.db` (generated, SQLite)
- `pages` – FTS5 virtual table `(m UNINDEXED, p UNINDEXED, title, crumbs, body)`, porter tokenizer. Content pages only.
- `meta` – `(m, p, title, crumbs, kind)`; kind = `doc` | `img` | `tree`.
`crumbs` = breadcrumb path without the first 4 crumbs (Home › Make › Year › Model), joined by " > ".

### Accounts & sessions (`store.py`)
- `data/accounts.json`: `{ "users": { "<name>": { "password": {algo:"scrypt", n, r, p, salt, hash}, "admin": bool, "display", "created", "roles": [roleId] } },
  "roles": { "<roleId>": { "name", "perms": ["manuals.upload"] } } }`. Permissions are listed in `store.PERMISSIONS`; admins have all of them.
  Ready-made roles (`store.DEFAULT_ROLES`): `uploader` = **Manual adder** (`manuals.upload`), `manuals` = **Manual management**
  (`manuals.upload` + `manuals.remove`) and `blackjack` = **Blackjack** (`fun.blackjack`, owner request 36; added once to existing
  accounts.json files too, through `rolesSeeded`). `_seed_roles` adds each one once and records it in `"rolesSeeded": [ids]`, so deleting one sticks;
  an accounts.json from before (no `rolesSeeded`) had only the uploader: its old default name "Manual uploader" becomes "Manual adder" and
  Manual management is added (skipped if a role already has that name). `manuals.remove` is needed to remove a manual **and** to install a
  zip under the id of a manual that's installed (`add_manual.is_installed`; that throws the old copy away). Without it, an upload of an
  installed manual can't be installed (a bulk / LEMON one is `skipped` anyway). Note: `store.DATA` is set by server.py from `GARAGE_DATA`;
  a script that imports store on its own writes to the repo's `data/` unless it sets `store.DATA` first.
  User names: `^[a-z0-9][a-z0-9_.-]{1,31}$` (lower-cased). Passwords ≥ 8 chars.
- `data/sessions.json`: `{ sha256(token): { user, created, expires, seen, info } }`; the cookie `garage_session` holds the raw token
  (HttpOnly, SameSite=Lax, Secure behind https, 30-day sliding expiry). Both files are git-ignored.
- `data/uploads/<id>.zip`: manual zips while they're being uploaded (deleted after install; the folder is cleared on start; git-ignored).
  **Upload jobs** live in memory (`UPLOADS`, last 200): `uploading → checking → ready` (pick a name, Install) `→ queued → installing → done | error`.
  A LEMON download starts as `fetching` (server-side download, `source: "lemon"`) instead of `uploading`.
  A job created with `auto: true` (bulk) goes from `checking` straight to `queued` with `suggest()`'s name, or to **`skipped`** when that manual
  is already installed (`add_manual.is_installed`: registered **and** its folder exists) or another job in flight has the same manual name.
  `suggest(info, taken)` gets the keys of jobs in flight so two new manuals whose names share their first 20 characters don't get the same key
  (that used to overwrite the first). Client (main.js): `uploadManuals(files)` queues and uploads one at a time; `manualJobs.link[id]` → after
  `done`, `linkManualToCars(key)` adds the manual to every car in the garage you can edit where `manualFits(key, manualCrit(car))` (the open
  car through `carChanged`, others with `PUT /api/cars/<id> {manuals}`). Options `mnAuto` / `mnLink` in localStorage.
- **LEMON pass-through** (`/lemon/<path>`, server.py `lemon_*` + `Handler.lemon` / `lemon_get`; owner request 27). The Manuals dialog's
  **Find on LEMON Manuals…** (`toggleLemon()`) opens an iframe on `/lemon/<make>/<year>/` of the open car, in a column right of the
  manuals list and the upload progress (`.modal-card.mn-side` widens the dialog to 1600 px / 88vh, `.mn-split` = `.mn-main` + `#mn-lemon`;
  stacked under the list on phones). The server fetches that page of
  `LEMON` (one request per page the person opens, `LEMON_UA`, ≤ 4 MB, timeout 90 s) and sends it back made safe (`lemon_page`): `<script>`,
  `on…=` attributes and meta refresh removed, root links (`/x`, `https://lemon-manuals.la/x`) rewritten to `/lemon/x` (`lemon_rewrite`, also
  `url(` in their CSS), `.hidden` folders forced open (their tree needs JS), a yellow note on top. Every `/lemon/` answer has `LEMON_CSP`
  (`sandbox allow-forms allow-same-origin allow-popups allow-top-navigation-by-user-activation; script-src 'none'; form-action 'self'`), so
  nothing of theirs can run with Peeg's cookies. Images pass (not SVG); CSS is rewritten; anything else that isn't a zip → "Nothing to show".
  Redirects stay on LEMON or go through `check_link` (public hosts only). A page that ends up off LEMON → "That link leaves LEMON Manuals".
  **The download:** their bundle page is a form (`POST /bundle/<Make>/<Year>/<Model>/`, field `captcha` = the word the person types). The
  frame posts it to `/lemon/bundle/…`; the server forwards the body as is. When the answer starts with `PK\x03\x04` (a zip), `lemon_download`
  makes an upload job (`state: "fetching"`, `source: "lemon"`, `auto: true`, file name from Content-Disposition) and a thread streams it into
  `data/uploads/<id>.zip` (`received` / `size` for the progress bar; Cancel works), then `finish_upload` installs it like a bulk upload. A
  wrong answer comes back as LEMON's own page. The client links a finished `source: "lemon"` job to every car it fits (when `mnLink` is on)
  and polls every 3 s while the frame is open.
  **Limits:** needs `manuals.upload`; only `/bundle/` can be POSTed; `LEMON_BUSY[user]` holds the account's one download (taken under
  `_up_lock` *before* asking LEMON, so quick double clicks start one; a second → 429 note); the POST can't carry `X-Garage` (it's a plain
  form), so it's exempt from that check and needs `same_origin()` instead (Origin = Host, and `Sec-Fetch-Site` same-origin when sent) and a
  body ≤ 8 KB. Never fill in or guess the check word in code, never crawl or prefetch LEMON pages, never loop downloads (AGENTS.md).
- **Presence** (request 50, store.py `note_seen` / `note_edit` / `presence`): `Handler.user()` notes every signed-in request in memory
  (`_active`); **online** = one in the last `ONLINE_SECS` (120; open tabs poll every 8 s while shown). `send_json` notes a successful
  POST / PUT / DELETE as an edit (`Handler.note_edit`: not `/api/auth/`, `/api/fun`, `/api/garage` (which car is open), test messages or
  admin checks; the car from `/api/cars/<id>/…` or `/api/locations/parts/<car>/…`) in `data/presence.json` `{ user: { at, car } }`,
  written at most every 30 s (a timer writes the rest; git-ignored, not in backups). `list_users(detail)` adds `online`, `lastActive`,
  `lastEdit` {at, car, carName}; deleting an account drops its entry.
- `data/logins.json`: sign-in log, `[{ at, user, ok, ip, agent, what: "sign-in"|"setup" }]`, oldest first; entries older than
  `LOGIN_LOG_DAYS` (90) are dropped on each write, at most `LOGIN_LOG_MAX` (5000). Failed tries keep the typed name. Written by
  `store.log_login` from `/api/auth/login` and `/api/auth/setup`; read by `login_log(user, limit, failed_only)` (newest first) and
  `last_logins()`. `list_users(detail=True)` (admins) adds `lastLogin` {at, ip, agent}, `lastSeen` (newest session `seen`) and `groups`.
- `data/site.json`: `{ operator, contact, location, updated }` (`store.SITE_FIELDS`, `get_site` / `save_site`; `updated` = YYYY-MM-DD),
  shown on `/legal.html` through the public `GET /api/legal`. Both files are git-ignored.
- **Permissions** = the account's own `roles` + the `roles` of every group it's in (`store.permissions`). Deleting a role removes it
  from accounts and groups.
- **Invite links** (owner request 37): `accounts.json` › `"invites": { sha256(token): { id (10 hex), by, created, expires (epoch s), roles,
  note, used, usedBy } }`. `store.create_invite(by, roles, days 1-30, note)` → (token, view); the token is only in the link
  `/login.html?invite=<token>` (shown once in Accounts › Invites). `invite_info(token)` / `accept_invite(token, name, password,
  display)` (under `_lock`: checks the link, `create_user`, marks it used, sets its roles). A bad name or password leaves the link usable;
  used / expired / withdrawn → `Denied`. Used and expired links are dropped a month after they expire. Public endpoints throttled per IP
  (`invite:<ip>`, same doubling as sign-in). login.html reads the token, then `history.replaceState`s it out of the address bar.
- **Backups** (`backup.py`, owner request 37): `make()` zips `store.DATA` (JSON files first, under `store._lock`, so they're one consistent
  set; then the files folders) into `GARAGE_BACKUPS` (default `<data>/backups`) as `peeg-YYYY-MM-DD-HHMMSS.zip` (+ `BACKUP.txt`), writing
  `.part` then renaming. Left out: `SKIP_TOP` (backups, uploads, rockauto, partsgeek, removed-cars), `SKIP_FILES` (manual.db*, tree.json,
  sessions.json), `*.tmp/.bak/.part`. `prune()` deletes ones older than `GARAGE_BACKUP_DAYS` (30) but keeps the newest `KEEP_MIN` (3).
  `start()` = daemon thread: 20 s after start, then every 30 min, a backup when the newest is ≥ 23 h 50 min old and accounts exist.
  `GARAGE_BACKUPS=off` disables the thread. `path_of(name)` only accepts `NAME_RE` names (no paths).

### Cars (current layout – one folder per car, shared between accounts)
- `data/cars/<carId>/car.json`: the car fields below **plus** `"owner": "<user>"`, `"shares": [{ "user", "role": "edit"|"view" }]`, `"created"`.
- `data/cars/<carId>/workspace.json`, `inbox.json` (formats below; workspace also has `"rev"` and `"deleted": { id: ISO time }` tombstones).
- `data/users/<user>/garage.json`: just `{ "active": carId, "order": [carIds] }`.
- `data/removed-cars/<carId>-<time>/`: removed cars (kept).
- Access: `store.access(user, car)` → owner / edit / view / None; `store.require(user, carId, need)` raises `Denied`.
  View-only users can read everything but every write is refused (403). Only the owner can share, un-share or remove.
- Car ids are global (`new_car_id`: make+model+yy, `-2`, `-3`…).

### Legacy single-user layout (still read once, by `claim_legacy` at first setup)
### `data/users/<user>/garage.json`
```json
{ "active": "fleetwood94",
  "cars": [{
    "id": "fleetwood94", "name": "1994 Cadillac Fleetwood", "nickname": "",
    "year": 1994, "make": "Cadillac", "model": "Fleetwood", "trim": "Base",
    "engine": "5.7L LT1", "trans": "4L60-E", "vin": "", "mileage": "",
    "manuals": ["v8", "base"],
    "rockauto": "https://www.rockauto.com/en/catalog/cadillac,1994,fleetwood,5.7l+v8,1027381",
    "template": "fleetwood94"  (or "auto": resolved at runtime, §7 Model catalog),
    "body": "" | BODY key (sedan, coupe, conv, hatch3, hatch5, wagon, suv, pickup2, pickup4, van; used with "auto"),
    "shape": { body, drive, engine, config } (optional, from the VIN lookup: NHTSA's body class / drive / engine mapped to our terms),
    "partsgeek": "" (optional override; default derived: https://www.partsgeek.com/catalog/<year>/<make_slug>/<model_slug>),
    "paint": { "body": "#6d1a2a", "roof": "#2b1418", "interior": "#8a6e57", "finish": "metallic",
               "overrides": { "<partId>": "#hex" }, "overrideFinish": { "<partId>": "paint|primer" } }
  }] }
```
Car ids: `^[a-z0-9][a-z0-9_-]{0,40}$`, generated as make+model+2-digit-year (e.g. `hondacivic06`).
(In this legacy layout, removing a car moved its folder to `data/users/<user>/removed-cars/<id>-<timestamp>`.)

### `data/cars/<carId>/workspace.json` (legacy: `data/users/<user>/cars/<carId>/workspace.json`)
```json
{ "version": 1, "seeded": true, "rev": 42, "deleted": { "<recordId>": ISO time },
  "notes": [{ "id", "title", "body" (markdown), "tags": [], "parts": [partId], "pinned": bool, "created", "updated" }],
  "checklists": [{ "id", "title", "part": partId|null, "items": [{ "id", "text", "done" }], "src": { "m", "p" }?, "rank"?: n, "created", "updated" }],
     troubleshooting checklist: + "kind": "diag", "symptom", "root": nodeId, "items": [] and
     "nodes": [{ "id", "type": "test"|"action"|"group"|"cause", "text", "notes", "parent": nodeId|null, "label": text on the line from
                 the parent, "pick": the child picked as the answer (test), "done": bool (action),
                 "checks": [{ "id", "text", "res": ""|"ok"|"bad" }] (group), "via": a check id of the parent group (this box is what that
                 check being bad points to; no via = the group's way on when all are OK), "status": ""|"likely"|"ruled-out"|"found" (cause; "" = auto),
                 "shop": [shoppingItemId] (cause / action: parts and tools; ids no longer on the list are skipped), "part": partId|null (cause / action: car part) }],
  "history": [{ "id", "date": "YYYY-MM-DD", "time": "HH:MM"|"", "end": "YYYY-MM-DD"|"", "mileage": "142310"|"", "title",
                "by": "me|shop|dealer|previous-owner|other", "who": "shop or person name", "kind": "maintenance|repair|upgrade|inspection|project|other",
                "status": "done|in-progress|planned", "cost": "$186.40", "parts": [partId], "notes",
                "log": [{ "at": ISO timestamp, "text" }], "refs": { "checklist"?: id, "projectSummary"?: true }, "project"?: id, "buyer"?: user, "created", "updated" }],
  "shopping": [{ "id", "name", "kind": "part|tool|supply", "part": partId|null, "url", "price" (string like "$14.07"),
                 "qty", "status": "need|ordered|have", "source": "RockAuto|Amazon|Harbor Freight|…", "pn", "notes", "img", "created", "clipped"?,
                 "buyer"?: user }],
  "projects": [{ "id", "title", "goal", "status": "idea|planned|active|blocked|done", "priority": "high|normal|low", "target": "YYYY-MM-DD"|"",
                 "budget": "$400"|"", "parts": [partId], "log": [{ "at", "text" }], "finished": "YYYY-MM-DD"|"", "created", "updated",
                 "manuals": [{ "m": manualKey, "p": page, "title", "added": ISO }], "tools": [{ "id": toolboxId, "name" }], "rank"?: n }] }
```
**Board columns** (request 52, ui/projects.js `pjCols` / `shownCols` / `stName` / `stLike` / `colOf` / `editColumns`): `car.pjCols` =
`[{ id, name, like?, off? }]` in board order, saved with the car record (`carChanged`), so the same for everyone on the car. ids are the
built-in statuses (`PSTATUS`: idea / planned / active / blocked / done) or own ones `c-xxxxxx` with `like` = the built-in open status they
count as (stats on the board, Go to's "in progress"). A project in an own column has that id as `status`. Done can't be hidden (Mark done
and `finished`, Wrapped and `status !== 'done'` checks everywhere stay right). Missing / null = the five as before; `pjCols()` cleans what's
stored and adds any built-in column that's missing. A project whose column is hidden or gone shows in the first shown column with the same
`like` (`colOf`); its status isn't rewritten. New projects get `newCol()`. Hiding / removing a column with projects first moves them
(`setProjectStatus`, logged). Anything that shows a project's status uses `stName`.
**Board order:** `rank` (0, 1, 2… within the board column it was last dragged in) on projects and checklists. Records without one (never
dragged) sort after the ranked ones in the default order (`rk(x)` = rank ?? 1e9). Checklists share one `rank` across the board's groupings,
so a card dragged under Project columns keeps that number under Status columns too.
**Troubleshooting** (`app/js/diag.js`, pure helpers; drawn by `renderDiag` in main.js): a tree kept as a flat `nodes` list with `parent`
pointers. A cause with `parent: null` (not the root) is a suspect not placed in the chart yet; placing it = setting `parent` + `label`.
`edge(c, parent, child)` = on / off / open: test → its `pick`; action → `done` (open otherwise); group → a `via` child follows that check
(bad = on, OK = off), the way on is on when all checks are OK and off when any is bad. `edgeLabel` = the line's text (group: "<check>: bad" /
"All OK"). A cause's shown status (`causeStatus`) is its own `status`, else **ruled out** when a line above it is off (`reach`), else
**likely** when every line above is on; actions never hold `reach` up (checks answered below one mean it was done).
**Moving** (`moveNode(c, id, to)`, used by drag and drop and the Move menu; works on a copy and returns false, changing nothing, when the
result isn't a tree that reaches the root): `under` (hang the box and its subtree under a box; `via` for a group's check; the root is lifted
out first), `line` (into parent → child: the box goes alone when it has ≤ 1 way on, `liftOut` closing the gap behind it; with several ways
on it brings them; causes can't go into a line), `start` (same, above the root; `c.root` changes). `wayOn(c, n)` = children that aren't
causes and have no `via`. `summary(c)` feeds the lists / progress bars (found → 100 %, else ruled out /
causes); `asText(c, parts)` is the history note (`parts(n)` = names of a box's linked shopping items: "(used: …)" after a done action, a "Parts:" line under Found). Diag checklists add nothing to `projectStats` (no `items`); Mark done lists their found causes.
`newDiag()` gives the fields for `ws.addChecklist`; main.js `newTroubleshooting(fields)` opens it, `ckSum(c)` = progress of either kind.
**Projects** don't list their items; checklists, shopping items, notes and history entries carry `"project": projectId` (or null).
Manual pages are the exception: the project keeps them in `manuals` (`toggleProjectManual(pid, {m, p, title})`, `projectsWithPage(m, p)`).
**History money:** the history page's "total spent" = `cost` of entries that are `done` or `in-progress`; `planned` costs are shown apart as an
estimate (board column "est. $…"). The project board's total = sum of `projectStats(id).spent` over all projects.
**Who spent what:** `buyer` (account name) on shopping items and history entries. `Workspace(car, me)` knows the signed-in account:
`updateShop` sets `buyer = me` when an item first goes to ordered/have without one, `addShop` likewise, `addHistory` defaults it to `me`
(not for previous-owner jobs). `projectStats(pid).spentBy` = `[[buyer, amount]]` for the same money as `spent`. The pickers and the
splits only show while the car is shared (`carPeople()` = owner + shares, empty otherwise); an item with no buyer counts as "Not marked".
UI state that isn't shared lives in localStorage (`garage:` prefix): `histView` (timeline | board), `pjExp` (expanded checklists/notes on
project pages), `tabs:<carId>`, `pp`, `left`, `theme` …
Progress = checklist steps done + shopping items `have`, over the total; spent = shopping not `need` + linked history costs, except the
wrap-up entry made by Mark done (`refs.projectSummary`), which repeats the parts total. Deleting a project un-links its items (kept).
The client PUTs the whole document (debounced 600 ms). Server writes atomically and keeps one `.bak`.
A note is linked to a part if `parts` contains it **or** its body contains `[[part:<id>`.
**Note bodies** (request 53) stay GitHub Markdown, plus: `> [!info|tip|warn|danger]` callouts, `<https://…>` alone between blank lines =
a link card (YouTube = a player), `![caption](/api/cars/<car>/files/<id>)` = a picture in the car's files (pasted / dropped), `[name.pdf](/api/cars/<car>/files/<id>)`
= a PDF. `stripMd` (main.js) turns those into plain words for previews.
**Owner request 37 additions** to the workspace (all merged like the others: `COLLECTIONS` in store.py and workspace.js):
```json
  "schedule": [{ "id", "title", "miles": n|"", "months": n|"", "part": partId|null, "notes", "start": { "date", "mileage" }|null, "created", "updated",
                 "season"?: { "winter": "MM-DD", "summer": "MM-DD", "on": "winter"|"summer"|null, "at": ISO (when "on" was picked) } }],
  "photos":   [{ "id", "file", "thumb", "view" (file ids in files/), "name", "caption", "by", "created", "updated",
                 one of: "part": partId | "note": noteId | "checklist": id + "step": stepId }],
  "trash":    [{ "id": "t-<record id>", "kind": collection, "rec": {copy of the record}, "at", "by", "updated", "links"? (projects: the
                 item ids per PROJECT_LINKS, relinked on restore) }]
  history entries: + "sched": [scheduleId] (counts as done for those items), "recall"?: campaign id
```
**Maintenance** (main.js `schedStatus(x)`): last done = the newest *done* history entry with the id in `sched` (date + mileage), else
`start`; next due = last + miles / months; **overdue** when past either, **soon** within max(300 mi, 10 % of miles) or 30 days, **unknown**
before anything is logged. Odometer = `car.mileage`.
**Winter / summer tires** (request 51, an item with `season`; `seasonStatus` / `seasonNow` / `tiresOn` in ui/maint.js, `_season_status` /
`season_now` / `tires_on` in notify.py: keep them in step). History entries that log a swap carry `"tires": "winter"|"summer"` (the set put
on; draft field `tires` in `openHistory`, and Discord's Mark done sets it + the title "Switched to … tires"). The set on = the newest done
entry for the item with `tires`, unless `season.on` was picked later (`at` vs the entry's `created`). The wanted set = the last of the
winter / summer dates that has passed (default Nov 1 / Apr 15, `SEASON_DEF`). Wrong set on → late since that date (overdue; `dueDate` =
that date), else due on the next date (soon within 30 days); no set known → unknown ("Pick which set is on"). Status carries `tires: true`,
`on` and `put` (the set to put on next); last done = logged swaps only. Shopping items made by Order more carry `"more": <item id>`.
**RockAuto orders** (request 52, ui/orders.js; in `COLLECTIONS`, `TRASHABLE`, `ACTIVITY_KINDS`):
```json
  "orders": [{ "id", "store": "RockAuto", "title": "RockAuto order #<number>" (activity / trash), "number", "date", "status": "ordered|shipped|delivered|returned|cancelled",
               "items": [{ "id", "brand", "pn", "name", "qty", "price", "car"?, "cat"? (RockAuto's car / group headings), "core"?, "alt"? ({#…} numbers),
                           "shop"?: shopping item id, "pkg"?: the tracking number it ships under }], "subtotal", "shipping", "tax", "total",
               "tracking": [{ "carrier": UPS|FedEx|USPS|OnTrac|DHL, "number", "st"?: "delivered", "at"?: YYYY-MM-DD }],
               "notes", "text" (what was read, ≤ 20k chars), "by", "created", "updated" }]
```
`parseOrder(text)` (one line per part with prices / qty / line total, tab-separated cells, or one value per line; brand = leading capitals
before the part number; car headings `1994 CADILLAC …`, RockAuto group names, money lines Subtotal / Shipping / Tax / Total, `Core`,
tracking numbers near "track" or UPS 1Z…; lines with money it can't place → `unread`, shown in the form). Files: `fileTexts` (.eml →
`emlTexts`: HTML and plain parts decoded from base64 / quoted-printable; .html → `htmlText`: cells → tabs; PDF / pictures →
`readDocument` from scan.js); a paste with `text/html` on the clipboard uses `htmlText` too; `parseBest` keeps the reading with the most
parts. Lines go on the list with `putOnList` (a shopping item with the same normalised part number that no order line claims is marked
instead; new ones get `source` RockAuto, `url` = RockAuto's part-number search, `bought` = the order date, `notes` "RockAuto order #…",
a suggested car part, the picked project). `followStatus`: ordered / shipped → linked items `need` → `ordered`; delivered → `have`; never
back to `need`; returned / cancelled leave them. Money: the shopping items carry it (spending report, list totals); an order's total /
shipping / tax are only shown on the order (`orderTotal`). Reading an order whose number is already there updates it (`mergeRead`: lines
with the same part # (or the same name when there's none) are updated and keep their id / link / package, new ones are added, the rest
kept; the form says how many were kept).
**Packages** (request 52 follow-up): `trackingIn(lines, number)` = `[{ carrier, number, line }]` (UPS 1Z…; 12 / 15 / 20-22 digit,
`XX…US` and OnTrac `C/D` + 14 numbers on or after a line matching `CARRIER_LINE`). `assignPkgs(lines, items, tracks)`: an item's line =
the first line with its part # as a token; numbers above the first part → each part goes to the number above it (the order page), else
to the number below it (shipping emails); every number below every part → can't tell (''). One number → the parts the text names, or
all. `parseOrder` sets `pkg`; `packagesFrom(text, items)` / `readShipping(o, texts)` / `mergeRead(o, …, shipOnly)` do it for an order
that's already here (Paste shipping info on the card; Add an order with the same number; a paste with numbers but no parts and no known
number → `attach`: pick the order). A line's package = `pkg` when it's one of the order's numbers, else the only number (`pkgOfLine`).
`packages(o)` → `[{ t, items, done }]` (done = `st` or the order is delivered). `setDelivered(id, number, on)`: the package's linked
items → `have`; all packages in and every line in one → the order `delivered` (+ `followStatus`); un-marking a delivered order's
package → `shipped` (items stay). The order's status select set to Delivered marks every package (`markAll`); the form keeps `st` / `at`
by number. New tracking numbers on an Ordered order make it Shipped. The **Tracking** menu (`trackMenu`, `.trk-pop`, fixed under the
button, closes on Esc / a click outside): packages not done of orders that aren't returned / cancelled, on-the-way orders with no number
(Paste shipping info → that card, `t.ordPaste`), packages that came in the last 14 days; Track = the carrier's page (`trackUrl`), copy,
Mark delivered. `t.ordFocus` scrolls to and flashes a card (`[data-oid]`). Icons `truck`, `copy` in `I`.
**Live tracking** (`track.py`; module docstring has the rules). The site's UPS / FedEx keys (`_cred`): `GARAGE_UPS_ID` / `_SECRET`,
`GARAGE_FEDEX_ID` / `_SECRET` from the environment if set, else `data/tracking-config.json` = `{ ups|fedex: { id, box (sealed secret),
last4, test, set, by } }` from Accounts › Package tracking (`admin_view` / `admin_set`, which asks for a token with the keys first and
refuses ones the carrier turns down / `admin_drop`; `test` = the carrier's test server, `SANDBOX`). Sealing (`_master`): `GARAGE_SECRET_KEY`
(≥ 16) else `data/secret.key`, made once by the server (`_file_secret`, random, mode 600; in backup.py `SKIP_FILES`), so a restored
backup on a new server shows the keys as `lost`. Where a number goes (`_route`): UPS (1Z… or carrier UPS) → UPS's
Tracking API when it has keys (OAuth client credentials, Basic auth, `GET /api/track/v1/details/<n>` with
`transId` / `transactionSrc`; `parse_ups`: status type D / I / M / X…, out for delivery / pick-up from the description, deliveryDate DEL /
RDD / SDD); FedEx → the Track API (OAuth form body, `POST /track/v1/trackingnumbers`, 30 a request,
`parse_fedex`: latestStatusDetail.derivedCode DL / OD / HL / DE…, dateAndTimes ACTUAL_DELIVERY / ESTIMATED_DELIVERY, scanEvents); a token is
kept until it expires and made again once on a 401. Everything else (and UPS / FedEx while those aren't set) → **Ship24 with a person's
own key**: `data/users/<user>/track-key.json` = `{ box (seal(): HMAC-SHA256 stream + MAC), last4, added }`
(git-ignored; `key_of`, `set_key` checks the key with `GET /trackers?page=1&limit=1` first, `drop_key`, `key_view` for the dialog;
`lost` = it can't be opened since the secret changed). Who pays for a new tracker (`_payers`): the people who added the orders with that
number (`o.by`), the person looking, the car's owner, the shares; a key is skipped while `quotaOut` this month, or for a day after it was
turned down (`hard`). A tracker is read again only with the key that made it (`rec.who`); if that key is gone, the next payer starts one.
`data/tracking.json` = `{ n: { number: { src: ups|fedex|ship24, who, tid, ms (pending / info_received / in_transit / out_for_delivery /
failed_attempt / available_for_pickup / delivered / exception), text, where, at, eta, done (delivered date), events [≤ 25], checked, made,
error } }, keys: { user: { err, hard, hardAt, quotaOut: "YYYY-MM", used: { "YYYY-MM": n } } }, state: { errs: { ups|fedex: { err, at } },
lastRun } }` (git-ignored; a cache of the services' answers). `numbers_of(car)` = numbers on orders that are ordered / shipped / delivered
(`done` = marked delivered in Peeg, `fresh` = order ≤ `MAX_AGE_DAYS` 60, `by`). `refresh(numbers, force, viewer, people)`: Ship24 with no
tracker of this key → `POST /trackers/track` (one of that person's month; only fresh), else `GET /trackers/<tid>/results` (free; a 404 makes
it again); UPS / FedEx have no quota (old orders too); skipped while younger than `STALE` (25 min; Refresh: `FORCE_GAP` 60 s) or once
`done`. A refused key / no plan / 429 / 5xx / no network stops that source or key for the pass (`_stops`; Ship24 errors go on the key,
UPS / FedEx ones in `state.errs`); `quota_limit_reached` marks the key `quotaOut` and its old trackers go on. The `start()` thread runs
`run()` every `GARAGE_TRACK_HOURS` (2) for every car with the car's people as payers (drops answers unused for 150 days).
`view()` → `{ on, ups, fedex, ship24 (you have a key), ship24People, keysReady, hours, busy, err, needKey, quotaOut, n }`; `needKey` = a
package on the way that only Ship24 could follow and nobody it could use has a key (the Tracking menu's Link yours line).
**Money counted once** (request 52 follow-up): a history entry may have `"shop": [shopping item id]` (items used in the job) and
`"shopIn": bool` (default true: the typed `cost` includes them). `jobMoney(e, shopping, seen)` (workspace.js) → `{ cost, parts (linked
items not "need"), total (shopIn: max(cost, parts), else cost + parts), extra (total − parts), items (not in `seen` yet), counted }`.
Used by `projectStats` (the project's items, then each job's `extra` + its items not counted yet), the history page (sum of `counted`,
"who spent what" = `[e.buyer, extra]` + each item's buyer), its board columns, `serviceRecordHtml`, `spendItems` (jobs add `extra`, the
items come in as shopping), `jobCostText(e)` (a job's cost as shown) and `wrapped._job_extra` (a Python copy). The form's From your list
(`#hshop`: chips + a select with Suggested (same car part / project), Have it / ordered, To buy; items already in another job are left
out) and the "counted once" line under it; cards show `shopLine(e)`; shopping rows `jobNote` (Used in: → `openHistory({ focus })`).
Client (ui/orders.js): `TRK` + `checkTracking(force)` (on car open from `switchCar`, the orders page if older than 10 min, the Tracking
menu if older than 2 min, window focus after 15 min; re-asks every 4 s while `busy`), `applyLive()` → `setDelivered(…, r.done)` for
packages the carrier says came (editors only; not one with `st: 'open'` = the person un-marked it), `liveHtml(t, full)` (`.trk-live
.ms-<milestone>`, `details.trk-ev` with every update on the card). Menu header: checked … ago + Refresh (`I.repeat`); errors in `.trk-err`.
**Picking** (request 52 follow-up): the form's `select[data-fpick]` per line: "" = automatic (`autoLabel`: keep the link / same part # /
new item, or "Not on the list" while Put the parts on the list is off), `new`, `none` (unlink), or a shopping item id (`pickOpts`: Best
guesses by `likeness` = same part # or shared name words, then To buy / Ordered / Have it; `pickable` leaves out items another order line
claims). Kept on the line as `pick` until saved; the save handles picks first (`linkItem`: the item goes to ordered / have like the order,
gets the part # if it had none), then the automatic ones, and drops `pick`. Saved orders: `select[data-pick=<line>]` next to Link / Put
on the list. The form's attribute differs on purpose: the card binds `select[data-pick]` inside itself, and the edit form sits in the card.
**Trash** (workspace.js): `delete*()` first `_trash(kind, rec)`; `restore(tid)` puts a copy back with a fresh `updated` (newer than its
tombstone, so `store._undelete` lifts the tombstone on save), deletes `deleted[rec.id]` and tombstones the trash entry; `forget(tid)` /
`purgeTrash()` (entries older than `TRASH_DAYS`, run when a car is opened, not for view-only) take entries out; main.js `dropTrashFiles`
then deletes their files (history `docs`, a photo's files, photos of a note / checklist via `ws.dropPhotos`). Until then nothing is deleted
from `files/`, so Undo / Restore get everything back.
**Owner request 38 additions:**
```json
  car.specs:  { "<key>": { "v": "5 qt 5W-30", "src"?: { "m", "p", "title" }, "label"?: text (own rows, keys "c-xxxx") } }
              preset keys (specs.js SPECS): oil, oilCap, coolant, atf, tire, psi, lug, plugs, oilFilter, airFilter, fuelFilter, cabin, headlamp, wipers
  "fuel": [{ "id", "date", "mileage", "gallons", "cost" (total, "$41.20"; price per gallon is worked out), "full": bool, "station", "notes", "by", "created", "updated" }]
  shopping items: + "bought": "YYYY-MM-DD" (set when the status leaves need, cleared when it goes back; dates spending), "shelf": bool,
                  "loc": where it's kept, "fitted": "" | "YYYY-MM-DD"
  troubleshooting checklists: + "codes": ["P0300"] (made from Trouble codes)
```
**Request 40** adds to shopping items `"place"` (location id), `"bin"` (bin id in it) and `"fits"` ([car id]: other cars it fits). The
older `shelf` / typed `loc` still count as "put somewhere" (`is_spare` / `onShelf`); the conversion turned typed places into bins.
`fuel` is in `COLLECTIONS` (store.py + workspace.js), `TRASHABLE` and `ACTIVITY_KINDS` (title "Fill-up 12.5 gal at 142850 mi",
`_act_title`). Specs are saved with the car record (`carChanged()` → `saveCar`; `update_car` keeps any field). The shelf is not a
collection: on the shelf = `status: have`, not a tool, not `fitted`, and `shelf` or `loc` (`onShelf`). Recent trouble codes per car in
localStorage `tcRecent:<carId>`.
**Recalls** on the car record: `car.recalls = { <NHTSA campaign>: { st: "done"|"na", at, by, entry?: historyId } }` (no entry = open).
**Activity** (`data/cars/<carId>/activity.json`, store.py): `[{ at, t (epoch, internal), user, kind, action: added|changed|deleted|restored,
id, title, detail, n }]`, oldest first, last `ACTIVITY_MAX` (500). `put_workspace` diffs the saved document against the one before
(`workspace_changes`: by id + `updated`, for `ACTIVITY_KINDS`; "restored" = it was in the old trash; `detail` = "3 of 7 steps done" /
the new status) and `log_activity` appends, folding a "changed" into the same person's entry for the same record within
`ACTIVITY_MERGE` (30 min; `n` counts the saves). Never fails a save.
**Offline** (owner request 37): workspace.js keeps the document in localStorage `peeg:pending:<carId>` (`{ rev, doc, at, by }`) from every
`changed()` until a save gets through. A save that can't reach the server → status `offline` (kept); `load()` with a pending copy from
the same account adopts it and saves it (from its old `rev`, so the server merges); the poll and the `online` event retry. A workspace
answer with `X-Peeg-Cache: 1` (from sw.js) → status `offline`. Car details (`saveCar`) likewise in `peeg:pending:car:<id>`
(`flushCarPending`). `clearOffline()` (sign-out; login.html clears the caches too) removes both and the sw cache.
**Request 45 additions** (both in `COLLECTIONS`, `TRASHABLE`, `ACTIVITY_KINDS`):
```json
  "glovebox": [{ "id", "kind": "radio|key|wheellock|alarm|paint|warranty|roadside|insurance|howto|other", "title", "value", "notes" (a how-to's
                 steps, one per line), "secret": bool (dots on screen only), "by", "created", "updated" }]
  "quotes":   [{ "id", "title", "shop", "date", "mileage", "rate" ($/h, optional), "text" (the pasted / scanned estimate),
                 "lines": [{ "id", "text", "price": n|null, "hours": n|null, "decision": ""|"do"|"later"|"skip" }], "by", "created", "updated" }]
  photos: + "glove": entryId (a glovebox entry's photos; dropped with it when it leaves the trash)
  photos: + "project": projectId (request 58; the same for a project; carshare.py sends them along only with the projects)
```
**Request 54 additions:**
```json
  car.torque: { "<partId>": [{ "id", "what", "v" ("38 N·m (28 lb ft)"), "src"?: { "m", "p", "title" } }] }   (saved with the car, like specs)
  shopping items: + "receipt": { "id", "thumb", "view", "name" } (file ids of a scanned store receipt; shared by the items read from it)
```
**Note history** (`store.record_note_versions`, called by `put_workspace`; never fails a save): `data/cars/<car>/note-history.json` =
`{ noteId: [{ id (12 hex), at, t (epoch), user, title, body }] }`, oldest first. A save by the same person within `NOTE_HIST_MERGE` (600 s)
updates their last version (one per sitting), except when the note goes back to an older version (Restore: the replaced one is kept); the
first change also keeps the note as it was before (`user ""`); at most `NOTE_HIST_MAX` (40) per note, bodies over 400k characters aren't
kept; notes that are neither live nor in the trash lose their history. `note_history` → newest first with `words` / `chars`, `note_version`.
**Calendar feed** (`calfeed.py`, module docstring): `data/calendars.json` = `{ user: { token (32 random bytes, url-safe), made, cars: [id] |
null (every car they can open), kinds: [maint, projects, jobs, deliveries] } }` (git-ignored, in backups; `notify.forget`-style cleanup on
account delete). Events (all-day): maintenance with a due date from `notify.status` (overdue → on today, "Was due …"), tire swaps, open
projects' `target`, planned jobs' `date`, deliveries with a carrier `eta` from tracking.json. RFC 5545 text escaping and 75-byte folding.
**Receipts** (`ui/receipts.js`): `parseReceipt(text)` → `{ store (STORES), date, items: [{ name, pn, qty, price (each), total, off?, core? }],
subtotal, tax, total }`: a price at the end of a line (a tax flag after it is fine), `N @ x.xx` on the line or the next one (a name line
with no price waits for it), a part number / SKU at the start (4+ digits, or letters + 3 digits) or end, discount / negative lines taken
off the item above, core charges kept apart, totals / payment lines skipped. `guess` = the open list item with the same part number or
most name words in common. The trash drops a receipt's files when the last item using it leaves (`dropTrashFiles`, `stillUsed`).
**Hand over** (`carshare.py`, module docstring): the zip = `peeg-car.json` (`{ format: "peeg-car", version: 1, exported, car: CAR_KEEP fields,
kinds, workspace, files: { id: { name, type, size } } }`), `record.html` (`serviceRecordHtml` from the browser, picture links pointed at
`files/`), `README.txt`, `files/<id>.<ext>` (the files the chosen collections mention). `PEOPLE` keys (buyer, by, owners…) go unless kept;
`PLACES` (place, bin, loc, shelf) and project `tools` always go; the glovebox, quotes and orders only when ticked, photos only of what
goes along. Import: a new car for the importer (never the old owner / shares), files only with good ids that sniff as photos / PDFs (≤ 40
MB), note pictures pointed at the new car id, then `put_workspace` (so history / activity / imports run as usual).
**Request 55 additions** (`wear` is in `COLLECTIONS`, `TRASHABLE`, `ACTIVITY_KINDS` and carshare's `KINDS`):
```json
  "wear": [{ "id", "kind": "pads|tires|rotors", "set"?: "winter|summer", "date", "mileage", "v": { "fl", "fr", "rl", "rr" } (mm; tread in 32nds),
             "fresh"?: true (new ones just went on: resets the axles measured in that entry), "notes", "title", "by", "created", "updated" }]
  car.wearLimits: { "<kind>": { "f", "r" } }   (defaults in ui/wear.js: pads 3 mm, rear drum shoes 1.6, tread 4/32, rotors none)
  shopping items: + "core": { "amt": "$22.00", "st": "owed|back|kept|none", "at" }, "store": where it was bought,
                  "warranty": { "life": true | "months": n | "days": n | "until": "YYYY-MM-DD", "miles"?, "odo"? (odometer when bought) }
  fuel / history / wear: + "odoWas": the car's mileage before this entry raised it (deleting it puts that back)
```
`matchLines(lines, { date, skip })` (ui/match.js) pairs lines and list items best score first, one item per line at most: same part number,
else shared words after `lineWords` spells receipt shorthand out. Things already in hand only match by name when bought close to the date.
`coreOf(s)` still reads the older `+ $40.00 core charge` note. **Odometer rule** (`odoWarn`, `notify.odo_jump`): more than 3,000 mi + 150 a
day since the last dated reading (100 days when there's none) above it, or below an earlier one.
**Request 57 additions:**
```json
  glovebox: + "expires": "YYYY-MM-DD" (any entry; kinds registration and inspection are new)
  shopping items: + "fitJob": history id (the finished job that marked it fitted; "" once somebody changed `fitted` by hand)
```
**Typed numbers**: `moneyOf` / `milesOf` (num.js) and `store.money_of` / `miles_of` take the **first** number in the text (`$40-60` = 40,
`$89 (was $120)` = 89, `142,850.5` = 142850). Nothing else parses money or mileage.
**Fitted**: `fittedOn(s, history)` (workspace.js) = `locations.fitted_on`: the item's own `fitted`, else the date of a *done* job it's
linked to (unless `fitJob` is "" = decided by hand). `_fitLinked(was, job)` writes it when a job is saved, deleted or restored.
**Expiry** (`paperStatus` in ui/glovebox.js = `notify.paper_status`): overdue when past, soon within 30 days. They go through the same Discord
code as maintenance (`notify._items` = `_sched` + `papers`; ids in the same `watch` lists); **Renewed** opens a form for the new date
(`renew`), and a message never holds the entry's value. Calendar kind `papers`; `known` in calendars.json = the kinds that existed when the
person last picked, so a new kind starts on.
**Rough dates** (`roughDate` / `milesPerDay` in ui/odo.js = `notify.rough_date` / `pace`): miles left ÷ miles a day over about the last year
(≥ 30 days of readings), from the day of the current reading; nothing beyond `ROUGH_MAX` (1095 days). Only shown, never used for due / overdue.
**Store run without a signal**: ticks wait in localStorage `garage:storerun:<user>` and go out at the next start or `online` event
(`sendStoreRun`). For the car that's open they go through `ws.updateShop` like any other edit.
**Saving (request 58)**: one save at a time (`Workspace.save` / `Toolbox.save` wait for the one on its way). If something was edited while a
save was away and the server merged it, the merged copy is **not** taken: ours stays with its old `rev`, and the next save merges again. A
newer copy is written **into** the records that are already there (`into()` in workspace.js, rows matched by `id`), because open pages hold on
to them (`c.items.push(…)` on a checklist): never replace `ws.data` or its records with new objects. A copy with a lower `rev` than ours is
ignored (the service worker's, on a slow connection). `Toolbox.dirty` = something isn't on the server yet: nothing is loaded over it.
The quote checks themselves aren't stored: `checkLine(line, quote)` works them out on every draw (§7).
**Peeg Wrapped** (`wrapped.py`) stores nothing: `compute(user, year, tz)` reads the workspaces of `store.cars_for(user)` and their
`activity.json`. Jobs (`history` done, dated in the year), projects (`finished`), notes / checklists (`created`), troubleshooting causes
found count on every car the person can open; money (`cost` of jobs, shopping `price × qty` by `bought`) and fill-ups only when they're
the person's (`buyer` / `by`, or no name on a car they own). Miles = highest − lowest odometer in the year's jobs + fill-ups, per car. Best
MPG = a copy of `fuelRows` (`_fuel_rows`). Activity entries by the person (`t`, shifted by the browser's `getTimezoneOffset`) give the
busiest month / day / hour and the latest save (counting past midnight until 5 am as late). `persona()` picks one of `PERSONAS`.
`current_year()` = the year in December, the year before in January, from `FIRST` (2027); `GARAGE_WRAPPED_TODAY=YYYY-MM-DD` fakes today.

### Toolbox: `data/users/<user>/toolbox.json` (per account, shared by all of that person's cars)
```json
{ "rev": 12, "deleted": { id: ISO },
  "tools": [{ "id", "name", "brand", "pn", "price": "$42.99", "url", "img", "source", "notes", "acquired": "YYYY-MM-DD",
              "from": null | { "car", "carName", "shop": shoppingItemId, "project": projectId|null, "projectTitle" }, "created", "updated" }] }
```
Since request 40 a tool also has `"loc"` (location id; empty = its owner's garage) and `"bin"`, and **sharing goes by location** (§5
Locations). The older fields below still work for whatever the conversion left in them (people a whole toolbox was shared with); the UI
only shows them as "Also shared with" ✕ on a tool. `kind: "part"` entries were marked `gone` by the conversion and aren't made any more.
Older sharing: `"shareAll": [user]` (accounts that see the whole toolbox, including later tools), a tool's `"shares": [user]` (can see) and
`"coowners": [user]` (can edit). `shares` / `shareAll` may also hold `"group:<groupId>"` (everyone in that group; only groups the owner is
in are kept). Entries may have `"kind": "tool" | "part"` (no kind = tool) and `"keptAt": "" | "floats" | <account>` (whose garage it's in).
**Parts** (`kind: "part"`) are only ever sent to their co-owners (never through `shares` / `shareAll` / groups) and are left out of every tool
list and hint on the client (`toolbox.tools`, `all`, `coOwned`, `seeOnly`, `owned()`); `toolbox.parts` lists yours + co-owned ones. `put_toolbox` cleans the whole document (`_clean_toolbox_doc`: unknown fields dropped, text capped, links
http(s) only via `safe_link`, share lists = real accounts only, not yourself; a non-object doc → 400 "bad toolbox"). `get_toolbox` skips
malformed entries when reading, so one bad file can't break `shared_tools` for everybody (it used to: HTTP 502 for every account). `GET /api/toolbox` adds `"shared": [tool + "owner"]` = other people's tools you can see
(`store.shared_tools`: scans every account's toolbox.json); it is never stored (`put_toolbox` drops it). Tools you co-own come with
`"co": true`, and `"groups": [groupId]` = the groups (both of you in them) it's shared into; the group share lapses when either leaves. **Co-owners** edit with `PUT /api/toolbox/co/<owner>/<toolId>` `{fields}` (only `store.CO_FIELDS`: name, brand, pn, price, url,
img, notes, acquired; sets `updated` + `updatedBy`, bumps the owner's rev) or `{leave: true}`; the tool stays in the owner's file, so only the
owner can delete it or change `shares` / `coowners`. Client: `toolbox.coOwned`, `toolbox.coUpdate(owner, id, fields, leave)`; `all` = own,
then co-owned, then see-only. `/api/toolbox/rev` also returns
`shared` (a hash of those tools' ids + updated stamps) so a change by the owner is picked up on window focus. Shared tools are read-only.
Saved like a workspace (`store.put_toolbox`: `{rev, doc}` → `{rev, merged}`, same `merge()` with collection `tools`). Client: `app/js/toolbox.js`
(`Toolbox`: `load`, `refresh` on window focus, `add/update/remove`, `owned(name)` = the tool whose name has every meaningful word of `name`,
`importBought(car, shopping, projects, me)`, `all` = own + shared, `tool(id)` finds both, `sharedWith(t)`, `setShareAll(users)`).
**Import:** shopping items with `kind: "tool"` and status `ordered` or `have` become tools in the toolbox of the item's `buyer` (or, with no
buyer, the car's owner), with the fixed id `shop-<carId>-<shopId>` (so a removed one isn't imported again: its tombstone stays in `deleted`).
If the buyer is changed to someone else, the imported tool gets `"gone": true` (hidden, not tombstoned) and comes back if the buyer is
changed back. Runs on any car you can open, when it loads and on every workspace change/remote update (`importTools()` in main.js).
**Owned together:** a shopping item may have `"owners": [user]` (who owns it with the buyer) and `"place"` (a location). Only Tools are
imported (with `coowners = owners`, `loc` = `place`); a spare part stays on the list and its owners see it through `locations.parts_for`.
The item's values are copied again only when they change on the list (`from.sync` = JSON of the last copied `[owners, place]`), so a tool
moved in the toolbox stays where it was put; `loc` / `bin` are only set when `place` isn't empty.
**Server side too:** the client import only writes the signed-in person's own toolbox, so a buyer who never opened the car never got the
item (and their co-owners never saw it). `store.put_workspace` therefore runs `sync_bought(car, ws, skip=saver)` after every save:
`import_bought()` (a Python copy of `importBought`; keep the two in step, `from.sync` is the same JSON text) for the car's owner and each
share, except the saver, whose browser does it. Changing an item's buyer while it has `owners` keeps the old buyer as an owner
(`Workspace.updateShop`).

### Fun stuff: `data/users/<user>/fun.json` (`fun.py`, owner request 36)
**The hourly 100 (request 58):** with less than `AUTO_BELOW` (1,000, a bet on the table counted in) it comes in by itself, from there on it's
claimed by hand. No timer runs on the server: `_auto()` adds what came due whenever the file is read (`low` = since when they're under the
line; hours before that don't count), and the answer's `collected` says how much that was. The page asks again when its countdown ends.

`{ "balance": int, "lastClaim": epoch s, "stats": { hands, wins, losses, pushes, blackjacks, best }, "game": null | { "shoe": [card],
"dealer": [card], "hands": [{ cards, bet, done, doubled?, split?, result?, win? }], "cur", "over", "net" } }`; a card is rank + suit
(`"TS"` = ten of spades). Missing file = 1000 (`START`). Deleted with the account (`delete_user` removes `data/users/<user>/`).
**Play money only**: nothing buys, sells or cashes out funnybucks (AGENTS.md); `legal.html` says so under Disclaimers.
Everything needs `fun.blackjack` (`Handler.need`). `public(user)` = what the client gets: balance, `claimIn` (seconds), stats and the round
with the hole card as `"??"` and no shoe until it's over. `claim(user)`: +100 (`CLAIM`) when `lastClaim` is ≥ 3600 s ago (no stacking of
missed hours), else 403 "not yet…". `act(user, action, bet)` under `store._lock`: `deal` (bet = whole number 1…balance, taken off the
balance at once; the 6-deck shoe from `secrets.SystemRandom` is kept between rounds and replaced below 78 cards; an immediate player
blackjack or a dealer blackjack under an ace / ten settles the round), `hit` (21 or bust ends the hand), `stand`, `double` (bet again,
one card), `split` (one pair by rank, tens count as one rank, once; split aces get one card each; 21 after a split isn't a blackjack).
`_can()` lists the allowed actions for the current hand; anything else → 403. `_finish()`: the dealer draws to 17 and stands on soft 17
(skipped when every hand is bust or a blackjack settled it); blackjack pays 3:2 (rounded down), win 1:1, push returns the bet. Stats count
each hand; `best` = best round net.
**Leaderboard** `board()`: every account with `fun.blackjack` (`store.permissions`: own roles, group roles, admins), each as `{ user,
display, balance, hands, wins, winPct }` (`winPct` = wins / hands × 100, one decimal, null with no hands; a file that doesn't exist yet
reads as 1000 and nothing played), sorted by balance, then win %, then name. Sent as `board` with every `/api/fun*` answer.

### Groups: `data/groups.json`
**Since request 40 groups are admin-only bundles of roles** (`/api/groups` POST / PUT / DELETE need admin; Accounts › Groups); the
conversion turned each group that had tools shared into it into a location. The rest below describes the store functions, which are
unchanged.
`{ "groups": { id (10 hex): { id, name, owner, members: [user], created, roles?: [roleId] } } }` (store.py: `groups_for`, `create_group`,
`update_group`, `delete_group`, `all_groups` and `admin_save_group` for admins; `delete_user` takes the account out of its groups).
`roles` (set by admins only) give every member those permissions, so a group with roles can only change members through an admin
(`update_group` refuses others with 403); renaming, leaving and deleting work as before. The owner is always a member. Any member can add people or rename;
only the owner (or an admin) can take people out or delete; anyone can leave (the next member becomes owner; an empty group is deleted).
Client: `toolbox.groups` (loaded with the toolbox and on refresh; `shared_tools_sig` covers group changes), `group(id)`.

### Discord reminders: `data/notify.json` (`notify.py`, owner request 41)
`{ config: { channel, channelName, guild, base (site address for Open in Peeg), lastRun: { at, sent, errors } }, users: { account: { id
(Discord user id), name, username, linked, mode: off|dm|thread, cars: [carId] | null (null = the cars they own), thread, error, errorAt,
pauseUntil } }, sent: { "account|car|item": { st: soon|overdue, key, at (epoch), msg, ch } }, snooze: { "account|car|item": "YYYY-MM-DD" } }`.
Secrets are **only** environment variables (`env()`): `GARAGE_DISCORD_TOKEN`, `_APP_ID`, `_PUBLIC_KEY`, `_CLIENT_SECRET`. Test overrides:
`GARAGE_DISCORD_API` (instead of https://discord.com/api/v10; also skips the gateway login), `GARAGE_DISCORD_AUTHORIZE` (the OAuth page).
- **Due:** `status(item, ws, car)` is a Python copy of `schedStatus` (ui/maint.js): newest done history entry with the item in `sched`, else
  `start`; JS-style month overflow (`_add_months`); soon = within max(300 mi, 10 %) or 30 days. **Keep the two in step.** `_key(s)` = the
  last-done entry / date / mileage, so a new Log done starts the cycle again.
- **Check** (`run()`, the `start()` thread every 15 min between `GARAGE_REMINDER_HOURS`, default 9-21 local; admins: Check everyone's
  maintenance now): for each linked person with a mode, their cars (`_cars_of`: the chosen ones they can still open), each schedule item
  that's soon / overdue and not snoozed: send unless the same key was already sent at that state (overdue after soon is sent; overdue is
  repeated after `WEEK`); at most `PER_RUN` (10) per person per check; network calls happen outside `store._lock`. A failure records
  `error` and pauses that person an hour (`pauseUntil`). Items that are fine again drop their `sent` record.
- **Delivery** (`_deliver`): DM = `POST /users/@me/channels` then a message; thread = `POST /channels/<channel>/threads` (type 12 private,
  not invitable, archive after a week) + `PUT …/thread-members/<id>` the first time, kept in `users[].thread`; an archived thread
  (50083) is unarchived, a deleted one (404 / 10003) is made again. Thread messages start with `<@id>` and `allowed_mentions` only allows
  that user. `message()` = content + embed (car, state, due text, every, last done, notes) + buttons `pg:d:<car>:<item>` (Mark done),
  `pg:s:<car>:<item>` (Snooze a week) and a link button (only for https `base`). `_identify_once`: Discord wants a bot to have logged in on
  its gateway once before it sends messages, so the first send after a start opens the gateway websocket (a minimal stdlib client),
  Identifies (intents 0), waits for READY and closes.
- **Buttons** (`interaction(raw, signature, timestamp)`): `ed25519.verify(public key, timestamp + body, signature)` or 401 (Discord also
  sends bad signatures when you save the endpoint URL to check that). PING → `{type: 1}`. The Discord user → Peeg account (`_user_by_discord`);
  unknown / no access → an ephemeral answer (flags 64). Snooze → `snooze()` (+7 days, clears `sent` so it comes again after) and edits the
  message (type 7: the note added, Mark done / Snooze taken off, the link kept). Mark done → a modal (type 9, `pg:dm:…`, odometer prefilled
  with the car's mileage, notes); its submit (type 5) → `log_done()`: a history entry like the app's Log done (`kind: maintenance`,
  `sched: [item]`, `buyer`, `log: Marked done from Discord`) written like `patch_part` does (rev + 1, activity logged, open tabs merge it
  on their next poll) and the car's `mileage` raised. View-only people can snooze but not mark done.
- **Link Discord** (`link_url` / `link_finish`): a random `state` (10 min, in memory, tied to the signed-in account), redirect URI
  `<origin>/api/discord/callback` (origin from Host + X-Forwarded-Proto), scope `identify`; the code is exchanged, `/users/@me` read, the
  token revoked. One Discord account per Peeg account. Default mode: thread when a channel is set, else DM; items: every one on the cars
  you own (`_seed_watch`).
- **Which items** (request 43): `users[].watch = { carId: [item id] }`, per person. `run()` sends only those (on cars the person can still
  open; an unticked item's `sent` record is dropped, so ticking it again starts afresh). Someone without a `watch` (linked before request
  43) gets one made from `cars` (null = the cars they own) with every item on them (`_seed_watch`, from `me`, `run`, the watch calls and
  `link_finish`); `cars` isn't used for anything else now. `watch_view(user, car)` → `{ setUp, linked, mode, on }` for the Maintenance page;
  `set_watch(user, car, {item, on, draft?} | {all})`: a newly ticked item gets a confirmation (`_confirm`: when it's next due, or "overdue
  right now … the first reminder comes with the next check", or "hasn't been logged yet"; several at once = one message), only when the
  person's mode is dm / thread (off: the tick is kept, nothing sent). `draft` = the form's values for an item the app hasn't saved yet
  (`_draft`); ids not in the schedule are dropped on the next change. `example(user, car, {item, draft?})` sends `message(…, example=True)`:
  "Example reminder", shown as due soon when nothing is due, Mark done / Snooze with `disabled` and `pg:x:<n>` ids, nothing recorded.
- **Mileage check-in** (request 55): `odo: { carId: { mi, since, asked } }` = the odometer last seen, since when, and when it was last asked
  for; `users[].checkin` false = off (missing = on). `_run_checkins` (end of `run()`): for each person with a mode, on cars they **own** with
  a mileage-based item in their `watch`: `since` moves when `car.mileage` changes or a newer reading was logged (`_readings`: fill-ups,
  jobs, wear); after `CHECKIN` (30 days) → `checkin_message` with `pg:o:<car>` (opens the form `pg:om:<car>`), `pg:on:<car>` (Hasn't
  moved). `set_odo` writes `car.mileage` and bumps the workspace rev so open tabs run `syncMileage`. `odo_jump` also guards fill-ups and
  Mark done.
- **Shared threads** (request 44): `cars: { carId: { on, by, at, thread, members: [Discord id], error, errorAt, pauseUntil } }`.
  `set_shared(user, car, on)` (`PUT /api/notify/shared`; owner / edit, linked, an alerts channel): on → a hello in the thread tagging
  everyone in it; off → a note and `PATCH archived: true` (the thread id is kept, so on again reuses it). Turning it on drops the people's
  own `sent` records for the car, turning it off drops the shared ones, so whatever is due is said once more in the new place. Members
  (`_members`): everyone who can open the car (`_car_people`: owner, then shares), has linked Discord and mode dm / thread.
  `_shared_post(car, want, payload)` brings the thread's members up to date first (`_sync_members`: PUT / DELETE thread-members, opens an
  archived thread, forgets a deleted one) and makes the thread with everyone in it when there's none (`_post_in_thread`, the same loop as
  `_thread_post`). `run()` skips such cars in each person's pass; `_run_shared` sends one message per due item tagging the members with
  that item in their `watch` (`message(…, mention=[ids], shared=True)`: Snooze is `pg:z:<car>:<item>` → `snooze(…, shared=True)` =
  `snooze["@car|item"]`, editors only); an item nobody has on isn't sent. A failure sets the car's `error` and pauses it an hour.
  Confirmations / examples for that car go in the shared thread (`_send_to(…, car)`, "the car's shared thread"). `watch_view` and `me`
  carry `shared` (`_shared_view`: on, can, channel, by, made, people [{user, name, linked, on, me}], error); `admin_view.shared` lists them.
  A new alerts channel clears every shared thread too.
- **Patch notes** (request 43): `patches.json` in the repo root (copied into the image) = `[{ id, date, text }]`, newest first.
  `post_patches(force)` (from `_loop` every pass, before the hours check; no network when nothing is waiting): the notes above
  `config.patchLast`, oldest first, or only the newest when `patchLast` is unset / unknown. Channel = `config.patchChannel` (admin, Patch
  notes channel ID → `patchAuto: false`), else found with `GET /users/@me/guilds` + `/guilds/<id>/channels` by name `peeg_patches` /
  `peeg-patches` (text or announcement) and remembered (`patchAuto: true`; a 404 forgets it). Plain `content`, no mentions. A failure sets
  `patchError` + `patchTry` and waits an hour (Post it now = `force`). `POST /api/admin/notify/patch`.
- Deleting an account (`DELETE /api/admin/users/<name>`) calls `notify.forget`.
- **Fuel threads** (request 42): `users[].fuel` (on), `fuelCars` ([carId] | null = the cars you own; only cars you can edit count,
  `_fuel_cars`), `fuelThread`, `fuelMsg` (the panel message), `fuelError`; `config.fuelChannel` / `fuelChannelName` (empty → the alerts
  channel, `_fuel_channel`), `config.keptOpen` (date of the last keep-open pass). `save_me({fuel, fuelCars})` → `fuel_panel(user)`: edits
  the panel message (PATCH) or posts a new one through `_thread_post(user, rec, "fuelThread", channel, "fuel", …)` (the same make /
  unarchive / remake loop as the maintenance thread; the first post pings the person). Buttons: `pg:f:<car>` → a modal (`pg:fm:<car>`;
  inputs `odo` (required, placeholder = last fill-up), `gal`, `cost` (a total, or per gallon when it ends in `/gal`, `per gal`, `a gal`),
  `full` (prefilled "yes"; anything starting with n = partial), `notes`) → `log_fill()` (a `ws.fuel` entry like the app's: `date` today,
  `mileage`, `gallons`, `cost` "$49.12", `full`, `notes`, `by`; written with `_write_ws` = rev + 1 + activity; raises `car.mileage`). An
  odometer below the newest fill-up's is refused (it would land in the past; the app asks instead). The answer (type 4, visible in the
  thread) has miles since the last fill-up and MPG from `fuel_rows()` (a copy of `fuelRows`, ui/fuel.js: keep the two in step), plus
  `pg:fu:<car>:<fillId>:<odometer before>` (Undo → `undo_fill`: the entry goes to `ws.trash` + a tombstone like `deleteFill`, and the
  odometer goes back when the fill-up was what raised it) and the car buttons again (`_car_rows`, ≤ 5 rows). `keep_open()` (from
  `_loop`, once a day): GET each fuel thread, PATCH `archived: false` when Discord archived it, make it again (with its panel) when it's
  gone. Changing the fuel channel (admin) clears everyone's fuel thread and posts new panels in the new channel.

### Locations: `data/locations.json` (`locations.py`, owner request 40)
`{ "locations": { id (10 hex): { id, name, kind: home|shop|storage|other, owner: user|null, members: [user], bins: [{ id (8 hex), name }],
home: user|null (that person's own garage), created, createdBy, updated } }, "migrated": 1 }`. Rules (module docstring):
- `home_of(user)` makes each person's garage the first time it's needed; it can't be deleted, and its person can't leave or be taken out.
- `create`: anyone; a non-admin up to `LOC_MAX` (5) made by them (`made_by`, homes not counted). `owned: false` → no owner.
- `update`: any member renames, changes the kind, bins (`_bins`: new bins get an id, ≤ 40) and adds people. Taking people out: the owner or
  an admin when there's an owner, any member when there isn't. Only the owner / an admin changes the owner (must be a member). `leave`:
  anyone but the home's person; the owner leaving makes it ownerless; the last one out deletes it.
- `delete`: owner or admin (any member when ownerless); not a home. Things kept there fall back to private (a tool whose `loc` no longer
  exists counts as its owner's garage).
- `view(loc, user)` adds `member`, `own` (it's your garage), `canRemove`, `canDelete` for the UI.
**Who sees what:** `store.shared_tools` adds a tool when its location (`loc`, else the owner's home) has you as a member (`at` = that
location). Spare parts: `parts_for(user)` walks every car: a spare (`is_spare`) shows if you can open the car, co-own it (`owners`) or are
in its `place`; bought-but-unsorted ones (`_loose`) and ones fitted in the last 60 days show to people who can edit the car or co-own them.
Each comes with `state` (spare / loose / fitted), `can` (`edit` = can edit the car or co-owns it; `bin` = only a member of its location:
may only change the bin; `view`), `typed` (an old typed place) and `alsoFits` (`fits` cars you can see, then cars whose shopping part
numbers / history text / specs contain its part number, ≥ 4 characters: `_car_text`). `parts_sig` / `sig` go into `shared_tools_sig`, so
the toolbox poll picks up changes.
**Moving:** `patch_part(user, car, sid, {place, bin, fitted, fits})` writes the car's workspace (rev + 1, activity logged): full rights for
editors / co-owners (a `place` must be one of your locations), `bin` only for other members. `place_tool(user, owner, tid, {loc, bin})`
is how a co-owner (anywhere of theirs) or another member (bins only) moves someone else's tool; owners just save their toolbox.
**Conversion** (`migrate()`, run by `server.main()` before serving, once: the `migrated` flag): every account gets its garage, and people a
whole toolbox was shared with become members of it; each group with tools shared into it becomes a location with the group's people;
tools go to: "floats" → a location for the owner + co-owners ("Shared: …"), kept at someone → that person's garage, shared into a group →
that group's location, shared with people → a "Shared with …" location for them, else the owner's garage. `shareAll` people stay in the
tool's `shares` so nobody loses sight of anything. Toolbox `kind: "part"` entries are marked `gone`; their shopping items get `place` from
the same rules (floats / kept at / the car owner's garage), a typed `loc` becomes a bin there, `shelf: true`, and `keptAt` / `loc` go.
Shopping tool items get `place` = where their imported tool went (and `from.sync` updated so the import doesn't move it back). Prints
"Moved tool and part sharing to locations" when there was something to move. Tested in `tests/test_locations.py`.
**Projects and money:** `project.tools` holds refs `{id, name, owner}` to toolbox tools (yours or shared with you; name + owner are kept for
people the car is shared with, who may not see that toolbox). They add nothing to `projectStats` – the tool was already paid for. A tool bought *for* the project is a shopping item linked to
it, so it's counted in `spent` like any part, and also shows in the project's Tools section and in the toolbox ("bought for <project>").

### Service report files: `data/cars/<carId>/files/`
`<16 hex>.<ext>` + `index.json` (`{ id: { id, name, type, size, created, by } }`). Types are sniffed from the first bytes (JPEG, PNG, WebP,
GIF, HEIC, PDF; anything else → 400), max 40 MB (`store.FILE_MAX`). History entries reference them in
`"docs": [{ "id", "thumb" (preview JPEG file id | null), "view" (JPEG copy of a HEIC photo | null; opened instead of the original), "name", "type", "size", "pages", "text" (read text, ≤ 60k chars, editable),
"scanned": ISO, "note", "kind"?: "photo" }]`. `kind: "photo"` = a job / part photo from the form's Add photos (no `text` / `pages`
/ `scanned`, has `added`; made with `preparePhoto()` in scan.js: preview + HEIC copy, no OCR); no kind = a scanned report. The text lives in the workspace (so search and sync need nothing new); that's why `body_json` allows 32 MB.
**Reading** is in the browser (`app/js/scan.js`; the server stays stdlib-only and the NAS does no OCR): `readDocument(file, report)` → PDF
text layer per page via pdf.js 4.10.38 (with `standard_fonts/` + `cmaps/` from the CDN), pages with < 40 characters of text are rendered
and OCR'd with Tesseract.js 5.1.1 (`eng` 4.0.0_best_int) at 300 dpi; photos are scaled (up or down) to 3200 px on the long side;
max 20 pages. Before OCR, `binarize()` makes the picture black on white with a **local** threshold (ink = darker than the ~60 px
neighbourhood mean by 25; integral image), which copes with shadows, folds and stains. OCR turned out to be touchy: on a real
photographed invoice, a threshold window one pixel wider garbled a whole line. So when Tesseract's confidence on the cleaned-up page is
< 70 % (or it found < 40 letters) the plain picture is read too and the more confident reading wins (one pass for good photos); HEIC / HEIF photos (`isHeic()`: `ftyp`
brand from the first bytes) use the browser's own decoder if it has one (Safari), else heic-to 1.6.7 (libheif in a worker, ~3 MB, loaded
only for a HEIC file; LGPL, used unmodified from the CDN), and get a JPEG copy (≤ 4096 px) because other browsers can't show HEIC; the card
opens the copy and its text panel links the original. Returns `{pages, thumb (480 px JPEG), copy (JPEG | null), kind, note}`.
`parseReport(text, carParts())` → `{title, date, end, time, mileage, who, by, kind, cost, notes, parts}`:
- Lines of small print (`BOILER`: warranty, authorization, lien, refunds…) are dropped first.
- The invoice's own job list: numbered jobs (`1 - Remove & Replace …`) and `Labor:` / `Part:` / `Sublet:` / fee lines (an item needs a
  description; "Parts $214.50" alone is a summary). `cleanDesc()` keeps words / part numbers up to where OCR noise starts (two non-word
  tokens in a row) and drops trailing prices and, on a line in normal case, trailing ALL-CAPS scraps (a stain read as "ERE" / "CONE";
  known abbreviations in `ABBR` stay); `lineAmount()` takes the last $ amount (a missing point, "$17500", is read as $175.00).
  Without such a list: lines with work verbs (`WORK`), also cleaned. Title = the numbered jobs, else `JOBS` labels, else the first work line.
- who: a known chain, else the header line (first 18) with the best score: shop words (`BIZ`: Auto, Service, Repair, Import…) × 2 +
  company suffix (Inc., LLC…) + share of real words; text after a second column is cut (`COLUMN`: Invoice, Service Advisor, Date…).
  Service advisor / writer / technician go in the notes' first line with the invoice / RO number.
- cost: grand / invoice total first, then total due, then a plain total, and balance / amount due last; never $0.00 (a paid invoice's
  balance due). Notes end with "Subtotal · Tax · Total · Paid" (Paid: "PAID", "Completed Transactions", payment auth, or balance due $0.00).
- date: completed / posted / invoice date first; end = date (an invoice is for finished work); time = Time-In / drop-off / check-in.
- parts: names and manual terms found in the job / item / work lines only (not the small print or recommendations); a word several of the
  car's parts share counts 1 / (how many share it); a part on the other side ("rear …" when only "front" is mentioned) is skipped;
  only matches at least half as strong as the best, top 4.
main.js: `uploadFile`, `scanFiles(files, status)` (upload original → read → upload preview → doc), `addPhotos(files, status)` (same
without reading), `storeExtras` (uploads the preview / HEIC copy), `dropFiles(docs)`, `historyHit(e, q)`
(every word in title / shop / notes / parts / doc text), `markText`, `docSnippet`, `docLinks`. `historyForm` keeps files of the saved entry
until Save (removed ones deleted then) and deletes files added in this form on Cancel; deleting an entry deletes its files.
Abandoning a form by closing the tab leaves its new files on disk (harmless; not listed anywhere).

### `…/<carId>/inbox.json`
Array of items POSTed by the clipper. The app polls every 5 s (and on window focus), adds them to `shopping`,
then `DELETE /api/cars/<id>/inbox?ids=a,b`. (Separate file so the app's whole-document save can't overwrite clips.)

---

### `…/<carId>/activity.json`
Who changed what (above, under the workspace).

## 6. HTTP API (`server.py`)

| Method | Path | Notes |
|---|---|---|
| GET | `/` , `/js/*`, `/css/*`, `/clip.html` | static from `app/` (sent with `Cache-Control: no-cache`) |
| GET | `/manifest.json`, `/sw.js`, `/icons/*` | public (Chrome fetches the manifest without cookies) |
| GET | `/m/<manualKey>/<path>` | raw files of an extracted manual (images, original pages) |
| GET | `/data/tree.json` | manual trees |
| GET | `/api/me` | `{ user, admin, perms: [...], login, wrapped }` (`wrapped` = the year whose Peeg Wrapped is out, else null) |
| GET | `/api/overview` | every car you can open: `{ cars: [{ id, name, nickname, role, mileage, due, buy, est, way, projects, jobs }] }` (`overview.view`) |
| POST | `/api/storerun/<car>/<itemId>` | edit: tick an item bought (or back to need), with the price paid (`overview.tick`) |
| GET | `/api/wrapped?year=&tz=&preview=` | Peeg Wrapped for you (`wrapped.compute`); 403 unless that year is out (`preview=1`: admins, any year) |
| GET | `/api/manuals` | registry labels `{ key: { label, short, name } }`; `name` = the LEMON folder name (last part of `dir`), used to match manuals to cars |
| GET | `/api/health` | public `{ ok: true }` (Docker health check) |
| POST | `/api/cars` | create car (body = car fields); returns car with new id; becomes active; you are the owner |
| DELETE | `/api/cars/<id>` | owner: remove car (moved to `data/removed-cars/<id>-<time>/`, dropped from every garage) |
| GET | `/api/cars/<id>/workspace` | per-car workspace (+ `role`) |
| GET/POST/DELETE | `/api/cars/<id>/inbox` | clipper inbox |
| GET | `/api/search?q=&ms=v8,base&limit=` | FTS search; prefix-matched AND of words; dedupes by (m,title,snippet) |
| GET | `/api/page?m=&p=` | `{ title, crumbs, html, tree }` – main content with links rewritten (`data-page="m:p"`, assets → `/m/…`) |
| GET | `/api/labor?m=&p=` | parsed labor rows `{ job, hrs, skill, notes }` (handles both manual formats) |
| GET | `/api/partsinfo?q=&ms=` | OEM rows from "Parts Information" pages `{ component, part, mfr, oem, price, notes, m, p }` |
| GET | `/api/rockauto/types?car=<id>&q=` | matching part types for that car's catalog (builds + caches catalog on first use, ~20 s) |
| GET | `/api/rockauto/list?car=<id>&url=` | listings for a part-type URL (must start with the car's catalog URL) |
| GET | `/api/rockauto/partnum?q=` | RockAuto part-number search |
| GET | `/api/rockauto/vehicle?year=&make=&model=` | engine options → catalog URLs (used by Add car / Car settings) |
| GET | `/api/partsgeek/types?car=<id>&q=` | matching PartsGeek part types for the car (catalog cached 30 days in `data/partsgeek/<year>_<make>_<model>.json`) |
| GET | `/api/partsgeek/list?car=<id>&url=` | PartsGeek listings (url must be under the car's PartsGeek catalog) |
| GET | `/api/compare?car=<id>&q=` | best part type + listings from RockAuto and PartsGeek in parallel: `{ rockauto: { types, chosen, items }, partsgeek: {…} }` |
| GET | `/api/vehicle/vin?vin=` | NHTSA vPIC decode (17 chars, no I/O/Q; cached 30 days in memory): `{ vin, year, make, model, trim, engine, trans, bodyClass, driveType, shape: {body, drive, engine, config} }`; 404 when NHTSA doesn't know it, 502 when it can't be reached |
| GET | `/lib/npm/<pkg>@<ver>/<path>`, `/lib/fonts.css?family=…`, `/lib/gstatic/<path>` | public: the browser libraries and fonts (`libs.py`; packages in `libs.LIBS` only; `Cache-Control: immutable`, fonts.css a day); 404 for anything else, 502 when the first fetch fails |
| GET | `/cal/<token>.ics` | public (the token is the key): your calendar feed (`text/calendar`), 404 once the link is made again / turned off |
| GET / POST / PUT / DELETE | `/api/calendar` | your calendar feed: `{ on, link, made, pick, kinds, cars, upcoming }` / make a (new) link / `{ kinds?, cars? }` / turn off |
| GET | `/api/cars/<id>/notes/<noteId>/history[/<versionId>]` | view: `{ versions: [{ id, at, user, title, words, chars }] }` newest first / one version with its `body` (404 "no such version") |
| POST | `/api/cars/<id>/export` | edit: `{ kinds, people, record }` → the car's zip (attachment; `carshare.export_zip`) |
| POST | `/api/cars/import` | raw zip (≤ 2 GB, streamed to `data/uploads/`) → a new car of yours (`carshare.import_zip`); 400 with the reason |
| GET | `/api/unfurl?url=` | a link card for notes (request 53): `{ url, site, title, desc, img, icon, video (YouTube id), blocked? }` or `{ error }`; public addresses only (`fetch_page`), not the stores in `NO_FETCH` (`blocked`), YouTube through its oEmbed; kept 6 h in memory (`UNFURL`, ≤ 400) |
| GET | `/api/link?car=<id>&url=` | what a pasted product link is: `{ name, mfr, pn, price, img, notes, source, kind, type: {cat, name}, choices?: [listings], blocked?, note?, error? }` (`link_info()`) |

**Auth model:** everything except `/login.html`, `/legal.html`, `/api/legal`, `/css/*`, `/js/*`, `/manifest.json`, `/sw.js`, `/icons/*`, `/api/health` and `/api/auth/*` requires a signed-in session
(pages redirect to `/login.html?next=…`, APIs return 401). Every POST/PUT/DELETE must send `X-Garage: 1` (CSRF guard; the
front end's `window.fetch` wrapper in main.js adds it). The one exception is `POST /lemon/bundle/…` (a plain form in the LEMON frame), which
is checked with `same_origin()` instead, and `POST /api/discord/interactions` (Discord's button clicks: no session, checked by its Ed25519
signature). Directory listings are disabled; manual files under `/m/` are protected.

**Security headers and limits** (`Handler.end_headers`, owner request 29):
- App pages get `Content-Security-Policy` = `app_csp()`: scripts only from Peeg (the libraries too, under `/lib/` since request 54) and the inline
  `<script>` blocks of `app/*.html` (hashed at run time, recomputed when a page changes). Inline `on…=` handlers, `javascript:` links and
  injected `<script>`s can't run, so a missed `esc()` can't become XSS. **A new library (or version) must be added to `libs.LIBS`** (and loaded from `/lib/npm/…`), or the
  browser refuses it (a CSP error in the console). Don't add inline handlers in app pages; bind them in JS.
- Frames: only Peeg's own pages and `https://www.youtube-nocookie.com` (the note page's YouTube player, request 53).
- `/m/…` (raw manual files: someone else's HTML / SVG) get `MANUAL_CSP` (`sandbox`, no scripts). `/lemon/` sends `LEMON_CSP`. Stored car
  files (sniffed images / PDFs only) get no CSP, just `nosniff`.
- Manual pages shown in the app and rendered markdown go through `cleanHtml()` (DOMPurify; a strict fallback strips scripts / handlers when
  the CDN didn't load). Every workspace value in HTML goes through `esc()`, ids and enum fields (`by`, `status`, `kind`) too: a person a car
  is shared with can save anything through the API.
- `http_get` (RockAuto / PartsGeek / NHTSA lookups) only fetches `https` on `FETCH_HOSTS`, redirects included; a car's `partsgeek` override
  must start with `https://www.partsgeek.com/catalog/`. Pasted links (`fetch_page`) use `_link_opener`, which checks the address it actually
  connected to (`_public_peer`), so DNS rebinding can't reach the NAS either.
- Behind the tunnel (`X-Forwarded-Proto: http`) GET / HEAD are redirected to https and anything else gets 403; with `https`,
  `Strict-Transport-Security: max-age=31536000`. No proxy header (localhost, `http://<NAS-IP>:8765`) → unchanged. `GARAGE_ALLOW_HTTP=1` turns
  the redirect off.
- Sign-in limits: per address (`CF-Connecting-IP`, else the socket address; X-Forwarded-For is ignored) and per name. The per-name limit is
  skipped for an address the account signed in from before (`store.known_ip`, from the sign-in log), so guessing a friend's password can't
  lock them out. Connections idle for 120 s are dropped (`Handler.timeout`); a negative Content-Length is a 400.
- `GET /api/manuals/uploads` lists your own jobs (all of them for admins).
- **What gets saved is checked on the way in** (request 56): `store.clean_workspace` (collections must be lists, else 400; wrong kinds of
  values in the known list / object / text fields are emptied) and `store.clean_car`; `too_deep` refuses JSON nested past 60. The server walks
  every car for other people's spare parts, calendars and reminders, so one bad record used to be everyone's error. A new list or object
  field in a record goes in `REC_LISTS` / `REC_DICTS` (`REC_ROWS` / `REC_NAMES` for what's in the list).
- Calendar feed text can't end its line (`calfeed._esc`, `_uid`), dates outside 1950-2150 are skipped, a car that fails is left out.
- `/lib/` (public): only the one stylesheet the pages use (`libs.FONTS`; change it together with the `<link>`s, a test checks) and the font
  files in it; another package file that isn't kept yet is only fetched for a signed-in browser.
- `is_public` also refuses IPv6 addresses that wrap a private IPv4 one (6to4, Teredo, NAT64). Changing your password is throttled per account.
- `/m/` is recognised after decoding (`/%6d/…` too), and a manual's files must be inside its own folder.
- A failed import takes its half-made car away again (`store.forget_new_car`).

| Method | Path | Notes |
|---|---|---|
| GET | `/api/auth/status` | public: `{ setup, user, admin, legacyCars }` |
| POST | `/api/auth/setup` | public, only while there are no accounts: `{ code, user, password }` → first admin, claims legacy garage |
| POST | `/api/auth/login` / `/api/auth/logout` | `{ user, password }`; throttled per IP and per name |
| POST | `/api/auth/password` | `{ old, new }` (signs out other sessions) |
| GET/POST | `/api/admin/users` | admin: list (with `lastLogin`, `lastSeen`, `groups`, `online`, `lastActive`, `lastEdit`) / create `{ user, password, admin }` |
| PUT/DELETE | `/api/admin/users/<name>` | admin: `{ password?, admin? }` / delete (their cars go to the admin) |
| GET | `/api/users` | names of all accounts (for the Share picker) |
| GET/PUT | `/api/toolbox` | the signed-in person's toolbox + `shared` (tools others share with them, each with `owner`) / `{ rev, doc }` → `{ rev, merged }` |
| GET | `/api/toolbox/rev` | `{ rev, shared }`: own revision + a hash of the shared tools (checked on window focus) |
| GET/POST | `/api/admin/roles` | admin: `{ roles: [{ id, name, perms }], permissions: { key: label } }` / create `{ name, perms }` |
| PUT/DELETE | `/api/admin/roles/<id>` | admin: rename / change perms; delete (removed from every account and group) |
| GET | `/api/admin/logins?user=&failed=1&limit=` | admin: sign-in log, newest first (default 300, max 2000) |
| GET/POST | `/api/admin/groups` | admin: every group (with `roles`) / create `{ name, members, roles, owner? }` |
| PUT | `/api/admin/groups/<id>` | admin: `{ name?, members?, roles?, owner? }` → the group |
| PUT | `/api/admin/site` | admin: `{ operator, contact, location, updated }` |
| GET/POST | `/api/admin/backups` | admin: `{ folder, keepDays, backups: [{ name, size, made }], running, error, off }` / back up now (background thread; poll for `running`) |
| GET | `/api/admin/backups/<peeg-….zip>` | admin: download one (attachment) |
| GET/POST | `/api/admin/invites` | admin: list (no tokens) / make one `{ roles, days, note }` → `{ invite, link }` (the link is only in this answer) |
| DELETE | `/api/admin/invites/<id>` | admin: withdraw / take off the list |
| GET | `/api/auth/invite?t=` | public, throttled: `{ ok, by, expires }` or 404 |
| POST | `/api/auth/invite` | public, throttled: `{ token, user, password, display }` → makes the account, signs it in |
| GET | `/api/cars/<id>/activity?limit=` | view: newest first (default 100, max 500) |
| GET | `/api/cars/<id>/recalls` | view: `{ recalls: [{ id, date, component, summary, consequence, remedy, notes, maker, parkIt, parkOutside }], query: { year, make, model } }` from `api.nhtsa.gov/recalls/recallsByVehicle` (cached a day; a model with a space that finds nothing is retried with its first word); 400 without year / make / model, 502 when NHTSA fails |
| GET | `/api/legal` | public: the site details for the privacy page |
| GET/POST | `/api/manuals/uploads` | `manuals.upload`: list upload jobs / start one `{ name, size, auto? }` → job (`auto`: install with the suggested name as soon as it's checked, or `skipped`) |
| PUT | `/api/manuals/uploads/<id>?offset=N` | raw bytes of the next chunk (≤ 64 MB; client sends 8 MB); 409 + `received` if out of order; after the last byte the zip is checked → state `ready` with `info` + `suggest` |
| POST | `/api/manuals/uploads/<id>/install` | `{ label, short, key? }` → background unpack + index; poll the list (`queued` → `installing` → `done`/`error`); over an installed manual's id also needs `manuals.remove` |
| DELETE | `/api/manuals/uploads/<id>` | cancel / dismiss |
| DELETE | `/api/manuals/<key>` | `manuals.remove`: unregister, drop from index, delete files |
| GET | `/lemon/<path>` | `manuals.upload`: that page of LEMON Manuals made safe (§5 LEMON pass-through); a zip behind a link becomes a download job |
| POST | `/lemon/bundle/<path>` | `manuals.upload`, same-origin, ≤ 8 KB form (no `X-Garage`): LEMON's download form → `fetching` job + "Downloading to Peeg" page; 429 while one is running |
| GET | `/api/garage` | `{ active, cars: [car + role] }` (own + shared) |
| PUT | `/api/garage` | `{ active, order }` |
| GET/PUT | `/api/cars/<id>` | car (+ role) / update fields (edit+; owner/shares/id ignored) |
| PUT | `/api/cars/<id>/shares` | owner: `{ shares: [{ user, role }] }` |
| POST | `/api/cars/<id>/leave` | stop seeing a car shared with you |
| GET | `/api/cars/<id>/rev` | current workspace revision (polled every 8 s) |
| PUT | `/api/cars/<id>/workspace` | `{ rev, doc }` → `{ rev, merged }`; `merged` is the merged doc when someone else saved since `rev` |
| POST | `/api/cars/<id>/files?name=` | edit+: raw body (photo / PDF, ≤ 40 MB) → `{ id, name, type, size, created, by }` |
| GET / DELETE | `/api/cars/<id>/files/<fileId>` | view+: the file (`Cache-Control: private, immutable`, inline) / edit+: delete it |
| PUT | `/api/toolbox/co/<owner>/<toolId>` | co-owner: `{ fields }` → the updated tool, or `{ leave: true }` |
| GET / POST | `/api/groups` | groups you're in / `{ name, members }` → new group (you're its owner) |
| GET | `/api/fun` | `fun.blackjack`: `{ balance, claimIn, claim, stats, game, board }` (game: `dealer` with `"??"` for the hole card while live, `hands` with `value`, `soft`, `bet`, `result`, `win`, `can` [actions], `cur`, `over`, `net`, `left`) |
| POST | `/api/fun/claim` | `fun.blackjack`: +100 once an hour → same as GET; 403 with the time left otherwise |
| POST | `/api/fun/blackjack` | `fun.blackjack`: `{ action: deal \| hit \| stand \| double \| split, bet? }` → same as GET; 403 for an action that isn't allowed now, 400 for a bad bet |
| PUT / DELETE | `/api/groups/<id>` | **admin** since request 40: `{ name?, members? }` or `{ leave: true }` → `{ group }` (null once empty) / delete (POST `/api/groups` is admin-only too) |
| GET / PUT | `/api/notify` | your Discord reminder settings `{ ready, linked, mode, thread, error, channel, cars, watch: [{id, name, role, total, items: [title]}], hours, fuel }` / `{ mode?, fuel?, fuelCars? }` |
| POST | `/api/notify/test` | send yourself a test message → `{ ok, where }` (400 with Discord's reason) |
| GET / PUT | `/api/notify/watch` | `?car=` → `{ setUp, linked, mode, on: [item id] }` / `{ car, item, on, draft? }` or `{ car, all }` → `{ on, mode, sent, error }` (request 43) |
| POST | `/api/notify/example` | `{ car, item, draft? }` → `{ ok, where }`: that item's reminder as an example |
| PUT | `/api/notify/shared` | `{ car, on }` → `{ on, sent, error }`: the car's shared thread (request 44; owner / edit) |
| GET | `/api/tracking?car=` | view: `{ on, ups, fedex, ship24, ship24People, keysReady, hours, busy, err, needKey, quotaOut, n: { number: { src, ms, text, where, at, eta, done, events, error, checked } } }`; asks UPS / FedEx / Ship24 in the background for stale numbers (`track.view`) |
| GET / PUT / DELETE | `/api/admin/tracking` | admin: `{ secretFrom: env\|file, ready, people (Ship24 keys linked), ups\|fedex: { on, from: env\|site\|"", id, last4, test, set, by, lost, err } }` / `{ src, id, secret (empty = keep), test }` (checked with the carrier first; 400 with the reason) / `?src=` forget them |
| GET / PUT / DELETE | `/api/tracking/key` | your own Ship24 key: `{ ready, has, last4, added, lost, used, free, quotaOut, err, ups, fedex }` / `{ key }` (checked with Ship24, then stored sealed; 400 with the reason) / unlink |
| POST | `/api/tracking/refresh` | `{ car }` → the same, asking again for every number on the way that wasn't checked in the last minute |
| POST | `/api/admin/notify/patch` | admin: post the waiting patch notes now → `{ posted, …admin view }` |
| DELETE | `/api/notify/link` | unlink your Discord account |
| GET | `/api/discord/link` | 302 to Discord's sign-in (Link Discord) |
| GET | `/api/discord/callback` | Discord's OAuth return → 302 to `/?discord=linked&name=` / `cancelled` / `error&msg=` (main.js shows a toast and opens Notifications) |
| POST | `/api/discord/interactions` | **public, Ed25519-signed by Discord**: PING, Mark done / Snooze clicks, the Mark done pop-up |
| GET / PUT | `/api/admin/notify` | admin: setup state, URLs to paste, linked people / `{ channel, base }` (the channel is checked with the bot token) |
| POST | `/api/admin/notify/run`, `/api/admin/notify/check` | admin: check everyone's maintenance now → `{ sent, errors }` / is the token good, can it see the channel |
| GET | `/api/locations` | `{ locations: [view], parts: [spare part], limit: 5 \| null (admins), made }` (request 40, §5 Locations) |
| POST | `/api/locations` | `{ name, kind, members, owned }` → the new location; 403 past the limit |
| PUT | `/api/locations/<id>` | member: `{ name?, kind?, bins?, members?, owner?, leave? }` → `{ location }` (null once empty); 403 when taking people out without the right |
| DELETE | `/api/locations/<id>` | owner / admin (any member when ownerless; never a home) |
| PUT | `/api/locations/parts/<car>/<shopId>` | `{ place?, bin?, fitted?, fits? }` → `{ rev }` (`patch_part`) |
| PUT | `/api/locations/tool/<owner>/<toolId>` | co-owner `{ loc?, bin? }`, other members `{ bin }` → the tool (`place_tool`) |

---

## 7. Frontend internals

### Module map (owner request 38)
`main.js` was ~5,500 lines; it's now the core (~1,900) and every page lives in `app/js/ui/<name>.js`: accounts, activity, checklists,
codes, finder, fuel, fun, garagemode, history, jobsheet, maint, manuals, notes, noteeditor (the note page's editor, request 53), pages (manual reader), photos, projects, recalls, records,
shelf, shopping (shopping page + `partPicker` + pasted links + clipper), orders (RockAuto orders, request 52), specs, spending, toolbox, tracking (Package tracking dialog), trash, troubleshoot;
request 54: calendar, handover, notehistory, receipts, templates, torque;
request 55: match, cores, warranty, odo, wear; request 57: allcars, storerun, fuelchart. The function names
in the list below are unchanged; `grep -n "function name" app/js` finds them.
- **Imports are circular** (ui modules import from `../main.js`, main.js imports them back). That works for ES modules as long as no module
  *uses* another module's bindings at load time: only inside functions. Top-level `const X = otherModuleThing` breaks.
- **Imported `let`s are read-only** in the importer (`car`, `ws`, `me`, `garage`, `viewer`, … live in main.js). Assigning needs a setter in
  main.js (`setGarage(g)`). Mutating their properties is fine.
- New doc tab: wire it in main.js `tabInfo`, `renderDoc`, `validTab` and the `refreshAfterChange` list; menus are in main.js too.
- After moving code, check for missing imports (a name used but not imported shows only when that code runs). The split used a scratch
  script that compared each module's identifiers against every module's exports; `node --check` on each file catches syntax only.
**Quick items** (request 39, `ui/quick.js` `leftQuick`): one `.qi-card` per page (`data-open` → its `open…`), redrawn by
`refreshAfterChange` and `carChanged` while `state.left === 'quick'`; asks for the recalls once per car (`loadRecalls`). The **shelf**
has no doc tab any more: spare parts are on the Toolbox board (request 40), and `openShelf(id?)` = `openToolbox({ shelf: id || true })`
(true scrolls to Bought, not put away yet). Saved tabs of type `shelf` are dropped by
`validTab`. The Toolbox doc is now redrawn on workspace changes too (refresh lists in `refreshAfterChange`).
**Request 38 pages:** `garageMode(cid, onClose)` / `closeGarageMode` / `refreshGarageMode` (overlay `.gm`, z-index 90, full screen on
`documentElement` so toasts and the photo viewer still show; Wake Lock re-requested on `visibilitychange`); `SPECS`, `specRows`,
`specsCard(limit)`, `openSpecs` (fill: manual search per spec's queries, then its `near` + `re` regexes on the page text; `parts` specs use
`/api/partsinfo`); `fuelRows` / `fuelStats` (MPG only from a full tank to the next full tank, partial fills' gallons included);
`serviceRecordDialog` / `serviceRecordHtml(opt)` (`by: 'me'` printed as "Owner"; waits for images, then `print()`); `spendItems(doc, car)`
(history done / in-progress except `refs.projectSummary`, shopping not `need` = price × qty dated by `bought`, fuel), CSV with a BOM and a
`'` in front of cells starting with `= + - @`; `openCodes(codes)`, `lookupCode`, `parseCodes`, `obdOne(car)` (GM before 1996),
`codeTree(info, node)` → `newTroubleshooting`; `shelfItems`, `shelfMatch` (part number ≥ 4 chars, or ≥ 60 % of the name's words and not a
different car part; since request 40 also other cars' spares with the same part number or `fits` this car), `shelfNote` / `shelfWarn` on
the shopping list ("in <location › bin>", Show → the part on the Toolbox page).
**Request 41 UI** (`ui/notify.js`): `openNotify()` (account menu › Notifications…: Link Discord → `location.href = '/api/discord/link'`,
Unlink, the mode radios, car checkboxes, Send a test; each change PUTs and redraws) and `drawDiscord(box, t, redraw)` (Accounts section
`discord`: the four environment checks, the portal steps with the URLs to copy, channel + site address form, Check the bot, Check
everyone's maintenance now, linked people). `boot()` reads `?car=&open=maint` (Open in Peeg) and `?discord=` (back from linking), then
`history.replaceState`s them away. `sw.js` skips `/api/notify` and `/api/discord`.
**Request 44 UI:** ui/maint.js `sharedHtml(dc)` (a `.mt-share` row under the stats: "Shared with …" + Make a shared thread, or "Shared
Discord thread …" + Turn off; only for a car with more than one person or one that has it on), `setShared(on, btn)`; the bell's title and
the form's checkbox say "tag me in the shared thread" while it's on. ui/notify.js `sharedLine(c)` (a checkbox per car under For, `.nt-sh`)
and a Shared threads table in Accounts › Discord.
**Request 43 UI:** ui/maint.js `DC` (`loadDc` → `/api/notify/watch` once per car, then redraws), `setDc(x, on)`, `sendExample(x, btn)`;
a `.mt-dc` stat ("N of M on Discord · settings" / Get reminders on Discord → `openNotify(after)`, which calls `after` when the dialog
closes), a `.mt-bell` per row (lit = on; disabled while your reminders are off), and in `schedForm` the `.sf-dc` row (checkbox `dc`, Send
an example). New items (form or preset chips) are turned on when your reminders are on. Notifications' "For" lists `watch` per car with
All / None (`.nt-car`) instead of car checkboxes. Accounts › Discord: Patch notes channel ID, a Patch notes section (`.nt-patch`).
**Request 42 UI:** `fuelHtml(f)` in ui/notify.js (Notifications › Fuel log: Make my fuel thread, Buttons for [cars you can edit]; PUTs
`{fuel}` / `{fuelCars}`); Accounts › Discord has a Fuel log channel ID field and a Fuel thread column. main.js `syncMileage()` runs on
every `remote` workspace event before the redraw: it takes the car's server-side `mileage` when it differs, because Discord's Mark done /
fill-up / Undo change `car.json` on the server and this tab's next `saveCar` (the whole car) would otherwise put the old odometer back.
**Request 40 UI.** Properties got a fourth tab, **Details** (`PROP_TABS` `inspect`): `inspect(key, draw, reveal)` in main.js remembers
a key and a draw function (`inspector`), and `propsInspect` calls it; the Toolbox (keys `tb:t:<owner>:<id>` / `tb:p:<car>:<id>`) and the
Accounts page (a person) use it. `refreshToolboxViews` redraws it for `tb:` keys.
`ui/toolbox.js` (rewritten): items are `{ key, type: tool|part, x, name, loc, bin, can }` (`items()`; `locOf(t)` = its location, the owner's
home when empty, '' when it's somewhere you aren't a member → the **Elsewhere** pseudo-location `ELSE`). `renderToolbox(el, t)` (tab
state `loc`, `kind`, `car`, `q`, `sel`): `.loc-strip` of `.loc` cards (drop target; **New location**, disabled at the limit), stats,
filter row (All / Tools / Spare parts, car select, Filter…, New bin, Location settings…, Add spare part, Add tool), `.pj-board` with one
`.pj-col` per bin + `.pj-col.loose` (Not in a bin yet), cards `cardHtml` (drag type `text/x-tb`, `drag` holds the item; `move(i, {loc,
bin})` → `toolbox.placeTool` / `patchPart`), then Bought, not put away yet (`#tbloose`) and Fitted lately. `drawItem` = the inspector:
Where it is (location / bin selects), Owned by (co-owners, "Also shared with" ✕), Details (editable for own / co-owned tools and parts you
can edit), Also fits (other cars, ticked or `same part number`), Fitted / Log in history, Used in projects, Delete. `addTool`, `addSpare`
(`placeFields` / `bindPlace`), `newBin`, `locSettings(L | null, made)` (name, kind, owner, people, bins ↑ ↓ ✕, Leave, Delete).
`leftToolboxTree` = the left panel (locations › bins with counts, Elsewhere, Bought not put away; a filter lists matches with where they are).
`patchPart` uses `ws.updateShop` for the open car you can edit (so it saves with the workspace), otherwise `toolbox.patchSpare` (the API).
Exports `toolFrom`, `toolWhose`, `locName`, `placeName(loc, bin)`, `openToolbox({ key, focus, shelf, loc, bin })`.
`toolbox.js` (store): `locs`, `spares`, `locLimit`, `locMade`, `loadLocations()` (with `load` / `refresh`), `loc(id)`, `home`, `locOf`,
`canMakeLoc`, `locSave(id | null, body)`, `locDelete`, `placeTool(x, fields)` (own → `update`, else the API), `patchSpare(p, fields)`.
`ui/accounts.js` (rewritten): `manageAccounts(section)` opens doc tab `accounts` (`t.sec`; wired in `tabInfo`, `renderDoc`, `validTab`);
`renderAccounts` draws `.acc-secs` + the section (`drawPeople`, `drawRoles`, `drawGroups`, `drawInvites`, `drawLog`, `drawBackups`,
`drawSite`, each `(box, t, redraw)`; data cached in `ACC`). People: `.acc-people` table in `.tbl-wrap` (scrolls sideways on phones),
`t.selUser` → `inspectPerson` → `drawPerson` (`.rl` role rows, `.can` "What X can do", `.acc-form` password with `makePassword()`,
Admin through `confirm()`, recent sign-ins fetched when opened). Roles and groups are `.role-card`s. No more `prompt()`.

**Request 45 UI.** `ui/glovebox.js`: `GB_KINDS` (label, `code`, default `secret`, `hint`, `how`, `steps` for how-tos), `PRESETS`,
`openGlovebox()` → doc tab `glovebox` (`renderGlovebox`: groups Codes / Paperwork / How-tos and resets / Other, `.gb-card`s, an entry
being edited is an inline `.gb-form`; `GB.shown` = values shown this visit, `GB.edit`), `gloveCard(limit)` (Quick items) and
`gloveHits(q)` (the search box; hidden values aren't searched). `ui/quotes.js`: `parseQuote(text)` (one line per job: the last `$` amount,
`N hrs`, totals / tax dropped, the header before the first priced line dropped, price-less lines joined to the one before),
`checkLine(line, quote)` → `{ pid, flags: [{ lv: bad|warn|info|ok, tag, text, act }] }` (`UPSELL` list, `schedList`, history, `RECALLS`,
the glovebox warranty, `shelfItems`; `overlap` / `sides` keep "cabin air filter" off the "engine air filter"), `bookHours` (the part's
labor pages like `renderLabor`, best `/api/labor` row by words, cached in `BOOK`, redraws when it arrives), `renderQuotes` → doc tab
`quotes` (newest check unless one is picked; `QS.sel`). `ui/wrapped.js`: `openWrapped(year, preview)` (overlay `.wr`, z-index 95, cards
from `cards(s)`; tap / arrows / Esc), `wrappedYear()` (= `me.wrapped`, the account menu item; admins get a preview item otherwise),
`wrappedNudge()` (a toast once per year after boot, localStorage `garage:wrappedSeen:<year>`). Icons `glovebox`, `bs`, `wrapped` in `I`.
CSS `.gb-*`, `.qc-*`, `.wr-*` (the Wrapped cards use fixed brand colours, `--brand-a` / `--brand-b`, like the blackjack felt).

### main.js + ui modules (search these function names)
- Boot: `boot()` → loads `/api/me`, `/api/garage`, manual trees → creates `Viewer` → `switchCar()`.
- Manuals per car: **Add car** (`#nc-manuals`) shows no checkboxes, just whether a manual is installed for the typed year / make / model
  (`fitMans` = every manual with `manualFits(k, manualCrit(draft))`): "✓ Yes: <labels>" (all of them are linked when the car is added) or "No
  manual for this car yet" with **After adding the car, find it on LEMON Manuals** (ticked; only with `manuals.upload`) → after Add car,
  `openManuals()` + `toggleLemon()` at the new car's make / year. `manualChecks(box, {checked, label, foot, onChange})` draws the manual
  checkboxes in Car tab › Manuals; `.set(manualCrit(car))` shows only the manuals that fit, plus ticked ones (greyed if they don't fit), and a "Show all N manuals" link.
  `manualFits(key, {year, make, model, years})` (manual.js): every make word (or alias VW/Volkswagen, Chevy/Chevrolet, Mercedes) and model word
  must appear in the manual's label or LEMON folder name (`MANUAL_NAME`); its first year must be within `years` (the template's `info.years`, used
  when the template is the same make **and the car's year is in them**: the catalog falls back to the nearest generation, e.g. a 1991
  Eldorado gets the 1992-2002 model, whose years would have ruled out a 1991 manual) or within 2 years of the car's year. A manual name without a year matches on make + model.
- Garage: `switchCar(id)`, `carChanged({model})`, `saveGarage` (debounced PUT), `openAddCar()`, `removeCar()`.
- Chrome: `bindChrome()` (splitters, collapse, menus), `togglePanel('left'|'right')`, `openMenu(name, anchor)`.
- Left panel modes (`LEFT_TABS`): outliner, manual, quick (Quick items, `leftQuick` in ui/quick.js), search, projects, notes, checklists, history, shopping, toolbox (`leftOutliner`, `leftManual`, …,
  `leftToolbox`); `setLeft(mode)`.
- Properties tabs (`PROP_TABS`): `propsPart`, `propsCar`, `propsPaint`; `setProp(tab)`; `panel(parent, key, title, badge)` makes a
  collapsible sub-panel whose open state persists in localStorage key `garage:pp`.
- Part properties helpers: `matchItem`, `chip`, `renderLabor`, `renderShop`, `renderLinks`, `panelColor`.
- Viewport UI: `bindViewportUI`, `toggleX/E/I`, `setOverlay(k,on)`, `goView(v)`, `onViewportHover`, `updateStatus`, `updateVpInfo`.
- Gizmo: `buildGizmo`, `drawGizmo` (Blender convention: **X = car forward (our +x), Y = driver side (our −z), Z = up (our +y)**; click axis → view).
- Per-frame: `onFrame()` → gizmo (every 2nd frame), `drawLeaders()`, `movePins()`.
- Post-its: `renderStickies()` (notes + checklists fill up to 5 slots; the shopping card (green) and the service-history card (pale blue, "Work done": last 5 jobs on the part) always show, in that order; then "+N more" and "+ note"), `drawLeaders()` (SVG cubic curves from each sticky to the part's
  near-side screen position), `renderPins()`/`movePins()`.
- Tabs (document tabs over the center area): `openTab`, `closeTab`, `showTab`, `renderTabs`, `renderDoc`; types `garage | page | section | note |
  checklist | shopping | history | projects | project | toolbox`. Open tabs persist per car in localStorage `garage:tabs:<carId>`. Tabs shrink to
  96 px, then the bar scrolls (mouse wheel scrolls it sideways, the active tab is scrolled into view); middle click closes a tab.
- Reader: `openPage(m,p,title)`, `renderPage`, `renderSection`, `pickNote(linkText)`.
- Notes: `openNote`, `renderNote` (the note page: crumb + Edited … + Markdown / pin / delete, title, chips, the old photo strip only when the
  note has strip photos, the editor, backlinks; `t.src` = Markdown text view with the old `[[` autocomplete `wikiAutocomplete` / `acKeys`),
  `renderMarkdown` (= `mdHtml(src)` from ui/noteeditor.js: the read-only views, i.e. project pages and the job sheet), `bindWikiLinks`
  (+ `hydrateEmbeds`, video play), `drawNoteChips`.
- **Note editor** (request 53, `ui/noteeditor.js`; module comment has the shapes): `mdHtml(md, editor)` = `preMd` (`[[…]]` → chips with
  `data-md` = the source, `#tags` outside code, a `<https://…>` line between blank lines → `div.nb-embed[data-url]`) → marked → `cleanHtml`
  → `decorate` (to-dos → `li[data-task="x"|""]` in the editor / `li.task` + checkbox elsewhere, `> [!kind]` quotes → `div.nb-callout
  [data-kind]` info / tip / warn / danger, a paragraph of only pictures → `figure.nb-img`, in the editor quotes / callouts / items hold
  their lines with `<br>` instead of `<p>`s and code blocks are a bare `<pre data-lang>`). `toMd(root)` writes it back (tested to give the
  same Markdown back; text is escaped so it can't turn into syntax; `.nb-x` = UI inside the page, never written). `noteEditor(box, { body,
  editable, onChange, nav })` → `{ root, flush, focus }`: one `contenteditable` page; saves 450 ms after an edit (`dirty`: opening a note
  never rewrites it); **own undo** (snapshots of the page; Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z and the browser's historyUndo) because the
  conversions change the page directly. **Lists are made by hand** (`toList`, `unList`, `indent`, `outdent`, `retag`): Chrome's list
  command nests the list inside the paragraph and loses the cursor. Typing rules (`blockRules` on a space: `#`, `-`, `1.`, `[]`, `>`,
  `[!warn]`; `inlineRules`: `**x**`, `*x*`, `_x_`, `` `x` ``, `~~x~~`; Enter on ``` or ---) run in a microtask after the input event,
  because an edit command can't run inside another one. They go by how the typed text ends (a space / the closing mark), not by single key presses, and also run on
  `compositionend`, because phone keyboards send text in chunks; nothing is changed while a word is still being composed. Enter on an empty last line leaves a quote / callout / code block; Enter on an
  empty item and Backspace at an item's start go up a level / back to text; Backspace at the start of a heading / quote makes it text.
  `/` menu (`CMDS`, ranked by name), `[[` menu (`wikiMenu`), link pop-up under the cursor (open / change / card / unlink), Ctrl+K link,
  Ctrl+E code, Ctrl+Shift+7/8/9 lists, Ctrl+Alt+0-3 text / headings. Paste: pictures / PDFs → `addFiles` (`uploadFile` into the car's
  files; pictures over 900 KB scaled to ≤ 2560 px JPEG, HEIC → JPEG copy), a link → a card on an empty line / a link in text / the
  selection made a link, HTML → `toMd` → blocks (data: pictures dropped), Markdown-looking text → blocks, else plain text. Drop works the
  same. Cards: `/api/unfurl` once per address per page load (`UNF`); YouTube shows its thumbnail until Play (`playVideo` puts the
  youtube-nocookie iframe in). The trash: a note leaving it deletes the files its text points at (`noteFiles`) unless another note, a
  trashed note, a job or a photo still uses them (`stillUsed`, ui/trash.js).
- **Request 54 UI:** `ui/notehistory.js` `openNoteHistory(n, onRestore)` (the note's `#nhist` button; a "Now" row first, the newest saved
  version dropped when it's the same as now; preview with `mdHtml` + `hydrateEmbeds`; Restore = `ws.updateNote`). `ui/templates.js`
  (`templates()` = `BUILT_IN` + notes tagged #template, `fill` for `{{date}}` / `{{car}}` / `{{odometer}}`); notes.js `drawTemplates` on an
  empty editable note, noteeditor.js `tplCmds` in the / menu (`insertMd`, the paste code's "put Markdown at the caret", shared).
  `ui/calendar.js` `openCalendar` (account menu). `ui/torque.js` `torquePanel(box, part, badge)` (Part tab, after Photos), `readTorque(lines)`
  (values in N·m / lb ft / lb in, the words before the first value, or the line above), `suggest` (manual search "<term> torque" + Fastener
  Tightening Specifications, ≤ 8 pages, lines naming the part or on a page about it), `torqueTable` (garage mode, job sheet).
  `ui/receipts.js` `openReceipt` (shopping list button, Go to). `ui/handover.js` `openHandover` / `importCar` (Garage menu, Go to).
- **Request 55 UI:** `ui/match.js` `matchLines` / `pickOpts` (receipts + orders), `openDups` / `mergeShop` (Merge duplicates; order lines and jobs
  that used the dropped item point at the kept one). `ui/cores.js` `renderCores` (`openShopping({ view: 'cores' })`). `ui/warranty.js`
  `openCare(id)` (the shield dialog), `careNote` / `warrantyWarn` (list), `warrantyPanel` (Part tab), `warrantyFor(text)` (quote checker).
  `ui/odo.js`: `odoWarn`, `odoFields`, `bumpMileage`, `odoBack`, `odoRestored`, `milesPerDay`. `ui/wear.js`: `openWear`, `cornerOf` (straight line
  from the first to the last measurement of a set), `wearList`, `wearPanel`. `refreshAfterChange` redraws `#i-wear` / `#i-warranty`.
- **Request 57 UI:** `ui/allcars.js` `openAllCars` (classes `.ovc…`), `ui/storerun.js` `openStoreRun` (overlay `.gm.sr`), `ui/fuelchart.js`
  `chartsHtml(rows)` + `drawCharts` (SVG, `--chart`, crosshair + arrow keys; the fill-up table is the table view), `mpgDrop` (`usualOf`
  is the usual MPG for both the note and the dashed line). A plain `svg {}` rule sizes every icon to 14 px: any other SVG needs its own
  width / height. main.js tabs: right-click → `tabMenu`, `closeTabs`, `reopenTab` (the `closed` stack, View menu). shopping.js `t.q` =
  the find box (not kept over a reload, cleared when an item is added), `.show-find` = the store search is open.
- **Request 58 UI:** `photoGrid(where, { empty, onChange })` in ui/photos.js (cards with a caption box; the project page's `#pjphotos`), `photoDrop`,
  `pastedPhotos`. Anything that uploads takes the car's id **before** the first `await` (`uploadFile(blob, name, carId)`): another car may be
  open when it's done. The same goes for anything slow that ends in drawing a page: check `state.active` and `car.id` first.
- Checklists: `openChecklist`, `renderChecklist` (hands `kind: 'diag'` to `renderDiag`), `ckSum` (progress text / % of either kind).
- Troubleshooting: `renderDiag(el, t, c)`: flowchart (nested `ul.dg-root` / `li`, CSS connectors; `li.on` / `.off` from `edge()`; `.dg-a`
  line labels carry `data-line="parent:child"` and pick (test) / tick (action); group rows `[data-sub="group:check"]` with OK / Bad), side
  panel (`.dg-insp` for the box in `t.sel`: kind buttons `[data-ty]`, answers / Then / a group's checks `[data-gc]` + `[data-gres]` +
  `[data-gcause]`, `.dg-addans` form, Move it… `select[data-a=move]`), then the suspect list `.dg-s`. **Drag and drop**: boxes and suspect
  rows are `draggable`; `flow.ondragover` finds the target (`[data-sub]` → under with via, `[data-line]` → line, `.dg-start` → start,
  `.dg-n` → under) and only highlights it (`.drop-ok`) when a dry run of `moveNode` on a copy succeeds (cached per drag). Text fields update the chart
  live and redraw when focus leaves the panel (not while you're typing in another field). `t.dgScroll` keeps the chart's scroll per tab; the
  first time it's centred on the root. Side panel goes under the chart below 1000 px of page width (container query on `.ck.dg`).
  `partsSec()` (cause and action panels): Car part (`#dg-cpart` → `partPicker`, `n.part`), Parts to get / Parts & tools for it (`.dg-shop`
  rows: status `[data-shst]` → `ws.updateShop`, ✕ `[data-unshop]`), `select[data-a=linkshop]` (`shopAvail(n)`), `.dg-addshop` (name, kind,
  price or a pasted link via `lookupLink` / `linkFields`; empty = the box's text; `ws.addShop` with that kind, the box's / checklist's part,
  project, notes "<title>: <box>"). `nodeShop(n)` = the linked items; `shopBadge(n)` = the cart line on cause / action boxes and suspect
  rows (`.dg-buy.b-need|ordered|have`; "N parts" / "N tools" / "N items").
  Made from Checklists (`#nd`), the project page (`newdg`, its goal becomes the symptom) and the Part tab's Notes & lists.
- Checklist steps: drag by `.ck-grip` (the row is `draggable` only while the grip is held, so text in the contenteditable step can still be
  selected); `drop-above` / `drop-below` show where it lands.
- Fun stuff: Help menu's last item (`canBlackjack()` = admin or `fun.blackjack` in `me.perms`; hidden otherwise) → `openFun()` → doc tab
  `fun` (`renderFun`: fetches `/api/fun` every time it's shown; without the permission it says to ask an admin), `drawFun(el, t, quiet)`.
  State lives in the module's `FUN` object (`data`, `shown`, `claimAt`), **not** on the tab, because open tabs are saved to localStorage
  (a `Set` there came back as `{}` and broke the page). Cards: `bjCard(c)` (white card, rank in two corners, filled SVG suit from `SUIT`;
  `"??"` = the back, in the Peeg purple → green). `FUN.shown` = the `position:card` keys on the table last time; new ones get `.deal`
  (slide in, staggered in the order they came off the shoe; the result fades in after them). Bet in localStorage `bjBet`; chips 5 / 25 /
  100 / 500 / ½ / All in. The claim button counts down every second (`drawFun.timer`). CSS `.bj-*` (felt, cards and paper are fixed
  colours like the post-its) and `.fun`; the Leaderboard table `.bj-board` (your row `.me`) under the controls; phone sizes in the 760 px media query; `prefers-reduced-motion` turns the animations off.
- Text boxes (request 56): `bindTextSizes()` (boot) makes every textarea (not the note page's `.nb-src`, which fits itself) as tall as its
  text, from its `rows` up to about half the window, while typing too. A height dragged by hand is kept per tab + record + box (localStorage
  `taH`, last 150; `data-size=<key>` names a box the automatic key can't tell apart). Code that puts text in a box calls `fitText(el)` after.
- Redrawing a page (request 56): use `redrawDoc(t)`, not `renderDoc`, when a page redraws itself: it puts back the scroll position and what
  was typed in an add row or form that isn't saved yet (`bindDrafts`, `ADD_ROWS`; `OWN_FORM` = forms that keep their own draft).
- Toolbox: left tab `toolbox` (`leftToolbox` → `leftToolboxTree`), doc tab type `toolbox` (`openToolbox`, `renderToolbox`; request 40
  layout above), Garage › Toolbox. `toolNote(s)` on shopping rows of kind Tool ("In your toolbox" / "you already have …", with the toolbox icon).
  Part tab tool chips show owned tools as "✓ name" (click → toolbox); "+ Add these tools to list" skips them. Project page: Tools section
  (`toolSel`, `toolHints` = owned tools the project's parts call for, `addProjectTool`); the project's "add a part or tool to get" form has a type,
  and asks to use the owned tool instead when you add a Tool you already have. `refreshToolboxViews()` redraws on toolbox changes.
  Tools others can see show "(bob's)" in pickers and hints. Shopping rows: people button (`data-a=own`) → `shareShopItem(s, done)` (owners +
  a "Kept in" location select: moves a bought tool with `placeTool`, sets the item's `place`), line `ownNote(s)` / `shopPlace(s)` ("in
  <place>", a link to it on the Toolbox page).
- Shared cars: `carPeople()`, `youOr(u)`, `spentSplit(pairs, inline)` (`.spent-split` lines "You / bob / Not marked" under a total),
  `buyerSel(val, attrs)` ("bought by" / "paid by" select). Used by the shopping table (under Status), project page rows (`data-shopbuy`),
  the history form ("Paid by") and cards ("paid by …"), and the totals on the shopping list, project board, project page and history.
- Projects: `openProjects()` (board tab `projects`: `renderProjects`, `projectCard`, HTML5 drag & drop between `.pj-col`s), `openProject(id)`
  (tab `pj:<id>`, type `project`: `renderProject`), `leftProjects`, `newProject`, `setProjectStatus` (logs the change), `finishProject`
  (Mark done → `openHistory` draft with `project` + `refs.projectSummary`). Workspace: `projects`, `addProject`, `updateProject`,
  `addProjectLog`, `deleteProject`, `setProject(kind, itemId, pid)`, `linked(pid)`, `projectStats(pid)`. History drafts may carry `project`.
  Board: drag type `text/x-project`; stat "total spent on projects" + `colSpent()` in each column header. Sort: `PJ_SORT` (localStorage
  `pjSortBy`; `manual` = `pjOrder` = rank, then `pjSort`; the left Projects list uses `pjOrder` too). Drag and drop on both boards goes
  through `boardDrag(el, type, drop(id, column, beforeId))` (`.pj-card.drop-above / .drop-below` marks; a card dropped on itself does
  nothing) and `rankInto(items, id, before, update)` (renumbers the column). Ranks are written with `touch()` (no change event each) and saved
  with one `ws.update…(id, {})`. Dragging while another sort is picked first ranks every column as shown, then switches the sort to manual.
  **Checklist board**: `openCkBoard()` → tab `ckboard`, `renderCkBoard`, `ckCard`. `ckStatus(c)` = todo / active / done (checklist: ticks;
  diag: done when a cause is found, active once anything is answered / ticked / set). Columns (`CK_GROUP`, localStorage `ckGroup`): status,
  kind, project (projects not done or with checklists, board order, + No project), part (parts in use + No car part); dropping into another
  project / part column sets `project` / `part`, status / type columns only reorder. Sort `CK_SORT` (`ckSortBy`). Tab state: `q` (find),
  `showDone`. The left Checklists list is in rank order and has **Open checklist board**. Project page: checklist and note rows have
  a ▸ (`expBtn` / `expBody`) that opens the checklist (tickable steps) or the rendered note under the row; open ones are kept in `store` key
  `pjExp`. Note `- [ ]` task boxes are tickable everywhere (enabled unless the car is view-only) and update the note's markdown.
- Service history: `openHistory({draft, focus})`, `leftHistory`, `renderHistory` (timeline or board – `store` key `histView` –, stats, filters, copy as text),
  `historyBoard(el, t, items)` (columns by status, drag type `text/x-history`, a clicked card opens as the full `historyCard` with "▴ Less"),
  `setHistoryStatus(e, st)` (logs "Status: A → B", sets `end` when done), `colSpent(n, est)` (board column header totals, also on the projects board), `historyForm(entry, {onSave, onCancel})`,
  `historyCard` (progress updates / mark done / edit / delete), `partHistory(box, partId)` (Part tab section with "last done … mi ago"), `bumpMileage` (raises
  `car.mileage` when a job logs a higher odometer). Checklists have **Log in history** (prefills done steps + part). Workspace methods: `history`, `addHistory`,
  `updateHistory`, `addHistoryLog`, `deleteHistory`, `historyForPart`, `historySorted`. Scanned reports: `#hscan` (Scan a report), `#hq`
  (search, `t.q`; `openHistory({q})`), the form's Reports & photos (`#hdocs`, `#hfile`); see §5 Service report files.
- Links: every stored `href` goes through `extLink(u)` (= `safeUrl`, http(s) only, else `#`); `cleanUrl` returns '' for other schemes, and the
  server's `safe_link` drops them on toolbox saves and clipper posts.
- Price compare: `comparePane` (default tab of `openFinder`; calls `/api/compare`, per-store type dropdowns call `/api/<store>/list`), `STORES` map for the
  Amazon / Harbor Freight / Summit panes (`storePane`).
- Shopping: the left panel (`leftShopping`, main.js) groups by project in board order (`pjOrder`), then No project; folded ones in
  localStorage `shopClosed` (project ids / `none`). `orderMore(s)` (ui/shopping.js) copies an ordered / have item into a new `need` one.
  A **RockAuto orders** row sits on top of the left panel. The shopping tab has two views (`t.view`: `list` | `orders`, `shopViews`):
  `openShopping({ view })` switches it; `renderShopping` hands the orders view to `renderOrders(el, t, head, redraw)` (ui/orders.js; tab
  state `ordF` filter, `ordQ` search, `ordNew` import panel open, `ordEdit` order being edited; open orders in localStorage `ordOpen`).
  An order line's "On your list" link sets `t.flash` and the list view flashes that row (`tr[data-id]`).
- Shopping: `openShopping`, `renderShopping` (project filter: tab state `t.pjs` = project ids + `'none'`, chips `[data-pjf]` toggle, `base` =
  the filtered items that the stats, totals and copy list use; a new item gets `project` when exactly one project is picked), finder modal `openFinder({q, partnum, part, replace, label, source})` (tabs: Compare | RockAuto | Amazon | Harbor Freight | Summit) with panes `raPane` (RockAuto live) and
  `storePane` (Amazon / Harbor Freight: search link + paste-link form), clipper `clipperCode()` / `clipperBlock()`.
  Pasted links: `lookupLink()` → `/api/link`, `linkFields()` (listing → shopping fields), `fillShopFromLink()` (a row's new link fills its
  blanks), `suggestParts({type, text})` (store part type → this car's parts, best first; the type decides, notes only rank; the scoring is
  `rankParts()` in parts.js so clip.html uses it too). `partPicker()` is the searchable part field (`.value`, `.setSuggest(ids)`), grouped by layer; **every part list uses it** (no plain
  `<select>` of parts): shopping add form + rows, the checklist's part, and – with `adder: true, exclude: [ids]` (empties after each pick,
  hides parts already listed) – a note's "+ link part", the history form's and the project's "+ part".
- Manual page → project: `renderPage` has `#pa-pj` ("+ Add to project" / flag icon + "In N projects") → `pickProject(ref, onChange)` modal;
  `renderProject` lists them under "Manual pages" (`data-page` opens, `data-unman` removes).
- Phone: `bindPhone()` (end of `bindChrome`), `PHONE` media query (max-width 760px), `isPhone()`, `setPane('left'|'center'|'right')` sets
  `body[data-pane]` (CSS shows that area only) and the bottom nav `#mnav`. `showTab` → center, `setProp(tab, reveal)` → right; `selectPart`
  from the Browse pane focuses the part on the car and puts its name on the Details button. `#m-search` toggles `body.msearch`.
  Registers `/sw.js` in a secure context. Help › `showPhoneHelp()` (Android install + iOS Shortcut steps with a copyable link).
  `.desk-only` / `.phone-only` classes hide things per layout (the bookmarklet block is desk-only).
- Search = **Spotlight** (request 48, `ui/spotlight.js`): `openSpotlight(q)` / `closeSpotlight()` / `toggleSpotlight()` (Ctrl+K toggles;
  `/`, the top bar's read-only `#gsearch` and the phone's `#m-search` open it). Styled like the app's dialogs (no blur, big radii or coloured tiles).
  Overlay `.sl` (z-index 110, under the lightbox, over
  dialogs' 100), `.sl-box` with a size container `sl` (the preview `.sl-prev` hides below 640 px; `.sl.phone` = full width, Cancel, no
  preview). Rows are objects `{ icon, title, sub | subHtml, badge, kind, prev() → HTML, go(), rk }`; `search(q)` builds groups (Go to,
  Parts, Projects, Checklists, Cars, Manual sections, Notes, Glovebox, Service history), then adds Manual text when `/api/search`
  answers (`SL.seq` drops stale answers; the highlighted row is kept). `topHit` = a name starting with the query (`fit === 0`), else the
  first row. Empty query = **Recent** (localStorage `garage:slRecent`, `rk` = `{k, id, car?}`; things on another car only show while that
  car is open) + every page. **Go to** (request 47, `ui/goto.js`): `PAGES` = [label, icon, keywords, description, open, live key,
  shown?] for every page, board and dialog (a new page goes there too); `LIVE[key]()` is the preview's live line; `pageItems`,
  `projectItem`, `checklistItem`, `carItem`, `gotoGroups(q)`.
- Keys: `bindKeys()` – / or Ctrl+K (search; not while typing in a field or with a dialog open), T, N, X, E, I or numpad / (isolate),
  F or numpad ., Home, 1/3/7 (+Ctrl for opposite), Esc. While Spotlight is open its input takes the keys (↑ ↓ Tab, Enter, Esc).
- `pname(id)` = part display name for the current car (fills `{engine}`/`{trans}`).
- Accounts/sharing (main.js): `firstCar()` (new account with no cars), `saveCar` (debounced PUT /api/cars/<id>), `saveGarage` (order + active),
  `canEdit()/isOwner()`, `ownerLabel`, `signOut`, `changePassword`, `manageAccounts(section)` (the Accounts doc tab, request 40;
  `fmtWhen`, `uaShort` format the sign-in columns), `propsSharing` (Car tab › Sharing), `refreshAfterChange(remote)`
  (re-render after a local change or a remote save/merge), account menu (`openMenu('account')` from the user chip).
- workspace.js: `rev`, `readOnly`, `startSync()/stopSync()` (poll `/rev`), `_adopt(doc)`, `_tomb(id)` (deletes record tombstones), `save()` handles `merged`.
- `app/login.html`: sign-in + first-run setup page (plain script, no modules); links to the Privacy & terms page.
- `app/legal.html`: public privacy policy / cookies / terms / disclaimers (static text + `/api/legal` for operator, contact, location,
  date; a note asks admins to fill them in while empty). Keep it true when you add something that stores personal data or a new
  third party the browser talks to (and bump the date in Accounts › Site).
- `app/clip.html`: module page. `#<json>` from the bookmarklet, or `?url=&title=&text=` from the share target / iOS Shortcut (Android often
  puts the link inside `text`); a shared link is read with `/api/link` (catalog pages → pick a listing), part suggested with `rankParts`.
  Signed out → `/login.html?next=` keeps the query. Without `window.opener` it shows "✓ Added" + Open the Garage instead of closing.

**Owner request 37 (main.js, search these names):** maintenance `SCHED_PRESETS`, `schedStatus`, `schedList`, `schedDue`, `openMaint`,
`renderMaint`, `logSched`, `editSched`; recalls `RECALLS` (module state), `loadRecalls`, `openRecalls`, `renderRecalls`, `setRecall`,
`recallPart` (`rankParts` on the component + summary); job sheet `jobSheetDialog(spec)`, `jobSheetHtml`, `projectSheet`, `checklistSheet`
(writes a whole page into a `window.open` window, like the manual page Print); photos `photoStrip(where)`, `photoViewer(list, i)`,
`pickImages`, `addPhotosTo` (uses `addPhotos` / `uploadFile` of the service-report code); trash `trashed(id, label)` (toast with Undo),
`openTrash`, `dropTrashFiles`; activity `openActivity`, `actRows`, `actOpen`; Accounts `drawBackups`, `drawInvites`; offline
`clearOffline`, `flushCarPending`. `toast(msg, { label, go })` shows a button. Doc tabs `maint` and `recalls` are wired in `tabInfo`,
`renderDoc`, `validTab` and the `refreshAfterChange` list (do the same for any new doc tab).
**sw.js** (network first): GETs on this origin except `SKIP` (auth, admin, LEMON, store lookups, `rev` / `inbox` / `recalls` / `activity`
polling, login page, `/cal/`, `/api/calendar`) go to the network; a 200, non-redirected answer is stored in cache `peeg-data-v1` (≤ 600 entries). With
no connection, or no answer within `NET_WAIT` (6 s) while a copy exists, the copy is returned with `X-Peeg-Cache: 1`. Stored files
(`/api/cars/<id>/files/<16 hex>`) and the libraries (`/lib/npm/`, `/lib/gstatic/`) are cache-first. A navigation with nothing stored → a small offline page. Message `'clear'` drops the cache.

### viewer.js
- `new Viewer(el, { onSelect, onHover(id, event, point), onFrame, onView })`; `loadCar(car)` rebuilds the model.
- Picking: raycast against visible, non-ghosted meshes (`_pickables`, `_ghosted`). Selection = orange edges (`EDGE.sel`) + small orange emissive; hover = white edges.
- X-ray ghosts body/glass/lights (opacity 0.1, no depth write); if the selected part is brakes/suspension/drivetrain, tires ghost too.
- **Changing `material.transparent` requires `material.needsUpdate = true`** (three r160 compiles an OPAQUE define) – already handled in `_paint`.
- `applyPaint(paint)`: meshes with `userData.paint` = `body|roof|interior` take colors; finish → metalness/roughness (`FINISH` table).
- `preset(name)`, `setLayer`, `setXray`, `setExplode` (animated; per-mesh `explodeDir` computed from layer), `setIsolate`, `setFloor`.
- Camera: `view(name)` (iso, front, rear, left, right, top, under, engine; distance scaled for narrow aspect), `focusPart(id)`, `partScreenPos(id, nearSide)`, `gizmoAxes()`.
- Scene: hemisphere + key (shadows) + fill lights; shadow-catcher plane; Blender-like grid with red X axis / green axis line.

### car.js – parametric car builder
- **Adding a car's model = adding one entry to `TEMPLATES`** (about 20 lines of parameters; `label` is shown in Car settings › 3D model and
  Add car). Missing parameters come from `DEFAULTS` (a generic compact FWD sedan). The full list with units is at the top of car.js.
  `info: { make, model, gen, years: [first, last], trim?, engine, trans }` puts a template in Add car's **Car** list (model-year dropdown
  limited to `years`, fields prefilled; only fields the user hasn't edited get replaced). `variants: [{ years: [from, to], info: {...}, ...params }]`
  override info and build parameters for some model years (`variantFor(t, year)`, `templateInfo(key, year)`; `specFor` applies the car's
  `year`). Used for the 1993 Fleetwood (L05, distributor, 4L60) and 1991-93 Roadmaster. Changing the year in Car settings rebuilds the model
  when the template has variants.
  **Engine / transmission choices:** `engines: [{ label, years?, ...params }]` and `transmissions: [{ label, years? }]` list what buyers could pick
  (`templateOptions(key, year, kind)`; options without `years` are offered every year). `templateInfo` makes the default the `info` label when it's
  offered that year, else the year's first option. `specFor(car)` applies the build parameters of the engine option whose label **exactly** equals
  `car.engine` (e.g. GTI VR6 → `engine: 'v', cylinders: 6, turbo: false`); any other engine text builds the template as is. In main.js
  `choiceField(input, select, labels, onPick)` turns the Engine / Transmission text field into a dropdown + "Other…" when there are 2+ options
  (Add car: `#nc-esel` / `#nc-tsel`, refreshed on car / year change, keeps the user's pick unless it wasn't offered that year; Car tab:
  `[data-sel=engine|trans]`, a pick goes through the text field's input handler). Changing the engine (or the year) rebuilds the model when the
  template has `engines`. Parameters:
  - size: `wheelbase`, `overhangF` / `overhangR` (axle → body nose / tail panel; bumpers extra), `track`, `width`, `wheelR`, `tireWidth`, `rideHeight` (bottom of the body sides);
  - profile: `hoodLen`, `hoodY` / `noseY`, `beltY` + `beltRise`, `roofY`, `roofLen`, `deckY` / `tailY`, `windshieldRake` / `backlightRake` (degrees from horizontal);
  - body: `style` (`sedan | coupe | hatchback | wagon | suv | pickup`), `doors` (2 | 4);
  - mechanical: `drive` (`rwd | fwd | awd | 4x4`), `engine` (`v | inline | boxer`) + `cylinders`, `engineMount` (`longitudinal | transverse`), `turbo`,
    `ignition` (`optispark | distributor | coilpack | coils`), `frontBrakes` / `rearBrakes` (`disc | drum`), `frontSusp` (`sla | strut`),
    `rearSusp` (`solid | leaf | beam | independent | strut`), `steering` (`box | rack`), `frame` (`ladder | unibody`), `fuelTank` (`behind | ahead`),
    `exhaust` (`dual | single`), `fans` (1 | 2);
  - look: `bumpers` (`chrome | body | black`), `sideMolding` (default: with chrome bumpers), `grille` (`chrome | black | kidney | singleframe`), `ornament`, `skirts`, `vinylTop`, `wheels` (`wire | alloy | steel`), `whitewalls`,
    `hoodScoop`, `cladding` (black arch flares + sills + front lip / rear diffuser), `wheelColor`,
    `spoiler` (`wing` = blade on uprights + end plates, `lip` = ducktail, both on a trunk lid; `roof` = lip over a hatch / wagon's rear glass;
    built as part of `trunk-lid` / `liftgate`),
    default colours `paint`, `roofColor`, `interior` (the car's Paint tab overrides them).
  - **Boxer** (`engine: 'boxer'`, added for the WRX): crankcase in the middle, heads and valve covers out to the sides, plugs/coils pointing sideways,
    exhaust crossover under the front, oil pan biased forward. It sits low (`yE = min(RH + 0.24, hood − 0.3)`) and, because boxer cars have short
    noses, the radiator / condenser / fans move 7 cm forward (`cs`) so the engine can sit further ahead of the front axle. The front diff still sits
    on the axle line and overlaps the back of the block a little (the S5's V6 overlaps it far more). Passenger side: turbo, inlet duct, alternator;
    driver side: A/C compressor, starter, and (with `ignition: 'coilpack'`, EJ engines) the coil pack, low beside the intake so it stays under a flat hood.
  - **Turbo** (`turbo: true`): turbine + compressor under the passenger bank (boxer), on the exhaust side (inline; low and close to the block when
    transverse, because that side faces the radiator and fans) or outboard of the right bank (V). The air cleaner duct then feeds the compressor, not the
    throttle body, and the downpipe starts at the turbine. `intercooler`: `top` (default with `hoodScoop` on a longitudinal engine; right under the scoop,
    set from the hood height at its front end, feeding straight down into the throttle body), `front` (default otherwise; ahead of the condenser) or
    `side` (standing in the passenger corner of the front bumper, VW 1.8T style).
  - First real hatchback / wagon templates (`gti-mk4`, `wrx-gg`): the lift-style roof, C/D pillars, quarter glass and liftgate render correctly.
  - Checking a template: besides looking at it, compare each part's bounding box against the hood line (`hoodAt`): anything more than the hood's
    thickness (4.5 cm) above the underside shows through. The radiator's top bar sits ~3.5 cm into the hood on every template (inside the panel, not visible).
  - Adding the boxer / turbo / scoop / cladding / wheel colour (and later the spoiler / side intercooler) left every existing template's meshes identical (per-part mesh count, vertex count and
    bounding box compared against the previous car.js, all years).
- Coordinates in ~meters: **+x = front, +y = up, +z = passenger (right), −z = driver**; ground y = 0; the front axle sits at
  x = (wheelbase + overhangR − overhangF)/2 − 0.13 (Fleetwood: front axle 1.52, rear axle −1.57, track ±0.80, wheel radius 0.36, roof y≈1.40).
- How it works: `specFor(car)` merges `DEFAULTS` + the car's template. `buildCar` derives stations (axles, nose, tail, cowl, A/B/C pillars,
  door splits) from the parameters; hatchback/wagon/SUV roofs run back to a tailgate at `backlightRake`; pickups get a cab + bed. Most component
  positions are still the Fleetwood's numbers, run through `X()` (piecewise-linear map of the Fleetwood's tail / rear axle / cowl / front axle / nose
  onto this car's), `Z()` (body-width scale), `ZT()` (track scale) and height offsets from `rideHeight` / `wheelR` / `hoodY`. Engine parts are built in an
  engine frame (block centre; rotated 90° for transverse engines) so the belt, pumps, manifolds and transaxle follow the engine; the engine is lowered if
  it would poke through the hood and moved back if its belt would hit the fans, and the air cleaner / MAF drop with a low hood. With the `fleetwood94` parameters every part comes out as before (checked by comparing per-part mesh count,
  vertex count and bounding box against the hand-built version, plus side-by-side renders; only the hidden bit of rear quarter behind the rear door was dropped).
- Only the meshes that fit the layout are built (comment block at the top of car.js): rwd → transmission + driveshaft + rear-axle;
  fwd → transaxle + half-shafts; awd → transaxle + half-shafts + driveshaft + rear-axle; 4x4 → transmission + transfer-case + driveshaft + front-axle +
  half-shafts + rear-axle; steering box → steering-gear, rack → steering-rack; front-rotors + front-calipers | front-drums; rear-drums | rear-discs;
  optispark | distributor; trunk-lid | liftgate | bed by style; rear-doors only with 4 doors; fender-skirts only with `skirts`;
  rocker-panels only with `cladding`; turbocharger + intercooler only with `turbo`.
  main.js lists only those parts (`carParts()` = parts with meshes on the open car + `virtual` parts like Alignment) in the outliner, pins,
  part pickers, search and status bar.
- Helpers: `box`, `cylX/Y/Z`, `tube(points)`, `slab(x1,y1,x2,y2,width)` (tilted plate), `beam(a,b)` (3D bar), `rod(a,b,r)` (round bar, any direction),
  `sidePanel(shape, zInner, t, side)` (extruded side profile), `panelShape(... arch)` (wheel-arch cutouts; a door is notched when an arch reaches >15 cm into it),
  `polyShape`, `helix` (springs), `both(fn)` (mirror L/R).
- `add(partId, geometry, opts)` registers a mesh: material per mesh (flat shaded), optional edge lines (`EDGE.normal`), `paintRole`, `glassy`, `opacity`.
- Exports: `buildCar(car)` (→ `{ root, meshesByPart, layerGroups, spec }`), `specFor(car)`, `EDGE` (shared edge materials), `DEFAULTS`,
  `TEMPLATES` (`{ key: { label, ...parameters } }`; an unknown key falls back to `fleetwood94`).
- Fleetwood component placement follows the manual's location data where known: PCM LH forward engine compartment, underhood electrical
  center RH rear, IP fuse block behind LH dash, EBCM LH side of trunk, rear **drum** brakes (front discs), 4L60-E, rear wheel skirts.
  Battery placement (LH front) is a guess. It's a stylized map, not an exact replica; other templates reuse the same map.
- Trying a template without editing files: in the browser console `const m = await import('/js/car.js'); m.TEMPLATES.test = { label: 'Test', ... }`,
  then pick it in Car settings › 3D model (gone after a reload). Look from all sides with X-ray on: parts poking through panels mean a
  parameter is off (usually `hoodLen`, `hoodY` or `rideHeight`).

### Model catalog – 3D models for whole brands (`catalog.js`, `models/*.js`, `resolveAuto` in car.js)
A car whose `template` is **`'auto'`** (Add car's default for any car that isn't picked from the Car list) gets its model from
`resolveAuto(car)` → `{ key, over, tier, why }`; `tplKey(car)` is the key, `specFor` merges `over` last. Tiers, first match wins:
- **own** (tier 3): a hand-built `TEMPLATES` entry with `info` whose make, years and model match, the same style if a body is asked for,
  and every word of its `info.trim` (except body words) in the car's text.
- **catalog** (tier 2): `CATALOG_INDEX[make]` rows whose model name or alias regex (`a`) matches the model (or model + trim); the generation
  covering the year, else the nearest. Body: the car's `body`, else the maker's body name in the text (`named`: "EXT", "allroad"), else body
  words (`bodyFromText`: Avant / Touring / Cabrio / Crew Cab / Sportback…), else the closest the row offers (`SIMILAR`: a "4 door" Golf → hatch5).
  Drive from `car.shape.drive` or drive words (`driveFromText`: quattro, xDrive, 4MATIC, 4Motion, 4x4, Z71, K1500…) picks the row's `alt`.
  The engine label is matched against the row's `engines` (exact label → its params); other text sets V / inline / boxer + turbo only when it
  names a layout (`engineOver`), never a non-boxer on a Subaru.
- **generic** (tier 1): `generic/<body>` (dims in `GENERIC`) + the brand's `look()` + `shapeParams(car.shape)` + the engine text.
Rows are positional (format at the top of catalog.js). Brand file = `{ make, look(year, style, layout) → params, models: [rows] }`. Order
matters when aliases overlap (WRX before Impreza, Encore GX before Encore, Atlas Cross Sport before Atlas, Yukon XL before Yukon).
`derive()` works out everything else from wheelbase / length / width / height, layout (`LAYOUTS`: fwd, fwdi, awdt, fwdl, awdl, boxer, rwd,
awdr, rwds, awds, rwdl, rwdf, rear, truck, truckr, suvf, suvi, vanr; each sets drive, engine mount, suspension, frame…) and era:
overhang split (`FRONT`), hood length (`HOOD`), wheel size, ride height, hood height (low cars: `max(0.66, 0.66 + (1.42 − H)·0.6)` of the
roof so a 1.2 m Corvette's engine fits), glass rakes by era, roof length; `fit()` then keeps a lift body's roof ≥ 0.6 m, a sedan's trunk
≥ 0.38 m and a pickup's cab ahead of the bed. A hatch named Sportback / Gran Coupe / Coupe… gets a fastback (backlight 24°): the TT,
A5/A7 Sportback, 4 Series Gran Coupe, Arteon, and Corvette C4-C7 / Camaro and Firebird 3rd-4th gen are `hatch3:Coupe` / `hatch5:…`.
New builder styles for it: **`convertible`** (a coupe with a fabric top: roof slab + C pillars in `topColor` or near-black, no B pillar,
2 doors) and **`van`** (lift-style roof, like an SUV).
**Mid-engine** (`engineMount: 'mid'`, layout `rear`: R8 with `drive: 'awd'`, C8 rwd): a rear bulkhead at `bulkX = cowlX − 1.39` (behind the
seat backs; the floor stops there), no rear seat, no spare. The engine's flywheel end sits 0.28 m ahead of the rear axle unless its belt
would hit the bulkhead (then it moves back over the axle: the C8's does); `yE` is set from `deckY`. Transaxle = bellhousing + gearbox box
past the axle + differential on it, rear `half-shafts`; awd adds a `driveshaft` forward under the floor to a `front-axle` differential and
front half shafts. Coolant pipes, the battery cable and fuel lines run under the floor (y = RH − 0.04) to the front radiator / battery;
flat fuel tank under the seats; air box in the passenger side intake (turbo: intercooler beside the engine); exhaust off the back of the
engine to one transverse muffler behind the axle. Only the parts that build for the car are listed (`transmission`, `rear-axle`, `spare`,
`rear-seat` aren't). The body is still the normal coupe / convertible shape. V10 / V12 blocks are 0.16 m per cylinder pair (0.19 for
smaller V's) so a V10 fits; the master cylinder drops under the hood when it would show through (S-10 / Sonoma). Checked: the hand-built
and generic templates build exactly as before (per-part mesh count, vertex count, bounding box).
**Checking**: every template × first/last year must build (1169 builds); hood clearance = for every part of the engine / cooling / fuel /
electrical layers (not wiring, distributor, radiator hoses) sampled along its length against the sloped hood line, nothing > 4 cm above
it (0 of 590 now; the hand-built templates pass too). Then look at each brand in `/gallery.html` (3/4 front, side, 3/4 rear).
UI: Add car has a VIN row (`lookupVin` → fills year / make / model / trim / engine / transmission, `shape` and `body`), make / model datalists
(`BRANDS`, `catalogModels(index, make, year)`), **Body** select and **3D model** = `modelOptions()` (Automatic, hand-built, generic bodies)
with a note saying which tier was used (`autoNote`). The Car tab's 3D model panel has the same, with Body shown only for Automatic; editing
year / make / model / trim / engine rebuilds the model when the resolved key or overrides change. `manualCrit` uses the resolved template.

### parts.js
- `LAYERS` (14): body, glass, lights, interior, engine, cooling, fuel, electrical, drivetrain, suspension, brakes, exhaust, frame, wheels.
- `PARTS` (118): `{ id, name, layer, terms: [exact manual component titles], kw: [looser "title contains" keywords], ra: 'RockAuto query', tools: ['Harbor Freight queries'] }`.
  `terms` were taken from the V8 manual's actual component folder names (e.g. "Brake Rotor/Disc", "Air Flow Meter/Sensor").
- Names may contain `{engine}` / `{trans}`; use `partName(part, car)`.
- Adding a part = add an entry here **and** geometry in car.js with the same id. `virtual: true` marks a part with no mesh (Alignment) that every car lists.
- Layout-specific parts (built only when the template's parameters call for them): `transaxle`, `half-shafts`, `transfer-case`, `front-axle`,
  `steering-rack`, `rear-discs`, `front-drums`, `distributor`, `liftgate`, `bed`, `rocker-panels`, `turbocharger`, `intercooler` (alongside the Fleetwood's `transmission`, `driveshaft`, `rear-axle`,
  `steering-gear`, `rear-drums`, `optispark`, `trunk-lid`, `fender-skirts`, `rear-doors`).

### manual.js – part → manual matching (`matchPart`)
Scores every flattened tree node: exact `terms` match (100 − index) > exact kw (70) > kw prefix (50) > kw contained (30);
+8 if it has children (component folder), −1.5 × depth, +4 for the car's first manual, −25 for "Quick Lookups"/"General Information" unless strong.
Then collapses duplicates (same manual + root + title) into one entry with `also[]` locations, and drops matches nested inside an already-listed one.
Roots named "Parts and Labor"/"Labor Times" feed the labor/OEM panel; others feed "Service manual".

### Styling (style.css)
Blender-ish tokens in `:root`: `--hdr #262626`, `--area #2b2b2b`, `--panel #333`, `--widget #4a4a4a`, `--field #1f1f1f`,
`--blue #4772b3` (active), `--sel-row #334d80`, `--orange #ffcd05` (Peeg yellow: selection/accent fills, both themes), `--orange-t` (the accent as
text: `#ffcd05` dark, `#8f6c00` light, since yellow text is unreadable on white), `--viewport #393939`. 12px Inter, mono = JetBrains Mono.
3D selection: `EDGE.sel` (car.js) and the selected part's emissive (viewer.js) are `#ffcd05` too.
**Icons** were resized from the artwork in `docs/brand/` in a browser canvas (no Pillow on the laptop; the old `tools/make_icons.py` that drew a
car icon is gone). The maskable icon redraws the gradient (`rgb(150,0,225)` centre → `rgb(60,165,0)` at the corners, radial) with the logo at
~65 % so Android's circle mask doesn't cut it.
**Icons**: line icons only, no emojis (owner request 33). `I` (top of main.js) holds 24×24 SVG paths drawn with `stroke: currentColor`
(global `svg` rule: 14 px, stroke 1.7; smaller in `.btn`, `.tab`, `.hbtn`, `.mini`). `ic(key)` = `<span class="li-ic">` for an icon in front
of text in lists / rows (13 px, `--text2`; it takes the text colour in `.tb-note`, `.dg-buy`, group headings and post-its, whose paper is a
fixed colour). Icons beyond the left tabs: `diag` (troubleshooting), `people`, `pin`, `trash`, `doc` (scan), `camera`, `clip`, `box`
(ordered), `target` (show on the car / select), `pencil`. `.stable td.name > div.small` is block (not flex) so an icon + text wraps as one line.
The offline page in `sw.js` draws the car icon inline. Plain text marks (✕ ✓ ↗ ▸ ▾ arrows) stay as text.
Joined button groups `.grp`, collapsible `.pp` sub-panels, `.ol-row` outliner rows, `.sticky` post-its (`.shop` = green, default yellow, pin = red, shop pin = blue).
**Gotcha:** global `svg { width:14px; height:14px }` – any larger SVG needs an explicit CSS size (the gizmo has one).
**Light / dark theme** (View › Light theme): every gray and pastel accent is a variable in `:root` (roles like `--line`, `--line-d`, `--sub`,
`--pop`, `--chip`, `--hover`, `--text-body`, store colours `--c-ra`, `--c-amz` …), and `:root[data-theme=light]` redefines them all.
`js/theme.js` (plain script in each page's `<head>`) applies the saved choice (`localStorage garage:theme`) before the page draws;
`setTheme()` in main.js switches it. **New CSS must use the variables, not literal grays**, or it will look wrong in one theme.
Literal colours are fine only on fixed backgrounds (post-its, white product pictures, text on `--blue`).
**Narrow pages** (request 46): `#view-doc` is a size container named `doc`, so a page can change layout by the space it really has (a phone,
or a laptop with both side panels open), not just the screen width: `@container doc (max-width: …)`. Wide tables go in `.tbl-wrap` (they
scroll on their own instead of pushing the page sideways). The Maintenance (`.mt-table`, ≤ 620 px) and Shopping (`.shop-table`, ≤ 760 px)
tables turn each row into a card; their cells carry `data-l="Label"`, shown above the value. The viewport's `.vp-header` scrolls sideways
(`bindViewportUI`: wheel, `more-l` / `more-r` fades). Title rows with buttons wrap (`flex: 1 1 200px` on the title input).
**Phone CSS**: `@media (max-width:760px)` block (one area per `body[data-pane]`, `#mnav`, compact top bar, bottom post-it row, full-screen
modals) and `@media (pointer:coarse)` (touch sizes, 16 px fields so iOS doesn't zoom). The body grid column is `minmax(0, 1fr)`: grid/flex
children default to `min-width: auto` and a wide input or button row would otherwise widen the whole page past the screen.

**Christmas theme** (request 59): `window.peegXmas()` in `js/theme.js` is the only place with the dates (after the fourth Thursday of November, or December, by the browser's clock);
it sets `data-xmas` on `<html>` before the page draws unless `localStorage garage:xmas` is `false`. Colors: the last block of style.css, over
either theme. The top bar is a candy cane (`--xmas-cane`) with a string of lights that blinks inside its own SVG (`icons/xmas-lights.svg`);
everything on the bar sits on solid `--xmas-bar` so it stays readable. Only pressed / picked controls turn green (`--blue` is redefined on those selectors); blue that means something stays blue, and
`--orange` stays the selection color. `ui/xmas.js` checks once a minute, so a tab left open over New Year's changes back, and gives the 3D view
its scenery through `Viewer.setDecor({ group, tick })`: snow, a tree that shrinks away when it would stand between you and the car, when a
part is isolated or from underneath. With reduced motion nothing falls or blinks. Pictures: `icons/xmas-*.svg`.

---

## 8. LEMON manual format (what the parser expects)
- Static site: `index.html`, `pages/<n>.html`, `images/`, `icons/`. Each page: breadcrumbs `a.breadcrumb-part`, `<div class="main">…</div><div class="theme-colors footer">`.
- Tree pages contain `id='expand-all'` and nested `<ul><li><a name=… href='../pages/N.html'>`. Base manual page 3 is "all links on one page";
  the V8 manual uses split trees where component pages (e.g. "Brake Pad" p3216) are themselves tree pages → stored in `tree.json.sub`.
- V8 "Parts and Labor" tree: component → "Parts Information" (table `parts-table`: Part | Manufacturer | OEM Part # | Price | Notes) and
  "Labor Times" (table `labor-times-table`). Both use single-cell heading rows, often with unclosed `<tr>` (bold = top heading like
  "Replace"; then qualifiers like "Front" → "One Side"). Parsed by `table_rows()` in server.py into `ctx` + `cells`.
- Base "Labor Times": tables with `<th>` header (Applies To | Note | Standard Hours | Warranty Hours | Skill Level) and
  `<td colspan>` "Combination Procedure:" add-on rows.
- Procedure steps look like `<span class='indent-2'>\t</span>1.<span class='indent-5'>\t</span>Text` → `extractSteps()` reads `innerText` lines.
- The registry `roots` for a new manual come from `index.html` links; `add_manual.py` prefers the "all links on one page" tree when offered.

---

## 9. Shopping sources – decisions

Store probe results (plain server request with a browser User-Agent, Dec 2026):

| Store | Result | In the app |
|---|---|---|
| RockAuto | real catalog | live catalog + compare |
| PartsGeek | real catalog | live catalog + compare |
| Summit Racing | Imperva/Incapsula bot check | search link + clipper |
| Amazon | ~1.3 KB bot-check page; `X-Frame-Options: SAMEORIGIN` | search link + clipper + pasted links |
| Harbor Freight | 403 PerimeterX captcha | search link + clipper |
| AutoZone, 1A Auto | captcha | – |
| O'Reilly, CarParts.com | Access Denied (Akamai) | – |
| NAPA | Cloudflare challenge | – |
| eBay | 403 | – (official Browse API exists, needs a free dev key) |
| Advance Auto, Auto Parts Warehouse | no response | – |

Never bypass these protections (no headless browsers, captcha solvers or scraping proxies).
Legit future options: Amazon Product Advertising API (needs Amazon Associates keys), eBay Browse API (free developer key),
store affiliate product feeds. Checked Dec 2026: **neither Harbor Freight nor Summit Racing has a public developer API.** Both run affiliate
programs (Summit on impact.com; Harbor Freight reported on CJ or Impact) that may include product feeds after approval. Third-party
"Summit/HF scraper APIs" (Bright Data, Apify, parse.bot) exist but scrape the sites; don't use them.

- **PartsGeek**: vehicle page `https://www.partsgeek.com/ymm/<year>/<make>/<model>.html` (slugs: lowercase, non-alphanumerics → `_`, e.g. `town_car`)
  links ~950–1200 part types `…/catalog/<year>/<make>/<model>/<category>/<type>.html[?rp=<subtype>]`. Listing pages have ~50 products,
  each `div.product-info-container`: brand `span.product-title-red`, title `div.product-title`, `Part Number:`, `Notes:`, `Product Remark:`,
  `Position:`, price `span.product-price[...]` → `<span>$</span>41.97`, list price `span.product-strike`, thumbnail in the preceding chunk
  (`/assets/products/thumbn/…`). Parsed by `pg_parse_listing()`. Results cached 6 h in memory (shared `ra_cached`).
- **RockAuto**: server fetches with a normal browser User-Agent; HTML is server-rendered and parses cleanly.
  - Car catalog URL: `https://www.rockauto.com/en/catalog/<make>,<year>,<model>,<engine>,<carcode>` (Fleetwood: `…,5.7l+v8,1027381`).
  - Part types are found by reading the car page's category links, then each category page (0.6 s pause between requests), cached 30 days in `data/rockauto/<carcode>.json`.
  - Listings parse `tbody#listingcontainer[N]`: `.listing-final-manufacturer`, `.listing-final-partnumber`, `.span-link-underline-remover` (description),
    `#dprice[N][v]` (price), `/info/…` image, `moreinfo.php` link, `.listing-footnote-text`. Cached in memory 6 h. `&` in category names must be `%26` in URLs.
- **Harbor Freight**: returns HTTP 403 + PerimeterX captcha to scripts. **Amazon**: returns a ~1.3 KB bot-check page.
  The owner asked for a Harbor Freight catalog view; the answer given: not possible without bypassing their bot protection, which we
  won't do. Instead: search links that open their site + **the clipper**.
- **Clipper** ("＋ Send to Garage" bookmarklet on the Shopping page). It runs on the product page in the owner's own browser and reads:
  - JSON-LD `Product` (`name`, `offers.price`, `image`, `sku`/`mpn`);
  - Amazon selectors (`#productTitle`, `.a-price .a-offscreen`, `#landingImage`);
  - `og:*` meta as a fallback.
  It then opens `/clip.html#<json>` in a popup. That page picks the car and part and POSTs to `/api/cars/<id>/inbox`; the app merges it within ~5 s.
  The bookmarklet hard-codes the origin it was dragged from (`location.origin`), so re-drag it if the port changes.
- Amazon links are normalized by `cleanUrl()` to `https://<host>/dp/<ASIN>`; `asin()` extracts the id into `pn`.
- **Pasted links** (`link_info()` in server.py, one fetch per link, cached 6 h): RockAuto `moreinfo.php?pk=&cc=&pt=` pages have
  `.listing-final-manufacturer` / `-partnumber`, `#dprice[1][v]`, `/info/…` image, `aria-label="Part Description"` and a `moreinfotable` of specs.
  `pt` is RockAuto's part-type id, the same for every car, so `ra_type_by_id()` names it from any cached `data/rockauto/*.json` (or reads this car's
  catalog once). PartsGeek has no per-product pages, so a PartsGeek (or RockAuto catalog) link returns its listings as `choices`.
  Other hosts: JSON-LD `Product`, then `og:*` / `product:price:amount` meta; many stores answer 403 and the user fills it in or uses the clipper.
  Amazon, Harbor Freight and Summit (`NO_FETCH`) are never fetched. `check_link()` only allows http(s) on ports 80/443 to public IPs
  (redirects re-checked) so the hosted server can't be used to reach the NAS or the home network.
- Possible future: Amazon Product Advertising API if the owner gets associate keys (would give real search results).

---

## 10. Owner's look & feel decisions
- Blender/CAD styling (see §7). Dense 12px UI, grey neutrals, blue active state, orange selection, outliner + properties editor,
  viewport header, navigation gizmo, status bar with mouse hints and hit coordinates in inches.
- Post-its are intentionally skeuomorphic (owner's mockup): yellow paper + red push-pin for notes/checklists, **green paper + blue pin for shopping**, **pale-blue index card + silver pin for service history** (below shopping).
- 3D model: low-poly, flat-shaded, CAD-style edge lines, deep cabernet paint by default, chrome bumpers/grille, whitewalls, wire-style wheel covers, rear skirts.

---

## 11. Gotchas / things that bit us
- **Windows + Python `allow_reuse_address`**: multiple servers could bind 8765 at once and requests hit an old one. Now disabled; a second copy prints "Port … already in use" and exits.
- The owner ran two copies of `start_test.bat` once; their old processes are named `python3.13.exe` (not `python.exe`).
- Static files are served `no-cache` so browser module caching doesn't hide JS changes. Still Ctrl+F5 after big changes.
- The Viewer's render loop must not call `onFrame` before `viewer` is assigned (fixed: loop starts on next animation frame + guard).
- `material.transparent` toggles need `needsUpdate` (see §7).
- The preview config in `.claude/launch.json` runs the server on **8766** with `GARAGE_PORT=8766` so it doesn't collide with the owner's 8765 instance.
- Data migration (`migrate()` in server.py) moved the original single-car `data/workspace.json` into `data/users/local/cars/fleetwood94/`;
  if an old server writes that old file again, the newer copy wins and the previous one is kept as `.pre-migrate`.
- `tree.json` entries built before the registry change lack `short`; labels come from `/api/manuals` instead, so it doesn't matter.
- Bash heredocs with Python triple-quoted strings sometimes broke the agent's shell tool; writing patch scripts to a file and running them worked.
  Use raw strings (`r'''…'''`) in such scripts: a `'\n'` inside a normal triple-quoted Python string becomes a real newline and breaks JS.
- Git Bash `/tmp` ≠ Windows Python's `/tmp`; use the scratchpad path (cygpath -m) when both touch a file.
- The old server process keeps running old code while serving new front-end files from disk. After server-side API changes,
  stop any running instance before the owner uses the new pages (a stale server could save the new `{rev, doc}` body verbatim).
- No Docker on the owner's work laptop: the image can't be built locally; GitHub Actions builds it.
- CSS class names collide: `.split` is the panel splitter (4 px wide, hidden on phones) – that's why the spending lines are `.spent-split`.
  The shopping page's container is `.shop` (padding 14px 20px 80px), and history entries/dots by a shop also get the
  class `shop` (`.hdot.shop`, `.tl-card.shop`, `.h-card.shop`). Anything new that takes `e.by` as a class must reset padding, or be more specific.
  (A job form's shopping-list chips were `.chip-x.shop` at first and came out as big padded boxes: they're `.chip-x.lst`.)
- `.hform label` is a flex column (label text over its field): a checkbox label inside the history form needs `flex-direction: row`
  (`.hform label.hshop-in`, `.hform label.mt-chip`; the Counts as chips had the same problem).
- The phone CSS had `.hist, .shop { padding… }`, which also padded the shop-coloured dot (`.hdot.shop`) into a big blue oval; it's
  `.shop:not(.hdot):not(.tl-card):not(.h-card)` now (see the `.shop` note above).
- Static files are revalidated with `If-Modified-Since`, which has one-second precision: a file rewritten twice within a second (tree.json
  during a bulk install) came back as 304 with the old copy. `manual.load()` fetches tree.json with `cache: 'no-store'`.
- `manuals_writable()` used one fixed probe file name; two requests checking at once collided on Windows ("isn't writable"). It uses
  `tempfile.mkstemp` now.
- LEMON over https from Git Bash's Python 3.10 failed with "certificate has expired" (old CA bundle); the laptop's Python 3.13 and the
  Docker image weren't tried against the real site yet. If the NAS shows that error in a LEMON download, it's the image's CA certificates.
- **CSP**: a page that suddenly can't load a library, or a button with an inline `onclick` that does nothing, is the Content-Security-Policy
  (§6 Security headers): add the package to `libs.LIBS` and load it from `/lib/npm/` / bind the handler in JS. DOMPurify itself makes Chrome log "Executing inline
  event handler violates…" while it cleans a note that contains one; nothing ran (the output is clean).
- Python's https on the owner's work laptop fails with CERTIFICATE_VERIFY_FAILED (the work firewall re-signs certificates), with plain
  `urllib` too: RockAuto / pasted links / LEMON can't be tried from there. Test the link guards with http:// or an unverified context.
- PowerShell: commit messages with quotes get mangled as arguments; write the message to a file and `git commit -F file`. `git push` prints to
  stderr, so PowerShell reports exit code 255 / NativeCommandError even when the push worked: read the output.

---

- **The Claude desktop app's browser pane can't register service workers** ("An unknown error occurred when fetching the script", also
  with the old sw.js). Test `app/sw.js` with a mocked worker in Node (vm context with fake `caches` / `fetch`; mocked Responses must keep
  `type` / `redirected` through `clone()`), or in a real Chrome over https / localhost.
- **api.nhtsa.gov is blocked on the owner's work laptop network** (an Akamai error page; vpic.nhtsa.dot.gov works). Test recalls with a
  stubbed `http_get` or by overriding `fetch` for `/recalls` in the page.
- **The Claude app's browser pane refuses the Wake Lock and Fullscreen APIs and blocks `window.open` from scripted clicks.** Garage mode
  shows "Screen may turn off" there; test print pages (service record, job sheet) by writing their HTML into an iframe's `srcdoc` or
  overriding `window.open`. On a real phone / desktop Chrome they work.
- **Splitting main.js** (request 38): a regex-based mover must allow `$` in names (`$`, `$$`), must not strip "comments" (`image/*` in a
  string looks like one), and must treat `...name` as a use of `name`. Everything else it reported as an assignment to an imported binding
  was a false positive (`car=` inside URL strings) except one (`garage = …` → `setGarage`).
- **The Dockerfile copies the server's `.py` files by name.** Request 40's `locations.py` wasn't on that line, so the first image with it
  crashed on `import locations` and the site was down (cloudflared: "connection refused") until it was added. `tests/test_server.py`
  `Image` now fails when a module server.py imports (directly or not) isn't copied. `main()` also catches a failing
  `locations.migrate()` so a conversion problem can't keep the site down (it retries on the next start).
- Patch scripts that convert `\n` to the file's CRLF must do it once: converting a block that already has CRLF gives `\r\r\n` (git then
  shows the whole file changed). Check with a `\r\r` count of 0.

- **`node --check file.js` treats a browser module as a script** and missed a `const` declared twice (request 55: a comment had swallowed a
  closing brace), which stops the whole app from loading. Use `node --input-type=module --check < file`, then load the page.
- **A script that clicks every button in the browser pane opens real save windows** on the owner's screen (the spending report's CSV,
  request 56). Before such a sweep: make `HTMLAnchorElement.prototype.click` and file inputs' `click` / `showPicker` do nothing, and skip
  buttons that export, download or pick files.

## 12. Roadmap / ideas (not started unless noted)
0. **Hosting it as a website** – done: deployed on the owner's NAS (Portainer stack, GHCR image, Cloudflare Tunnel → garage.frankbrown.it;
   `docs/HOSTING.md`). After each push the owner re-pulls the image in Portainer. Remaining considerations:
   - the manuals are copyrighted LEMON content – keep them private to logged-in users, don't make them publicly crawlable;
   - RockAuto/PartsGeek may treat a datacenter IP differently from a home PC – keep request volume low, keep caching, and be ready
     for them to block; never work around a block;
   - the clipper bookmarklet uses the site's origin, so it works the same once hosted (users re-drag it from the hosted site);
   - move the per-user JSON files to SQLite if several people edit at once (the whole-document PUT is last-write-wins).
1. ~~Local login for friends~~ (done; last sign-in / last seen and a sign-in log too). Ideas: self-service invite links, per-car activity log
   ("Bob added a note"), email/password reset (needs a mail service).
2. **More cars**: owner has 3. For each: upload its LEMON zip (Garage › Manuals…, or `tools/add_manual.py`); Add car → Find on RockAuto; tick manuals.
3. **Per-car 3D templates**: the parametric builder is done (§7). For each of the owner's cars, add one `TEMPLATES` entry
   (wheelbase, overhangs, track, heights, layout options). Ideas: per-car parameter overrides stored on the car (tweak dimensions in
   Car settings without code), more engine shapes (rotary, diesel; boxer and mid-engine are done), dual-rear-wheel pickups. Done since: the van
   and convertible styles, the model catalog (§7) and bulk manual install. Next ideas: more brands (Ford, Toyota, Honda, Nissan… = one
   `models/<brand>.js` each), EVs (no engine bay), a cab-forward body for mid-engine cars, rear-engine cars (911-style).
4. **"Make a page for a 2006 Honda Civic" from a prompt** (owner's hypothetical). Feasible flow for an agent session:
   - RockAuto: `/api/rockauto/vehicle?year=2006&make=Honda&model=Civic` already returns the engines (tested: 1.3L hybrid, 1.8L, 1.8L CNG, 2.0L).
   - Manual: the owner downloads the LEMON zip for that car (in Peeg: Garage › Manuals… › Find on LEMON Manuals…, typing the check word
     themselves), or `add_manual.py` with a zip. Don't build automated scraping of the manual site.
   - Model: add a `TEMPLATES` entry in car.js with that car's dimensions and layout (§7), and adjust parts.js terms to that manual's component names.
   - Create the car via `POST /api/cars` (or the Add car dialog).
5. Possible niceties:
   - Undo for deletes.
   - ~~Export/import a car~~ (done: Hand over, request 54). A read-only link for a buyer instead of a zip was suggested too, not built.
   - ~~Print a job sheet~~ (done, request 37).
   - ~~Torque-spec quick panel per part~~ (done, request 54).
   - Photo attachments on notes (stored per car).
   - ~~Mobile-friendly layout~~ (done). Next: try it on a real phone; offline copies of open pages; photo attachments from the phone camera.
   - ~~Offline vendoring of the CDN libraries~~ (done: `libs.py`, request 54).
6. **Tabled by the owner** (don't start these without asking; each was discussed and put off):
   - **Updates without downtime + staging** (request 49, Dec 2026; for now the owner updates at night). Today an update takes the site
     down ~15-20 s: python is PID 1 in the container with no SIGTERM handler, so Docker waits its 10 s kill timeout, then the new
     container starts (the clean stop on SIGTERM was built in request 54, so it's a few seconds now). Plan: (1) stop cleanly on SIGTERM (done); a Caddy container between cloudflared and Peeg that holds and retries requests
     during the swap (`lb_try_duration`); a "Peeg was updated, reload" note when the build changes under an open tab. Not two production
     copies at once: data is JSON files with in-process locks, and the Discord bot would run twice. (2) A staging stack at
     `staging.garage.frankbrown.it` on the same tunnel: its own data folder (a copy of production, refreshable), **admins only**, the
     Discord bot posting **only in a test channel**; every push builds the image staging runs, production stays on the last published
     release. (3) A Releases admin page: the features in the staged version with a checkbox + notes each; every new feature ships behind a
     switch (on in staging, off in production until ticked); fixes / restyles / data changes ride with the version ("comes with this
     version"); **Publish** is **automatic** (owner's choice: Watchtower on production + a GitHub token in Portainer moves the release);
     **Send back** makes a prompt listing the unticked features and notes to paste to Claude. Build order: 1, then 2, then 3.
   - **RockAuto ordering** from Peeg (request 37: "Not now").
   - **Two-step sign-in** (request 38).
   - **Google Drive backups** (request 38: "I can deal with that at a later date").

---

## 13. How to test
**Automated** (owner request 37): `python -m unittest discover -s tests -v` (~15 s, stdlib only). `tests/_env.py` sets `GARAGE_DATA` /
`GARAGE_MANUALS` to a temp folder and `GARAGE_BACKUPS=off` before importing anything; `fresh_data()` gives each test an empty data folder.
`test_store.py` (accounts, roles, sharing, merge / tombstones / undelete, activity, fuel log + specs, invites), `test_fun.py` (hand values, claim, collecting by itself under 1,000, bets, 600
random rounds where the balance change must equal `net`), `test_backup.py`, `test_server.py` (recall parser + fallback, fetch allow-list,
and `Smoke`: a real `server.py` on a free port with `GARAGE_ADMIN_USER`: signed-out 401s, X-Garage check, CSP header, car + save +
activity, invite flow). `.github/workflows/docker.yml` runs them first (job `test`, also on pull requests); `build` needs it.
`test_locations.py` (request 40: location rules and limits, who sees which tools / spare parts, also fits, `patch_part` / `place_tool`
rights, bought tools with a place, and the conversion: runs once, nobody loses sight of anything, where each thing went) and
`test_server.py`'s `test_locations_routes`.
`test_notify.py` (request 41): RFC 8032 vectors, the due rules, a stand-in Discord on a local port (DM once then weekly, a private thread
per person made again when deleted, only chosen cars you can open, signed / unsigned clicks, Snooze, Mark done → history + mileage, a
bad odometer, view-only, Link Discord incl. a wrong account / reused state / a Discord account already linked, the admin channel check).
**Request 41 by hand:** a scratch server with `GARAGE_DISCORD_API` / `GARAGE_DISCORD_AUTHORIZE` pointing at the test's FakeDiscord run on
its own (plus an `/oauth2/authorize` that redirects straight back): Notifications › Link Discord round trip, Send a test (DM), Accounts ›
Discord channel save + Check the bot, thread mode + Check everyone's maintenance now (thread made, pinged), Mark done posted to
`/api/discord/interactions` with a signature from `ed25519.sign` → the Maintenance page shows it done, `/?car=…&open=maint`, 375 px.
Not testable from the work network (no discord.com), but the owner set it up on the real Discord and confirmed it works.
`test_notify.py` `Fuel` (request 42): the thread in the fuel channel with a button per car, the panel edited when the cars change,
keep-open (archived → opened, deleted → made again), no channel → refused, the form's fields, a fill-up then MPG (price per gallon too),
a partial fill, refused inputs (odometer text / lower than the last fill-up, gallons, cost), Undo (trash, tombstone, odometer back),
view-only, moving the fuel channel.
`test_notify.py` request 43 (in `Reminders`): only ticked items on cars you can open (and the seed from the old car choice), the
confirmation (overdue now / not logged yet / a draft item / All in one), nothing sent while reminders are off, Example (greyed-out
buttons, no `sent` record, a draft), patch notes (only the newest the first time, then the new ones oldest first, the channel found by
name, no channel → error + an hour's wait, Post it now, an admin's channel).
`test_request58.py`: a project's photos in a hand-over, and `workspace.js` + `toolbox.js` run in Node against a stand-in server (typing while a
save is merged, no connection, records keeping their identity).
**Request 45 by hand:** a scratch server seeded with a car (history, schedule, shelf part, fuel, a finished project, a warranty) shared
view-only with bob: Glovebox presets (a hidden radio code, Show, a how-to with steps), Quick items card; Quote checker with an 8-line
dealer estimate (upsells, not due / done lately, the cabin filter not matched to the engine filter, Do / Skip, the totals, Log what I
approved → a planned history draft); admin preview of Peeg Wrapped 2026 through all cards; `GARAGE_WRAPPED_TODAY=2027-12-05` → the note
and the menu item; 375 px for all three; bob's API: no preview, can read the glovebox. `test_wrapped.py` + `test_wrapped_route` +
`test_glovebox_and_quotes_merge`.
**Request 44 by hand:** the same scratch setup with a car shared with bob (edit, linked, thread mode) and sam (view, not linked): Make a
shared thread (thread + both added + the hello at the stand-in), Check everyone's maintenance now → one message in it tagging both and no
DMs, Accounts › Discord › Shared threads, the Notifications checkbox off (note + archived), on again from the page at 375 px (same thread).
**Request 43 by hand:** the same scratch setup with the real `patches.json`: the bell off / on (a confirmation at the stand-in), the form's
Remind me on Discord + Send an example, Notifications All / None and the page following it, the note posted to #peeg_patches 90 s after
start, Accounts › Discord's Patch notes section, 375 px.
**Request 42 by hand:** the same scratch setup; Accounts › Discord with both channel IDs, Notifications › Make my fuel thread (thread +
panel at the stand-in), signed `pg:f` / `pg:fm` posts → the Fuel page shows the fill-ups with the same MPG as the app's own maths; Undo;
an open tab's odometer followed the server up and back down (`syncMileage`); the dialog at 375 px.
**Request 40 by hand** (scratch copy seeded with three people, a group with shared tools, a floating tool, a kept-at part and two cars,
then converted): the board shows the converted locations / bins; drag a card between bins and onto another location card; the Details
inspector's selects move it; New bin, Location settings (rename, add someone, bins ↑ ↓ ✕); Elsewhere; Add tool / Add spare part with a
place; a part on the other car with the same part number says "Also fits"; Bought, not put away yet → Put in / Fitted → Fitted lately →
Back in the toolbox. As a non-admin through the API: moving between bins in someone's location works, moving it to another location /
taking a person out / a sixth location → 403. Accounts: Add person (Make one), the person panel (roles tick, password, Admin asks first),
Roles / Groups cards, Sign-in log. 375 px (board stacks, tables scroll or drop columns) and the light theme.
**Request 39 by hand:** Quick items cards open their pages; Maintenance page › Spending report / Service record; Garage menu has
Quick items and none of the moved items; Toolbox page › Spare parts: On the shelf, Fitted (toast), Back on the shelf, the stat jumps
there; left Toolbox panel lists the spare parts and a click flashes the row; 375 px and the light theme.
**Request 38 pages by hand:** garage mode on a checklist (Done / Skip / Back / keys, photo, end → Log in history, specs at 375 px);
fuel: three fills (full, partial, full) → MPG and cost per mile, odometer raised; spending with history + shopping + fuel, a single year
(months), All cars, CSV; specs fill (stub `/api/search` + `/api/page` if the car has no manual); codes `32`, `P0300`, `P1234` → chart;
shelf: add, a matching shopping add → toast + row note, Fitted, sort a bought item; service record with a receipt image (iframe `srcdoc`).
**By hand** (the UI):
Run on a free port: `set GARAGE_PORT=8766 && python server.py`, open http://localhost:8766, widen the window to ~1600 px.
- Outliner: expand Brakes → click "Rear drum brakes": X-ray turns on, tires ghost, Part tab fills, post-its show the linked note/checklist with leader lines.
- Part tab: manual sections list (chips open pages/sections), labor table ("Replace · Front · One Side 1.0 h" for calipers), OEM numbers (RA / + buttons).
- Open a procedure page → "Make checklist from steps" (Brake Pad: Service and Repair → 13 steps).
- Notes: type `[[cali` → menu → chip; `/` menu; `# `, `- `, `[] `, `> ` and **bold** shortcuts; paste a screenshot, a YouTube link and a
  web page on empty lines; Ctrl+Z / Ctrl+Shift+Z; tick a to-do; the M↓ button shows the same text as Markdown. The browser pane's typing
  tool inserts whole strings at once, so shortcuts need one `insertText` per character (a small `typ()` helper with `execCommand`).
- Paint tab: swatch changes body live; Panel overrides; select a body part → Part tab "Panel color".
- Garage menu → Add car (e.g. 2006 Honda Civic → Find on RockAuto → pick engine) → switch back → remove it.
- Shopping: RockAuto finder (brake pad → 44 listings for the Fleetwood), Amazon/HF panes, paste link, clipper:
  `fetch('/api/cars/fleetwood94/inbox',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'x',url:'https://www.amazon.com/dp/B000TEST12'})})` then focus the window → item appears.
- Gizmo click axes; T / N collapse; drag splitters; global search (Ctrl+K) "oil pressure".
- Compare: select Front calipers & pads → Parts & tools › Compare prices → ~94 listings (RockAuto 44 + PartsGeek 50), lowest marked; Front/Rear filter; switch PartsGeek type.
- Service history: History tab › + Log → add a previous-owner entry and an in-progress project → add a progress update → Mark done; the part's Properties
  shows "Last done"; a checklist's **Log in history** prefills the done steps. Logging a mileage higher than the car's raises `car.mileage` – reset it after tests.
  **Board** toggle: three columns with counts and cost totals (planned = "est."); drag a card to Done → "Status: … → Done" in its log and an end
  date; click a card → full card with "▴ Less"; "total spent" excludes planned jobs. Drags can be simulated in the console by dispatching
  `dragstart` / `dragover` / `drop` with one `DataTransfer` (types `text/x-history`, `text/x-project`).
- Scanned reports: draw an invoice on a canvas (shop name, `Date: 03/14/2025`, `Mileage Out: 142,318`, work lines, `TOTAL DUE $396.05`) and set it on `#hscan input` with a DataTransfer → the form fills in; a minimal hand-written PDF (Helvetica text) goes through pdf.js without OCR. Search the VIN from the scan in `#hq` → 1 match, highlighted. Cancel deletes newly added files; deleting the entry 404s its files. HEIC: fetch libheif's `examples/example.heic` (raw.githubusercontent.com allows CORS) into a File → original + JPEG copy (`view`) + preview stored, card opens the JPEG.
  Co-owners: a second account on `127.0.0.1:<port>` (cookies are per host, so the `localhost` tab stays signed in) sees the tool under
  Co-owned with others, edits it, Leave. Reset `car.mileage` afterwards (scanned mileage raises it).
- Projects: board total spent = sum of the cards' spent, plus per-column totals; on a project page ▸ expands a checklist/note; tick a step there.
  Board order: a real mouse drag of a card up its column (yellow line), Sort → Name, drag a card into another column below a card → status
  changes (logged), sort goes back to My order with a toast, the left list follows.
- Checklist board: Columns Status / Type / Project / Car part; drag a card into another project (its Project changes), up a column, onto a
  Done column under Status (refused with a toast); Find…; + Checklist with a typed name opens it; 375 px: nothing sticks out.
- Troubleshooting: Checklists › + Troubleshoot → type the first check, add answers (one to a cause, one to a check, Yes / No), add a suspect in
  the list and hang it under a check (answer form's "→ <suspect>"), click answers on the chart (path yellow, causes on other branches "Ruled
  out (auto)"), set a cause Found → summary / left list / post-it / project row say "Found"; Log in history notes; delete a box with children;
  type in a box's text then click straight into the Symptom field (the typing must stay). At ~1600 px with both side panels open the side panel
  goes under the chart; at 375 px nothing sticks out sideways. Drag a Goal / Notes box taller, switch tabs and back → same height.
  Parts for a cause: link a shopping item from the cause's panel, add one by name + price, one with the box empty (cause's name) and one by
  a pasted Amazon link (blocked → url / source / ASIN kept, toast); the box and suspect row show the cart icon + total; status from the cause shows on
  the list; ✕ unlinks; a car part saves on the node; Found + Log in history → "Parts: …" under Found. An action: link a tool from the
  list, add a Supply, tick Done → badge "2 items $… · 1 have", the history note's "Did: … (used: …)".
  Part 2: first box → Action, add a Group (two checks, + cause on each), an action and a second group under it; tick Done, mark checks OK /
  Bad in the boxes (way on / causes light up or fade); drag an action onto the line above another box (real mouse drags work in the browser
  pane; drops can also be simulated with `DragEvent`s sharing one `DataTransfer`), a suspect row onto a group's check row, a box onto Start;
  a group onto the box under it must not highlight or change anything; a cause onto a line label is refused; Move it… → First. A checklist
  step dragged by its grip lands above / below the row it's dropped on.
- Fun stuff: as admin, Help › Fun stuff → 1,000; Deal, Hit / Stand (dealer's second card shows "??" in `/api/fun` until the round is
  over), a pair → Split, Double on a split hand (results per hand, round total); Claim 100 → button counts down, a second claim → 403;
  reload the page with the tab open (it must draw, not stay blank); 375 px: nothing sticks out. An account without the Blackjack role:
  no Help item, every `/api/fun*` → 403; tick Blackjack for it in Accounts → it starts at 1000. Rules check without a browser:
  import `store` + `fun`, `store.init(<scratch dir>)`, play a few thousand rounds with `fun.act` and assert each round's balance change
  equals `game.net`. Leaderboard: a second account with the role plays a few hands through the API → listed first with its win %;
  a third without the role → not listed (and 403).
- Toolbox: add a tool by hand; a shopping item of kind Tool set to Ordered/Have appears in the toolbox (with its car/project); adding a toolbox
  tool to another project doesn't change that project's spent; adding a tool you own to a shopping list shows "you already have …".
- Sharing (two accounts on a scratch copy; the second account can be driven with urllib + a cookie jar): share a tool and the whole toolbox →
  the other account's `GET /api/toolbox` has them in `shared`; bogus / own names are dropped from `shares`. Share the car → shopping Status
  gets a "bought by" picker (auto-filled when you mark it bought); totals split per person; switching a Tool item's buyer moves it between
  the two toolboxes (hidden with `gone`, back when switched back); history form has "Paid by".
- Groups / parts owned together, before request 40 (two scratch accounts made through Manage accounts, driven with urllib + a cookie jar): bob creates a group
  with jim → both `GET /api/groups`; a tool with `shares: ["group:<id>"]` reaches jim with `groups: [id]`; a `kind: "part"` in `shareAll`
  doesn't reach jim unless he co-owns it; jim can add people but gets 403 removing them or deleting; after jim leaves, `groups` is empty.
  In the app: the people button on a shopping item → tick bob, kept at bob's → Have it → it's under Parts owned together for both; change Kept at in the
  toolbox, edit the shopping item → the toolbox value stays. Delete the test accounts afterwards (that also takes them out of groups).
- Accounts / sharing: run against a **copy** of the data (`GARAGE_DATA=<scratch copy> GARAGE_PORT=8767 python -u server.py`),
  never the owner's real folder. Check: signed-out `/`, `/clip.html` redirect; `/api/*`, `/m/*`, `/data/*` → 401; POST without
  `X-Garage` → 403; wrong setup code refused; setup migrates the legacy garage; Accounts › Add person adds a user; Car › Sharing; as the
  friend (curl with a cookie jar) view-only writes → 403; two saves from the same rev → second one comes back `merged` with both
  edits and tombstoned deletes; an open tab shows the other user's change within ~10 s.
- LEMON pass-through: never against the real site from a script. Run a stand-in on another port with LEMON's page shapes (a year page with
  a `li-folder` / `ul.hidden` folder, a manual page with `/bundle/…`, a bundle page with the `captcha` form that answers a zip for the right
  word and 403 otherwise, a page with a `<script>` and `onclick`), start Peeg with `GARAGE_LEMON_URL=http://127.0.0.1:<port>`, and check:
  frame opens at the car's make / year, no script ran, links / CSS / images under `/lemon/`, a download shows progress, installs and links to
  the right car only, a wrong word shows their error, three POSTs at once → one 200 + two 429, a POST with another Origin / no Origin /
  `Sec-Fetch-Site: cross-site` → 403.
- Security (after changes to auth, sharing, uploads or anything that puts stored text in the page): on a scratch server with an admin from
  `GARAGE_ADMIN_USER`, script the attacks with urllib (accounts with no role, Manual adder, a car shared for edit): signed-out access, POST
  without `X-Garage`, `/..%2f` / `%5c` traversal under `/`, `/js/`, `/m/`, another account's car / workspace / files / inbox / shares,
  admin and manual APIs as a plain account, a session after sign-out, `/api/link` and a car's `rockauto` / `partsgeek` link at
  127.0.0.1 / 10.x / 169.254.169.254 (a local listener must see nothing), sign-in floods with `X-Forwarded-For` / `CF-Connecting-IP`,
  `X-Forwarded-Proto: http` → 301. Then save `"><img src=x onerror="document.documentElement.dataset.x=1">` into ids, `by`, `status`,
  `kind`, names and a note body of the shared car, and a manual zip with `onerror` / `<script>` / an SVG script; open every view as the owner
  and check `document.documentElement.dataset` stays empty and the console shows no "Executing inline event handler" except DOMPurify's.
- Clean up any test cars/items afterwards. The owner's real data: `data/users/local` (legacy, until they sign in) on the laptop,
  and on the NAS once deployed.
