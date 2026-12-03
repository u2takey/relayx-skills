# RelayX Agent Skills

Official Agent Skill for **[RelayX](https://tittok.cn)** — the browser-native social API gateway for **X (Twitter)**, **LinkedIn**, **Xiaohongshu (RedNote)**, and **Reddit**.

Operate your bound social accounts directly from **Claude Code**, **Cursor**, **OpenClaw**, **Codex**, and other Agent Skills-compatible clients — with zero proxy setup, zero cookie upload, multi-platform account routing, and automatic local image upload.

## Installation

### skills.sh (Claude Code, Cursor, OpenClaw, Codex & 40+ agents)

```bash
npx skills add u2takey/relayx-skills
```

### Claude Code Plugin Marketplace

```text
/plugin marketplace add u2takey/relayx-skills
/plugin install relayx
```

### Manual Installation

Copy `skills/relayx` into your agent's skills directory:

- **Cursor**: `~/.cursor/skills/relayx`
- **Claude Code**: `~/.claude/skills/relayx`
- **OpenClaw**: `~/.openclaw/skills/relayx`

## Quick Setup

1. Bind your X, LinkedIn, Xiaohongshu, or Reddit account on the [RelayX Dashboard](https://tittok.cn) and copy your account-scoped API key (`rx_live_...`).
2. Create `~/.config/relayx/accounts.json` (or set `RELAYX_X_KEY`, `RELAYX_LINKEDIN_KEY`, `RELAYX_XHS_KEY`, `RELAYX_REDDIT_KEY`):

```json
{
  "base_url": "https://tittok.cn",
  "default_account": "x",
  "accounts": {
    "x": "rx_live_YOUR_X_KEY",
    "linkedin": "rx_live_YOUR_LINKEDIN_KEY",
    "xhs": "rx_live_YOUR_XHS_KEY",
    "reddit": "rx_live_YOUR_REDDIT_KEY"
  }
}
```

3. Ask your agent to verify connectivity (`whoami`), search posts, research community discussions, check mentions, or draft and publish posts/threads across platforms.

## Included Skills

- **`relayx`** (`skills/relayx/`): Unified multi-platform social skill with zero-dependency Node.js (>= 18) CLI (`scripts/relayx.mjs`), pre-publish confirmation safety rules, per-platform constraints reference, and ready-to-use workflows.

## License

MIT
