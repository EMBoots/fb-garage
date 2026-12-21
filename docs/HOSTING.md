# Hosting the Garage on your NAS at garage.frankbrown.it

The NAS runs the whole app (pages + server) in Docker via Portainer. A free **Cloudflare Tunnel** publishes it at
`https://garage.frankbrown.it` with automatic HTTPS.

## Why Cloudflare Tunnel

| Option | Cost | Custom domain | HTTPS | Opens router ports / shows home IP | Effort |
|---|---|---|---|---|---|
| **Cloudflare Tunnel** (recommended) | free | yes | automatic | **no** | low: one extra container |
| Port-forward 80/443 + reverse proxy (Nginx Proxy Manager / Caddy) | free | yes | Let's Encrypt | yes, and ISPs sometimes block 80/443 | medium |
| Tailscale Funnel | free | no (`*.ts.net` only) | automatic | no | low |
| Static host (Cloudflare Pages / GitHub Pages) for the pages + NAS for the API | free | yes | automatic | still needs a tunnel or port-forward for the API, plus cross-site cookies | high, no benefit |

The tunnel container connects *out* from your NAS to Cloudflare, so nothing on your network is exposed. Your home IP stays hidden, and it works behind CGNAT.

---

## 1. Put frankbrown.it on Cloudflare (one time)
1. Make a free account at cloudflare.com → **Add a site** → `frankbrown.it` → **Free** plan.
2. Cloudflare scans and imports your existing DNS records. **Check that your email (MX) and any website records came over** before switching.
3. At your registrar, replace the nameservers with the two Cloudflare gives you. It usually takes minutes, sometimes up to a day.

If frankbrown.it is already on Cloudflare, skip this.

## 2. Create the tunnel
1. Cloudflare dashboard → **Zero Trust** (the free plan is fine; it may ask for a payment method on file for the $0 plan) → **Networks → Tunnels → Create a tunnel**.
2. Pick **Cloudflared**, name it `garage`, and choose **Docker**. Copy the long token after `--token` in the command it shows. That's your `TUNNEL_TOKEN`. You don't run the command; the stack does.
3. **Public hostname**:
   - Subdomain: `garage`
   - Domain: `frankbrown.it`
   - Service: **HTTP**, URL: `garage:8765`

   `garage` is the container's name inside the stack, so no IP or port is needed.
4. Save. Cloudflare creates the `garage.frankbrown.it` DNS record for you.

## 3. Let the NAS pull the app image
Every push to `main` makes GitHub Actions build the image `ghcr.io/emboots/fb-garage:latest` (Intel and ARM). Check the repo's **Actions** tab; the first build takes ~5 minutes.

Because the repo is private, the image is private too. Give Portainer read access:
1. GitHub → Settings → Developer settings → **Personal access tokens (classic)** → new token with only **`read:packages`**.
2. Portainer → **Registries → Add registry → Custom registry**:
   - Registry URL: `ghcr.io`
   - Turn **Authentication** on
   - Username: `EMBoots`
   - Password: the token

(Alternative: GitHub → your profile → Packages → `fb-garage` → Package settings → make it public. The image has the app code only: no manuals, accounts or notes.)

## 4. Folders on the NAS
Create two folders, e.g. on Synology `/volume1/docker/garage/data` and `/volume1/docker/garage/manuals`.

**Manuals:** you don't have to copy them. Once the site is up, upload each LEMON zip in the app (**Garage › Manuals…** › Choose zip… › Install);
the server unpacks it into the manuals folder and indexes it. The two Fleetwood zips are recognised and fill in the manuals the Fleetwood
already uses. (Copying the extracted `v8` and `base` folders into `garage/manuals/` by hand also still works.)

Optionally copy these from the laptop (`C:\Users\fbrown\type shi\garag`):

