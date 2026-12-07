# Running Dashi

The platform is one Node app with no dependencies to install. Its database is a single SQLite file, and uploads are files on disk, both in the `data/` folder. It needs **Node 22.13 or newer**.

## On your own computer

```
git clone https://github.com/oneLouder-repo/dashi.git
cd dashi
npm start
```

The first start creates `data/` and adds a test platform of six made-up organisations, one or more on each plan, each with people and portraits, a logo, ecosystem maps, strategic plans, dashboards, podcasts, public sites and a document library (lorem ipsum PDFs, Word, OpenDocument, Excel and CSV files, Dashi docs, references and annotated bibliographies). Then open these:

| Address | What it is |
| --- | --- |
| http://localhost:5173 | The platform's own site: the sales pages, sign-up, and (signed in as the platform admin) the organisations, plans and requests. |
| http://example.localhost:5173 | Example STEM Outreach Network (Custom, 55 people) |
| http://northshore.localhost:5173 | Northshore Housing Coalition (Custom, 40 people, a custom domain waiting for DNS) |
| http://coastal.localhost:5173 | Coastal Climate Research Alliance (Custom, 28 people, three bibliographies) |
| http://riverbend.localhost:5173 | Riverbend Community Food Hub (Standard, 18 people) |
| http://prairie.localhost:5173 | Prairie Youth Arts Collective (Basic, 12 people) |
| http://lakeside.localhost:5173 | Lakeside Seniors Network (Free, 5 people) |

Visitors to an org's address see its public site; members who sign in get its dashboard.

If your `data/` folder is from an earlier version, the next start adds the test orgs it is missing and fills empty test libraries with documents; nothing already there changes. For the full, fresh set, stop the server and delete `data/`.

Browsers send any `*.localhost` address to your own computer, so subdomains work with no setup. Chrome, Edge and Firefox do this; Safari may not, so use one of the others for testing.

**Test sign-in.** Locally, the sign-in page lists everyone, so you can be the platform admin or any staff member with one click. Once you're signed in as the platform admin, the menu under your picture has **View as**, which shows the platform exactly as that person sees it.

To start again from scratch, stop the server and delete the `data/` folder. `npm run dev` restarts the server whenever server code changes.

## Settings

Copy `.env.example` to `.env` and change what you need. The ones that matter on a live server:

- `BASE_DOMAIN`: your platform's domain, for example `orgtoolbox.ca`. Orgs then live at `riverbend.orgtoolbox.ca`.
- `NODE_ENV=production`: secure cookies, no test sign-in, and no example orgs.
- `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD`: you. If you set no password, the first start prints one, once.
- `GOOGLE_CLIENT_ID`, `FACEBOOK_APP_ID` and the like: sign-in with other accounts (see below).
- `TRUST_PROXY=true`: when a host's proxy or Caddy sits in front (set for you in the Docker image).
- `DATA_DIR`: where the database, backups and uploads live. Put it on a disk that is backed up.
- `OPEN_SIGNUP`: whether anyone can sign up for a Free org on the platform's site (on unless set to `false`).
- `DNS_TARGET`: the name orgs on the Custom plan point their own domain at with a CNAME, such as `sites.dashi.ca`. Without it, they point at `BASE_DOMAIN`.
- `FLY_API_TOKEN` and `FLY_APP_NAME`: on Fly.io, the platform asks for a certificate for each custom domain as soon as its DNS checks out.
- `MAIL_PROVIDER`, `MAIL_API_KEY` and `MAIL_FROM`: email for password resets, invitations and support replies (see below).
- `SOCIAL_SECRET_KEY`: seals the Bluesky, Mastodon and webhook credentials orgs connect in the Social Media Integrator. Set any long random string (`openssl rand -hex 32`). Without it, a key file `social.key` is made in the data folder the first time; keep it with your backups, or connected accounts have to be connected again.
- `SOCIAL_THREADS_APP_ID`/`_SECRET`, `SOCIAL_FACEBOOK_APP_ID`/`_SECRET`, `SOCIAL_INSTAGRAM_APP_ID`/`_SECRET`, `SOCIAL_LINKEDIN_CLIENT_ID`/`_SECRET`, `SOCIAL_YOUTUBE_CLIENT_ID`/`_SECRET`, `SOCIAL_TIKTOK_CLIENT_KEY`/`_SECRET`: the developer app for each network that connects with a button in the Social Media Integrator. Optional: they can be pasted into Platform admin → Social apps instead (sealed with `SOCIAL_SECRET_KEY`). Steps for making each app: `docs/SOCIAL-APPS.md`.
- `SUPPORT_EMAIL`: where new support tickets are announced. The platform admin's email if not set.
- `STAGING` and `STAGING_ACCESS_CODE`: a test server for testers (see below).
- `IDLE_MINUTES`: sign out anyone who hasn't used Dashi for this long (30 by default; 0 for never). The platform admin can change it in Platform admin › Server settings, and that wins.
- `SESSION_DAYS`: the longest a sign-in lasts, active or not (30).

