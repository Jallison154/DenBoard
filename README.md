# DenBoard V2

A calm, live family dashboard for wall-mounted TVs (designed first for a 43" portrait
screen). Big clock, today's events, what's coming up, a month at a glance, current +
weekly weather, rain radar, Home Assistant status, and a rotating dad joke / fun fact /
on-this-day line. Minimal by design: big type, lots of space, no boxes, calendar colors
as small dots. Everything is readable from 6–10 ft.

## What's new vs V1

- **Live, not polled.** The server holds one WebSocket to Home Assistant and pushes every
  change to all screens over Server-Sent Events. Doors, people, and media update instantly.
- **Responds to what's happening.** The Today list counts down to the next event and
  highlights the one happening now with a progress bar. Unlocked doors or an open garage
  rise to an alert bar after a delay you set. Now Playing appears when media is playing.
  A small radar map is always up; set its zoom in settings. Severe NWS alerts pulse red.
- **Correct recurring events.** It uses ical.js, so BYDAY, EXDATE, moved or cancelled
  instances, and DST all work. V1's parser only handled simple FREQ rules.
- **Quiet background.** Near-black with one soft wash of color that follows the sun and
  mutes when it's overcast. No Unsplash key needed.
- **Calendar without clutter.** "Coming up" lists the next few days that have events, with
  full titles, next to a month view that shows only dates and colored dots.
- **Always-on care.** Night dimming, a slow pixel-shift against burn-in, auto-reconnect,
  a nightly self-reload, and an automatic reload when a new version is deployed.
- **Fixed canvas.** Layouts are designed on 1080×1920 / 1920×1080 / 1024×600 and scaled
  to fit, so a 4K TV looks exactly like the preview.

## Screens

| URL | Canvas | For |
| --- | --- | --- |
| `/` | 1080×1920 portrait | Den's vertical 4K Samsung |
| `/landscape` | 1920×1080 | Other TVs |
| `/hotel` | 1920×1080 | A calm hold screen: photo, clock, weather, what's next, who's home |
| `/nest` | 1024×600 | Nest Hub / small displays |

Add `?guest=1` to any screen to force guest mode, or toggle the HA entity
`input_boolean.denboard_guest_mode`. Guests get their own layout: time, date, weather, a joke,
and whichever cameras and calendars are turned on under **Guests** in settings. Add your guest Wi-Fi there
and guest screens show a small QR code to join it. V1 URLs (`/portrait/home`, `/tv/home`,
`/nest/home`) redirect to the new ones.

## Settings

Open `/admin` from any phone or computer on the network. Tabs cover screens, calendars, display,
weather, house, cameras, and guests, and every TV updates on save.

**Your screens** lists every dashboard that is open right now. Name each one, then change its
view or guest mode from there; the TV switches instantly and remembers it (`data/screens.json`)
whatever address it was opened with. "Which one?" shows the name on that TV.

There is no login, so keep DenBoard on your home network. Saved calendar links and the Home
Assistant token are never sent to the browser. On a computer, moving the mouse over a dashboard
also reveals a menu button in the top-right corner.

### Background photos

Set `UNSPLASH_ACCESS_KEY` in `.env`, or in the stack's Environment variables in Portainer. Holiday photos show in season (New Year, Valentine's,
St. Patrick's, Easter, July 4, Halloween, Thanksgiving, Christmas); the rest of the year uses
your keywords, starting with "mountains". Photos match and dim with the light outside.

### Guest mode from Home Assistant

Create a Toggle helper named "DenBoard guest mode" (Settings → Devices & services → Helpers).
Its entity, `input_boolean.denboard_guest_mode`, switches every screen set to follow it.

### Cameras

Add your cameras to Home Assistant (a Generic Camera with the
camera's or Scrypted's RTSP address as the stream source), then pick them under Settings → Home Assistant → Cameras. Up to four show along
the bottom of the portrait view and down the right side of the landscape view. "Show" puts one on a TV for five
minutes; a motion sensor or doorbell button can pop one up on its own, each for its own number of seconds. Battery cameras can show
a picture every half hour in the row and go live only when shown large. TVs play live video
(H.264; H.265 only where the TV supports it) and fall back to snapshots when they can't. Cameras that Home Assistant only offers over WebRTC (such as Wyze) work too. With no login, anyone on your network can view the cameras you add.

## Setup

```bash
cp .env.example .env        # set HOME_ASSISTANT_URL + HOME_ASSISTANT_TOKEN
docker compose up -d --build
```

On first run DenBoard writes `data/denboard.json`. If a V1 `data/settings.json` is in the
same volume, it imports your calendars, location, and HA entities from it. Edit the file
any time (see `config/denboard.example.json`): every screen reloads itself within ~10s.

- **calendars**: any ICS URL (Google "Secret address in iCal format", iCloud, Outlook).
- **homeAssistant.people**: `person.*` or `device_tracker.*`. An electric car also shows its charge: a Tesla's is found by
  itself, or set `battery` to its battery sensor.
- **homeAssistant.tiles**: `kind` is `lock | door | garage | window | climate | sensor | light | switch`.
  `alertAfterMinutes` sets how long a lock/door/garage can stay open before it reaches the alert bar.
- **mediaPlayers**: `"auto"` shows the playing `media_player.*` (add Apple TVs with Home Assistant's Apple TV integration); hide some with `hideMediaPlayers`.

Health check: `GET /api/health`.

## Develop

```bash
npm install
npm run demo     # sample calendar + house data, live weather/radar
npm run dev      # real config
```