| From the laptop | To the NAS | Why |
|---|---|---|
| `data\manuals.json`, `data\rockauto\`, `data\partsgeek\` | `garage/data/` | manual list + cached store catalogs (also created automatically if missing) |
| `data\users\` (plus `data\cars\` and `data\accounts.json` if they exist) | `garage/data/` (same names) | **your current Fleetwood, notes, lists and history.** They move into your account at first sign-in. If you already set up an account on the laptop, `cars` + `accounts.json` bring that account along |
| `data\manual.db`, `data\tree.json` (optional) | `garage/data/` | search index; if you skip them the container builds them on first start (a few minutes on a NAS) |

The app runs as user id **1000** inside the container, and it needs write access to the `data` **and** `manuals` folders (manual uploads are unpacked into `manuals`). Either give that folder to uid 1000, or set `user:` in the compose file to the folder owner's `uid:gid`. On Synology, SSH in and run `id <your user>`; that's often `1026:100`. If it's wrong, the container log says so.

## 5. Deploy the stack in Portainer
1. **Stacks → Add stack** → name `garage` → **Web editor** → paste [`docker-compose.yml`](../docker-compose.yml).
2. **Environment variables**:

   | Name | Value |
   |---|---|
   | `TUNNEL_TOKEN` | the token from step 2 |
   | `GARAGE_DATA_DIR` | `/volume1/docker/garage/data` |
   | `GARAGE_MANUALS_DIR` | `/volume1/docker/garage/manuals` |
   | `GARAGE_LAN_PORT` | optional, default `8765`, for `http://<NAS-IP>:8765` at home |

3. If your timezone isn't US Eastern, change `TZ` in the file.
4. **Deploy the stack.**

## 6. First sign-in
1. Portainer → **Containers → garage → Logs**. Near the top:
   `First-time setup: open the site and enter this setup code: ABCD-EF23`
2. Open **https://garage.frankbrown.it** → enter the code → pick your user name and password. You're the admin, and your existing garage moves into your account.

The setup code keeps a stranger who finds the URL before you from claiming the admin account. Alternatively, set `GARAGE_ADMIN_USER` and `GARAGE_ADMIN_PASSWORD` in the stack for the first start, then remove them.

## 7. Add your buddies and share cars
- **Accounts**: your name (top right) → **Manage accounts** → add a user name + temporary password and send it to them. They change it under their name → **Change password**. Admins can reset passwords and promote other admins.
  Easier: **Manage accounts › Invites** → tick roles → **Make invite link**, and send the link. It works once (1-30 days) and the person
  picks their own name and password. Copy it straight away; it isn't shown again (only a hash is stored). Withdraw unused links there.
- **Sharing**: open a car → **Properties → Car tab → Sharing** → pick the person and **Can edit** or **View only**. It appears in their **Garage** menu as "shared by you".
  - **Can edit**: notes, checklists, shopping list, service history, paint and details.
  - **View only**: they can look at everything but nothing they change is saved.
  - Only the owner can share, un-share or remove the car. Someone you shared with can **Leave** it.
  - If two people edit the same car at once, the server merges both sets of changes, and open tabs pick up the other person's edits within ~10 s.
  - On a shared car, shopping items and jobs can be marked with who bought / paid for them, and the spending totals split per person.
- **Tools**: in the Toolbox, **Share…** on a tool (or **Share toolbox…** for all of them) lets a buddy see it, so they don't buy one too,
  or makes them a **co-owner** (they can edit it too).

**Scanned reports** (Service history › 📄 Scan a report) are stored on the NAS in `data/cars/<car>/files/`, inside the same `garage/data`
folder, so a backup of that folder includes them. Up to 40 MB a file. The text is read in the browser, so the NAS does no extra work.

- **Roles**: under **Manage accounts › Roles**, a role is a set of permissions (so far: **Add manuals** and **Remove or replace installed
  manuals**). Two roles exist from the start: **Manual adder** (add manuals only) and **Manual management** (add and remove them). Tick a
  role next to an account to give it those permissions, untick to take them away; it applies the next time they load the page.
  Admins always have every permission.
- **Groups**: **Manage accounts › Groups** lists every group (people make their own in the Toolbox to share tools). Tick roles on a
  group and everyone in it gets them; then only admins can change who's in it.
