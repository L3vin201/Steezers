# STEEZERS

Realistic freestyle skiing – a PC game in development (Godot 4). Free download for Windows from
[steezers.app](https://steezers.app), coming soon.

## Repo

- `site/` – the website (static HTML/CSS). Preview locally: `python3 -m http.server 8080` in `site/`,
  then open `http://localhost:8080`.
- `assets/models/` – rider, skis, poles and kicker models (GLB).
- `tools/meshy/` – tools to prepare the rider model (colour zones).
- `supabase/` – database schema (accounts).
- `game/` – the Godot project (coming).

## Deploy

Vercel copies `site/` to `dist/` (`vercel.json`). `main` is live, `dev` is the test link.
