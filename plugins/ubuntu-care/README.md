# ubuntu-care

Keeps an Ubuntu machine tidy from inside Claude Code.

## What it does

**Health card at session start.** When an interactive Claude Code session starts, a card appears in the transcript with:

- CPU load, memory, swap and every real disk as colored bars (green, yellow, red)
- cleanup potential: user cache, trash, APT cache, journal, `/tmp` and Docker (with the reclaimable part per kind)
- warnings: pending and security updates, reboot required, failed systemd units, old snap revisions
- a hint which cleanup skill to run next

Fast values show within about a second; folder sizes and Docker follow as soon as they are measured (Docker can take several seconds on large setups). Run `/health` at any time for a fresh card.

**Skills**

| Skill | What it does |
|---|---|
| `/ubuntu-care:disk-usage` | Finds the biggest directories and files, explains what they are and what is safe to remove. Read-only. |
| `/ubuntu-care:system-cleanup` | Trash, temp files, app and package caches, journal, APT, old kernels, old snap revisions, Flatpak leftovers, crash reports. Measures, shows a plan, deletes only what you approve. |
| `/ubuntu-care:docker-cleanup` | Stopped containers, dangling and unused images, build cache, networks, and volumes only with explicit consent. |

Claude also picks the skills on its own when you ask things like "why is my disk full?" or "clean up Docker".

## Requirements

- Ubuntu (other Debian-based distributions mostly work)
- Node.js on the `PATH` of the shell that starts Claude Code (the collector `scripts/health.mjs` has no dependencies)
- A Claude Code version with mods (function hooks); the health card is drawn by `hooks/register.tsx`
- Optional: Docker (your user in the `docker` group), snap, flatpak

The collector only reads. It never changes anything; deletions happen only in the cleanup skills, after you approve them. Commands that need `sudo` are handed to you to run with `! sudo ...`, because Claude cannot type your password.

## Install

```text
/plugin marketplace add harald-mue/my-market-place
/plugin install ubuntu-care@my-market-place
```

## Run the collector by hand

```bash
node scripts/health.mjs --text   # readable report
node scripts/health.mjs          # JSON
node scripts/health.mjs --fast   # skip folder sizes and Docker
```