- **Sign-in log**: **Manage accounts** shows each account's last sign-in and last activity; the **Sign-in log** tab lists every attempt
  (filter by account or failed only). It's kept 90 days in `data/logins.json`.
- **Privacy & terms**: the page at `/legal.html` is public and linked from the sign-in page. Before inviting people you don't know well,
  fill in **Manage accounts › Site** (who runs it, a contact email, where the server is). If you're in the EU / UK or invite people
  there, the privacy rules (GDPR) apply even to a hobby site with outsiders on it. The page is a sensible template, not legal advice.

Names and password hashes (scrypt, never plain text) live in `data/accounts.json` on the NAS. Sign-ins last 30 days. Repeated wrong passwords are slowed down (after 5 tries: 30 s, doubling, up to 15 min) and logged with the visitor's IP.

## Updating
Push to `main` (or ask Claude/Codex to) → wait for the Actions build → Portainer → **Stacks → garage → Editor → Update the stack** with **Re-pull image** switched on. Data and manuals are untouched.

Peeg stops cleanly when Docker stops it (it finishes the save in progress and writes "Peeg stopped." in the log), so an update takes
seconds, not the 10 s Docker used to wait before pulling the plug. Open tabs keep unsaved edits and send them once the new one is up.

The browser libraries (3D, Markdown, PDF and OCR readers) and the fonts come from Peeg itself: the server fetches each file once from
jsDelivr / Google Fonts and keeps it in `garage/data/libs/` (not in backups). The first start after an update fetches the core ones; the
OCR files come when someone first scans something. Browsers never talk to those sites, so a work network that blocks them doesn't matter.

## Backups
Peeg makes its own backup about once a day: a zip of everything people made (accounts, cars, notes, lists, projects, history, photos,
toolboxes, groups, fun stats) named `peeg-YYYY-MM-DD-HHMMSS.zip`, kept 30 days (always the newest 3). Left out: the search index, store
catalog caches and sign-ins (rebuilt / everyone signs in again after a restore). Admins see them under **Accounts › Backups**, with
**Back up now** and **Download**.

By default they're in `garage/data/backups`, on the same disk as the data. Better: point them at another disk or share in the stack
(uncomment in `docker-compose.yml`):
```yaml
    environment:
      GARAGE_BACKUPS: /backups          # or "off"
      GARAGE_BACKUP_DAYS: "30"
    volumes:
      - /volume2/backups/peeg:/backups  # a folder uid 1000 (or your user:) can write
```
**Restore:** stop the stack, unzip the backup over `garage/data` (it holds `accounts.json`, `cars/`, `users/`…), start the stack. Everyone
signs in again. NAS-level backups of `garage/data` (Hyper Backup, snapshots…) are still a good idea too. The `manuals` folder can always be
rebuilt from the LEMON zips.

**Offline at the car** needs the site over https (garage.frankbrown.it is): browsers only run the offline helper (`sw.js`) on https or
localhost, so `http://<NAS-IP>:8765` works but not offline.

## Discord reminders (optional)
Peeg can send maintenance reminders on Discord, by DM or in a private thread per person, with **Mark done** / **Snooze a week** buttons.
The bot runs inside the `garage` container (no extra container): it only needs four environment variables and a channel.

1. **Discord developer portal** (discord.com/developers/applications) › your app:
   - **Bot** › Reset Token → copy it. No privileged gateway intents are needed.
   - **General Information** → copy the **Application ID** and the **Public Key**.
   - **OAuth2** › Reset Secret → copy the **Client Secret**. Under **Redirects** add `https://garage.frankbrown.it/api/discord/callback`.
2. **Portainer** › Stacks › garage › Editor: under the `garage` service's `environment:` add (values from step 1; they stay out of the
   data folder, so backups don't contain them):
   ```yaml
      GARAGE_DISCORD_TOKEN: "<bot token>"
      GARAGE_DISCORD_APP_ID: "<application id>"
      GARAGE_DISCORD_PUBLIC_KEY: "<public key>"
      GARAGE_DISCORD_CLIENT_SECRET: "<client secret>"
   ```
   Update the stack. (`TZ` in the stack sets the hours reminders go out: 9:00-21:00 by default, `GARAGE_REMINDER_HOURS: "8-20"` to change.)
