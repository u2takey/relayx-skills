# RelayX API & Platform Reference

Detailed schemas, platform quirks, rate limits, and error-handling policies for `scripts/relayx.mjs` and the underlying `POST /v1/actions` endpoint.

---

## 1. Configuration Resolution Order

`scripts/relayx.mjs` resolves credentials in this order:

1. Explicit CLI overrides: `--api-key <key>` and `--url <base_url>`
2. Config file: `$RELAYX_CONFIG` or `~/.config/relayx/accounts.json`
   ```json
   {
     "base_url": "https://tittok.cn",
     "default_account": "x",
     "accounts": {
       "x": "rx_live_...",
       "x-brand": {
         "api_key": "rx_live_...",
         "platform": "x",
         "base_url": "https://tittok.cn"
       },
       "linkedin": "rx_live_...",
       "xhs": "rx_live_...",
       "reddit": "rx_live_..."
     }
   }
   ```
3. Environment variables:
   - `RELAYX_URL` (default: `https://tittok.cn`)
   - `RELAYX_X_KEY`, `RELAYX_LINKEDIN_KEY`, `RELAYX_XHS_KEY`, `RELAYX_REDDIT_KEY`
   - `RELAYX_API_KEY` (single-account fallback)

Platform aliases accepted by `-a / --account`: `twitter` -> `x`, `li` -> `linkedin`, `xiaohongshu` / `rednote` -> `xhs`.

---

## 2. Platform-Specific Payload Details

### X (`x`)
- **`create_post`**: `text`, optional `media_urls` / `media_ids` (0–4 images or GIFs), `reply_to_id`, `quote_tweet_id` / `quote_post_url`, `visibility` (`"PUBLIC"`).
- **`publish_thread`**: `items` (1–25 items); each item replies to the previous tweet (`ThreadReplyChain`).
- **`search_posts`**: `query` (supports X advanced operators: `from:handle`, `min_faves:10`, `lang:en`, `-is:retweet`), `product` (`"Latest"` | `"Top"` | `"Media"`), `count` (1–100, default 20), `cursor`.
- **`get_post`**: `post_id` (ID or `https://x.com/.../status/...` URL), `include_replies` (default `true`; `false` uses lightweight fetch), `ranking_mode` (`"Relevance"` | `"Recency"` | `"Likes"`), `cursor`. Returns `post`, `ancestors`, `thread`, `replies`, `next_cursor`.
- **`get_user` / `get_user_posts`**: `handle` or `user_id`; `get_user_posts` supports `count`, `include_replies`, `cursor`.
- **`get_mentions`**: `count`, `cursor`.
- **`like` / `unlike` / `repost` (`retweet`) / `unrepost` (`unretweet`) / `bookmark` / `unbookmark` / `delete_post`**: `post_id`.
- **`follow` / `unfollow`**: `handle` (accepts `@handle`, `handle`, or profile URL) or numeric `user_id` (skips user lookup when numeric). `follow` returns `{ following, pending_follow, user_id, handle }` (protected accounts return `following: false, pending_follow: true`); `unfollow` returns `{ following: false, user_id, handle }`. Supports `--queue`.

### LinkedIn (`linkedin`)
- **Write + `whoami` only** (read actions not yet enabled).
- **`create_post`**:
  - `text` (<= 3000 chars), optional `media_urls` / `media_ids` (0–9 images).
  - `visibility`: `"PUBLIC"` (default) or `"CONNECTIONS"`.
  - `reply_to_id`: comment on a post (accepts `urn:li:activity:...`, `urn:li:ugcPost:...`, post URL, or numeric activity ID).
  - `quote_post_id` / `quote_post_url`: repost with commentary.
- **`publish_thread`**: `items` (1–10 items). Item `0` is the main post; items `1..N` are posted as comments on item `0` (`ThreadReplyRoot`). Ideal for placing external links in the first comment.
- **`like`**: accepts optional `reaction_type`: `"LIKE"`, `"PRAISE"`, `"EMPATHY"`, `"INTEREST"`, `"APPRECIATION"`, `"ENTERTAINMENT"`.
- **`repost` / `unrepost`**: `repost` returns `{ "post_id": "<new_share_urn>", "reposted_urn": "<original_urn>" }`. Pass the returned `post_id` (not the original URN) to `unrepost`.

### Xiaohongshu (`xhs`)
- **`create_post` (top-level note)**:
  - **Requires 1–18 non-GIF images** (`media_urls` or `media_ids`). Use `-i ./local.png` in CLI to auto-upload local files.
  - `title` (optional, <= 20 chars; auto-derived from first line of `text` if omitted).
  - `text` (<= 1000 chars; supports `#话题`).
  - `visibility`: `"PUBLIC"` (default) or `"PRIVATE"` (self-only).
- **`create_post` (comment / nested reply)**:
  - Set `reply_to_id` to `<note_id>`, full note URL, or `"<note_id>:<comment_id>"` for nested replies. Text-only (no image required).
