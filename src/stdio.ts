import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { loadConfig, type Config } from './config.js';
import { sessionServer } from './receive-server.js';
import { redact } from './telegram.js';

let cfg: Config;
try {
  cfg = loadConfig();
} catch (e) {
  // stderr only — stdout belongs to the MCP protocol
  console.error(`telegram-notify: ${redact((e as Error).message)}`);
  process.exit(1);
}
// Speaks protocol revision 2026-07-28, and the earlier ones with clients that open with `initialize`.
serveStdio(sessionServer(cfg), { onerror: (e) => console.error(`telegram-notify: ${redact(e.message, cfg.token)}`) });
