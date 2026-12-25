# Peeg

<img src="docs/brand/peeg-logo.png" alt="Peeg" width="96">

Peeg (formerly "Garage") is a repair workspace for your cars, in the browser. Each car keeps its own manuals, 3D model, paint, projects, notes, checklists,
service history and shopping list; your tools live in a toolbox shared by all your cars. Friends can have accounts, and cars can be shared.

Picking this up in a new Claude / Codex session or on another machine? Read **[docs/HANDOFF.md](docs/HANDOFF.md)** for the full picture, and **[AGENTS.md](AGENTS.md)** for the working rules. After cloning, the manuals have to be rebuilt from the LEMON zips (HANDOFF §3).

## Hosting it (NAS + garage.frankbrown.it)
See **[docs/HOSTING.md](docs/HOSTING.md)**: Docker/Portainer stack, Cloudflare Tunnel, first sign-in, accounts and sharing.

## Start it
Run `start_test.bat`, or `python server.py`, then open http://localhost:8765. The first start prints a **setup code** in the console window; enter it on the page to create your admin account (your existing garage moves into it). Only one copy can run at a time. If a second copy finds the port taken, it says so and exits.

## Layout (Blender-style)
- **Top bar**:
  - **Garage** menu and the car button: switch cars, add a car, open car settings, remove a car; also Projects board, Quick items, Toolbox, Manuals….
  - Your name (top right): change password, **Notifications…** (Discord reminders), **Accounts** (admins), sign out.
  - **View** menu: panels, X-ray, explode, overlays, camera views and **Light theme** (remembered per browser).
  - From the day after Thanksgiving Peeg wears a **Christmas theme** (candy cane bar with lights, snow, a tree by the car). It goes away
    by itself when the new year starts;
    **View › Christmas theme** turns it off sooner (remembered per browser).
  - **Search, Spotlight style** (`/`, `Ctrl+K`, or click the search box): a panel in the middle of the screen with a Top hit, results
    grouped by kind (pages and boards, parts, projects, checklists, cars, the shopping list, tools, maintenance, torque specs, RockAuto
    orders, manual, notes, glovebox, history; part numbers and order numbers work too) and a preview of the
    highlighted one. With nothing typed it shows what you opened from it lately and every page; words like "mpg", "radio" or "dealer"
    find the page they belong to. Arrow keys, Enter, Esc (clears, then closes).
- **Left panel** (hide with `T`), with tabs for:
  - **Outliner**: layers with eye toggles (Ctrl-click an eye to show only that layer), and parts with note / checklist / shopping badges.
  - **Manual browser**, **Quick items**, **Search**, **Projects**, **Notes**, **Checklists**, **Service history**, **Shopping**, **Toolbox**.
  - **Quick items** (the tiles icon, just above Search) is a dashboard of the car's everyday pages, each a small card that opens the page:
    **Maintenance schedule** (what's due, with **Spending report** and **Service record** under it), **Safety recalls** (how many are
    open), **Quick specs** (the first few), **Fuel & mileage** (last tank and overall MPG, cost per mile), **Glovebox** (radio code,
    paint code, warranty…), **Quote checker** and **Trouble codes** (type a code to look it up; recent ones as buttons).
- **Tabs** over the middle area hold open pages, notes, lists and boards. With many open they shrink, then scroll (mouse wheel); middle click closes one.
- **Viewport**:
  - Presets, X-ray, Explode and Isolate buttons.
  - Overlays: **Post-its**, **Pins**, **Grid**.
  - Navigation gizmo: click an axis to look down it.
  - Hit coordinates show in the status bar.
- **Post-its**: when you select a part, its notes (yellow), checklists (yellow, tickable; troubleshooting ones list the causes still in play),
  shopping items (green) and work done on it (pale blue)
  appear as pinned post-its next to the car, with leader lines to the part.
- **Properties** (hide with `N`):
  - **Part**: manual sections, labor times, OEM numbers, parts and tools, linked notes, and that panel's own color.
  - **Car**: vehicle details, which manuals it uses, RockAuto catalog, 3D model, and the garage list.
  - **Paint**: body color and finish, vinyl top, interior, and per-panel overrides (e.g. a primered fender).
  - **Details**: whatever you clicked on the Toolbox or Accounts page (a tool, a spare part, a person).
- Drag the thin bars between panels to resize them. In a checklist, drag a step by its ⠿ grip to move it. Text boxes grow with what you type, and ones you drag taller stay that size. If you switch tabs halfway through a form, what you typed is still there when you come back.

