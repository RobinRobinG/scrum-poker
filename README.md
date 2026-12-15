# Scrum Poker

A live planning-poker table for pointing tickets as a team. Open the site, pick a room code, share the link (`/r/<code>`), and everyone who opens it sits at the same table. Rooms stay around, so the same link works every sprint.

## Features

- Shared ticket title, and a choice of deck: Fibonacci, powers of 2, T-shirt sizes, or a custom deck the room defines (up to 20 cards, e.g. `1, 2, 4, 8, ?`)
- Private picks: nobody's card value leaves the server until someone presses **Reveal**
- Cards flip over together, then show the average, the agreement, how the votes are spread (with names) and a hint when the spread is wide
- **Vote again**, **Clear table**, and **Save and next ticket**, which records the agreed estimate
- A "Pointed in this room" list with total points, plus copying as tab-separated text (pastes into a spreadsheet or Jira) and clearing
- Watch-only mode for people who don't vote, such as the PO or scrum master
- Seven color themes (Mint, Sky, Violet, Pink, Amber, Coral and Christmas, with snow and lights), set by whoever created the room and shared with everyone at the table. New rooms start with the creator's last-used theme.
- No accounts. Each browser gets a random id, stored in localStorage.

## How it works

- **Front end:** Vite + vanilla TypeScript (`index.html`, `src/`), styled like [tinytools](https://tinytinytools.netlify.app): the same dark editor look, with Instrument Sans and JetBrains Mono bundled through `@fontsource` (no external font requests).
- **Backend:** one Netlify Function, `netlify/functions/room.mts`, at `/api/room/:code`. `GET` polls the table and `POST` runs actions (join, vote, reveal, and so on).
- **Storage:** Netlify Blobs, store `scrum-poker`, with strong consistency:
  - `rooms/<code>/state` holds the ticket, deck, round, reveal flag and history
  - `rooms/<code>/p/<participant>` holds one key per person, so simultaneous votes never overwrite each other
- Browsers poll about every 1.5 s, using ETags so an unchanged table costs only a 304. Polling backs off while the tab is hidden.
- People drop off the table after 60 s without a poll. A room left unused for 30 days starts fresh.

## Develop

```sh
npm install
npm run dev      # netlify dev: the Vite app plus the function, on http://localhost:8888
npm run build    # static build into dist/
```

## Deploy

The site is connected to Netlify for continuous deployment, so every push to `main` builds and goes live.
