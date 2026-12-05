# Social media for real: set-up guide

The Social Media Integrator (Web → Social media) posts for real to seven places. Three need nothing but the organisation's own account. Four need a developer app that the platform admin makes once for the whole platform.

| Network | What Dashi posts to | What it needs | Approval |
|---|---|---|---|
| Bluesky | The account | Handle + app password | None |
| Mastodon | The account | Server + access token | None |
| Webhook | Zapier, Make, Buffer, your server | An address | None |
| Threads | The profile | A Meta app (Threads) | Works for testers at once; Meta review for everyone |
| Facebook | A Page | A Meta app (Pages) | Works for people with a role on the app at once; Meta review for everyone |
| Instagram | A professional account, pictures only | A Meta app (Instagram) | Works for testers at once; Meta review for everyone |
| LinkedIn | The profile of the person who connects | A LinkedIn app | None for profiles; company Pages need LinkedIn's Community Management API review |

| YouTube | A channel, video only | A Google Cloud project | Works for test users at once; uploads stay private until Google's API audit |
| TikTok | An account, video only | A TikTok developer app | Works in the sandbox at once; posts are "Only me" until TikTok's audit |

Video comes from slideshow podcasts: in **Create a post**, pick an episode that has a slideshow and press **Make the video**. It is made in the browser and uploaded once, when the post is saved, scheduled or pushed. Instagram (as a Reel), Threads and Facebook take the video too.

## Suggested order

1. **Bluesky**, then **Mastodon**: five minutes each, no app, nothing to approve. Proves the whole flow (compose, picture, schedule, permalink).
2. **Threads**: the simplest of the Meta three (text, link or one picture; a tester invite is all it takes).
3. **Facebook Page**: text, link and picture posts; scheduled posts go out from the server.
4. **Instagram**: pictures only; needs a professional account.
5. **LinkedIn**: posts to a person's profile; reconnect every 60 days.

The organisation-side steps (making each account from nothing) are in the app: **Channels → Getting started** on each network's card, in English and French.

## Before any Meta or LinkedIn app

- A **Meta developer account**: sign in at developers.facebook.com with a personal Facebook account and register as a developer (it asks for a phone number or card to confirm you are a person).
- Each app asks for a **privacy policy address**. Use `https://<BASE_DOMAIN>/legal.html`.
- Redirect addresses must be **https** and match exactly. Copy them from **Platform admin → Social apps**; they look like `https://<BASE_DOMAIN>/auth/social/<network>/callback`.
- Keep every app in **Development mode** while testing. In Development mode it works only for accounts you add as testers, and nothing needs approving. Going live for other organisations means App Review and Business Verification with Meta, which is a later step.

## Threads

1. developers.facebook.com → **My Apps → Create app** → use case **Access the Threads API**. Name it "Dashi Threads".
2. **Use cases → Access the Threads API → Customize → Permissions**: add `threads_content_publish` (`threads_basic` is already there).
3. **Settings** on the same use case: copy the **Threads app ID** and **Threads app secret**. Add the redirect address to **Redirect Callback URLs**. Put `https://<BASE_DOMAIN>/` in the Uninstall and Delete callback boxes (required, not used).
4. **App roles → Roles → Add people → Threads tester**: type the Threads username of the account that will post.
5. Signed in to Threads as that account: **Settings → Account → Website permissions → Invites → Accept**.
6. Paste the ID and secret into **Platform admin → Social apps → Threads**, or set the Fly secrets.

## Facebook Pages