## Adding a car
In the **Garage** menu, choose **Add car…**:
1. Pick the car from the **Car** list if it's there (Audi S5 B8.5, BMW 328is E36, Buick Park Avenue and Roadmaster, Cadillac Fleetwood,
   Honda Civic 8th gen, Subaru WRX VB, Subaru Impreza WRX wagon and WRX STI, Volkswagen GTI Mk4), then its **model year** from that generation's years. Make, model, engine, transmission, paint and the 3D model
   fill in; the year picks year-specific parts (e.g. a 1993 Fleetwood gets the L05 and a distributor, a 1994-96 the LT1 and Opti-Spark).
   Where buyers had a choice, **Engine** and **Transmission** become dropdowns of what was offered that year (e.g. a GTI's 2.0, 1.8T or VR6),
   with **Other…** to type anything else. The engine you pick shapes the 3D model (a VR6 GTI gets a V6 and no turbo). You can change both
   later under the Car tab.
   Otherwise choose **Other car** and type year, make, model (and trim), or paste the **VIN** and press **Look up** (NHTSA's free decoder fills
   in year, make, model, trim, engine, transmission and body). The **3D model** stays on **Automatic**, which picks, in this order:
   - a hand-built model of that exact car (the list above);
   - the **model catalog**: one entry per generation for Audi, BMW, Buick, Cadillac, Chevrolet, GMC, Mercedes-Benz, Pontiac, Subaru and
     Volkswagen, 1990 to today, in every body it came in (an A4 Avant, a TT Roadster and an S5 coupe all look different). Body words in the
     model or trim ("Avant", "Cabriolet", "Crew Cab", "Sportback", "allroad", "EXT") choose the body; "quattro", "xDrive", "4x4"… the drive;
     the engine picks V / inline / boxer and turbo;
   - a **generic body** (sedan, coupe, wagon, pickup…) in the brand's look, with the engine and drive from the VIN, for anything else.
   The note under it says which one you got; **Body** overrides the guess. Dimensions are approximate and EVs aren't in the catalog.
   **Help › 3D model gallery** shows every model of a brand at once.
2. Click **Find on RockAuto** and pick the engine. That links the live parts catalog.
3. **Manual** says whether a manual for this car is already installed (same make and model, from the same generation, or within two
   years for a car without its own 3D model). If yes, it's linked to the car when you add it. If not, leave **find it on LEMON Manuals**
   ticked and the manual finder opens right after the car is added. Car settings › Manuals has the full list to change it later.

A new manual comes from a LEMON zip. Upload it in the app: **Garage › Manuals…** › **Choose zips…** (one or many), **Choose a folder…**, or
drop the zips on the dialog. With **Install each one right away** (on by default) every manual is installed under its own name and linked to
each of your cars it fits; manuals that are already installed are skipped. Untick it to check each name and click **Install** yourself.
The server unpacks and indexes each one.
No zip yet? **Find on LEMON Manuals…** in the same dialog shows the LEMON Manuals site inside Peeg, starting at your car's make and year.
Open the manual, click its **Download .zip** link, type the word the site asks for and click **Download manual**: the zip downloads straight
to the Peeg server (not your computer), installs itself and is linked to your cars it fits. One download at a time.
Adding manuals needs the **Add manuals** permission (role **Manual adder**); removing one, or replacing an installed one, needs
**Remove or replace installed manuals** (role **Manual management**, which can add too)
(admins have both; give them to others with a role under your name › **Accounts**: tick it on a person, or under Roles).
From a terminal it still works too:
```
python tools/add_manual.py "C:\path\to\LEMON 2006 Honda Civic.zip" --key civic06 --label "2006 Civic" --short Civic
python tools/add_manual.py "C:\path\to\folder of LEMON zips"      # many at once, named automatically
```
Each hand-built 3D model is one parameter set in `app/js/car.js` (`TEMPLATES`); its `info` (make, model, generation, years) puts it in the Car list.
Catalog models are one line per generation in `app/js/models/<brand>.js` (format at the top of `app/js/catalog.js`).

## Notes
A note is one page you read and write in the same place (like Notion or Confluence). Click anywhere and type.
- **Type `/`** for blocks: headings, bulleted / numbered / to-do lists, quote, note / tip / warning / danger boxes, code, divider, table,
  photo or PDF, link card or video, a link to a part / manual page / note, today's date, the car's odometer. The toolbar on top has the same.
- **Markdown shortcuts** as you type: `# ` `## ` `### ` headings, `- ` list, `1. ` numbered, `[] ` to-do, `> ` quote, `**bold**`,
  `*italic*`, `` `code` ``, `~~strike~~`, ``` then Enter for code, --- then Enter for a line. Tab / Shift+Tab move list items in and out;
  Enter on an empty item (or line in a box) gets you out. Ctrl+K makes a link, Ctrl+Z / Ctrl+Shift+Z undo / redo.
- **`[[`** links a car part, a manual page you've opened, or another note (or makes a new one when you click it). #tags work as before.
- **Photos:** paste a screenshot or photo (Ctrl+V), drop one in, or use / › Photo or PDF. They're saved with the car (phone photos are made
  smaller first). Click one to open it full size.
- **Links:** paste a link on an empty line and it becomes a card with the page's title, description and picture; a YouTube link becomes a
  player (nothing loads from YouTube until you press play). Paste a link on text you selected to make it a link.
- Tick a to-do by clicking its box. The **M↓** button shows the note as Markdown text, if you'd rather type that.
- **Templates:** an empty note offers **Job write-up**, **Diagnosis log**, **Parts run** and **Road test**, plus any note of yours tagged
  `#template`; they're in the **/** menu too (type `/template` or the name). `{{date}}`, `{{car}}` and `{{odometer}}` are filled in.
- **History** (the clock button on top): earlier versions of the note, newest first: one per person per sitting (edits within 10 minutes
  count as one), the last 40. Click one to read it, **Copy text** or **Restore this version** (the version it replaces is kept too).

## Projects
What you're working towards on a car ("Brake lines + tires", "Pass inspection"). Open the **Projects** tab (flag icon) or **Garage › Projects board**.
- **Board**: columns Ideas / Planned / In progress / Blocked / Done; drag a card to another column to change its status, or up and down a
  column to put the projects in your own order (a yellow line shows where it lands). **Sort** picks the order: My order (the one you drag),
  Priority then target date, Target date, Progress, Recently changed or Name; dragging while sorted another way keeps what's on screen as
  your order and switches back to My order. Type a name and press Enter to add one.
  The board shows the total spent on all projects, and each column's spending in its header.
- **Columns…** (next to Show done) changes the board's columns: rename any of them, move them left / right, hide the built-in ones you
  don't use (not Done, where Mark done puts projects), or add your own ("Waiting on parts", "At the shop"). Your own columns say what
  they count as in the numbers on top (planned, in progress, blocked…). A column with projects in it asks where to move them before it
  goes. The columns are the same for everyone the car is shared with; **Back to the usual columns** undoes it all.
- **A project** has a goal (what "done" looks like), priority, target date, budget, the car parts involved, and a dated progress log
  (status changes are logged automatically).
- Hang things on it: **checklists** (the steps), **parts & tools to get** (they also appear on the shopping list), **notes** and **logged work**.
  New ones made from the project page join it; existing ones can be linked from the dropdowns (or a checklist's Project picker).
- **Progress** = checklist steps done + parts in hand. It also shows what's still to buy, what's spent and whether it's heading over budget.
- **Mark done** offers to add the whole project to the service history in one go. Parts in an open project list it in their Part tab.
- **Manual pages**: on any manual page, **+ Add to project** ticks the projects it belongs to (or starts a new one with it). The project page
  lists them under **Manual pages**; the button then reads "In N projects" (with the flag icon).
- **Photos**: add them right on the project (**+ Add photos**, drop them on the section, or paste one with Ctrl+V) and type a caption under each.
  Click one to see it big. The board card shows how many there are. Deleting the project takes them to the trash with it, and Undo brings them back.
- On the project page, the **▸** arrow on a checklist or note opens it in place: tick steps there, or read the note.

## Checklist board
Every checklist and troubleshooting chart of the car as cards, like the project board: **Open checklist board** in the Checklists tab.
- **Columns**: Status (To do / In progress / Done, from the ticked steps; a troubleshooting chart is done once a cause is found), Type
  (checklists / troubleshooting), Project (drag a card to another project to move it there) or Car part (drag to file it under another part).
- Drag cards up and down a column for your own order (Sort: My order; also Recently changed, Progress, Name). The Checklists tab lists them
  in that order too. **Find…** searches titles, steps, boxes, symptoms, parts and projects; **Show done** hides finished ones.
- Type a name and press **+ Checklist** or **+ Troubleshoot** to start one.

## Troubleshooting
For working out what's wrong ("the cluster backlight is dead: bulb, fuse, bad cap or relay?"). **+ Troubleshoot** in Checklists, on a
project page or under a part's Notes & lists makes a troubleshooting checklist: a flowchart instead of steps.
- Write the **symptom** at the top. Click a box to edit it in the panel beside the chart; the buttons at its top change its kind:
  - **Check** ("Fuse #12 OK?"): gets **answers** (Yes / No, 0 V / 12 V, Blown / OK…), each leading to the next box.
  - **Action**: something you have to do to get at things ("Take the cluster out of the dash"); tick it Done, then the line goes on.
  - **Group**: several checks done in the same place, as one box ("Fuse & relay panel": fuse #12, lamp relay). Mark each OK or Bad
    right in the box; **+ cause** on a check adds what it means when that one is bad, and the line out of the group goes on when they're all OK.
  - **Possible cause**: what it could be.
- **Possible causes** are listed beside the chart. Add the ones you suspect there straight away, then drag each onto the check (or the row of
  a group) that proves it.
- As you test, click the answer you got on the line under a check (or mark a group's checks): that branch turns yellow, the others fade, and
  the causes down them count as **ruled out**. A cause at the end of your answers is **likely**; set it to **Found** (or rule it out yourself).
- **Drag boxes around** when the real order changes: onto another box = hang it (with what's under it) under that box; onto a line's label =
  move just that step into that spot in the order (what came after it closes up behind it); onto **Start** = do it first. On a phone, use
  **Move it…** in the box's panel. Moves that make no loop-free sense (a box under its own branch) are refused.
- **Parts for a cause or an action**: in a possible cause's panel, **Parts to get** links the parts that fix it; in an action's panel,
  **Parts & tools for it** links what the job takes (a trim panel tool, new dash clips…). Pick one that's already on the shopping list, or
  add one right there (a name, Part / Tool / Supply and price, or paste a product link to fill it in; Add with the box empty uses the box's
  name). Added items go on the shopping list too. Change their status (To buy / Ordered / Have it) from the box, or ✕ to unlink (it stays on
  the list). The box (and a cause's row in the list) shows a cart icon with the items and their total. **Car part** says which part of the
  car it's in / done on; new items get it.
- **Log in history** writes the symptom, the checks you answered (done actions with what they used), what you found (with its linked
  parts) and what you ruled out into a service history job.

## Service history
Jobs done on the car by you, shops, dealers or previous owners, with date, mileage, cost, parts and a progress log.
- **Timeline** (newest first) or **Board** (Planned / In progress / Done; drag a card to change its status, click it for details).
- **Total spent** counts done and in-progress jobs; costs on planned jobs show separately as an estimate.
- **From your list** in the job form: pick the parts, tools and supplies from the shopping list that went into the job (the parts you
  picked for the job and its project come first). Their money is then counted **once** everywhere (service history, project board,
  spending report, service record, Peeg Wrapped), not once on the list and again in the job's cost. Leave **The cost above already
  includes these** ticked when the cost you typed covers them (the rest counts as labour and other costs), or untick it when the cost is
  only the rest and the parts come on top. The job shows what it used; the shopping list shows **Used in:** the job. A part still
  “To buy” counts once it's bought.
- **Scan a report**: pick photos or PDFs of an invoice, receipt or inspection sheet (on a phone you can take the photo right there).
  The text is read in your browser (PDFs with real text instantly; photos and scanned pages by OCR, a few seconds a page) and a new
  entry is filled in: what was done, date and drop-off time, finished date, mileage, the shop (and whether it is a dealer), the grand
  total, and as notes the invoice # and service advisor, the jobs with their labor / part lines and prices, and subtotal · tax · total
  (· Paid). Warranty terms and other small print are left out. The car parts are picked from the work itself. Check the fields and save.
  Photos are cleaned up before reading (shadows, folds, stains); for the best result take the photo straight on, in good light, with
  the page filling the picture. Several files picked together count as one report (e.g. a 2-page invoice).
- **Reports & photos** in the job form has two buttons: **Scan a report** reads another invoice / receipt into the entry (only empty
  fields get filled in), **Add photos** just attaches pictures of the job or the parts (nothing is read, nothing changes). The originals are kept on the
  server (NAS); entries show a preview, click it to open the full file. iPhone **HEIC** photos work too: they're converted in the
  browser and a JPEG copy is kept next to the original so they open in any browser (*original HEIC* link under the text). The read text is under *Text of …* on the entry; fix OCR mistakes
  in the form. Removing a file or deleting the entry deletes the stored file.
- **Search**: the box above the timeline searches titles, shops, notes, parts and the scanned text (matches are highlighted and the text
  opens). The left panel's filter and the top search box (Ctrl+K) search scanned text too.

## Shopping
- **Find on this list…** (the box above the list) narrows it as you type. **Find in stores** opens the store search and the clipper.
- **Store run** (also in the Garage menu): everything you still have to buy on all your cars, big enough to use in the aisle, grouped by store.
  Tick things as they go in the cart and type what you paid; they turn into Have it. It keeps working without a signal and sends the ticks
  once you're back online.
- **RockAuto** results load inside the app for the selected car.
- **Paste a product link** into the Find box or the add form's link field and the rest fills in. A RockAuto part page gives the name, brand,
  part number, price, picture, specs and part type, and suggests which part of the car it's for. A RockAuto or PartsGeek catalog page lets
  you pick one of its listings. Other stores fill in what their page shares. A link pasted on an existing row fills in its blanks.
- **Projects** row under the filters: click one or more projects (or **No project**) to see only their items. The totals and
  **Copy "to buy" list** follow it, and items you add while a single project is picked go on that project. Each item on a project shows it (flag icon, click to open).
- **For part**: click the field and type to search (e.g. "pads", "strut", "water"); suggestions from the link come first. Change it on any row.
- **Amazon** and **Harbor Freight** block automated lookups, so their searches open on their own sites. Bring items back one of two ways:
  - Paste the product link (Amazon links are cleaned to `amazon.com/dp/ASIN`).
  - Use the **＋ Send to Peeg** clipper. Drag it from the Shopping page to your bookmarks bar, then click it on any product page. It sends the name, price, picture and link to the car you pick.
- **From your phone**: share a product page to Peeg (see below).
- **Order more** on an item you've ordered or already have puts the same thing on the list again as a new item to buy (same link, price,
  quantity and project), with its own status, so the one you have stays as it is.
- **Scan a receipt** (next to Copy "to buy" list): a photo or PDF of a store receipt (AutoZone, O'Reilly, NAPA, Advance, Harbor
  Freight…), or its text pasted in. Peeg reads the store, the date and each line (name, part number / SKU, quantity, price, discounts
  and core charges), you check them, and they go on the list as **Have it** with the price and the day bought. The receipt is kept with the items (a **Receipt** link on each).
- **No duplicates:** each line of a receipt or a RockAuto order is matched to what's already on the list, by part number or by name (it knows
  receipt shorthand like FRT BRK PAD), things you already have included. The **On your list** column says which item it found and what
  saving does; pick another one or **Add as new** when it's wrong. Reading the same receipt twice adds nothing. For ones that are on the
  list twice already, **Merge duplicates** (it shows when Peeg finds some) puts a pair together: the price, store and receipt of the one
  you bought, the project, car part and notes of both.
- **Core charges** (the **Cores** tab at the top of the list): the deposits you still have to get back, by store, with how long ago you bought
  the part. **Got it back** or **Keeping it** when it's settled. Receipts and RockAuto orders fill them in; add one by hand at the bottom.
- **Warranty** (the shield button on an item): how long the part is covered (days, months, lifetime, until a date, and / or miles). Receipts
  that say so fill it in. When you go to buy the same thing again while the old one is covered, Peeg says so, with the receipt; it's on the
  car's Part tab too, and the quote checker flags a shop charging you for it.
- The left **Shopping list** panel is grouped by project (then **No project**); click a project to fold it. Each shows what's left to buy.
- **RockAuto orders** (the second tab at the top of the shopping list, or the row on top of the left panel): your RockAuto orders for this car.
  RockAuto has no export, so **Add an order** reads it from text: open the order confirmation email (or the order on rockauto.com ›
  Order Status & Returns), press Ctrl+A, Ctrl+C and paste it in, or drop the saved email (.eml; Gmail: ⋮ › Download message), the saved
  page, a PDF of it or a screenshot. Peeg reads the order number, date, the parts (brand, part #, description, qty, price), shipping, tax,
  total and tracking numbers; check them in the form (fix or add lines) and **Save order**. With **Put the parts on the shopping list**
  ticked each part goes on the list as Ordered (or Have it, for a delivered order), on the project you pick; a part already on the list with
  the same part number is marked instead of added twice. When it matches the wrong item (or misses one), pick the right one in the
  **On your list** column of the form (or **Add it as a new item** / **Leave it off the list**); on a saved order, ✕ unlinks a part and
  **or pick one on the list…** links it to any item on the list (closest names first). Change an order's status and its parts on the list follow (Delivered → Have it).
  Each order shows its parts, where each one is on your list (click to jump to it), its packages and the totals. Reading the same order
  again updates it: parts with the same part number are updated, new ones added, the rest kept (✕ in the form takes one out). The list's
  own totals and the spending report count the parts; shipping and tax are only shown on the order.
- **Packages and tracking**: RockAuto often ships one order in several boxes from different warehouses. Paste the shipping email or the
  order from Order Status & Returns (**Paste shipping info** on the order, or **Add an order**) and Peeg picks out each tracking number
  (UPS, FedEx, USPS, OnTrac, DHL) and which parts are in that package; fix it in the form's **Package** column. A shipping email without
  the order number asks which order it's for. Each package shows its carrier, number (click to track it on the carrier's site, or copy
  it) and parts; **Mark delivered** when it comes puts its parts on the list as Have it, and the last one makes the order Delivered.
  **Tracking** (next to the search box) lists every package on the way across your orders, orders with no tracking number yet, and what
  came in the last two weeks.
- **Live tracking** (docs/HOSTING.md › Package tracking): UPS and FedEx packages come straight from the carriers once an admin has
  pasted the site's keys in **Accounts › Package tracking**; USPS and every other carrier come through **Ship24** with your own free key (**your name › Package tracking…**, 10 new packages
  a month; it pays for the orders you add, and orders added by someone without a key use the key of whoever opens them, then the car's
  owner's). Each package shows what the carrier last said
  (Label made, In transit, Out for delivery, Delivered, a problem…) with where and when, the expected day, and every update under it. The
  server checks everything on the way every couple of hours and when you open your orders (Refresh in the Tracking menu asks now). When
  the carrier says a package came, Peeg marks it delivered for you, like the button does; if you click it back to not delivered, Peeg leaves
  it alone. Without any of that, Track opens the carrier's own page (their sites block automated lookups, and USPS only gives tracking
  data to shippers and paid services, so a tracking service is the way in).

## Toolbox
Your tools and spare parts, sorted by **where they're kept** (left panel › Toolbox, or **Garage › Toolbox**).
- **Locations** are the cards across the top: your own garage (everyone has one), plus places you share with people, like a friend's
  shop or a storage unit. Everyone **in** a location sees everything kept there and can use it (on a project, in the "you already have
  one" hints). That's how sharing works now: put a tool in a shared location instead of sharing it person by person.
- Each location has **bins** (a cabinet drawer, the red toolbox, the shelf over the bench): the board under the cards has one column per bin
  plus **Not in a bin yet**. Drag a card to another bin, or onto another location's card to move it there. **New bin** adds one;
  **Location settings…** renames it, picks the kind (shop, storage, other), who's in it, who owns it, and reorders or removes bins.
- **New location** makes one. A location can have an **owner** or none. Anyone in it can rename it, add people and change bins; taking
  people out is up to the owner (or an admin) when it has one, anyone in it when it doesn't. Anyone can **Leave** (not your own garage).
  You can make up to **5** locations of your own (your garage doesn't count; admins have no limit).
- The stats show the tools and spare parts in the location, what they're worth and who's in it. Filter by **Tools** / **Spare parts**,
  by car, or by typing. **Elsewhere** lists things you can see that are kept where you aren't a member (a tool shared with you directly).
- Click a card to see it in the **Details** tab on the right: where it is (location and bin), who owns it (add or remove co-owners), its
  details, which cars it also fits, the projects it's used in, and Delete.
- Add the tools you own (**Add tool**: name, brand, what you paid, when you got it, where it's kept, or paste a product link to fill it in).
  Tools marked **Ordered** or **Have it** on your cars' shopping lists (type **Tool**) are added by themselves, noting which car and project
  they were bought for.
- **Projects** have a **Tools** section: add tools from your toolbox and they cost that project nothing. A tool you buy *for* a project
  (add it under *Parts & tools to get* as type Tool) counts in that project's spending, then joins your toolbox for the next job.
- You get a heads-up when you're about to buy a tool you already have (or one in a location you're in): on the shopping list, in a
  project's add form, and in the Part tab's *Tools that help* (owned ones show as **✓**).
- **Co-owners**: for gear you bought together. The tool stays in your toolbox; your co-owners can change its details and move it to any
  of their locations. A co-owner can **Stop co-owning**; only you can delete it.
- **Owned together** on a shopping list: the **people** button (two heads) on an item says who owns it with the buyer and which location
  it's **kept in** (everyone in that location sees it).

### Spare parts
A spare part is a part you have (**Have it** on a car's shopping list) but haven't fitted yet. It stays on that car's list, and lives in
a location like a tool: it shows on the board with the car it's for.
- **Also fits**: tick your other cars it fits in its Details; Peeg also notices when the same part number is on another of your cars
  (its shopping list, service history or quick specs) and says so ("also fits the Roadmaster").
- **Add spare part** puts one straight into the open car's list and a location. Parts you marked **Have it** that aren't anywhere yet are
  under **Bought, not put away yet**: **Put in** the location you're looking at, or **Fitted**.
- **Fitted** (in the list or the Details) offers to log the job in the history; **Fitted lately** lists the last 60 days, with **Back in the
  toolbox** if it wasn't after all.
- People in the part's location who can't edit the car can move it between bins there; people who can edit the car (or co-own the part)
  can move it anywhere.
- Before you buy something again, the shopping list says "You already have … in <location>" (same part number, the same name for the same
  part of the car, or a part on another car marked as fitting this one).

When Peeg first starts with this version it **converts the old sharing**: everyone gets a garage location; a group that shared tools becomes
a location with the same people; tools shared with someone, or "floating between" people, go into a location for those people; parts
"kept at" someone's place go to that person's garage; typed places ("blue cabinet") become bins. Nobody loses sight of anything.

## Shared cars: who bought what
When a car is shared (Car tab › Sharing), money is tracked per person:
- Shopping items marked **Ordered** or **Have it** get a **bought by** picker under the status. Whoever marks an item bought is filled in;
  change it if someone else paid.
- Service history jobs have **Paid by**.
- Every **total spent** (shopping list, project board, a project's page, service history) shows the total plus who spent what
  ("You", the others, and "Not marked" for things nobody was named on).

## On your phone
Open the site in your phone's browser. Below 760 px wide it shows one area at a time, switched with the bar at the bottom:
**Browse** (outliner, manuals, notes, lists…), **Car & pages** (3D view and open pages; tap again for the 3D view) and **Details**
(the selected part's properties; it shows the part's name). Tapping a part in Browse shows it on the car. The magnifier at the top searches.
Post-its sit in a row along the bottom of the 3D view, and dialogs fill the screen.

**Share links to Peeg** (Help › *Send links from your phone…* has the same steps):
- **Android / Chrome**: ⋮ › **Add to Home screen** › Install. Peeg then appears in the **Share** menu; sharing a product page opens a
  small form that reads the link (like pasting it in the shopping list), and you pick the car and part.
- **iPhone**: websites can't join the iOS Share menu, so make a Shortcut: **Show in Share Sheet** (URLs, Safari pages) → **URL Encode** the
  input → **URL** `https://<your site>/clip.html?url=` + the encoded text → **Open URLs**. Then Share › *Send to Peeg*.

## Maintenance schedule
**Quick items › Maintenance schedule** (also the button on the Service history page) lists the jobs you repeat, each with an interval in miles
and / or months: start from the common ones (oil, tire rotation, brakes, filters, fluids, plugs, belt… shown for the parts your car has) or add
your own. Each shows when it was last done, when it's next due and whether it's **Overdue**, **Due soon** (within 10 % of its miles, at least
300, or 30 days) or OK. **Log done** opens a service history entry ticked as counting for that item; any history entry can count for one
or more items (**Counts as** in the job form). For work done before you kept records, fill in **Last done (before logging)**. Keep the
odometer current at the top of the page (logging a job with a higher mileage also raises it). Due items show on the left of Service history
and on the part's service-history post-it.
**Winter / summer tires:** the **+ Winter / summer tire swap** chip adds an item that goes by dates instead of miles (winter tires on around
Nov 1, summer tires back around Apr 15; change both in Edit). Pick which set is **on the car now** (Summer / Winter on the row); it's due on
the next swap date, and late when the wrong set is still on after it. **Log switch** records the swap in the service history and flips
which set is on. Discord reminders and Mark done work for it too.

## Discord reminders
Peeg can tell you on Discord when maintenance is due: your name › **Notifications…** › **Link Discord** (you sign in on Discord; Peeg only
keeps your Discord name and ID), then pick **a direct message from the bot** or **pings in your own private thread** in the server's
alerts channel (for example #maintenance-alerts; the bot makes one thread per person). **Send a test** checks it.
- **Which items:** each item on a car's **Maintenance** page has a bell (lit = you get reminders for it), and the add / edit form has
  **Remind me on Discord** (ticked for new items while your reminders are on). Turning one on sends you a short confirmation with when
  it's next due; **Send an example** in the form sends what its reminder looks like (the buttons greyed out). Notifications… shows how
  many items per car are on, with **All** / **None**. Linking starts with every item on the cars you own; it's per person, so ticking an
  item doesn't change it for others on a shared car.
- **Shared thread for a shared car:** on the Maintenance page of a car that's shared, **Make a shared thread** (or the checkbox under
  Notifications…) gives the car one private thread in the alerts channel for everyone who can open it and has Discord reminders on.
  The car's reminders then go there instead of to each person, and each one tags whoever has that item's bell on. Snooze in the shared
  thread snoozes it for everybody. Anyone who can edit the car can turn it on or off; people taken off the car leave the thread.
- A reminder comes when an item of the Maintenance schedule becomes **due soon**, again when it's **overdue**, then once a week while it
  stays overdue. They go out every 15 minutes between 9:00 and 21:00 (server time; `GARAGE_REMINDER_HOURS`).
- **Mileage check-in:** things due by miles only come up when Peeg knows the odometer, so when a car of yours hasn't had a new reading for
  about a month the bot asks for it, once a month at most. Tap **Update the odometer** and type it in, or **Hasn't moved**. Turn it off with
  **Ask me for the odometer now and then** in Notifications….
- A reading that can't be right (lower than the last one, or thousands of miles more than you could have driven) is refused on Discord.
- **Mark done** on the message asks for the odometer (and notes) and logs the job in the service history, like Log done in Peeg (it
  raises the car's mileage too). **Snooze a week** waits a week. **Open in Peeg** opens the car's Maintenance page.
- Only people who can edit the car can mark work done from Discord.
- Admins set the bot up once under **Accounts › Discord** (step by step there, and in docs/HOSTING.md).
- **Patch notes:** after an update the bot posts a short note about what changed in **#peeg_patches** (it finds the channel by its name,
  or an admin sets one under Accounts › Discord). The notes are in `patches.json`, newest first.

**Fuel log thread.** In the same dialog, tick **Make my fuel thread**: the bot makes you a private thread (in the fuel channel an admin
picked, or the alerts channel) with a button per car. After filling up, tap the car and type into the short form: odometer, gallons,
cost (the total, or the price per gallon like `3.459/gal`), whether you filled the tank, and station or notes. It goes into that car's
**Fuel & mileage** log like + Log a fill-up in Peeg (and raises the odometer); the answer shows the miles since the last fill-up and the
MPG, and carries the car buttons again so the newest message always has them. **Undo** on it moves the fill-up to the car's trash and
puts the odometer back. An odometer lower than the last fill-up is refused (log that one in Peeg). The bot keeps the thread open, so it
doesn't disappear after a quiet week. Only cars you can edit get a button.

When an item goes by miles, Peeg also guesses **about when** that is from how much you drive ("in 3,000 mi (around May)"), here, on Discord and in
the calendar feed.

## All cars at once
**Garage › All cars at once** puts every car you can open on one page: what's overdue or due soon, what's still to buy, what's on the way and
which projects and jobs are going. Click a line to open it on that car.

## Safety recalls
**Quick items › Safety recalls** (or Car settings › Safety recalls) asks NHTSA for the recalls on the car's year, make and model and lists each
campaign: the part of the car it's about, the risk, the fix, and warnings like *Don't drive* or *Park outside*. Mark each one **Fixed** or
**Doesn't apply**, or **Log the fix** in the service history (it's marked fixed when the job is saved as done). The list is by model, so
not every recall covers your exact car; with a VIN in Car settings there's a link to check which are still open on nhtsa.gov.

## Photos
Add photos to a **part** (Part tab › Photos), a **note** (under its title) or a **checklist step** (the camera button on the step). On a phone
this offers the camera. Click a thumbnail for the viewer: arrows to page through, a caption, the original, Delete.

## Job sheet
**Job sheet** on a project page (or **Print** on a checklist) makes a printable sheet to take to the car: steps with tick boxes, parts with
part numbers and where they're from, tools, notes, blank lines, and optionally the full manual pages.

## Trash
Deleting a note, checklist, shopping item, history entry, project, maintenance item or photo moves it to the car's **trash** (the message has
**Undo**). **Garage › Trash…** puts things back or deletes them for good; after 30 days they go by themselves (with their photos and files).

## Offline at the car
Peeg keeps a copy of what you open, so with a bad or no connection at the car the pages, car, notes, checklists, manual pages and photos you
looked at before still open. Changes you make offline are kept on the device (the save state says **Offline · kept here**) and sent when the
connection is back; if someone else changed the car meanwhile, both sets of changes are merged. Signing out deletes the offline copies.
(It needs the site over https, like garage.frankbrown.it, or localhost.)

## Activity and invites
**Garage › Activity…** shows who added, changed or deleted what on the car (quick edits to the same thing count as one); on a shared car the
last few are also under Car settings › Recent activity. Admins can send **invite links** (Accounts › Invites): a link that works once,
for 1-30 days, lets someone make their own account (they pick the name and password) with the roles you ticked.

## Backups
The server backs up everything people made (accounts, cars, lists, history, photos, toolboxes, groups, fun stats) about once a day to
`data/backups/` (or `GARAGE_BACKUPS`) and keeps 30 days (`GARAGE_BACKUP_DAYS`). Admins see them, can back up now and download them in
Accounts › Backups. Restore: stop Peeg, unzip a backup over the data folder, start it.

## Garage mode
**Garage mode** on a checklist turns the screen into one big step at a time for working at the car: big **Back**, **Skip** and **Done ✓**
buttons, the step's photos (and a camera button to add one), dots for every step, and the screen kept on while it's open (where the browser
allows it; the top bar says whether it does). Keys: Space / Enter = done, arrows = back / next, Esc closes; on a phone, swipe. The gauge
button shows the car's quick specs over the step. At the end, **Log in history** fills in a job with the steps you did.

## Quick specs
**Quick items › Quick specs** (and the Quick specs panel on the Car tab) keeps the numbers you look up again and again: oil capacity and type,
coolant, transmission fluid, tire size and pressure, lug nut torque, plug gap, filters, bulbs, wiper sizes, plus rows of your own (click a row's name to rename it).
**Fill in from the manuals** searches the car's manuals and suggests a value for each empty row with the page it came from (**Use it** /
**Not this**); **Find in manual** lists the pages for one row. Each value keeps a link to its page. Specs are stored with the car and show in
garage mode and on the service record.

## Fuel & mileage
**Quick items › Fuel & mileage** is a log of fill-ups: date, odometer, gallons, price per gallon or total (either one fills in the other),
station, full tank or not. MPG is worked out between full tanks (partial fills in between are counted in), with the overall MPG, the last
tank, cost per mile and miles logged at the top. A fill-up with a higher odometer raises the car's mileage; a lower one, or one that's far too
high (an extra or swapped digit), asks first, here and everywhere else you log a mileage. Deleting the entry that raised the mileage puts it back.
Two charts show the **MPG of each tank** (with what's usual for the car) and the **gas price**. When the last two tanks are 15 % or more under the
usual, Peeg says so and lists what to check.

## Wear log
**Quick items › Wear log**: measure the brake pads (mm), tire tread (32nds) or rotors (mm) at each corner now and then. From the second
measurement on, Peeg works out how fast each corner wears and about how many miles and which month it has left. **Replace at…** sets your own
limits (3 mm pads and 4/32 tread to start with), tick **New ones just went on** after replacing them, and **Add to the list** puts new ones on the
shopping list. Winter and summer tires are kept apart when the car has a tire swap. The Part tab of the brakes and tires shows it too.

## Service record
**Service record (print / PDF)…** on the Maintenance page (and under Maintenance schedule in Quick items, or **Service record** on the history page) makes the car's whole service history into one
document for a buyer, a shop or your files: every job with date, mileage, the work, who did it and the cost, the total, and optionally
notes and parts, jobs still planned, the quick specs, the VIN and the receipts / report photos attached to the jobs. Print it, or pick
**Save as PDF** in the print dialog. (It opens in a new window, so allow pop-ups for Peeg.)

## Hand over a car
Selling it or passing it on? **Garage › Hand over this car…** makes one zip file: the service record (opens in any browser, prints as a
PDF), the car's details and whatever you tick (service history, maintenance schedule, notes, checklists, projects, shopping list, fuel log,
photos; the glovebox, shop quotes and RockAuto orders only if you tick them), with the photos and receipts. People's names are taken out
unless you keep them. The next owner can open the record as it is, or use **Garage › Import a car from a Peeg zip…** on their own Peeg to
get the car with all of it. Nothing goes online: it's a file you hand over.

## Calendar feed
**Your name › Calendar feed…** gives you a private link to add to Google Calendar, Apple Calendar or Outlook ("Subscribe" / "From URL").
It holds maintenance due dates (overdue ones on today), paperwork that expires, winter / summer tire swaps, project target dates, planned jobs and package
deliveries, for the cars you pick; your calendar app checks it again every few hours. Anyone with the link can see those dates: **Make a
new link** stops the old one, **Turn off** stops it altogether.

## Torque specs
The **Part** tab has a **Torque specs** card for that part: your own list (what, torque), saved with the car so everyone on it sees the
same. **Find in the manual** reads the car's manual pages on the part and offers the torque values it finds (with the page to check).
They show in garage mode (the specs button) for a checklist on that part, and on the job sheet.

## Spending report
**Spending report** (on the Maintenance page, and under Maintenance schedule in Quick items) adds up what the car cost: service history jobs (done and in progress), parts and supplies bought on the
shopping list and fuel, by category with bars, by year (one year → by month) and as a list. **All cars** puts your cars side by side.
**Export CSV** saves the entries for a spreadsheet.

## Trouble codes
**Quick items › Trouble codes** looks up engine codes: OBD-II (P0300, P0171…) by their standard meaning and system, and for GM cars before 1996
(OBD-I, like the 1994 Fleetwood) the common two-digit codes you read by jumping the ALDL connector and counting flashes (Code 32 = EGR…).
Each code lists the likely causes in the order to check them and the manual pages that mention it. **Make a troubleshooting chart** starts a
troubleshooting checklist with those checks already in it; charts made for a code are listed under it. Meanings vary by maker and year: the
car's manual has the final word.

## Glovebox
**Quick items › Glovebox** (or Garage › Glovebox) is for the stuff that lives in the glovebox next to the owner's manual: the **radio code**,
**key code**, **wheel lock key** number, **alarm / immobilizer** code, **paint code**, **warranty**, **roadside assistance**, **insurance**,
and **how-tos and resets** you only need once a year (oil life reset, tire pressure light, setting the clock, window auto-up relearn,
HomeLink, where the spare and jack are…), written as steps. Click a **Common ones** button or **+ Add your own**. Codes can be **hidden on
screen** (dots until you click Show; Copy copies it): that only hides it from someone looking over your shoulder, everyone the car is
shared with can still open it. **Expires** on an entry (registration, inspection, insurance, warranty…) makes Peeg warn you 30 days ahead: on the
page, in Quick items, in the calendar feed and, with **Remind me on Discord**, there too (**Renewed** on the message sets the new date). Each entry can have photos (the radio code card, the warranty booklet). Entries show up in the search box.

## Quote checker (the dealership BS checker)
**Quick items › Quote checker** (or Garage › Quote checker): paste a shop or dealer estimate, or **Scan a photo / PDF** of it, and **Check
it**. Each line (job + price, and hours if they're on it) is checked against what Peeg knows about the car:
- **Service history**: was it done lately? ("Oil & filter change was done 2 months ago, 912 mi.")
- **Maintenance schedule**: is it due? Not due yet = question it; due or overdue = it's legit.
- **Safety recalls**: an open recall on the same part should be fixed free at a dealer.
- **Warranty** from the Glovebox, for repairs.
- **The manual's labor book**: hours quoted (or the price ÷ their labor rate, if you fill in the rate) against the book time.
- **Spare parts shelf**: you might already have the part.
- **Part warranties**: a part you bought that's still covered should be free where you bought it.
- **Services shops love to sell**: fuel injection / throttle body cleaning, engine flush, nitrogen, A/C recharge without a leak fix,
  additives, protection packages; flushes sold early (transmission, coolant, power steering, brake fluid); quick DIY jobs (air filters,
  wipers, bulbs); and fees.

Every line gets a verdict (**Question it**, **Ask about it**, **Probably fine**, **Looks legit**) and Do it / Later / Skip buttons; the top
shows the quote, what's worth questioning, and what you said yes / no to. **What the manual says** opens the manual's best page for the
job, **Parts prices** opens the price compare. **Copy questions for the advisor** copies the flagged lines with the reasons, and **Log what
I approved in history** starts a planned history entry with the lines you said yes to. Checks are saved with the car. It's a second
opinion, not a mechanic.

## Peeg Wrapped
At the end of each year (December, and through January) from **2027**, your name › **Peeg Wrapped** shows your year in the garage as
full-screen cards, like Spotify Wrapped: jobs done (yourself vs at a shop), what you worked on most, miles and fuel (best tank), what you
bought and where, projects finished, problems tracked down, when you wrenched (busiest month, latest night), and a garage personality,
then a summary you can copy. Tap / click or use the arrow keys to move through it. Money and fill-ups count when they're yours; jobs and
projects count on every car you can open. Nothing new is stored for it. Admins can preview it any time.

## Tests
`python -m unittest discover -s tests -v` (stdlib only, about a minute): accounts, roles, sharing, workspace merging and the trash,
the activity feed, note history, the fuel log, invite links, locations and spare parts (and converting the old sharing), Discord reminders (with a stand-in Discord), package tracking (stand-ins), Peeg Wrapped, blackjack, backups, the recall parser, the library proxy, the calendar feed, handing a car over, and a smoke test that starts a real server on a scratch data folder.
GitHub Actions runs them before every image build; a failing test stops the build.

## Fun stuff
**Help › Fun stuff** (at the bottom; only for accounts with the **Blackjack** role, and admins) has **bot blackjack** against "Dealer bot",
played for **funnybucks**: play money that can't be bought, cashed out or traded. Every account starts with **1,000**. Under 1,000 you
get **100 every hour by itself**, even while you're not looking; from 1,000 up you click **Claim 100**, once an hour (the button counts down). The balance and your stats (hands, won / lost / push, blackjacks, best round) are kept on the
server with your account, so they're the same on every device. Type a bet or pick a chip (5, 25, 100, 500, ½, All in), Deal, then
Hit / Stand / Double / Split. Rules: six decks, dealer stands on soft 17 and checks for blackjack with an ace or a ten showing, blackjack pays
3:2, double on any first two cards (also after a split), split a pair once (split aces get one card each), no insurance. The server deals and
keeps the dealer's hidden card, so reloading the page doesn't change a hand.
The **Leaderboard** under the table lists everyone who can play (the Blackjack role, a group with it, or admin), richest first, with
hands played and **win %** (hands won, blackjacks included, out of hands played; pushes count as played; "–" before the first hand).

## Data
```
data/manuals.json                         installed manuals
data/manual.db, data/tree.json            search index (python tools/build_index.py [key])
data/rockauto/, data/partsgeek/           cached store catalogs per vehicle
data/accounts.json, data/sessions.json    accounts (scrypt password hashes) and sign-ins – never committed
data/cars/<car>/car.json                  a car: details, paint, manuals, owner, who it's shared with, quick specs
data/cars/<car>/workspace.json            its projects, notes, checklists, shopping list, service history, fuel log
data/users/<user>/garage.json             that person's car order
data/users/<user>/toolbox.json            that person's tools (all their cars), each with its location and bin
data/locations.json                       locations (name, who's in them, owner, bins)
data/users/<user>/fun.json                that person's funnybucks, blackjack stats and the hand being played
data/groups.json                          groups: admin-made bundles of roles for several people
data/logins.json                          sign-in log (time, name, worked or not, IP, browser; kept 90 days)
data/site.json                            who runs the site + contact, shown on the Privacy & terms page
data/cars/<car>/files/                    photos / PDFs (service history, parts, notes, checklist steps) (+ index.json)
data/cars/<car>/activity.json             who added / changed / deleted what on that car (last 500)
data/cars/<car>/note-history.json         earlier versions of its notes (last 40 each)
data/calendars.json                       calendar feed links (one per person) and what's in them
data/libs/                                the browser libraries and fonts Peeg keeps (fetched once; not backed up)
data/backups/peeg-<date>-<time>.zip       daily backups (GARAGE_BACKUPS / GARAGE_BACKUP_DAYS)
data/notify.json                          Discord reminders: who linked which Discord account, DM or thread, which items, what was sent / snoozed,
                                          the last patch note posted
```
Each car has an owner and can be shared with other accounts as **Can edit** or **View only** (Car tab › Sharing).
**Accounts** (your name › Accounts, admins) is a page with sections:
- **People**: everyone, with their roles, last activity and **last edit** (when, and on which car). The line on top says who is **on
  Peeg right now** and whether it's a good time to update the site (nobody on, nothing edited in the last 10 minutes). Click a person to see them in the **Details** tab on the right:
  tick their **roles**, see **what they can do** (and which role gives it), set a password (**Make one** fills in a random one to pass on),
  make them an admin (it asks first), their recent sign-ins, and Delete. **Add person** and **Invite someone…** are at the top.
- **Roles**: named sets of permissions, as cards showing what each allows and who has it. Permissions so far: **Add manuals**, **Remove or
  replace installed manuals** and **Play bot blackjack**; the ready-made roles are **Manual adder** (add only), **Manual management** (add
  and remove) and **Blackjack**.
- **Groups**: a way to give several people the same roles at once (everyone in the group gets them). Only admins make and change groups;
  sharing tools now goes through locations (see Toolbox).
- **Invites**, **Sign-in log** (every attempt), **Backups**, **Discord** (the reminder bot's setup) and **Site**.
**Privacy & terms** (`/legal.html`, linked from the sign-in page and Help) is public. Before you invite people outside your friends,
fill in who runs the site and a contact address under Accounts › **Site**. The text is a reasonable starting point for a small
private site, not legal advice.
Before the first sign-in, a single-user garage may still be in `data/users/local/`; it moves into the first admin account.
