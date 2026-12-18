# my-market-place

A personal [Claude Code](https://code.claude.com) plugin marketplace.

## Access

This repository is private. Claude Code clones it with your own git credentials, so you need read access to the repository and a working git login on your machine:

```bash
gh auth login
gh auth setup-git
```

If SSH to GitHub is not set up for you, make Claude Code use HTTPS right away (for example in your shell profile):

```bash
export CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1
```

With background auto-update on, also set `CLAUDE_CODE_PLUGIN_KEEP_MARKETPLACE_ON_FAILURE=1` so a failed credential check keeps your existing copy.

## Install

In a Claude Code session:

```text
/plugin marketplace add harald-mue/my-market-place
/plugin install hello-tools@my-market-place
```

Or from a shell:

```bash
claude plugin marketplace add harald-mue/my-market-place
claude plugin install hello-tools@my-market-place
```

Update later with `/plugin marketplace update my-market-place`.

## Plugins

| Plugin | Description |
|---|---|
| `hello-tools` | Starter plugin with a greeting skill (`/hello-tools:hello`) |
| `ubuntu-care` | Health card at session start, disk usage analysis, cleanup of temp files, caches and Docker ([details](plugins/ubuntu-care/README.md)) |

## Layout

```text
.claude-plugin/marketplace.json   # marketplace catalog
plugins/<plugin>/
  .claude-plugin/plugin.json      # plugin manifest
  skills/<skill>/SKILL.md         # skills
  agents/*.md                     # subagents (optional)
  hooks/hooks.json                # hooks (optional)
  .mcp.json                       # MCP servers (optional)
```

## Add a plugin

1. Create `plugins/<name>/` with `.claude-plugin/plugin.json` (`name` must match the marketplace entry).
2. Add an entry to `.claude-plugin/marketplace.json` with `"source": "./plugins/<name>"`.
3. Run `claude plugin validate .` and commit.

## Local testing

```bash
claude plugin validate .
claude plugin marketplace add ./
claude plugin install hello-tools@my-market-place
```

## License

MIT