**dashi.toml.** The settings that aren't secrets can also live in a file: copy `dashi.example.toml` to `dashi.toml` next to `package.json`, or into the data folder (`/data` on Fly, so it lives on the volume), or point `DASHI_CONFIG` at it, then restart. An environment variable always wins over the file. Keys, tokens and passwords are ignored in the file: keep them as Fly secrets. Platform admin › Server settings shows each setting and where it came from.

## Going live

**Step-by-step guides.** Three longer guides walk through launch in order, written for Fly.io in Toronto:

1. [Deploying Dashi on Fly.io](https://claude.ai/artifact/DGmDRQ2fYHGgoXLKe3XYkH): the app, the volume, secrets, domains and certificates, the first sign-in, staging and the release routine.
2. [Dashi setup: data, email and payments](https://claude.ai/artifact/MsfzD8njVH2xKjBtvheSqe): off-site database copies with Litestream and Tigris, email DNS (SPF, DKIM, DMARC), and Stripe with prices that include HST.
3. [Dashi security and uptime](https://claude.ai/artifact/9zL8QhVJGHYX7hCtedv2JF): an outside uptime monitor, free security scans, a yearly penetration test, and the incident, PIPEDA breach and vulnerability report protocols.

Everything below is the short version. Once Dashi is running, **Platform admin → Control centre** shows whether each piece is set up and working: health, data, email, payments, security, activity and legal.

Two ways, both with the files in this repository. Either way, you need a domain (say `dashi.ca`) where orgs get addresses like `riverbend.dashi.ca`.

### Option A: Fly.io (recommended, least to look after)

Fly runs the container for you in Toronto (`yyz`). It also:
- gives the app a disk, and takes daily snapshots of it;
- restarts the app if it stops;
- issues the HTTPS certificates.

Expect roughly US$5 to $10 a month for one small machine and a 10 GB disk. Check their current prices.

1. Install the [flyctl](https://fly.io/docs/flyctl/install/) tool and sign in with `fly auth login`.
2. From this folder:
   ```
   fly launch --no-deploy --copy-config --name dashi-yourname
   fly volumes create dashi_data --region yyz --size 10
   fly secrets set BASE_DOMAIN=dashi.ca SUPER_ADMIN_EMAIL=you@dashi.ca SUPER_ADMIN_PASSWORD='a long passphrase'
   fly deploy
   ```
3. **Domain.** Run `fly ips list`. At your domain registrar, add `A` and `AAAA` records for both `dashi.ca` and `*.dashi.ca`, all pointing at those addresses.
4. **Certificates.** Run `fly certs add dashi.ca` and `fly certs add "*.dashi.ca"`. For the wildcard, Fly shows a `CNAME` record for `_acme-challenge.dashi.ca`; add it at your registrar. `fly certs show "*.dashi.ca"` says when the certificate is ready.
5. Open `https://dashi.ca`, sign in, and add your first organisation.

To update after that, run `fly deploy`. The server finishes the requests it is handling before it stops, and the disk keeps everything.

### Option B: your own server, with Docker

On any VPS with Docker installed (DigitalOcean Toronto, Koumbit and so on):

1. Point `dashi.ca` and `*.dashi.ca` at the server's IP address (two `A` records).
2. `cp .env.example .env`, then set `NODE_ENV=production`, `BASE_DOMAIN`, `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD`.
3. `docker compose -f deploy/compose.yaml up -d`

[Caddy](https://caddyserver.com) sits in front and gets a free certificate for each org's address the first time someone visits it. Before it does, it checks with Dashi that the address belongs to one of its orgs. So you don't need a wildcard certificate or a DNS plugin. To update, run `git pull`, then `docker compose -f deploy/compose.yaml up -d --build`.

Without Docker, the steps are the same as on your own computer:
- run `npm start` with the settings in `.env`;
- keep it running with systemd or pm2;
- put Caddy or nginx in front for HTTPS, and set `TRUST_PROXY=true`.

### Email

Dashi sends a few emails: password reset links, invitations to new staff, and notices about support tickets. Without email it still works: each link is written to the server's log instead, and Organisation → People says so.

1. Make an account with [Postmark](https://postmarkapp.com) (the default) or [Resend](https://resend.com). Both have free tiers that cover a small platform.
2. Add your domain there. It shows three DNS records (SPF, DKIM, and a return path or DMARC); add them at your registrar. Without them, mail lands in spam.
3. Set the secrets, for example on Fly:
   ```
   fly secrets set MAIL_API_KEY=... MAIL_FROM='Dashi <hello@dashi.ca>' SUPPORT_EMAIL=you@dashi.ca
   ```
   For Resend, also set `MAIL_PROVIDER=resend`.
4. Test it: sign out and use **Forgot your password?** on the sign-in page.

Reset links last an hour and invitation links seven days. Each works once, and only a hash of it is stored.

### A staging server for testers

A second copy of Dashi for people testing it: the test sign-in and the six example orgs, a "test server" banner on every page, and an access code in front of everything, so the public and search engines can't wander in. Keep it separate from the live server; nothing real should go in it.

On Fly, `fly.staging.toml` sets it up (its first lines have the commands). Give it its own domain, such as `staging.dashi.ca` with `*.staging.dashi.ca` for the example orgs, and set `STAGING_ACCESS_CODE` to something you can read out to testers. `/healthz` and `/version` stay open so health checks work.

**Patches go to staging first.** Deploy `dev` there (`fly deploy --config fly.staging.toml`), try the change at its address, then merge `dev` into `master` and deploy the live server from `master` (`fly deploy`). Take a snapshot before each live deploy (`fly ssh console -C "npm run backup"`); to go back a release, `fly releases --image` lists the images and `fly deploy --image <the previous one>` puts it back. Database changes only ever add, so older code runs on a newer database; if a change went wrong in the data itself, restore the snapshot (Backups, below). Staging sleeps when nobody is using it and wakes on the next visit.

To start it fresh, delete `toolbox.db` from its volume (`fly ssh console --config fly.staging.toml`, then `rm /data/toolbox.db*`) and restart it; the example orgs come back. [TESTING.md](TESTING.md) has the tester brief.

### Backups

- **Database.** The server takes a snapshot of the database every day and keeps two weeks of them in `data/backups/` (set `BACKUP_DAYS` to change that). The platform admin can also take one at any time from **Platform admin → Security audit → Back up now**, or with `npm run backup`.
- **Audio and the disk.** On Fly, volume snapshots cover everything on the disk. On your own server, copy `data/` somewhere else every night, for example with `rclone` to an object store. With the media bucket on (below), uploaded files live in the bucket instead, and only the database stays on the disk.
- **Off-site copies, to the second.** With `BUCKET_NAME` set (on Fly, `fly storage create` sets it and the keys), the Docker image runs [Litestream](https://litestream.io), which copies every change to the database to the bucket within a second. If the volume is lost, the next start restores the latest copy before Dashi opens. **Control centre → Data** shows whether it's running.
- **Restore.** From a daily snapshot: stop the server, copy the snapshot over `data/toolbox.db`, and start it again. In the Docker image (so on Fly) you don't need to stop it: copy the snapshot to `/data/restore-on-start.db` (`fly ssh console -C "cp /data/backups/<snapshot> /data/restore-on-start.db"`) and restart (`fly apps restart`); it starts from that copy and keeps the database it replaced as `/data/before-restore-<time>-toolbox.db`. From Litestream, to a moment: `litestream restore -o /data/restored.db -timestamp <time> /data/toolbox.db`, move it over `toolbox.db`, delete `toolbox.db-wal` and `toolbox.db-shm`, and restart.

### Cleaning out orgs

`npm run orgs` lists every org with its people, documents, media and addresses. `npm run orgs -- prune --keep sjr,kestrel` shows what removing every other org would take; add `--yes` to do it (it takes a database snapshot first and names it), and `--users` to also remove the people left with no org (platform admins always stay). Keeping a hub keeps every org linked to it, so a national network stays whole. A name in `--keep` that matches no org stops it before anything changes. The removed orgs' media files stay until `npm run orgs -- orphans --delete`, so restoring the snapshot brings them back whole; wait until you're sure. On a server with example orgs switched on, removed example orgs come back at the next start. On Fly, run each through `fly ssh console -C "..."`.

### Media in a bucket

Uploaded files (podcast audio, library files, the Asset manager's video and documents) can live in an S3-compatible bucket instead of on the volume, so the volume only holds the database and the volume doesn't have to grow with an org's archive. The database stays on the volume, with Litestream copying it off-site as above.

- **Switch it on.** Set `MEDIA_STORAGE=bucket`. Dashi uses the bucket Litestream already uses (`BUCKET_NAME`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`; `fly storage create` sets all five), keeping files under `media/<org id>/<file id>` beside Litestream's `toolbox.db/`. For a separate bucket, set `MEDIA_BUCKET` (and `MEDIA_ENDPOINT`, `MEDIA_ACCESS_KEY_ID`, `MEDIA_SECRET_ACCESS_KEY` if its keys differ).
- **Moving what's already there.** New files land on the disk first, then go up to the bucket a moment later. The server also moves anything still on the disk soon after it starts, then hourly: each file is copied, its size checked, the database marked, and only then is the disk copy removed. To watch the first move: `fly ssh console -C "npm run media -- move"`. `npm run media` on its own shows how many files are where; so does **Control centre → Data** (`mediaStorage` in the health check).
- **Links don't change.** `/media/<id>` is still every file's address, and Dashi still checks who may see it (members, or anyone once an episode is out). Then it sends audio players, images, downloads and podcast apps to a signed bucket link that works for 15 minutes (`MEDIA_LINK_MINUTES`), so big files don't pass through the server. The app's own requests and framed previews are streamed through Dashi, so the bucket needs no CORS rules. `MEDIA_SERVE=stream` streams everything through Dashi instead.
- **Storage caps** are per org, from its plan (Free 1 GB up to 500 GB) or its own limits in **Platform admin → Orgs**; `ORG_STORAGE_MB` (20 GB) applies when neither sets one. Uploads that would go over are refused.
- **Going back.** With `MEDIA_STORAGE` unset, files already in the bucket still play (Dashi needs the bucket's keys for that), and new ones stay on disk.
- **Locally and in tests** nothing changes: files stay in `data/media`.
- **Bringing in audio from an old site.** Episodes whose audio still links to another server can be pulled into Dashi once, so the old site can close: `fly ssh console -C "npm run audio:import -- --org sjr --dry-run"` shows how many files and how many GB (and stops if that's over the org's storage limit); without `--dry-run` it downloads each file, checks it's real audio, points the episode at it and, with the bucket on, sends it up before fetching the next. It lists anything it couldn't bring in, and running it again only retries those. `--from <url>` picks which links count (default: SJR's onelouder archive).

### Payments (Stripe)

Org admins can pay by card on Stripe's own checkout page; card details never touch Dashi. Prices include tax: each Stripe price is created as tax-inclusive, and Stripe Tax (or one fixed tax rate) works out the HST, GST or GST + QST inside it.

1. In Stripe, make a webhook endpoint for `https://dashi.ca/api/stripe/webhook` with the events `checkout.session.completed`, `customer.subscription.created`, `.updated` and `.deleted`, `invoice.paid` and `invoice.payment_failed`.
2. `fly secrets set STRIPE_SECRET_KEY=sk_live_... STRIPE_WEBHOOK_SECRET=whsec_...` (use `sk_test_` keys on staging).
3. In **Control centre → Payments**, add your HST number, choose the tax mode, create the prices, run the check, and switch on card payments.

### Two-step sign-in

Platform admins must turn on two-step sign-in (an authenticator app) before the admin pages open on a live server. Anyone can turn it on from their own account. Set `ADMIN_TWO_STEP=false` only on a server nobody else can reach. **Control centre → Security** lists every signed-in session and can sign any of them out.

### Security and uptime

- `/.well-known/security.txt` tells security researchers where to report a problem, and links to the security page among the legal pages. Set the address in **Control centre → Legal → Company details**.
- Point an outside uptime monitor (Better Stack or UptimeRobot) at `/healthz`, which checks the database too. The security and uptime guide above has the full list of checks and the routine.

### The security audit

**Platform admin → Security audit** runs a set of checks on the live platform:
- **Settings:** production mode, HTTPS, and test sign-in turned off.
- **Stored data:** how passwords and sign-in tokens are stored, and that no account tokens are kept.
- **Documents:** any document holding something like a password, an API key, a card number or a social insurance number. It names the document, never the value.
- **Public content:** what visitors can load, and that no staff email addresses leak into it.
- **Running:** backups, disk space, and the Node version.

For the same checks in the terminal, run `npm run audit`, or on Fly, `fly ssh console -C "node server/audit-cli.js"`. It exits with an error when something fails, so a deploy script can stop on it.

What is protected, and how:
- **Passwords** are salted scrypt hashes.
- **Session cookies** are HttpOnly, SameSite=Lax, and Secure on HTTPS. The database holds only a SHA-256 of each session and one-time token, so a copy of it can't be used to sign in.
- **Sign-in guessing** is limited to 20 tries per address and 10 per account every 15 minutes.
- **Pages** are sent with a Content Security Policy (scripts only from Dashi itself), HSTS, and frame and referrer protection.
- **Other sites' forms** can't save anything, because every change needs a header that only Dashi's own pages send.
- **Visitors** get only what each org has published. Drafts, maps and staff details stay on the server.

### Sign-in with Google, Facebook or Microsoft

Each provider is switched on by setting its two keys. Signing in doesn't create an account: the person's email has to be on an org's staff list (Organisation → People) first. Each provider sends people back to the root domain, and the server then passes the sign-in to the org's own address with a one-time token. You can also give anyone a password on the platform admin page.

**Google.**
1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create an **OAuth client ID** of type "Web application".
2. Add the redirect URI `https://dashi.ca/auth/google/callback`.
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

**Facebook.**
1. At [developers.facebook.com](https://developers.facebook.com/apps), create an app that uses Facebook Login.
2. In the Facebook Login settings, add the valid OAuth redirect URI `https://dashi.ca/auth/facebook/callback`.
3. Under App settings → Basic, fill in the privacy policy URL and the app domain (`dashi.ca`). Then switch the app to **Live**.
4. Set `FACEBOOK_APP_ID` and `FACEBOOK_APP_SECRET` (on Fly, with `fly secrets set`).

Facebook only shares an email address the person has confirmed. Someone who signed up to Facebook with only a phone number can't sign in this way, so give them a password instead.

**Microsoft (ready when you want it).**
1. In the [Azure portal](https://portal.azure.com), go to App registrations and register an app for "Accounts in any organizational directory and personal Microsoft accounts".
2. Add the web redirect URI `https://dashi.ca/auth/microsoft/callback`, and create a client secret.
3. Set `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET`. The button then appears on the sign-in page.

For local testing, add the same paths on `http://localhost:5173` as extra redirect URIs.

### Hosts in Canada

These are a starting point; check current prices and terms before you choose:

- [Koumbit](https://www.koumbit.org) (Montréal): a nonprofit that hosts for community groups, and offers virtual servers.
- [CanTrust Hosting Co-op](https://bcca.coop/member-highlight-cantrust-hosting-co-op/) (BC): a hosting co-operative. Ask whether they offer a VPS that can run Node.
- [DigitalOcean](https://www.digitalocean.com/impact/nonprofits): a mainstream host with a Toronto data centre and a nonprofit credit programme. A $6 to $12 a month droplet plus Caddy is plenty to start.
- [Fly.io](https://fly.io/docs/reference/regions/): runs the app for you, with a Toronto region (`yyz`). Give it a volume for `data/`.
- In the EU, [Greenhost](https://greenhost.net) (Amsterdam) focuses on civil society.

### Custom domains

Orgs on the Custom plan can use their own address, such as `www.northshorehousing.org`, and manage its DNS themselves:

1. An org admin adds the domain under **Organisation → Domain**. Dashi shows two records to add at their DNS provider: a TXT record (`_dashi.<domain>`) that proves they own it, and a CNAME to `DNS_TARGET`. A bare domain with no `www` uses an A record instead, and the page says so.
2. They press **Check now**. Dashi looks the records up itself and says which one is missing or wrong. Once both are right, the domain is live and can be made the main address; the subdomain keeps working.
3. The certificate: on Fly.io with `FLY_API_TOKEN` set, Dashi asks for it. With Caddy (Option B), the Caddyfile's on-demand TLS asks `/tls-ask` first, and only verified domains get one.

The platform admin sees each org's domains and their state on the admin page, and can switch one on without the DNS check.

In a client record (**Email and domains**), each domain carries the workflow as a **checklist**: intake, lowering the TTL, the proof record, going live, HTTPS, the main address, optional email and redirects, and closing out. Steps Dashi can see tick themselves; you tick the rest, and Dashi keeps who and when. **Check HTTPS** visits the domain and confirms it reaches this platform with a valid certificate (and, on Fly, asks whether the certificate is issued). Removing a domain also removes its Fly certificate. Every domain change goes in the billing log as a **Domain** entry.

### Document library

Uploaded documents are checked by their first bytes as well as their name, so a web page renamed `.pdf` is refused. PDFs, images, audio and plain text open in the browser; everything else downloads. The doc editor is [Toast UI Editor](https://ui.toast.com/tui-editor) 3.2.2 (MIT), kept in `vendor/toastui/` so the site loads no scripts from elsewhere. Exports to PDF, Word, OpenDocument, HTML and Markdown are made in the browser by `src/core/`.

A file uploaded in the library is attached to its reference when one matches (a DOI inside the PDF or in its name, an ISBN in its name, or a title equal to its name), so importing a Zotero export first and then uploading the PDFs fills the references in.

To bring in a whole reading list at once, from the command line:

```
npm run import -- --org riverbend Readings.json ~/Papers
```

That takes a Zotero export (CSL JSON, BibTeX or RIS) and any files or folders of documents, matches each file to its reference, and puts everything in a folder and a bibliography (both called Readings unless you pass `--folder` and `--bib`). With `pdftotext` installed (from poppler) it also reads the first pages of each PDF and matches more. Running it twice adds nothing new. Your files stay in `data/`, outside git.

## Later

- **Off-site database copies**: Fly's snapshots stay in the same region. [Litestream](https://litestream.io) can stream every change to an object store.
- **Billing**: each org has a `plan` (free, basic, standard, custom), set on the platform admin page. Payments, for example through Stripe, can hook in there.
- **More than one server**: SQLite suits one server, which covers many small orgs. If the platform outgrows it, the database layer in `server/db.js` and `server/app.js` is the part to move to Postgres.