- **`publish_thread`**: `items` (1–5 items). Item `0` is the main note (requires 1–18 non-GIF images); items `1..N` are comments on item `0`.
- **`search_posts`**: plain keyword `query`, `product` (`"Latest"` | `"Top"` | `"Media"`), `count`, `cursor`.
- **`get_post`**: requires `xsec_token`. Pass the full `url` returned by `search_posts` / `get_user_posts` (contains `?xsec_token=...`) or a recently cached `post_id`.
- **`like` / `unlike` / `delete_post`**: accepts `<note_id>` or composite `"<note_id>:<comment_id>"` for comments. `repost` is not supported.

### Reddit (`reddit`)
- **`create_post` (top-level post)**:
  - Requires `subreddit` (e.g. `"LocalLLaMA"` or `"r/LocalLLaMA"`) unless `visibility: "SELF"` (posts to `u_<handle>`).
  - Requires `title` (1–300 chars); supports Markdown `text` (<= 40000 chars).
  - Optional `flair_text` / `flair_id`. If a subreddit requires flair and none is supplied, the error includes `details.available_flairs`.
  - Native `media_urls` / `upload_media` and `quote_post_id` are not supported; include links in Markdown `text`.
  - Response includes `moderation_status`: `"live"`, `"automod_filtered"`, `"spam_filtered"`, or `"removed"`. **Do NOT re-submit if `"automod_filtered"`.**
- **`create_post` (comment / reply)**: set `reply_to_id` to `t3_<post_id>`, `t1_<comment_id>`, or full Reddit URL.
- **`publish_thread`**: `subreddit` + `items` (1–3 items; `items[0]` has `title` + `text`, `items[1..N]` are comments on item `0`).
- **`search_posts`**:
  - Pass `subreddit` (or prefix `query` with `"r/<sub> ..."`) for subreddit-scoped search (`restrict_sr=1`).
  - Pass `query: "r/<sub>"` alone to browse a subreddit feed directly (`product`: `"Latest"` / `"Top"`).
  - Optional `time_range`: `"hour"`, `"day"`, `"week"`, `"month"`, `"year"`, `"all"`.
- **`get_post` / `like` / `unlike` / `delete_post`**: accepts `t3_<id>`, `t1_<id>`, or full Reddit URL. `repost` is not supported.

---

## 3. Raw Action Escape Hatch

For any action or future payload fields not exposed as dedicated CLI flags:

```bash
node scripts/relayx.mjs action create_post '{"text":"Hello from raw action"}' -a x
echo '{"count":10}' | node scripts/relayx.mjs action get_mentions - -a x
```

---

## 4. Offline Queue & Task Management

By default, requests while Chrome is closed return `503 DEVICE_OFFLINE`.
Pass `--queue` (`-q`) on write commands (`post`, `thread`, `delete`, `like`, `unlike`, `repost`, `unrepost`, `bookmark`, `unbookmark`, `follow`, `unfollow`) to enqueue them (`202 Accepted` with `task_id`). Read actions never queue offline.

```bash
node scripts/relayx.mjs post -a x -t "Queued update" --queue
node scripts/relayx.mjs task tsk_01abc... -a x
node scripts/relayx.mjs cancel-task tsk_01abc... -a x
```

---

## 5. Rate Limits & Error Handling

### Local Extension Safety Limits

| Platform | Write Limit | Read Limit |
| :--- | :--- | :--- |
| X (`x`) | 6 / min · 60 / hr | 30 / min · 300 / hr |
| LinkedIn (`linkedin`) | 3 / min · 25 / hr | — |
| Xiaohongshu (`xhs`) | 5 / min · 15 / hr | 12 / min · 120 / hr |
| Reddit (`reddit`) | 3 / min · 15 / hr | 20 / min · 240 / hr |

### Standard Error Codes

| Code | HTTP | Meaning | Recommended Agent Action |
| :--- | :--- | :--- | :--- |
| `DEVICE_OFFLINE` | 503 | Chrome closed, extension offline, or browser switched to another account | Retry later with same `--idempotency-key`, pass `--queue`, or ask user to open Chrome / switch back |
| `RATE_LIMITED` | 429 | Platform or local safety rate limit hit | Wait `retry_after_sec` before retrying |
| `AUTH_EXPIRED` | 401 | Browser login session expired | **Do NOT retry.** Ask user to sign in again in Chrome |
| `CHALLENGE_REQUIRED` | 403 | Anti-automation challenge triggered; circuit breaker opened | **Do NOT retry.** Ask user to complete verification in browser and reset circuit breaker in extension popup |
| `CIRCUIT_OPEN` | 503 | User paused extension or circuit breaker is open | **Do NOT retry.** Ask user to resume in extension popup |
| `MEDIA_FETCH_FAILED` | 400 | `media_url` unreachable or > 15MB | Verify URL accessibility or compress image |
| `TIMEOUT` | 504 | Browser execution exceeded timeout | Check target platform before retrying; always keep same `--idempotency-key` |
