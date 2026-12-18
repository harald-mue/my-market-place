---
name: docker-cleanup
description: Analyze and clean up Docker disk usage on this machine - stopped containers, dangling and unused images, build cache, unused networks and (only with explicit consent) unused volumes. Measures first, explains what each step removes, and runs only what the user approves. Use when Docker uses a lot of space or the user asks to prune or clean Docker.
---

# Docker cleanup

Docker often holds the most reclaimable space on a developer machine. Clean it step by step, from the safest category to the riskiest, and only after the user has approved each step.

## 1. Check access

```bash
docker info --format '{{.ServerVersion}} {{.DockerRootDir}} {{.Driver}}' 2>&1
docker context show
```

- "permission denied": the user is not in the `docker` group. Say so and offer `! sudo docker ...` for the user to run, or `sudo usermod -aG docker $USER` (needs a new login), and stop.
- Daemon not running: say so and stop. Do not start it.
- Rootless Docker or Docker Desktop: mention it; the data lives elsewhere, but the commands are the same.

## 2. Measure

```bash
docker system df
```

Then the details per category (these can take a while on large setups; say so):

```bash
docker ps -a --filter status=exited --filter status=created --format 'table {{.ID}}\t{{.Image}}\t{{.Status}}\t{{.Size}}\t{{.Names}}'
docker images --filter dangling=true --format 'table {{.ID}}\t{{.Size}}\t{{.CreatedSince}}'
docker images --format 'table {{.Repository}}:{{.Tag}}\t{{.ID}}\t{{.Size}}\t{{.CreatedSince}}' | head -40
docker builder du 2>/dev/null | tail -3
docker volume ls --filter dangling=true --format '{{.Name}}'
docker network ls --filter type=custom --format '{{.Name}}'
```

To see which images are not used by any container (these go with `image prune -a`):

```bash
comm -23 <(docker images -q --no-trunc | sort -u) <(docker ps -aq | xargs -r docker inspect --format '{{.Image}}' | sort -u)
```

For each dangling volume, show its size if possible: `docker system df -v` lists volumes with sizes.

## 3. Show the plan

One table, biggest first, with the reclaimable size per step:

| # | Step | Command | What it removes | Risk |
|---|---|---|---|---|
| 1 | Stopped containers | `docker container prune -f` | Exited and created containers | Their writable layer and logs; data in volumes stays |
| 2 | Dangling images | `docker image prune -f` | Untagged `<none>` layers | None |
| 3 | Build cache | `docker builder prune -f --filter until=168h` (all: `docker builder prune -af`) | BuildKit cache older than 7 days (or all) | Slower next build |
| 4 | Unused images | `docker image prune -af --filter until=720h` | Images no container uses, older than 30 days | Re-pull or rebuild needed; images built locally and never pushed are lost |
| 5 | Unused networks | `docker network prune -f` | Custom networks no container uses | None |
| 6 | Unused volumes | `docker volume prune -af` | Volumes no container uses | **Data loss**: databases, uploads, state. Only with explicit consent per volume name |

Adapt the `until` filters if the user wants more or less. Leave out steps with nothing to reclaim.

Ask which steps to run (for example "1, 2, 3"). Volumes (step 6) need a separate, explicit "yes" after showing every volume name; offer to remove only named ones instead: `docker volume rm <name> ...`.

## 4. Clean

- Run the approved steps one by one, in the table's order, and show the "Total reclaimed space" line of each.
- Never run `docker system prune -a --volumes` as a shortcut.
- Never stop, remove or restart running containers. If space is held by a running container, name it and leave the decision to the user.
- Do not touch `/var/lib/docker` directly with `rm`.

## 5. Result

Run `docker system df` and `df -h "$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)"` again and show before / after. Mention anything left on purpose (running containers, kept volumes, recent build cache).
