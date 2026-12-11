# Foxhole's news

What Foxhole's developer has to tell every user: a new channel, a change that needs a word, a how-to. Each post is a
`.json` file in this folder. A post comes up **once** on each device, in a dialog with its own buttons, and never again
once it's closed or its button is pressed; all of them stay listed in **Settings → News**, in the desktop app and on
Android. The terminal's `foxhole` says there's a post in a line under its buttons, **`e`** opens it (Enter is its
button), and with none to tell of `e` lists them all, as Settings → News does there.

## Publishing a post

1. Write `news/<id>.json` (below). The file's name is the post's id.
2. `npm run build && node sign-news.mjs`: it checks every post, says what's wrong with one, and signs
   `news/feed.json` with the key that signs `hot.json` (`~/.foxhole-release/hot-ed25519.pem`, or `$FOXHOLE_HOT_KEY`).
3. Commit and push `news/`: the posts, `feed.json`, and the pictures in `media/`.

Every Foxhole asks for `feed.json` when it starts and every 6 hours after, from the same mirrors as `hot.json`, and
takes only a feed that key signed, never one older than the one it has. It's signed as the news' feed: a signed
`hot.json` isn't taken for one, nor the feed for a `hot.json`. jsDelivr can keep the old one up to 12 hours:
https://purge.jsdelivr.net/gh/DierCohen/foxhole-vpn@main/news/feed.json clears it.

`node sign-news.mjs --check` only checks, and says how each post reads; with `--drafts` it checks `drafts/` too,
which is otherwise left alone: park a post there till it's time (`drafts/telegram.json` is one to start from).

To look at a post in the app before pushing it, sign, then start the desktop app on this folder:

```sh
cd gui && FOXHOLE_NEWS="$PWD/../news" npm start
```

Its newest post comes up on every start that way, and nothing is kept of what was shown.

## A post

```json
{
  "date": "2026-11-28",
  "title": { "en": "Foxhole is on Telegram", "fa": "Foxhole در تلگرام" },
  "description": {
    "en": ["**Fox Knocks** is Foxhole's channel.", "", "![Foxhole and Telegram](media/fox-knocks.jpg)"],
    "fa": "**Fox Knocks** کانال Foxhole است.\n\n![Foxhole و تلگرام](media/fox-knocks.jpg)"
  },
  "submitText": { "en": "Join the channel", "fa": "عضویت در کانال" },
  "submitUrl": "https://t.me/FoxKnocks",
  "closeText": { "en": "Not now", "fa": "الان نه" }
}
```

