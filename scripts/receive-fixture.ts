// The real stdio server, with Telegram replaced by the test's own on localhost and shorter waits.
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { loadConfig } from '../src/config.js';
import { sessionServer } from '../src/receive-server.js';

const real = globalThis.fetch;
globalThis.fetch = ((url: string | URL, init?: RequestInit) => real(String(url).replace('https://api.telegram.org', process.env.FAKE_TELEGRAM!), init)) as typeof fetch;
serveStdio(sessionServer(loadConfig(), { poll: 1, tick: 100 }));
