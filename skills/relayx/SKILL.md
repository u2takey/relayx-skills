---
name: relayx
description: >-
  Publish posts and threads, upload local images, search posts, read post
  details and comments, inspect profiles, check mentions, and engage
  (reply, like, repost, delete) across X (Twitter), LinkedIn, Xiaohongshu
  (RedNote), and Reddit via the RelayX browser-native gateway. Use when the
  user wants to post updates, cross-post releases, research community
  discussions, monitor mentions, or reply to comments on X, Twitter,
  LinkedIn, Xiaohongshu (小红书), or Reddit, or mentions RelayX.
---

# RelayX — Multi-Platform Social Agent Skill

Operate bound **X (Twitter)**, **LinkedIn**, **Xiaohongshu (`xhs`)**, and **Reddit** accounts through the RelayX gateway (`POST /v1/actions`) using the bundled zero-dependency Node.js (>= 18) CLI `scripts/relayx.mjs`.

## 1. Setup & Account Discovery

Each RelayX API key (`rx_live_...`) is scoped to one bound platform account (issued from the RelayX Dashboard, default `https://tittok.cn`).

Before running actions, check what accounts are configured:

```bash
node scripts/relayx.mjs accounts
```

If no accounts are configured, ask the user to configure **either**:

- **Config file (recommended for multi-platform)** at `~/.config/relayx/accounts.json` (or `RELAYX_CONFIG`):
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
- **Environment variables**: `RELAYX_URL` (optional, default `https://tittok.cn`) and `RELAYX_X_KEY`, `RELAYX_LINKEDIN_KEY`, `RELAYX_XHS_KEY`, `RELAYX_REDDIT_KEY` (or single-account `RELAYX_API_KEY`).

Verify live Chrome extension connectivity when diagnosing issues or before a multi-platform launch:

```bash
node scripts/relayx.mjs whoami -a x
node scripts/relayx.mjs whoami --all
```

## 2. Safety & Execution Rules

1. **Always confirm before writing**: Before executing `post`, `thread`, `delete`, `like`, `unlike`, `repost`, `unrepost`, `bookmark`, `unbookmark`, `follow`, or `unfollow`, present a clear preview to the user — target account/platform, exact title/text, attached images, visibility/subreddit/reply or follow target — and wait for explicit approval (unless the user explicitly instructed autonomous execution).
2. **Respect per-platform hard constraints** (see table below) before drafting or calling the API.
3. **Never retry auth/challenge/circuit errors**: If the API returns `AUTH_EXPIRED`, `CHALLENGE_REQUIRED`, or `CIRCUIT_OPEN`, stop immediately and instruct the user to check Chrome / the RelayX extension popup.
4. **Never re-submit Reddit `automod_filtered` posts**: Check `data.moderation_status` in Reddit `create_post` responses; if `"automod_filtered"`, wait for moderator approval instead of re-posting.
5. **Preserve Xiaohongshu `xsec_token` URLs**: When calling `get-post` on `xhs`, pass the full `url` (including `?xsec_token=...`) returned by `search` or `user-posts`.
6. **Offline queue**: Add `--queue` on write commands if the user wants the action queued when Chrome is closed (`202 Accepted` with `task_id`). Check/cancel via `task <id>` / `cancel-task <id>`.

## 3. Platform Capabilities & Hard Constraints

| Platform (`-a`) | Read Actions | Post Media | Title / Body Limits | Thread Mode (`publish_thread`) | Key Specifics |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `x` | `search`, `get-post`, `user`, `user-posts`, `mentions`, `bookmarks`, `home` | 0–4 images/GIFs or 1 video (`MP4`/`MOV`/`WebM`) | Platform native | Reply chain (1–25 items) | Supports X search operators (`from:`, `min_faves:`, `lang:`), `bookmark`/`unbookmark`, `follow`/`unfollow`, and `tweet_video` chunked upload |
| `linkedin` | Write + `whoami` only | 0–9 images | `text <= 3000` | Main post + comments (1–10 items) | `visibility`: `PUBLIC` / `CONNECTIONS`; `like --reaction` supports 6 types; keep links in 1st comment |
| `xhs` | `search`, `get-post`, `user`, `user-posts`, `mentions` | **1–18 non-GIF images required** for top-level notes | `title <= 20`, `text <= 1000` | Main note + comments (1–5 items) | Top-level notes require >=1 non-GIF image; comment replies (`--reply-to`) are text-only; `visibility`: `PUBLIC` / `PRIVATE` |
| `reddit` | `search`, `get-post`, `user`, `user-posts`, `mentions` | No native media upload | `title` 1–300 required; Markdown `text <= 40000` | Main post + comments (1–3 items) | Top-level posts require `--subreddit` (or `--visibility SELF`); optional `--flair`; no `repost` |

## 4. CLI Quick Reference

