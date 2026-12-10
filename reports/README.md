# Usage reports: setting up

Foxhole, where its user tapped **Share**, sends small reports through the VPN to a Cloudflare Worker
([`worker.js`](worker.js)), which checks them and hands them to Google Analytics. What's in them:
[the privacy page](../docs/privacy.html); the code: [`src/reports.ts`](../src/reports.ts).

Without a Worker's address, a build has no usage reports: no question, no switch. So a Foxhole built by someone else
reports to nobody.

## 1. Google Analytics

[analytics.google.com](https://analytics.google.com)

1. **Admin → Create → Property**, then **Data streams → Web**. Any address does (the website's); skip the tag, it isn't
   used. Copy the **Measurement ID** (`G-…`).
2. In that stream: **Measurement Protocol API secrets → Create**. Copy the secret.
3. **Admin → Data collection and modification → Data retention**: 2 months, and **Reset user data on new activity** off.
4. **Admin → Account → Account details**: untick the data sharing settings, and accept the **Data Processing Terms**.
5. **Admin → Data display → Custom definitions**, before the first report (they aren't filled in backwards). The
   names are exactly these, the scope **Event**:

   | Kind | Event parameter |
   | --- | --- |
   | Custom dimensions | `platform` `system` `system_version` `version` `feature` `action` `result` `way` `reason` `speed` `kind` `length` `setup` `step` |
   | Custom metric (unit: Standard) | `times` |

## 2. The Worker

[dash.cloudflare.com](https://dash.cloudflare.com), best on an account of its own (the bridge's has its own day's
requests), whose `workers.dev` name is in every app and so says nothing you'd rather not.

1. **Workers & Pages → Create → Start with Hello World → Deploy**.
2. **Edit code**: paste `worker.js` over what's there, **Deploy**.
3. **Settings → Variables and Secrets**: add two, type **Secret**: `GA_ID` (the `G-…`) and `GA_SECRET`. **Deploy**.
4. **Settings → Observability**: Workers Logs off.
5. Open its address: it says `ready`.

The free plan's 100,000 requests a day are about 10,000 people connected for 4 hours each.

## 3. Foxhole

```sh
echo "https://NAME.ACCOUNT.workers.dev" > ~/.foxhole-release/reports.url          # builds made here, and npm's
gh variable set FOXHOLE_REPORTS_URL --body "https://NAME.ACCOUNT.workers.dev"     # the release's (release.yml)
```

To try it from the source, which otherwise sends nothing:

```sh
cd gui && FOXHOLE_REPORTS="https://NAME.ACCOUNT.workers.dev/report" npx electron .
```

Connect, wait 15 seconds, choose **Share**: within a minute it's in Google Analytics' **Realtime**.

## Later

- **Something new to count**: in `src/reports.ts`, `worker.js` and the privacy page (its three languages). Put up the
  Worker first: it drops what it doesn't know. A new parameter is a custom dimension too.
- **Stop everything**: the variable `OFF` = `1` in the Worker. Reports are taken, and thrown away.
- `test/reports.test.mjs` checks that the Worker's lists are the app's.
