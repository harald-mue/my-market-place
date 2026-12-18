---
name: disk-usage
description: Analyze which directories and files use the most disk space on this Ubuntu machine and explain what is safe to remove. Use when the user asks where their disk space went, why a disk is full, what is big, or wants a disk usage report. Read-only; it deletes nothing.
---

# Disk usage analysis

Find out where the space goes and explain it. This skill only reads; it never deletes, moves or changes anything. Cleanup is done by `/ubuntu-care:system-cleanup` and `/ubuntu-care:docker-cleanup`.

## 1. Overview

Run the collector for the big picture (disks, memory, cleanup candidates, Docker):

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/health.mjs" --text
```

Name each filesystem above 80 % as the focus. If the user named a path, focus on that path instead.

## 2. Biggest directories

Measure level by level, staying on one filesystem (`-x`) and hiding permission errors. Start at the user's home, then go one level deeper into the two or three biggest entries:

```bash
du -xh --max-depth=1 "$HOME" 2>/dev/null | sort -rh | head -20
du -xh --max-depth=1 "$HOME/<biggest>" 2>/dev/null | sort -rh | head -15
```

For the system side, measure without sudo first; for paths that need root, check `sudo -n true 2>/dev/null` and only use `sudo -n du ...` if that succeeds. Otherwise give the user the command to run with the `!` prefix, for example `! sudo du -xh --max-depth=1 /var | sort -rh | head`.

Useful system paths: `/var/lib/docker`, `/var/lib/snapd`, `/var/log`, `/var/cache`, `/var/lib/flatpak`, `/opt`, `/usr`.

`du` on a large tree can take a minute; tell the user when a step is slow, and use a timeout (`timeout 120 du ...`).

## 3. Biggest files

```bash
find "$HOME" -xdev -type f -size +1G -printf '%s\t%TY-%Tm-%Td\t%p\n' 2>/dev/null | sort -rn | head -20 | numfmt --field=1 --to=iec
```

Lower the threshold (`+500M`, `+200M`) if nothing shows up.

## 4. Known space hogs

Check each that exists and report its size (skip the missing ones silently):

| Path or command | What it is | Regenerable? |
|---|---|---|
| `~/.local/share/Trash` | Desktop trash | Deleted files, gone after emptying |
| `~/.cache/*` (per subfolder) | App caches (browsers, pip, JetBrains, thumbnails, go-build, ...) | Yes, apps rebuild them |
| `~/.npm/_cacache`, `~/.cache/yarn`, `~/.pnpm-store` | JS package caches | Yes, re-downloaded |
| `~/.m2/repository`, `~/.gradle/caches` | Java build caches | Yes, re-downloaded (slow) |
| `~/.nvm/versions/node/*` | Installed Node versions | Re-installable |
| `node_modules`, `target`, `build`, `dist`, `.venv` in project folders | Build output and dependencies | Yes, by a build |
| `~/snap/*/` and `snap list --all` (disabled) | Snap data and old revisions | Old revisions yes |
| `journalctl --disk-usage` | System journal | Old entries yes |
| `/var/cache/apt/archives` | Downloaded .deb packages | Yes |
| `docker system df` | Images, containers, volumes, build cache | Mostly, see docker-cleanup |
| `~/.local/share/containers`, VM images (`*.qcow2`, `*.vdi`, `*.vmdk`) | Podman storage, virtual machines | No, user data |

To find build folders in projects without descending into them:

```bash
find "$HOME" -xdev -type d \( -name node_modules -o -name target -o -name .venv \) -prune -print0 2>/dev/null \
  | xargs -0 -r du -sh 2>/dev/null | sort -rh | head -20
```

## 5. Report

Answer in the user's language. Lead with one sentence: how full the disk is and the top three reasons. Then:

1. A table of the top directories and files: size, path, category (**cache / regenerable**, **build output**, **old versions**, **user data**, **system**).
2. The total that is likely safe to reclaim, and which skill does it (`/ubuntu-care:system-cleanup` or `/ubuntu-care:docker-cleanup`).
3. User data (documents, photos, VM images, repositories, Docker volumes) is listed separately as "your decision", never as safe to delete.

Do not delete anything in this skill, even if the user asks in passing; switch to the cleanup skill for that so its confirmation steps apply.