1. **Create app** → use case **Manage everything on your Page**. Name it "Dashi Pages".
2. **App settings → Basic**: copy the **App ID** and **App secret**.
3. **Facebook Login for Business → Settings**: add the redirect address to **Valid OAuth Redirect URIs**.
4. **Use cases → Customize**: make sure `pages_show_list`, `pages_manage_posts` and `pages_read_engagement` are added.
5. **App roles → Roles**: add the Facebook account of each person who will connect a Page, as a tester. They accept at developers.facebook.com → the bell, or under their app requests. (You, as the app's admin, need no invite.)
6. Paste the ID and secret into **Social apps → Facebook**.

A different app from Facebook sign-in is best (`SOCIAL_FACEBOOK_APP_*`); if only `FACEBOOK_APP_ID` and `FACEBOOK_APP_SECRET` are set, Dashi uses those.

## Instagram

1. In a Meta app (the Pages one will do), **Add product → Instagram → API setup with Instagram login**.
2. Copy the **Instagram app ID** and **Instagram app secret** from that page. They are not the Meta app's.
3. **Set up Instagram business login → Business login settings**: add the redirect address.
4. **App roles → Roles → Add people → Instagram tester**: the Instagram username of the account that will post.
5. Signed in to Instagram as that account: **Settings → Apps and websites → Tester invites → Accept**.
6. The Instagram account must be **professional** (Business or Creator).
7. Paste the ID and secret into **Social apps → Instagram**.

Instagram fetches each picture from an address. Dashi lends it one at `https://<BASE_DOMAIN>/social-media/<random>.jpg` for 30 minutes, so the server must be reachable from the internet (it won't work from a laptop, or behind the staging code).

## LinkedIn

1. linkedin.com/developers/apps → **Create app**. LinkedIn wants a company Page to attach the app to: make one for Dashi first (free).
2. **Products**: request **Share on LinkedIn** and **Sign In with LinkedIn using OpenID Connect**. Both are granted on the spot.
3. **Auth**: copy the **Client ID** and **Primary Client Secret**; add the redirect address to **Authorized redirect URLs**.
4. Paste them into **Social apps → LinkedIn**.

Any LinkedIn member can then connect and post to their own profile. Posting to a company Page needs the **Community Management API**, which LinkedIn reviews (it asks for a registered business and a use case); the code is ready for it to be added later.

## YouTube

1. console.cloud.google.com → new project "Dashi" → **APIs & Services → Library** → enable **YouTube Data API v3**.
2. **OAuth consent screen**: External; app name Dashi; your email. Add the scopes `youtube.upload` and `youtube.readonly`. Leave it in **Testing** and add each Google account that will connect under **Test users**.
3. **Credentials → Create credentials → OAuth client ID → Web application**. Add the redirect address to **Authorised redirect URIs**. Copy the **Client ID** and **Client secret**.
4. Paste them into **Social apps → YouTube**.

In Testing, a connection lasts 7 days (then Connect again) and YouTube locks every upload to private, whatever the card's "Who sees posts" says. You can make a video public by hand in YouTube Studio. Publishing the consent screen and passing Google's YouTube API audit lifts both. Each upload costs 1,600 of the project's 10,000 daily quota units, so about six uploads a day until you ask for more.

## TikTok

1. developers.tiktok.com → **Manage apps → Connect an app**. Add **Login Kit** and **Content Posting API**, and switch on **Direct Post**.
2. Login Kit: add the redirect address. Scopes: `user.info.basic` and `video.publish`.
3. Make a **Sandbox** for the app and add the TikTok account under **Target users**. Copy the sandbox's **Client key** and **Client secret**.
4. Paste them into **Social apps → TikTok**.

Until TikTok has audited the app, every post is visible only to the account ("Only me"); change it by hand in TikTok. TikTok wants MP4 with H.264 and AAC, which Chrome, Edge and Safari on a Mac or Windows computer make.

## Fly secrets instead of pasting

Either way works; a Fly secret wins over a pasted one.

```
fly secrets set SOCIAL_THREADS_APP_ID=… SOCIAL_THREADS_APP_SECRET=…
fly secrets set SOCIAL_FACEBOOK_APP_ID=… SOCIAL_FACEBOOK_APP_SECRET=…
fly secrets set SOCIAL_INSTAGRAM_APP_ID=… SOCIAL_INSTAGRAM_APP_SECRET=…
fly secrets set SOCIAL_LINKEDIN_CLIENT_ID=… SOCIAL_LINKEDIN_CLIENT_SECRET=…
fly secrets set SOCIAL_YOUTUBE_CLIENT_ID=… SOCIAL_YOUTUBE_CLIENT_SECRET=…
fly secrets set SOCIAL_TIKTOK_CLIENT_KEY=… SOCIAL_TIKTOK_CLIENT_SECRET=…
```

Pasted secrets and every organisation's tokens are sealed with `SOCIAL_SECRET_KEY`. Keep it stable on Fly: if it changes, apps have to be pasted again and organisations have to reconnect.

## First live try

1. In the organisation: **Channels → Connect** on the network. You are sent to the network, sign in as the organisation's account, allow, and land back on Channels with the card marked Live.
2. **Check connection** (posts nothing).
3. **Create a post → Just words**, tick only that network, **Push now**. Dashi names the account and asks before anything public goes out. The Posted list links to the live post.
4. Schedule one a few minutes ahead and close the page: the server sends it.

## What to expect

- Tokens: Facebook Page tokens don't run out; Instagram and Threads tokens last 60 days and Dashi renews them when used; LinkedIn asks for a fresh Connect every 60 days (the card shows the date).
- Each post goes to each network once, even if pressed twice.
- Scheduled posts go out from the server as text and link, or with their video. Pictures go when a post is pushed from the page, so a scheduled Instagram picture post waits for the next time someone opens Social.
- Videos: about 1 MB for every 8 seconds upright. The fast way holds the decoded sound in memory, so stretches over 45 minutes are recorded in real time instead.
- Numbers (views, likes) on live posts aren't read back yet.
- Meta and LinkedIn change their developer screens often; names above were right in December 2026. Threads' addresses (`www.threads.com`, `graph.threads.com`) are in `server/socialApps.js` if Meta moves them again.
