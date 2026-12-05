#!/usr/bin/env node
/**
 * RelayX Official Skill CLI (zero-dependency Node.js >= 18)
 *
 * Bridges AI agents (Claude Code, Cursor, OpenClaw) to RelayX's unified
 * POST /v1/actions gateway across X, LinkedIn, Xiaohongshu, and Reddit.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_BASE_URL = "https://tittok.cn";
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

const MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
};

const PLATFORM_ALIASES = {
  twitter: "x",
  x: "x",
  linkedin: "linkedin",
  li: "linkedin",
  xiaohongshu: "xhs",
  rednote: "xhs",
  xhs: "xhs",
  reddit: "reddit",
};

const ENV_KEY_BY_PLATFORM = {
  x: "RELAYX_X_KEY",
  linkedin: "RELAYX_LINKEDIN_KEY",
  xhs: "RELAYX_XHS_KEY",
  reddit: "RELAYX_REDDIT_KEY",
};

const WRITE_ACTIONS = new Set([
  "create_post",
  "publish_thread",
  "delete_post",
  "like",
  "unlike",
  "repost",
  "unrepost",
  "retweet",
  "unretweet",
  "bookmark",
  "unbookmark",
  "follow",
  "unfollow",
]);

function maskKey(key) {
  if (!key || key.length <= 12) return "****";
  return `${key.slice(0, 8)}...${key.slice(-4)}`;
}

function isHttpUrl(value) {
  return /^https?:\/\//i.test(String(value || "").trim());
}

function getConfigPath() {
  return (
    process.env.RELAYX_CONFIG ||
    path.join(os.homedir(), ".config", "relayx", "accounts.json")
  );
}

function loadConfig() {
  const cfgPath = getConfigPath();
  let fileCfg = {};
  if (fs.existsSync(cfgPath)) {
    try {
      fileCfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    } catch (err) {
      throw new Error(`Failed to parse config file ${cfgPath}: ${err.message}`);
    }
  }

  const baseUrl = String(
    process.env.RELAYX_URL || fileCfg.base_url || DEFAULT_BASE_URL
  ).replace(/\/+$/, "");

  const accounts = {};
  if (fileCfg.accounts && typeof fileCfg.accounts === "object") {
    for (const [name, entry] of Object.entries(fileCfg.accounts)) {
      if (typeof entry === "string" && entry.trim()) {
        accounts[name] = {
          name,
          api_key: entry.trim(),
          platform: PLATFORM_ALIASES[name.toLowerCase()] || name.toLowerCase(),
          base_url: baseUrl,
          source: cfgPath,
        };
      } else if (entry && typeof entry === "object" && entry.api_key) {
        accounts[name] = {
          name,
          api_key: String(entry.api_key).trim(),
          platform:
            entry.platform ||
            PLATFORM_ALIASES[name.toLowerCase()] ||
            name.toLowerCase(),
          base_url: String(entry.base_url || baseUrl).replace(/\/+$/, ""),
          source: cfgPath,
        };
      }
    }
  }

  for (const [platform, envName] of Object.entries(ENV_KEY_BY_PLATFORM)) {
    const val = process.env[envName]?.trim();
    if (val && !accounts[platform]) {
      accounts[platform] = {
        name: platform,
        api_key: val,
        platform,
        base_url: baseUrl,
        source: `env:${envName}`,
      };
    }
  }

  return {
    configPath: cfgPath,
    baseUrl,
    defaultAccount: fileCfg.default_account || "",
    accounts,
  };
}

function resolveAccount(cfg, flags) {
  const overrideUrl = flags.url
    ? String(flags.url).replace(/\/+$/, "")
    : undefined;

  if (flags["api-key"]) {
    return {
      name: flags.account || "override",
      api_key: String(flags["api-key"]).trim(),
      base_url: overrideUrl || cfg.baseUrl,
    };
  }

  const requested = flags.account ? String(flags.account).trim() : "";
  if (requested) {
    const exact = cfg.accounts[requested];
    if (exact) {
      return { ...exact, base_url: overrideUrl || exact.base_url };
    }
    const normalized = PLATFORM_ALIASES[requested.toLowerCase()];
    if (normalized && cfg.accounts[normalized]) {
      const hit = cfg.accounts[normalized];
      return { ...hit, base_url: overrideUrl || hit.base_url };
    }
    const configured = Object.keys(cfg.accounts);
    throw new Error(
      `Account "${requested}" not found. Configured accounts: ${
        configured.length ? configured.join(", ") : "(none)"
      }. Set RELAYX_<PLATFORM>_KEY or add it to ${cfg.configPath}.`
    );
  }

  if (cfg.defaultAccount && cfg.accounts[cfg.defaultAccount]) {
    const hit = cfg.accounts[cfg.defaultAccount];
    return { ...hit, base_url: overrideUrl || hit.base_url };
  }

  const names = Object.keys(cfg.accounts);
  if (names.length === 1) {
    const hit = cfg.accounts[names[0]];
    return { ...hit, base_url: overrideUrl || hit.base_url };
  }

  if (process.env.RELAYX_API_KEY?.trim()) {
    return {
      name: "default",
      api_key: process.env.RELAYX_API_KEY.trim(),
      base_url: overrideUrl || cfg.baseUrl,
    };
  }

  if (names.length > 1) {
    throw new Error(
      `Multiple accounts configured (${names.join(
        ", "
      )}). Pass --account <name> (e.g. -a x) or set "default_account" in ${
        cfg.configPath
      }.`
    );
  }

  throw new Error(
    `No RelayX API key configured. Set RELAYX_X_KEY / RELAYX_LINKEDIN_KEY / RELAYX_XHS_KEY / RELAYX_REDDIT_KEY (or RELAYX_API_KEY), or create ${cfg.configPath}.`
  );
}

async function apiRequest(account, method, apiPath, body, extraHeaders = {}) {
  const url = `${account.base_url}${apiPath}`;
  const headers = {
    Authorization: `Bearer ${account.api_key}`,
    ...extraHeaders,
  };
  const init = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(url, init);
  } catch (err) {
    throw new Error(`Network error calling ${url}: ${err.message}`);
  }

  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { ok: res.ok, raw: text };
  }

  if (!res.ok || json.ok === false) {
    const code = json?.error?.code || `HTTP_${res.status}`;
    const message =
      json?.error?.message || text || `Request failed with status ${res.status}`;
    const err = new Error(`[${code}] ${message}`);
    err.status = res.status;
    err.response = json;
    throw err;
  }

  return json;
}

async function callAction(account, action, payload = {}, opts = {}) {
  const body = { action, payload };
  if (opts.queue) {
    body.queue_if_offline = true;
  }
  const headers = {};
  if (opts.idempotencyKey) {
    headers["Idempotency-Key"] = opts.idempotencyKey;
  } else if (WRITE_ACTIONS.has(action)) {
    headers["Idempotency-Key"] = crypto.randomUUID();
  }
  return apiRequest(account, "POST", "/v1/actions", body, headers);
}

async function uploadMediaSource(account, source) {
  if (isHttpUrl(source)) {
    return callAction(account, "upload_media", { media_url: source });
  }

  const resolved = path.resolve(source);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Local media file not found: ${resolved}`);
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    throw new Error(`Media path is not a file: ${resolved}`);
  }
  const ext = path.extname(resolved).toLowerCase();
  const mimeType = MIME_BY_EXT[ext];
  if (!mimeType) {
    throw new Error(
      `Unsupported media extension "${ext}" for ${resolved}. Supported: ${Object.keys(
        MIME_BY_EXT
      ).join(", ")}`
    );
  }
  const maxBytes = mimeType.startsWith("video/")
    ? MAX_VIDEO_BYTES
    : MAX_IMAGE_BYTES;
  if (stat.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(
      `Media file exceeds ${maxMb}MB limit (${(
        stat.size /
        (1024 * 1024)
      ).toFixed(2)}MB): ${resolved}`
    );
  }

  const dataBase64 = fs.readFileSync(resolved).toString("base64");
  return callAction(account, "upload_media", {
    data_base64: dataBase64,
    mime_type: mimeType,
  });
}

function readTextOrStdin(filePath) {
  if (filePath === "-") {
    return fs.readFileSync(0, "utf8");
  }
  return fs.readFileSync(path.resolve(filePath), "utf8");
}

function parseArgs(argv) {
  const flags = {};
  const multiFlags = new Set(["image", "media", "media-id"]);
  const boolFlags = new Set([
    "help",
    "all",
    "queue",
    "no-replies",
    "include-replies",
  ]);
  const shortMap = {
    a: "account",
    h: "help",
    q: "queue",
    i: "image",
    t: "text",
  };

  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      let key;
      let val;
      if (eqIdx !== -1) {
        key = arg.slice(2, eqIdx);
        val = arg.slice(eqIdx + 1);
      } else {
        key = arg.slice(2);
        if (boolFlags.has(key)) {
          val = true;
        } else {
          if (i + 1 >= argv.length) {
            throw new Error(`Flag --${key} requires a value`);
          }
          val = argv[++i];
        }
      }
      if (multiFlags.has(key)) {
        flags[key] = flags[key] || [];
        flags[key].push(val);
      } else {
        flags[key] = val;
      }
    } else if (arg.startsWith("-") && arg.length === 2) {
      const shortKey = arg.slice(1);
      const key = shortMap[shortKey];
      if (!key) {
        throw new Error(`Unknown short flag -${shortKey}`);
      }
      if (boolFlags.has(key)) {
        flags[key] = true;
      } else {
        if (i + 1 >= argv.length) {
          throw new Error(`Flag -${shortKey} requires a value`);
        }
        const val = argv[++i];
        if (multiFlags.has(key)) {
          flags[key] = flags[key] || [];
          flags[key].push(val);
        } else {
          flags[key] = val;
        }
      }
    } else {
      positionals.push(arg);
    }
  }

  return { command: positionals[0] || "help", args: positionals.slice(1), flags };
}

function printHelp() {
  console.log(`RelayX CLI — Multi-platform social gateway for AI agents

Usage:
  node relayx.mjs <command> [args] [options]

Global Options:
  -a, --account <name>       Account alias or platform (x, linkedin, xhs, reddit, or custom)
  --url <base_url>           Override RelayX server URL (default: https://tittok.cn)
  --api-key <key>            Override API key directly
  --idempotency-key <key>    Custom Idempotency-Key for write actions
  -q, --queue                Set queue_if_offline=true for write actions

Commands:
  accounts                   List configured accounts (keys masked)
  whoami [--all]             Verify live Chrome session for an account (or all accounts)

  search <query>             Search posts (X, Xiaohongshu, Reddit)
    --product <type>         Latest | Top | Media
    --count <n>              Number of results (1..100)
    --cursor <cursor>        Pagination cursor
    --subreddit <name>       Reddit subreddit filter (restrict_sr=1)
    --time-range <range>     Reddit time range: hour | day | week | month | year | all

  get-post <id-or-url>       Fetch post detail, thread context & replies
    --no-replies             Skip replies (lightweight fetch on X)
    --ranking <mode>         Relevance | Recency | Likes
    --cursor <cursor>        Replies pagination cursor

  user <handle-or-id>        Fetch user profile
  user-posts <handle-or-id>  Fetch user's recent posts
    --count <n>              Number of posts
    --include-replies        Include replies (X)
    --cursor <cursor>        Pagination cursor

  mentions                   Fetch recent @mentions and replies
    --count <n>              Number of mentions
    --cursor <cursor>        Pagination cursor

  bookmarks                  Fetch X bookmarks (saved posts)
    --count <n>              Number of bookmarks (1..100)
    --cursor <cursor>        Pagination cursor

  home                       Fetch X home timeline
    --feed <type>            following (default) | for_you
    --count <n>              Number of posts (1..100)
    --cursor <cursor>        Pagination cursor

  upload <file-or-url>       Upload local image (<=15MB), video (<=50MB), or remote URL, returns media_id

  post                       Publish a post, note, or reply/comment
    -t, --text <text>        Post body text
    --text-file <path|->     Read post body text from file or stdin (-)
    --title <title>          Title (Xiaohongshu <=20 chars; Reddit 1..300 chars)
    -i, --image <path|url>   Attach local image/video file (auto-uploaded) or URL (repeatable)
    --media <path|url>       Alias for --image (useful for .mp4/.mov/.webm videos)
    --media-id <id>          Attach pre-uploaded media_id (repeatable)
    --reply-to <id-or-url>   Reply/comment target ID or URL
    --quote <id-or-url>      Quote post ID or URL (X / LinkedIn)
    --visibility <vis>       PUBLIC | CONNECTIONS (LinkedIn) | PRIVATE (XHS) | SELF (Reddit)
    --subreddit <name>       Target subreddit (Reddit top-level post)
    --flair <text>           Subreddit flair text (Reddit)

  thread                     Publish multi-item thread or main post + comments
    --items-file <path|->    JSON array of items (or { items, subreddit }) from file or stdin
    --subreddit <name>       Target subreddit (Reddit)

  like <id-or-url>           Like / upvote post or comment (--reaction <type> for LinkedIn)
  unlike <id-or-url>         Remove like / upvote
  repost <id-or-url>         Repost / retweet (X & LinkedIn)
  unrepost <id-or-url>       Undo repost / retweet (X & LinkedIn)
  bookmark <id-or-url>       Bookmark a post (X)
  unbookmark <id-or-url>     Remove a post from bookmarks (X)
  follow <handle-or-id>      Follow a user (X; accepts @handle, profile URL, or numeric user_id)
  unfollow <handle-or-id>    Unfollow a user (X)
  delete <id-or-url>         Delete post or comment

  task <task_id>             Inspect an offline queued task
  cancel-task <task_id>      Cancel a queued offline task
  action <name> [json|-]     Raw escape hatch for POST /v1/actions`);
}

function outputJson(data) {
  console.log(JSON.stringify(data, null, 2));
}

async function main() {
  const { command, args, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || command === "help") {
    printHelp();
    return;
  }

  const cfg = loadConfig();

  if (command === "accounts") {
    const list = Object.values(cfg.accounts).map((acc) => ({
      name: acc.name,
      platform: acc.platform,
      base_url: acc.base_url,
      api_key: maskKey(acc.api_key),
      source: acc.source,
    }));
    outputJson({
      config_path: cfg.configPath,
      base_url: cfg.baseUrl,
      default_account: cfg.defaultAccount || null,
      accounts: list,
    });
    return;
  }

  if (command === "whoami" && flags.all) {
    const entries = Object.values(cfg.accounts);
    if (entries.length === 0) {
      throw new Error(
        `No accounts configured in ${cfg.configPath} or RELAYX_<PLATFORM>_KEY env vars.`
      );
    }
    const results = await Promise.all(
      entries.map(async (acc) => {
        try {
          const res = await callAction(acc, "whoami", {});
          return { account: acc.name, platform: acc.platform, ok: true, data: res.data };
        } catch (err) {
          return {
            account: acc.name,
            platform: acc.platform,
            ok: false,
            error: err.message,
          };
        }
      })
    );
    outputJson({ results });
    return;
  }

  const account = resolveAccount(cfg, flags);
  const actionOpts = {
    queue: Boolean(flags.queue),
    idempotencyKey: flags["idempotency-key"],
  };

  switch (command) {
    case "whoami": {
      outputJson(await callAction(account, "whoami", {}));
      return;
    }

    case "search": {
      const query = args.join(" ").trim();
      if (!query) throw new Error("Usage: search <query>");
      const payload = { query };
      if (flags.product) payload.product = flags.product;
      if (flags.count) payload.count = Number(flags.count);
      if (flags.cursor) payload.cursor = flags.cursor;
      if (flags.subreddit) payload.subreddit = flags.subreddit;
      if (flags["time-range"]) payload.time_range = flags["time-range"];
      outputJson(await callAction(account, "search_posts", payload));
      return;
    }

    case "get-post": {
      const postId = args[0];
      if (!postId) throw new Error("Usage: get-post <post_id_or_url>");
      const payload = { post_id: postId };
      if (flags["no-replies"]) payload.include_replies = false;
      if (flags.ranking) payload.ranking_mode = flags.ranking;
      if (flags.cursor) payload.cursor = flags.cursor;
      outputJson(await callAction(account, "get_post", payload));
      return;
    }

    case "user": {
      const target = args[0];
      if (!target) throw new Error("Usage: user <handle_or_user_id>");
      const payload = /^\d+$/.test(target)
        ? { user_id: target }
        : { handle: target.replace(/^@/, "") };
      outputJson(await callAction(account, "get_user", payload));
      return;
    }

    case "user-posts": {
      const target = args[0];
      if (!target) throw new Error("Usage: user-posts <handle_or_user_id>");
      const payload = /^\d+$/.test(target)
        ? { user_id: target }
        : { handle: target.replace(/^@/, "") };
      if (flags.count) payload.count = Number(flags.count);
      if (flags["include-replies"]) payload.include_replies = true;
      if (flags.cursor) payload.cursor = flags.cursor;
      outputJson(await callAction(account, "get_user_posts", payload));
      return;
    }

    case "mentions": {
      const payload = {};
      if (flags.count) payload.count = Number(flags.count);
      if (flags.cursor) payload.cursor = flags.cursor;
      outputJson(await callAction(account, "get_mentions", payload));
      return;
    }

    case "bookmarks": {
      const payload = {};
      if (flags.count) payload.count = Number(flags.count);
      if (flags.cursor) payload.cursor = flags.cursor;
      outputJson(await callAction(account, "get_bookmarks", payload));
      return;
    }

    case "home": {
      const payload = {};
      if (flags.feed) payload.feed = flags.feed;
      if (flags.count) payload.count = Number(flags.count);
      if (flags.cursor) payload.cursor = flags.cursor;
      outputJson(await callAction(account, "get_home_timeline", payload));
      return;
    }

    case "upload": {
      const source = args[0];
      if (!source) throw new Error("Usage: upload <local_file_or_url>");
      outputJson(await uploadMediaSource(account, source));
      return;
    }

    case "post": {
      const payload = {};
      if (flags["text-file"]) {
        payload.text = readTextOrStdin(flags["text-file"]);
      } else if (flags.text !== undefined) {
        payload.text = flags.text;
      }
      if (flags.title) payload.title = flags.title;
      if (flags["reply-to"]) payload.reply_to_id = flags["reply-to"];
      if (flags.quote) {
        if (isHttpUrl(flags.quote)) {
          payload.quote_post_url = flags.quote;
        } else {
          payload.quote_post_id = flags.quote;
          payload.quote_tweet_id = flags.quote;
        }
      }
      if (flags.visibility) payload.visibility = flags.visibility;
      if (flags.subreddit) payload.subreddit = flags.subreddit;
      if (flags.flair) payload.flair_text = flags.flair;

      const mediaIds = [...(flags["media-id"] || [])];
      const mediaUrls = [];
      for (const img of [...(flags.image || []), ...(flags.media || [])]) {
        if (isHttpUrl(img)) {
          mediaUrls.push(img);
        } else {
          const uploaded = await uploadMediaSource(account, img);
          const id = uploaded?.data?.media_id;
          if (!id) {
            throw new Error(`Upload succeeded but no media_id returned for ${img}`);
          }
          mediaIds.push(id);
        }
      }
      if (mediaIds.length > 0) payload.media_ids = mediaIds;
      if (mediaUrls.length > 0) payload.media_urls = mediaUrls;

      outputJson(await callAction(account, "create_post", payload, actionOpts));
      return;
    }

    case "thread": {
      const itemsFile = flags["items-file"] || args[0];
      if (!itemsFile) {
        throw new Error("Usage: thread --items-file <json_file_or_->");
      }
      const parsed = JSON.parse(readTextOrStdin(itemsFile));
      const payload = Array.isArray(parsed) ? { items: parsed } : { ...parsed };
      if (flags.subreddit && !payload.subreddit) {
        payload.subreddit = flags.subreddit;
      }
      if (!Array.isArray(payload.items) || payload.items.length === 0) {
        throw new Error("Thread JSON must contain a non-empty items array");
      }

      for (const item of payload.items) {
        if (Array.isArray(item.media_files) && item.media_files.length > 0) {
          const ids = Array.isArray(item.media_ids) ? [...item.media_ids] : [];
          for (const filePath of item.media_files) {
            const uploaded = await uploadMediaSource(account, filePath);
            const id = uploaded?.data?.media_id;
            if (!id) {
              throw new Error(
                `Upload succeeded but no media_id returned for ${filePath}`
              );
            }
            ids.push(id);
          }
          item.media_ids = ids;
          delete item.media_files;
        }
      }

      outputJson(await callAction(account, "publish_thread", payload, actionOpts));
      return;
    }

    case "like": {
      const postId = args[0];
      if (!postId) throw new Error("Usage: like <post_id_or_url>");
      const payload = { post_id: postId };
      if (flags.reaction) payload.reaction_type = flags.reaction;
      outputJson(await callAction(account, "like", payload, actionOpts));
      return;
    }

    case "unlike":
    case "repost":
    case "unrepost":
    case "retweet":
    case "unretweet":
    case "bookmark":
    case "unbookmark":
    case "delete": {
      const postId = args[0];
      if (!postId) throw new Error(`Usage: ${command} <post_id_or_url>`);
      const actionName = command === "delete" ? "delete_post" : command;
      outputJson(
        await callAction(account, actionName, { post_id: postId }, actionOpts)
      );
      return;
    }

    case "follow":
    case "unfollow": {
      const target = args[0];
      if (!target) throw new Error(`Usage: ${command} <handle_or_user_id>`);
      const payload = /^\d+$/.test(target)
        ? { user_id: target }
        : { handle: target.replace(/^@/, "") };
      outputJson(await callAction(account, command, payload, actionOpts));
      return;
    }

    case "task": {
      const taskId = args[0];
      if (!taskId) throw new Error("Usage: task <task_id>");
      outputJson(
        await apiRequest(
          account,
          "GET",
          `/v1/tasks/${encodeURIComponent(taskId)}`
        )
      );
      return;
    }

    case "cancel-task": {
      const taskId = args[0];
      if (!taskId) throw new Error("Usage: cancel-task <task_id>");
      outputJson(
        await apiRequest(
          account,
          "DELETE",
          `/v1/tasks/${encodeURIComponent(taskId)}`
        )
      );
      return;
    }

    case "action": {
      const actionName = args[0];
      if (!actionName) throw new Error("Usage: action <action_name> [json|-]");
      let payload = {};
      if (args[1] === "-") {
        payload = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
      } else if (args[1]) {
        payload = JSON.parse(args[1]);
      }
      outputJson(await callAction(account, actionName, payload, actionOpts));
      return;
    }

    default:
      throw new Error(`Unknown command "${command}". Run with --help for usage.`);
  }
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  if (err.response) {
    console.error(JSON.stringify(err.response, null, 2));
  }
  process.exit(1);
});
