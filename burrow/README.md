# A family board for an old iPad

One screen for the house: today, the family calendar, chores with rewards, shopping, dinner, and a year planner
you can print. The server is NetworkChuck's [The Burrow](https://github.com/theNetworkChuck/the-burrow) (MIT), fixed at
one version. The iPad board in front of it, and the planner, are made for this project.

**The iPad is only the screen.** A computer at home that stays on (old laptop, Mac mini, NAS, Raspberry Pi 4 or 5)
runs the app. When that computer sleeps, the board stops.

## Will your iPad work?

Look in **Settings → General → About → Software Version**, after installing any update it offers.

| Version | Works? | iPads that stop there |
|---|---|---|
| 15 or later | Expected to | iPad Air 2, mini 4, iPad 5th gen, and newer |
| 12 | Probably | iPad Air 1, mini 2, mini 3 |
| 10 or earlier | No | iPad 4 and older |

This has not been tried on a real iPad or in Safari. It was tested by touch at iPad sizes in Chromium from 2022, and
opened in Chromium from 2018 as a stand-in for iPadOS 12.

## 1. Start it on the computer

Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and Git, then:

```bash
git clone https://github.com/praisemaku7-sudo/practice.git
cd practice/burrow
docker compose up -d --build
```

Open <http://localhost:7780/board.html> on that computer. You should see the board with a sample family.
Stop the computer from sleeping, and set Docker Desktop to start when you sign in.

## 2. Put it on the iPad

1. Find the computer's address: `ipconfig` on Windows, `ipconfig getifaddr en0` on a Mac, `hostname -I` on Linux.
   It looks like `192.168.1.20`. Reserve it in your router so it doesn't change.
2. On the iPad, on the same Wi-Fi, open `http://192.168.1.20:7780/board.html` in **Safari**. Type the `http://`.
3. **Share → Add to Home Screen**, then open it from the new icon. It fills the screen, sideways or upright.
4. **Settings → Display & Brightness → Auto-Lock → Never**, and keep it plugged in.
5. Optional, to keep children in the app: **Settings → Accessibility → Guided Access**.

If the page doesn't load, the computer's firewall is probably blocking port 7780. Allow it on private networks only.

## 3. Make it your family's

```bash
cp family/family.example.json family/family.local.json      # then edit names, birthdays, PINs, chores, rewards
echo BURROW_DEMO_MODE=off > .env                            # no more sample events, photos, weather or music
docker compose stop
docker compose run --rm burrow bun run reset-family --yes   # starts again with your family
docker compose up -d
```

- Give everyone a `pin`, parents too. The planner only takes changes from a parent's PIN (in the sample: Alex 5555,
  Sam 6666; the children are 1111 to 4444).
- Names under `zones` must match names under `members`.
- `reset-family` starts with an empty house, plans and chores included, so do this before you start using it.
- `family.local.json` and `.env` are ignored by Git, because this repository is public.

## The year planner

Open **Year**. Everything takes a parent's PIN to change and can be read by anyone.

- **Add plan**: something every week, a birthday, a bill, a date or holiday, or savings.
- **When the weekly days change**, open the plan under **All plans**, choose the new days and the date they start. The
  weeks before that date keep the old days.
- **Birthdays in the family file** are there already. A bill due on the 31st falls on the last day of shorter months.
- **Print** makes 15 A4 pages: the whole year on one page, twelve months, one undated week to copy, and savings.
  Print from a computer at the same address if the iPad has no printer. **Check a few dates before you print.**

Events under **Calendar** reach 60 days ahead. Use the planner for anything later.

## Parents' phones, and the original board

- The board opens on a phone too, which is the easy way to type in plans.
- Parents set chores, dinners and rewards at `http://192.168.1.20:7780/`. This is The Burrow's own site, with its own
  look. The first passwords are in `docker compose exec burrow cat /app/var/initial-credentials.txt`.
- The original board is at `/panel`. Timers, handwritten notes, verses, photos, music and the house map are only there.
  On an old iPad it needs version 15.4 or later.

## What needs another service

Your Google Calendar needs Google Cloud credentials, photos need [Immich](https://immich.app), weather and lights need
Home Assistant, and music needs Music Assistant. Everything else works by itself. The settings are in upstream's
[`.env.example`](https://github.com/theNetworkChuck/the-burrow/blob/main/.env.example): add them to `.env` here and
put `env_file: .env` under the service in `compose.yaml`.

## Keep it at home

Anyone on your Wi-Fi can read the board without signing in, bill names, amounts and savings included. Do not forward
port 7780 on your router.

## What is in here

- `overlay/`: the iPad board. Plain HTML, CSS and JavaScript, because iPadOS 12 cannot run anything newer.
  The date sums are in `planner.js`, tested by `test/board-planner.test.js`.
- `patches/ipad.patch`: changes to The Burrow's server and original board. The planner's storage, with backup and
  restore; ticking off shopping; a family's own PINs kept when sample data is off; and colours and functions that
  older Safari lacks.
