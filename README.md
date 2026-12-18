# my-market-place

A personal [Claude Code](https://code.claude.com) plugin marketplace.

## Install

In a Claude Code session:

```text
/plugin marketplace add harald-mue/my-market-place
/plugin install ubuntu-care@my-market-place
```

Or from a shell:

```bash
claude plugin marketplace add harald-mue/my-market-place
claude plugin install ubuntu-care@my-market-place
```

Update later with `/plugin marketplace update my-market-place`.

## Plugins

| Plugin | Description |
|---|---|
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
claude plugin install ubuntu-care@my-market-place
```

## License

MIT