All commands run via `node scripts/relayx.mjs <command> [args] -a <account>`.

### Read & Research
```bash
# Search posts (X supports advanced operators; Reddit supports --subreddit & --time-range)
node scripts/relayx.mjs search "AI agent min_faves:10 lang:en" -a x --product Top --count 20
node scripts/relayx.mjs search "AI 效率工具" -a xhs --product Latest --count 20
node scripts/relayx.mjs search "local llm" -a reddit --subreddit LocalLLaMA --time-range week

# Browse a subreddit feed directly
node scripts/relayx.mjs search "r/LocalLLaMA" -a reddit --product Top --time-range day

# Inspect a post + full thread/comments (pass full URL for xhs to carry xsec_token)
node scripts/relayx.mjs get-post "https://x.com/user/status/1900000000000000001" -a x
node scripts/relayx.mjs get-post "https://www.xiaohongshu.com/explore/<id>?xsec_token=..." -a xhs

# User profile, recent posts, @mentions, bookmarks & home timeline (X)
node scripts/relayx.mjs user elonmusk -a x
node scripts/relayx.mjs user-posts elonmusk -a x --count 20
node scripts/relayx.mjs mentions -a x --count 20
node scripts/relayx.mjs bookmarks -a x --count 20
node scripts/relayx.mjs home -a x --feed following --count 20
```

### Publish & Engage
```bash
# Post with local image (<=15MB), local video (<=50MB on X), or remote URL
node scripts/relayx.mjs post -a x -t "Shipping v1.2 today!" -i ./screenshot.png
node scripts/relayx.mjs post -a x -t "Demo clip!" --media ./demo.mp4
node scripts/relayx.mjs post -a xhs --title "AI 开发提效神器" -t "正文内容 #AI工具" -i ./cover.png -i ./detail.png
node scripts/relayx.mjs post -a reddit --subreddit LocalLLaMA --title "Benchmarks for v1.2" --text-file ./post.md --flair "Discussion"

# Reply / comment (use "<note_id>:<comment_id>" for xhs nested reply; t3_/t1_ or URL for reddit)
node scripts/relayx.mjs post -a x --reply-to 1900000000000000001 -t "Thanks for trying it!"

# Multi-item thread (supports "media_files": ["./local.png"] inside items JSON)
node scripts/relayx.mjs thread -a linkedin --items-file - <<'EOF'
[
  { "text": "Main LinkedIn post with key takeaways...", "media_files": ["./slide1.png"] },
  { "text": "Full write-up and repo link: https://example.com" }
]
EOF

# Engagement & cleanup
node scripts/relayx.mjs like <post_id_or_url> -a linkedin --reaction PRAISE
node scripts/relayx.mjs repost <post_id_or_url> -a x
node scripts/relayx.mjs follow elonmusk -a x
node scripts/relayx.mjs unfollow elonmusk -a x
node scripts/relayx.mjs delete <post_id_or_url> -a x
```

## 5. Ready-to-Use Workflows

### Workflow A: Cross-Platform Product / Content Publishing
1. Run `accounts` to see which platforms are bound.
2. Read source material (release notes, PR, blog post, or user prompt) and draft **platform-native** copy:
   - **X**: punchy hook + optional 2–5 tweet thread (`publish_thread`), up to 4 images.
   - **LinkedIn**: structured insight post (`<= 3000` chars); put external URLs in item 2 (first comment) via `thread`.
   - **Xiaohongshu**: catchy `<= 20`-char title, scannable body (`<= 1000` chars) with `#话题`, **confirm 1–18 non-GIF images are ready**.
   - **Reddit**: non-promotional, value-first Markdown post with target `--subreddit`, `title`, and `--flair` if required.
3. Show all drafts side by side and ask the user for confirmation (and any missing local image paths / subreddit names).
4. Execute sequentially per platform and return every published `url` (plus `moderation_status` for Reddit).

### Workflow B: Social Listening & Community Research
1. Run `search` across requested platforms (`x`, `reddit`, `xhs`) with focused queries and appropriate `--product` / `--time-range`.
2. For the top 3–5 highest-signal posts, call `get-post` to read full comment trees and context.
3. Synthesize into a concise brief: key themes, user pain points, representative quotes with clickable `url`s, and suggested opportunities to engage.

### Workflow C: Mentions & Comment Engagement Loop
1. Fetch recent mentions via `mentions -a <platform>` (or inspect a specific post via `get-post`).
2. For any mention needing context, call `get-post` on the parent thread before drafting.
3. Propose concise, natural replies for each item and ask the user which ones to send.
4. Send approved replies via `post --reply-to <id_or_url>` (and optionally `like`), then summarize completed links.

## Additional Resources

- Complete per-platform payload schemas, response shapes, error codes, rate limits, and raw `action` usage: [REFERENCE.md](REFERENCE.md)