3. Back in the portal, **General Information** › **Interactions Endpoint URL**: `https://garage.frankbrown.it/api/discord/interactions`,
   Save. Discord tests it right away, so Peeg has to be running with the public key from step 2.
4. In Peeg, **Accounts › Discord**: the four checks should be green. Click **add the bot** to invite it to your server.
5. In Discord, make a text channel such as `#maintenance-alerts` (private is fine: give the bot's role access to it). Settings › Advanced ›
   Developer Mode on, right-click the channel › **Copy Channel ID**, paste it in Accounts › Discord, Save, then **Check the bot**.
6. Everyone (you too): your name › **Notifications…** › **Link Discord**, pick DM or thread, **Send a test**.
7. Fuel log threads (optional): to keep them apart from the reminders, make another text channel such as `#fuel-log` (same access for
   the bot), copy its ID into **Fuel log channel ID** in Accounts › Discord and Save. Left empty, fuel threads go in the alerts channel.
   Then each person ticks **Make my fuel thread** under Notifications…. Nothing else to set: the form uses the same Interactions URL.
8. Patch notes (optional): make a text channel called `#peeg_patches` (if it's private, give the bot's role access to it). After each
   update the bot posts a short note there a minute or two after Peeg starts; it finds the channel by its name, nothing to paste. To
   use another channel, put its ID in **Patch notes channel ID** in Accounts › Discord. The Patch notes part of that page shows the last
   one posted, any problem, and **Post it now**.
9. Reminders per item: on each car's Maintenance page, the bell on a row (or **Remind me on Discord** in the item's form) turns that
   item's reminders on or off for you, with a confirmation message. Everyone who had reminders before keeps them for every item.
10. Shared threads (nothing to set up): on a shared car's Maintenance page, **Make a shared thread** makes one thread for the car in the
    alerts channel with everyone in it; its reminders tag whoever has the item's bell on. Accounts › Discord lists them under Shared threads.

Troubleshooting: "won't let the bot DM you" = the person must share a server with the bot and allow DMs from its members; the Interactions
URL won't save = the public key in the stack doesn't match the portal's, or the site isn't reachable; Link Discord says "Invalid OAuth2
redirect_uri" = the Redirects entry must be exactly the URL above.

## Package tracking (optional)
Live status for the packages of your RockAuto orders (In transit, Out for delivery, Delivered…), and packages that mark themselves
delivered. The carriers' websites block automated lookups, so Peeg uses their APIs instead:

- **UPS** and **FedEx** straight from the carriers, with this site's own API keys (steps A and B). Free with a carrier account, and no
  monthly count to watch.
- **USPS and everything else** through **Ship24** (since April 2026 USPS only gives tracking data to the shipper or to paid, contracted
  services). Each person links their **own** Ship24 key in Peeg (step C), so nobody shares one free plan. Until UPS / FedEx are set up,
  their packages go through Ship24 too.

Nothing goes in the compose file: an admin pastes the UPS / FedEx keys in **Accounts › Package tracking**, and Peeg checks them with the
carrier before saving. Every key is kept scrambled with a secret Peeg makes for itself the first time (`secret.key` in the data folder).
That secret is **not** in the backups, so a backup zip only holds scrambled keys; after restoring Peeg onto another server, paste the UPS /
FedEx keys again and people link their Ship24 keys again (the pages say so).
(The old way still works and wins if you use it: `GARAGE_UPS_ID` / `GARAGE_UPS_SECRET`, `GARAGE_FEDEX_ID` / `GARAGE_FEDEX_SECRET` and
`GARAGE_SECRET_KEY` under the `garage` service's `environment:`. Optional there: `GARAGE_TRACK_HOURS: "2"` = how often the server checks
everything on the way, in hours.)