| | |
|---|---|
| `date` | Its day, `YYYY-MM-DD`. The list has the newest first. |
| `title` | Up to 120 characters. |
| `description` | Markdown (below), up to 6000 characters: one text, or a list of its lines. Or leave it out and write it beside the post as `<id>.md` (English), `<id>.fa.md`, `<id>.ru.md`. |
| `submitText`, `submitUrl` | The main button's words (up to 40 characters) and the `https` address it opens, or `foxhole://` and a place in Foxhole it goes to (below). Both, or neither: then the dialog has only its Close. On a TV, which has no browser, a post's `https` address shows with its QR code for a phone's camera instead. |
| `closeText` | The other button's words, where "Close" isn't it. |
| `platforms` | Who it's for: any of `desktop` (the app's window), `terminal`, `android` (phones), `tv`, and `windows`, `mac`, `linux` (a computer's, app or terminal). Everyone, if left out. |
| `countries` | Where it's for: `["IR"]` only Iran, `["RU"]` only Russia, `["IR", "RU"]` both, by where the device itself says it is (below). Everywhere, if left out. Foxhole 2.0.0 and older don't show such a post at all. |
| `versions` | Which versions of Foxhole it's for: `">=2.3.0"`, `"~2.3.0"`, `"^2.3.0"`, `"2.3.0"` (below). All of them, if left out. |
| `expires` | A day from which it no longer comes up by itself. It stays in the list. |
| `hideAfter` | A day from which it's nowhere: it doesn't come up, and isn't in the list, whether it was read or not. For a post of the 11th to be seen for two days, the 11th and the 12th, write the 13th. Days begin at midnight UTC (3:30 in Iran, 3:00 in Moscow). Foxhole 2.2.0 and older only stop bringing it up that day: it stays in their list till its file is taken out of the feed. |
| `popup` | `false`: it never comes up by itself, only in the list. |
| `id` | In place of the file's name: small letters, digits, `.` `_` `-`. A device keeps the ids it has shown, so a post with a new id is a new post, and one corrected under its old id isn't shown again. |

A text (`title`, `description`, `submitText`, `closeText`) is written once, for everyone, or for each language:
`{ "en": …, "fa": …, "ru": … }`. A reader whose language isn't there gets the English, else whichever there is, the
whole post in that one language. The title and the description must be in the same languages.

## A button that goes somewhere in Foxhole

`"submitUrl": "foxhole://settings"` makes the button a way to a place in the app itself: the post closes, and that
place opens. It only goes there: nothing is changed, turned on or connected. These are the places:

| | Desktop app | Android (phone, TV) | Terminal |
|---|---|---|---|
| `foxhole://settings` | Settings | Settings | Settings (`s`) |
| `foxhole://locations` | the Locations (on screen already in a wide window) | the Locations | the locations, its screen |
| `foxhole://split` | Split tunneling | Split tunneling | Split tunneling (`t`) |
| `foxhole://shield` | Shield | Shield | Shield (`b`) |
| `foxhole://data` | Data | Data | Data this month (`m`) |
| `foxhole://logs` | Logs | Logs | Logs (`l`) |
| `foxhole://news` | News | News | News (`e`) |
| `foxhole://bridge` | Settings → Bridge's Manage | the same | the Bridge's Manage |
| `foxhole://bridge/setup` | the bridge's setup, step by step, over its Manage | the Bridge's Manage (a phone or TV gets one there) | the bridge's setup, over its Manage |
| `foxhole://relay` | Settings → Relay's Manage | the same | Relay's Manage |
| `foxhole://relay/setup` | the VPN relay's setup, step by step, over its Manage | Relay's Manage | the relay's setup, over its Manage |

Written otherwise (`foxhole://Settings`, a place not in the table), `sign-news.mjs` says so and signs nothing. Only a
post's button goes there: `foxhole://` in a description isn't a link, and no other app can open Foxhole at a place.
Foxhole 2.0.0 and older don't show such a post at all (its button would be missing there). In the terminal, the line
under the post's buttons says where Enter goes.

## Which versions

A post's `versions` are written as npm's are:

| | |
|---|---|
| `">=2.3.0"` | 2.3.0 and every version after it; also `>`, `<=` and `<` |
| `"~2.3.0"` | 2.3.0 and its patches: 2.3.1, 2.3.2, not 2.4.0 |
| `"^2.3.0"` | 2.3.0 and every version before 3.0.0 |
| `"2.3.0"` | That one alone |
| `">=2.3.0 <2.5.0"` | Both: 2.3.0 up to 2.5.0, without it |
| `"~2.3.0 \|\| ~2.5.0"` | Either (in the file, a plain `||`) |

Foxhole 2.2.0 and older don't read `versions`, so a post that isn't for them is put where they don't look. That tells
them apart only so far: 2.1.0 and 2.2.0 both have a post or neither does, and 2.0.0 has one only if they do too.
`">=2.1.0"`, `"^2.1.0"` and `"<2.3.0"` (a word to update) are right on every version; `"~2.2.0"` can't be, and
`sign-news.mjs` says so and signs nothing. Versions before 2.0.0 have no news.

A post for a later version waits: it comes up once the device is updated to one it's for.

## Where a device is

For a post's `countries`, a device is in Iran or Russia when any of these says so, all of them on the device itself:
nothing is asked of the internet (an address would be the VPN's, or another VPN's), and nothing of it is sent anywhere.
It's read again each time, and `news-seen.json` keeps only that the device has been in a country, for its first look
there (below).

- **Its time zone**: `Asia/Tehran` is Iran's; Moscow's and Russia's other zones are Russia's. On every platform.
- **A phone's mobile network**: the country of the network it's on, else of its SIM (Android gives it to any app,
  with no permission). Phones only: a TV or a tablet without a SIM has none.
- **Split tunneling → Your country's sites direct**: Iran or Russia, as picked there. In the app, on Android and in
  the terminal.

Any one is enough, so a post for Iran also reaches an Iranian abroad who keeps Tehran's time: better than missing
someone in Iran whose phone is set otherwise. The first time a device is in a country (a new install, a phone taken
there, the country picked for split tunneling), only the newest post for there comes up; the ones before it are in
the list.

## What a description can have

Paragraphs, `# headings`, `**bold**`, `*italic*`, `~~struck out~~`, `` `code` `` and fenced code, bulleted and numbered
lists (in one another too; numbered in Persian's digits as well, `۱.` `۲.`), and `[links](https://…)`. Only addresses
written `https://…` are links. HTML isn't read: it shows as the text it is. A line's end inside a paragraph is a
space; two spaces or a `\` before it start a new line.

**Pictures**: `![what it shows](media/name.png)`, a PNG, JPEG, GIF or WebP file in `news/media/`, 600 KB at most (each
reader downloads it, many through the VPN's data) and 4096 pixels a side. A photo straight from a camera, turned by
its EXIF data, is refused: save it turned for real (an editor's export does). An app only shows the file whose
SHA-256 the signed feed has.

**Videos**, from YouTube or Aparat: the video's address on a line of its own,

```md
https://www.aparat.com/v/a1b2c3d
```

or, with a poster of your own, as a README has one:

```md
[![Watch: setting up the relay](media/relay-poster.jpg)](https://youtu.be/aqz-KE-bpKQ)
```

The desktop app plays it in the dialog, through the VPN while it's connected, and stops it when the window's closed.
Android opens it in YouTube's or Aparat's app, or the browser (the Foxhole app itself is outside its own VPN, so it
couldn't reach YouTube where that's blocked); the terminal shows its address.

## When a post comes up

- Once per device: the newest post the device hasn't shown, when Foxhole is signed in and nothing else is on screen.
  Closing it (or Escape, or its button) is what keeps its id; a post read from the list counts as shown too. The ids
  are in `~/.config/foxhole-vpn/news-seen.json`, one file for the app and the terminal's `foxhole` on a computer: a
  post closed in one isn't brought up by the other.
- After one is closed, the next waits 6 hours: one at a time.
- A device's first look at the news (a new install) brings up only the newest post; the ones before it are in the list.
  The same for a country's posts, the first time the device is there (above).
- Not at all after its `expires` or `hideAfter`, or with `"popup": false`.
