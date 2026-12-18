---
name: system-cleanup
description: Clean up an Ubuntu machine safely - trash, temp files, app and package caches, old journal logs, APT leftovers, old snap revisions, unused Flatpak runtimes, crash reports and developer caches. Measures first, shows a plan, and deletes only what the user approves. Use when the user wants to free disk space, clean tmp files or caches, or tidy up the system. Not for Docker (use docker-cleanup).
---

# System cleanup

Free disk space without losing anything the user still needs. The rule for every step: **measure, show, ask, then delete**. Never delete before the user has approved the exact list.

## 1. Measure

Run the collector, then measure each candidate below that exists on this machine. Skip missing ones silently.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/health.mjs" --text
```

| # | Candidate | Measure | Clean | Risk |
|---|---|---|---|---|
| 1 | Trash | `du -sh ~/.local/share/Trash 2>/dev/null` | `gio trash --empty` | Deleted files are gone for good |
| 2 | Thumbnails | `du -sh ~/.cache/thumbnails` | `rm -rf ~/.cache/thumbnails/*` | None, rebuilt on demand |
| 3 | App caches | `du -sh ~/.cache/*/ 2>/dev/null \| sort -rh \| head -15` | `rm -rf ~/.cache/<name>` per approved folder | Apps rebuild them; close the app first (browsers!) |
| 4 | Package caches | `npm cache verify`, `du -sh ~/.cache/pip ~/.cache/yarn ~/.pnpm-store ~/.cache/go-build` | `npm cache clean --force`, `pip cache purge`, `yarn cache clean`, `pnpm store prune`, `go clean -cache` | Re-downloaded when needed |
| 5 | Java build caches | `du -sh ~/.gradle/caches ~/.m2/repository` | `rm -rf ~/.gradle/caches` (Gradle stopped: `gradle --stop`); `~/.m2/repository` only when asked | Slow re-download; offline builds break |
| 6 | Temp files | `find /tmp /var/tmp -xdev -user "$USER" -type f -mtime +7 -printf '%s\n' 2>/dev/null \| awk '{s+=$1} END {print s}' \| numfmt --to=iec` | `find /tmp /var/tmp -xdev -user "$USER" -type f -mtime +7 -delete` | Only own files older than 7 days |
| 7 | Journal | `journalctl --disk-usage` | `sudo journalctl --vacuum-time=2weeks` (or `--vacuum-size=500M`) | Older logs gone |
| 8 | APT cache | `du -sh /var/cache/apt/archives` | `sudo apt-get clean` | None |
| 9 | Unused packages and old kernels | `apt-get -s autoremove \| grep '^Remv'` | `sudo apt-get autoremove --purge` | Show the list; keep anything the user recognizes as needed |
| 10 | Old snap revisions | `snap list --all \| awk '/disabled/{print $1, $3}'` | `sudo snap remove <name> --revision=<rev>` per line; optionally `sudo snap set system refresh.retain=2` | None for disabled revisions |
| 11 | Flatpak leftovers | `flatpak uninstall --unused --assumeno 2>/dev/null` | `flatpak uninstall --unused -y` | None |
| 12 | Crash reports | `ls -la /var/crash` | `sudo rm -f /var/crash/*.crash` | Lose reports not yet sent |
| 13 | Old Node versions (nvm) | `ls ~/.nvm/versions/node`, `node --version` | `nvm uninstall <version>` (never the active or default one) | Re-installable |
| 14 | Old logs in home | `find ~ -xdev -name '*.log' -size +50M -printf '%s\t%p\n' 2>/dev/null \| sort -rn \| head` | Per file, only when approved | Check what wrote them |

Show progress while measuring: some `du` runs take a while on a full home folder.

## 2. Show the plan

Present one table, biggest first: number, candidate, size, command, risk. Mark candidates that need `sudo`. Add the total. Leave out candidates under 50 MB unless the user asks for everything.

Then ask which numbers to clean (for example "1, 3, 7, 8"), or "all safe ones" (those whose risk column says none or rebuilt). Do not continue without an answer.

## 3. Clean

Run only the approved commands, one candidate at a time, and report each result.

- **sudo:** Claude cannot type a password. Check `sudo -n true 2>/dev/null` first. If it fails, give the user the exact commands to run themselves with the `!` prefix, for example `! sudo apt-get clean && sudo journalctl --vacuum-time=2weeks`, and wait.
- Never use `rm -rf` with a variable or glob that could be empty or point to `/` or `~`; write out the full path.
- Never touch `~/.config`, `~/.local/share` (except `Trash`), `~/.ssh`, `~/.gnupg`, keyrings, browser profiles, or anything under project folders unless the user named it.
- For `~/.cache`, delete only the subfolders the user approved, not the whole folder.

## 4. Result

Measure again and show before / after per candidate and in total, plus the new free space of the affected filesystems (`df -h / /home`). Mention what was skipped and why. If Docker is large, point to `/ubuntu-care:docker-cleanup`.