**A. UPS**
1. Sign in at developer.ups.com with a UPS account that has an account (shipper) number. A free account is fine.
2. Make an app, add the **Tracking** API to it, and copy its **Client ID** and **Client Secret**.
3. In Peeg: **Accounts › Package tracking › UPS**, paste both, **Check and save**. Tick *These are test keys* only for keys from UPS's
   test (CIE) server.

**B. FedEx**
1. Sign in at developer.fedex.com with a fedex.com login, make a project and pick the **Track API**. It asks for a FedEx account number
   (a free FedEx account has one).
2. A new project starts with test keys. Move it to **production** and copy the production **API Key** and **Secret Key**.
3. In Peeg: **Accounts › Package tracking › FedEx**, paste both, **Check and save** (tick *These are test keys* if you only have the
   test ones for now; untick it and paste the production ones later).

**C. Ship24 (each person's own key)**
1. Each person: make a free account at ship24.com, pick the free plan (**10 new tracking numbers a month**; reading a number again costs
   nothing, and it never charges you), copy the **API key** from its dashboard, then in Peeg open **your name › Package tracking…** and
   paste it. Peeg checks it with Ship24 and never shows it again (only its last 4 characters).
2. A person's key pays for the packages on orders **they** added. An order added by someone without a key uses the key of whoever opens
   it, then the car's owner, then the people it's shared with. Package tracking… shows how many of the month's 10 you've used.

In Peeg, a car's **Shopping list › RockAuto orders** shows what the carrier last said for each package, and **Tracking** has a Refresh
button. Problems (keys turned down, a month's numbers used up) show at the bottom of the Tracking menu and on the Accounts page. Peeg
only starts following a number on Ship24 while its order is Ordered / Shipped and less than 60 days old, and stops once it's delivered.

## Optional extra protection
- Peeg sends `http://garage.frankbrown.it` to `https://` itself. Cloudflare can do it at the edge too: **SSL/TLS → Edge Certificates →
  Always Use HTTPS** on.
- The LAN port (`GARAGE_LAN_PORT`, `http://<NAS-IP>:8765`) is plain http and anyone on your home network can reach it. If you only use the
  website, delete the `ports:` lines from the stack; the tunnel doesn't need them.
- **Cloudflare Access** (Zero Trust → Access → Applications, free for up to 50 users) can require an emailed one-time code *before* anyone reaches Peeg's sign-in page.
- Cloudflare → Security → WAF: a rate-limiting rule on `/api/auth/login`.

## Troubleshooting
| Symptom | Fix |
|---|---|
| Log says `data folder ... isn't writable` | set `user:` in the compose file, or give the folder to uid 1000 |
| `garage.frankbrown.it` shows a Cloudflare 502 / 1033 | tunnel service URL must be `http://garage:8765`; both containers must be in the same stack; check the `garage-tunnel` log |
| `pull access denied` / `unauthorized` when deploying | add the ghcr.io registry credentials (step 3), or make the package public |
| Signed in fine at home over `http://NAS-IP:8765` but not via the domain (or the reverse) | don't set `GARAGE_SECURE_COOKIE`; the app works out https vs http itself |
| The 3D view or fonts don't load after an update, and the log says `[libs]` | the NAS couldn't reach cdn.jsdelivr.net / fonts.googleapis.com to fetch a library the first time; check its internet access, then reload. Deleting `garage/data/libs/` makes it fetch them again |
| A calendar app says the Peeg calendar link doesn't work | the link was made again or turned off (your name › Calendar feed…); add the new link |
| Manual sections empty | upload the manual zips under Garage › Manuals… (the list shows which are "not installed"), then tick them under Car settings › Manuals |
| Manual upload says the manuals folder isn't writable | remove `:ro` from the manuals volume in the stack and give the folder to uid 1000 (or the `user:` you set) |
| Manual upload stops partway through | each piece is 8 MB, well under Cloudflare's 100 MB request limit; check the `garage` log, and that the NAS has free space for the zip plus its unpacked copy |
| Forgot the only admin password | stop the stack, delete `data/accounts.json` (cars and notes stay), start again, and use the new setup code. Cars stay owned by your old user name, so pick the same name. |
