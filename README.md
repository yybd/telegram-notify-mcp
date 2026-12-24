*English · [עברית](README.he.md)*

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/wordmark-dark.svg">
    <img src="docs/assets/wordmark-light.svg" alt="telegram-notify MCP" width="520">
  </picture>
</p>

# telegram-notify MCP

A small MCP server that lets Claude (or any MCP client) send **Telegram notifications to you**: a scheduled job finished, a long build failed, a reminder came due.

It only sends, unless you turn on the beta for [working with Claude from Telegram](#work-with-claude-from-telegram-beta).

- **One fixed recipient.** The chat is set in configuration. No tool takes a chat id, so the model cannot send anywhere else.
- **Doesn't poll unless you ask it to.** To send, it calls `sendMessage`, `sendDocument` and `getMe`. It calls `getUpdates` only while a session you approved is waiting for your messages. Until you turn that on, the same bot can keep serving another tool that polls it (for example the Claude Code Telegram channel plugin) with no `409 Conflict`, and nothing expires after 24 hours.
- **Two tools**, no Telegram library, two runtime dependencies (the MCP SDK and zod).

The story behind it, with the comparison against eight other Telegram MCP servers: **[Let Claude message you on Telegram, and only you](https://www.bdtech.app/blog/telegram-notify?utm_source=github)**.

## Tools

| Tool | What it does |
|---|---|
| `notify` | Sends `text` to your chat. Plain text by default; `format: "markdown"` turns `**bold**`, `_italic_`, `` `code` ``, code blocks, `[links](https://…)` and `# headings` into Telegram HTML, with everything else escaped. Over 4096 characters it is split into several messages. `silent: true` delivers without a sound |
| `notify_file` | Sends a file (up to 50 MB) with an optional caption, **only from one folder you allow** (`TELEGRAM_NOTIFY_FILES_DIR`). Paths are resolved to their real location first, so `..` and symlinks cannot reach outside it. Without that variable every call is refused |

These tools are one-way: replies you type in Telegram don't come back to the model, unless you turn on what follows.

## Work with Claude from Telegram (beta)

Write to your bot from your phone, and a Claude Code session open on your computer does what you wrote and answers in Telegram. Off by default.

**Turn it on.** In a Claude Code session in your project, say:

> Wait for my Telegram messages

The first time in each project, a page opens in your browser with the risks, and only you can approve it. After that, each session asks once before it starts waiting. The bot then writes `[project] Waiting for your messages.`

**Several sessions at once.** Every message from a waiting session starts with its project's name.
- **Reply** to a message, and your answer goes to the session that sent it.
- Write a new message while several sessions wait, and the bot asks which one it is for, with a button for each.
- `/status` lists the sessions that are waiting. When none is, the bot does not answer.
- When a session stops waiting, the bot says so, and how many of your messages it had not read.

If the session you reply to has closed, the message goes to another session of the same project when there is exactly one. Otherwise the bot asks.

**What it needs**
- macOS or Linux (tried on macOS only so far), and Claude Code 2.1.345 or later, signed in to claude.ai on Pro, Max or Ultra, without an LLM gateway, and with a model that supports auto mode. The server must be added to Claude Code (`claude mcp add`, below). The Claude Desktop extension only sends.
- A private chat with the bot, not a group or a channel.
- [MCP events](https://code.claude.com/docs/en/mcp#mcp-events), a beta of Claude Code. The page turns them on in `~/.claude/settings.json` if they are off.
- A bot nothing else reads. Telegram allows one reader per bot, so turn off Claude Code's own Telegram plugin if it uses the same one.

**Permission modes**

| Mode | Can it wait? | When a message arrives |
|---|---|---|
| **Manual** (recommended) | yes | Claude Code asks on the computer before edits and most commands, so work may stop until you are back |
| **auto** | yes | Claude works almost without asking; a message can change files right away |
| `bypassPermissions`, `dontAsk` | no, Claude Code does not allow subscribing | nothing arrives |

⚠️ Do not switch a session that is already waiting to `bypassPermissions`: nothing asks you there.

**What is enforced**
- Only messages from your own Telegram account, in your private chat with the bot, are accepted.
- Messages written before any session waited are dropped, so they never start work later.
- Someone else's message that you forward, or text you quote, is marked as information and not as a request from you.
- Text only for now. A Telegram message never answers a permission prompt.

**What is not**
- Whoever holds your phone, or gets into your Telegram account, can operate Claude on your files.
- Marking a forwarded message is not a guarantee. Text you paste looks like your own words, and so does a message you wrote yourself in Saved Messages and forward: Telegram does not mark it as forwarded.
- Chats with bots are not end-to-end encrypted, and whoever has the bot's token can read them.

**Good to know**
- A session waits only while it is open and the computer is awake. Messages written when nobody waits are not kept for later.
- After 20 responses in a row, Claude Code stops answering until something is typed in the session itself. The bot reminds you after every 18.
- To stop, ask Claude to stop waiting, or close the session. `/clear` stops it too. To take an approval back, ask Claude to open the Telegram receiving page.

## Setup

**1. A bot.** In Telegram, open [@BotFather](https://t.me/BotFather), send `/newbot`, and copy the token. An existing bot works too, even one another tool already polls.

**2. Your chat id.** Open a chat with your bot and press **Start** (a bot may only message people who started it). Then get your numeric id from a bot such as [@userinfobot](https://t.me/userinfobot). A group's id is negative; a channel can be given as `@channelname` once the bot is an admin there.

**3. Save it**, either way:

```bash
npx -y @yybd/telegram-notify-mcp setup
```

This asks for the token (hidden) and the chat id, checks the token, writes `~/.telegram-notify/config.json` with `600` permissions and sends a test message. Add `--files-dir <folder>` to allow `notify_file`. `TELEGRAM_NOTIFY_HOME` moves the folder.

Or pass environment variables to the server, which override the file:

| Variable | |
|---|---|
| `TELEGRAM_BOT_TOKEN` | required |
| `TELEGRAM_CHAT_ID` | required; the only recipient |
| `TELEGRAM_NOTIFY_FILES_DIR` | optional; the only folder `notify_file` may read. Unset = file sending off |

Check it any time:

```bash
npx -y @yybd/telegram-notify-mcp test
```

## Connect your clients

### Claude Code

**Recommended:** run `setup` first (see above), then add the server with no secrets on the command line:

```bash
claude mcp add telegram-notify -s user -- npx -y @yybd/telegram-notify-mcp
```

The token then stays in `~/.telegram-notify/config.json` (mode `600`) and out of `~/.claude.json`.

**Or with environment variables** instead of `setup`. Replace the example values with yours and keep the quotes. Don't type angle brackets such as `<token>`: the shell reads `<` as "read from a file" and the command fails with `no such file or directory`.

```bash
claude mcp add telegram-notify -s user -e TELEGRAM_BOT_TOKEN="123456789:AAExampleTokenFromBotFather" -e TELEGRAM_CHAT_ID="987654321" -- npx -y @yybd/telegram-notify-mcp
```

This stores the token in `~/.claude.json`.

New sessions pick up the server; one that is already open doesn't.

To send without a permission prompt each time, allow the tool in `~/.claude/settings.json`: `"permissions": { "allow": ["mcp__telegram-notify__notify"] }`. That is safe because of the fixed recipient: the worst a confused model can do is message you.

### Claude Desktop

**One click (recommended):** download `telegram-notify-<version>.mcpb` from the [latest release](https://github.com/yybd/telegram-notify-mcp/releases/latest) and double-click it, or drag it onto **Settings → Extensions** in Claude Desktop. Desktop asks for the bot token (stored as a secret), the chat id and, optionally, the folder for files, then installs it. Nothing else is needed: Desktop runs the extension with its own Node.js, and you don't need `setup`.

**Or by hand:** in `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "telegram-notify": {
      "command": "npx",
      "args": ["-y", "@yybd/telegram-notify-mcp"]
    }
  }
}
```

Add `"env": { "TELEGRAM_BOT_TOKEN": "…", "TELEGRAM_CHAT_ID": "…" }` if you didn't run `setup`. Then restart Claude Desktop. If it can't find `npx`, use its full path (`which npx`).

## How it compares

Checked on 2026-11-07 against each project's source code, with star counts from that day.

| Option | Recipient | Reads updates (`getUpdates`) | Shares a bot with a poller | Tools | Files |
|---|---|---|---|---|---|
| **telegram-notify (this)** | fixed in config; no tool parameter | only while a session you approved waits (off by default) | yes, unless receiving is on | 2, and 2 more for receiving in Claude Code | one allowed folder, symlink-safe; off by default |
| [ParthJadhav/telegram-notify-mcp](https://github.com/ParthJadhav/telegram-notify-mcp) (7 ⭐) | found by username in `getUpdates` | yes, on every process start | no | 3 | any local path |
| [aahl/mcp-notify](https://github.com/aahl/mcp-notify) (29 ⭐) | `TELEGRAM_DEFAULT_CHAT`, but every Telegram tool takes a `chat_id` the model can override | no | yes | 20+ (Telegram, WeCom, Home Assistant, others) | by URL |
| [antonio-castellon/mcp-telegram-bridge](https://github.com/antonio-castellon/mcp-telegram-bridge) (0 ⭐) | `chat_id` per call | yes, a `telegram_get_updates` tool | no | 6 | no |
| Official Claude channel plugins (Telegram) | whoever pairs | yes, continuously | it *is* the poller | — | yes |

**Why that matters:**
- **ParthJadhav/telegram-notify-mcp** is the closest in shape, but it learns your chat id from `getUpdates` each time it starts. Telegram keeps updates for only 24 hours, so a day after you last messaged the bot, it can no longer find you. Its `getUpdates` call also fails with `409 Conflict` while another process polls the same bot.
- **aahl/mcp-notify** works with a default chat, but the model may pass any `chat_id`, and it registers about twenty tools across many platforms.
- **mcp-telegram-bridge** is two-way by design: it reads inbound messages all the time, so it cannot be send-only and has the same polling conflict.
- **Channel plugins** poll the bot to receive messages and belong to the one session that runs them; they are not a way for every session and client to notify you.

**What telegram-notify gives you:** a fixed recipient, no polling unless you turn on receiving, one bot shared with your other tools until then, two sending tools, and file sending confined to one folder. What it deliberately doesn't do: receive messages without your approval, or send to anyone else.

## Security notes

- The token is never logged, and it is removed from every error message before it reaches the model or your terminal.
- `config.json` is written with `600` permissions.
- The server writes nothing to stdout except the MCP protocol, and talks to `api.telegram.org` only. The approval page runs on your own computer, at `127.0.0.1`, and opens only with a one-time link.
- With receiving on, a message is kept in a file under `~/.telegram-notify/receive/`, readable only by your user, until the session reads it.

## Development

```bash
npm test
```

The tests run offline, with `fetch` mocked. They check that sending never calls `getUpdates`, that a smuggled `chat_id` is ignored, that the file sandbox rejects `..`, absolute paths and symlinks, that the token is redacted from errors, and that long text is split. For receiving, several real sessions run against an invented Telegram on your computer.

`./scripts/pack-mcpb.sh` builds the Claude Desktop extension, `telegram-notify-<version>.mcpb`, from `manifest.json`, `dist/` and the production dependencies.

**Layout:**
- `src/config.ts` — environment and config file
- `src/telegram.ts` — Bot API calls, Markdown → HTML, splitting, the file sandbox
- `src/server.ts` — the two sending tools
- `src/receive.ts` — reading the bot for every waiting session, and where each message goes
- `src/receive-server.ts` — the event and the tools of a session that waits
- `src/receive-ui.ts` — the approval page
- `src/cli.ts` — `setup` and `test`
- `src/main.ts` — the command the package installs

## License

MIT
