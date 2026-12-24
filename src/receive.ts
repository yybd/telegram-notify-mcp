// Messages from the owner's Telegram to their Claude sessions (beta, off until the owner approves a
// project on the page). No protocol here (receive-server.ts) and no page (receive-ui.ts).
//
// Telegram lets one process read a bot. Several sessions may wait at once, so one of them reads for
// all and hands each message to the session it is meant for, through files. When the reader closes,
// another takes over.
//
// ~/.telegram-notify/receive/projects.json   the approved projects. Only the owner's page writes it.
// ~/.telegram-notify/receive/<bot>/
//   reader.json          which session reads
//   offset               the next update to ask Telegram for
//   sessions/<id>.json   every waiting session
//   inbox/<id>/<n>.json  messages a session has not read yet; deleted when it reads them
//   pending/<n>.json     messages waiting for the owner to pick a session
//   routes/<n>.json      which session sent message n, so a reply to it goes back there

import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, parse } from 'node:path';
import { configHome, type Config } from './config.js';
import { BOT_TEXTS, type Lang } from './receive-text.js';
import { TelegramError, call, redact, sendText } from './telegram.js';

const ROUTES_KEPT_MS = 14 * 86_400_000;
const STALE_BEAT_MS = 60_000;
const MAX_CONFLICTS = 8;

const root = () => join(configHome(), 'receive');
const projectsPath = () => join(root(), 'projects.json');

function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return undefined; // missing, or being written right now
  }
}

function writeJson(path: string, data: unknown): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
  renameSync(tmp, path);
}

const names = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : []);

// ---------- what the owner approved ----------

interface Approved {
  lang: Lang;
  projects: string[];
}

export function approved(): Approved {
  const a = readJson<Approved>(projectsPath());
  return { lang: a?.lang === 'he' ? 'he' : 'en', projects: Array.isArray(a?.projects) ? a.projects : [] };
}

export const isApproved = (project: string) => approved().projects.includes(project);

export function approve(project: string, lang: Lang): void {
  writeJson(projectsPath(), { lang, projects: [...new Set([...approved().projects, project])] });
}

export function revoke(project: string): void {
  const a = approved();
  writeJson(projectsPath(), { ...a, projects: a.projects.filter((p) => p !== project) });
}

/** The folder a session works in, or undefined when it is not a project. */
export function projectFolder(dir = process.env.CLAUDE_PROJECT_DIR): string | undefined {
  if (process.platform === 'win32' || !dir) return undefined;
  try {
    const real = realpathSync(dir);
    return real === realpathSync(homedir()) || real === parse(real).root ? undefined : real;
  } catch {
    return undefined;
  }
}

/** The owner's own Telegram id. A private chat has the id of the person; a group or a channel has no one owner. */
export const ownerOf = (cfg: Config) => (/^\d+$/.test(cfg.chatId) ? Number(cfg.chatId) : undefined);

// ---------- sessions ----------

export interface Waiting {
  id: string;
  pid: number;
  project: string;
  label: string;
  since: number;
  beat: number;
}

/** A message as a session reads it. */
export interface Message {
  text: string;
  /** Written by someone else and passed on by the owner. */
  forwarded: boolean;
  /** The text the owner replied to or quoted. */
  quote?: string;
}

const botDir = (cfg: Config) => join(root(), cfg.token.split(':')[0]);

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: any) {
    return e.code === 'EPERM';
  }
}

/** Sessions that say they wait; one that crashed may still be listed for a moment. */
export function waitingSessions(cfg: Config): Waiting[] {
  const dir = join(botDir(cfg), 'sessions');
  return names(dir)
    .map((id) => readJson<Waiting>(join(dir, `${id}.json`)))
    .filter((s): s is Waiting => !!s && processAlive(s.pid))
    .sort((a, b) => a.since - b.since);
}

export interface Timing {
  /** Seconds Telegram holds a request open. */
  poll: number;
  /** Between looks at the files, in ms. */
  tick: number;
}

/** One session's end of it. */
export class Mailbox {
  readonly id = randomBytes(4).toString('hex');
  private dir: string;
  private owner: number;
  private me?: Waiting;
  private timer?: NodeJS.Timeout;
  private reading?: AbortController;
  private announced = new Set<string>();
  private stale = new Map<string, number>();

  constructor(
    private cfg: Config,
    readonly project: string,
    private arrived: (id: string) => void,
    private ended: (why: string) => void,
    private timing: Timing = { poll: 25, tick: 700 }
  ) {
    this.dir = botDir(cfg);
    this.owner = ownerOf(cfg) ?? NaN;
  }

  get label(): string | undefined {
    return this.me?.label;
  }

  private file = (...p: string[]) => join(this.dir, ...p);
  private get t() {
    return BOT_TEXTS[approved().lang];
  }

  // ----- joining and leaving -----

  async join(): Promise<void> {
    if (this.me) return;
    const others = this.live();
    const base = basename(this.project).replace(/[*`[\]_\p{C}]/gu, '-').slice(0, 40) || 'project';
    let label = base;
    for (let n = 2; others.some((s) => s.label === label); n++) label = `${base} #${n}`;
    this.me = { id: this.id, pid: process.pid, project: this.project, label, since: Date.now(), beat: Date.now() };
    writeJson(this.file('sessions', `${this.id}.json`), this.me);
    try {
      // Alone: start reading now, so a wrong token or another reader is reported to whoever asked.
      if (!others.length && this.takeLock()) await this.beginReading(true);
    } catch (e) {
      this.leave();
      throw e;
    }
    this.timer = setInterval(() => this.tick(), this.timing.tick);
    this.timer.unref();
    await this.say(this.t.waiting(others.map((s) => s.label)), { silent: true }).catch(() => {});
  }

  /** Files first: the process may have only a moment left. */
  leave(): Waiting | undefined {
    const was = this.me;
    if (!was) return undefined;
    clearInterval(this.timer);
    this.stopReading();
    this.me = undefined;
    this.announced.clear();
    rmSync(this.file('sessions', `${this.id}.json`), { force: true });
    rmSync(this.file('inbox', this.id), { recursive: true, force: true });
    return was;
  }

  /** Leaves, and tells the owner: from the phone nothing else shows that nobody listens. */
  async stop(): Promise<void> {
    const unread = names(this.file('inbox', this.id)).length;
    const was = this.leave();
    if (was) await sendText(this.cfg, this.t.closed(unread), { label: was.label, silent: true }).catch(() => {});
  }

  private end(why: string): void {
    if (this.leave()) this.ended(why);
  }

  // ----- this session's own messages -----

  private tick(): void {
    if (!this.me) return;
    try {
      if (!isApproved(this.project)) return this.end('The owner turned off receiving messages in this project.');
      if (Date.now() - this.me.beat > 10_000) writeJson(this.file('sessions', `${this.id}.json`), (this.me = { ...this.me, beat: Date.now() }));
      for (const id of names(this.file('inbox', this.id)).sort((a, b) => Number(a) - Number(b))) {
        if (this.announced.has(id)) continue;
        this.announced.add(id);
        this.arrived(id);
      }
      if (!this.reading && this.takeLock()) void this.beginReading(false).catch((e) => this.end(String(e.message)));
    } catch (e: any) {
      console.error('telegram-notify:', redact(e.message, this.cfg.token));
    }
  }

  /** Gives a message once, and forgets it. */
  read(id: string): Message | undefined {
    if (!/^\d+$/.test(id)) return undefined;
    const path = this.file('inbox', this.id, `${id}.json`);
    const m = readJson<Message>(path);
    if (m) rmSync(path, { force: true });
    return m;
  }

  /** So that a reply in Telegram finds this session. */
  sent = (messageId: number): void => {
    if (Number.isInteger(messageId)) writeJson(this.file('routes', `${messageId}.json`), { session: this.id, project: this.project });
  };

  say(text: string, opts: { silent?: boolean } = {}): Promise<number> {
    return sendText(this.cfg, text, { ...opts, label: this.label, sent: this.sent });
  }

  // ----- who is still there -----

  private live(): Waiting[] {
    const dir = this.file('sessions');
    return names(dir)
      .map((id) => readJson<Waiting>(join(dir, `${id}.json`)))
      .filter((s): s is Waiting => !!s && s.id !== this.id && !this.gone(s))
      .sort((a, b) => a.since - b.since);
  }

  /** Its process ended; or, if the system gave its number to another process, it stopped reporting while we watched. */
  private gone(s: Waiting): boolean {
    if (!processAlive(s.pid)) return true;
    if (Date.now() - s.beat < STALE_BEAT_MS) {
      this.stale.delete(s.id);
      return false;
    }
    // After the computer slept, everyone is late at first: give them time to report.
    const first = this.stale.get(s.id) ?? performance.now();
    this.stale.set(s.id, first);
    return performance.now() - first > 30_000;
  }

  // ----- reading for everyone -----

  private holdsLock = () => readJson<{ session: string }>(this.file('reader.json'))?.session === this.id;

  private takeLock(): boolean {
    const path = this.file('reader.json');
    if (existsSync(path)) {
      const holder = readJson<{ session: string }>(path)?.session;
      if (holder === this.id) return true;
      if (holder === undefined && Date.now() - (statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0) < 10_000) return false; // being written
      const s = holder && readJson<Waiting>(this.file('sessions', `${holder}.json`));
      if (s && !this.gone(s)) return false;
      rmSync(path, { force: true });
    }
    try {
      mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      writeFileSync(path, JSON.stringify({ session: this.id }), { flag: 'wx', mode: 0o600 });
      return true;
    } catch (e: any) {
      if (e.code === 'EEXIST') return false;
      throw e;
    }
  }

  private stopReading(): void {
    this.reading?.abort();
    this.reading = undefined;
    if (this.holdsLock()) rmSync(this.file('reader.json'), { force: true });
  }

  private updates(offset: number, poll: number, signal: AbortSignal): Promise<any[]> {
    return call(this.cfg, 'getUpdates', { offset, timeout: poll, allowed_updates: ['message', 'callback_query'] }, { timeout: (poll + 10) * 1000, signal });
  }

  /** Alone: whatever was written before anyone waited is dropped, so it never starts work later. */
  private async beginReading(alone: boolean): Promise<void> {
    const reading = (this.reading = new AbortController());
    this.sweep(alone);
    let offset = Number(readJson<number>(this.file('offset.json')) ?? 0);
    if (alone) {
      const last = await this.patiently(() => this.updates(-1, 0, reading.signal), 4);
      offset = last.length ? last.at(-1).update_id + 1 : 0;
      if (offset) await this.updates(offset, 0, reading.signal);
      writeJson(this.file('offset.json'), offset);
    }
    void this.follow(offset, reading.signal);
  }

  /** A reader that just closed may still hold its last request for a moment. */
  private async patiently<T>(fn: () => Promise<T>, tries: number): Promise<T> {
    for (let i = 1; ; i++) {
      try {
        return await fn();
      } catch (e) {
        if (!(e instanceof TelegramError) || e.code !== 409) throw e;
        if (i >= tries) throw new Error(CONFLICT);
        await new Promise((r) => setTimeout(r, this.timing.tick * i));
      }
    }
  }

  private async follow(offset: number, signal: AbortSignal): Promise<void> {
    let failures = 0;
    let conflicts = 0;
    let cleaned = Date.now();
    while (!signal.aborted) {
      if (!this.holdsLock()) return this.stopReading(); // another session took over while this one was asleep
      try {
        const updates = await this.updates(offset, this.timing.poll, signal);
        failures = conflicts = 0;
        for (const u of updates) {
          for (let tries = 1; ; tries++) {
            try {
              await this.handle(u);
              break;
            } catch (e: any) {
              console.error('telegram-notify:', redact(e.message, this.cfg.token));
              if (tries >= 3) break;
              await new Promise((r) => setTimeout(r, this.timing.tick * tries * 2));
            }
          }
          offset = u.update_id + 1;
          writeJson(this.file('offset.json'), offset);
        }
        if (Date.now() - cleaned > this.timing.tick * 3) {
          cleaned = Date.now();
          this.sweep(false);
        }
      } catch (e: any) {
        if (signal.aborted) return;
        if (e.code === 401) return this.end(e.message);
        if (e.code === 409 && ++conflicts >= MAX_CONFLICTS) return this.end(CONFLICT);
        console.error('telegram-notify:', redact(e.message, this.cfg.token));
        await new Promise((r) => setTimeout(r, Math.min(this.timing.tick * 2 ** Math.min(++failures, 6), 60_000)));
      }
    }
  }

  /** Clears after sessions that ended without saying so, and tells the owner what they did not read. */
  private sweep(alone: boolean): void {
    const dir = this.file('sessions');
    for (const id of names(dir)) {
      const s = readJson<Waiting>(join(dir, `${id}.json`));
      if (!s || s.id === this.id || !this.gone(s)) continue;
      const unread = names(this.file('inbox', id)).length;
      rmSync(join(dir, `${id}.json`), { force: true });
      rmSync(this.file('inbox', id), { recursive: true, force: true });
      if (unread || !alone) void sendText(this.cfg, this.t.closed(unread), { label: s.label, silent: !unread }).catch(() => {});
    }
    if (!alone) return;
    rmSync(this.file('pending'), { recursive: true, force: true });
    for (const n of names(this.file('routes'))) {
      const path = this.file('routes', `${n}.json`);
      if (Date.now() - (statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0) > ROUTES_KEPT_MS) rmSync(path, { force: true });
    }
  }

  // ----- where a message goes -----

  private everyone = () => [...this.live(), ...(this.me ? [this.me] : [])].sort((a, b) => a.since - b.since);

  private plain = (text: string, more: Record<string, unknown> = {}) => call(this.cfg, 'sendMessage', { chat_id: this.owner, text, disable_notification: true, ...more });

  private async handle(u: any): Promise<void> {
    if (u.callback_query) return this.picked(u.callback_query);
    const m = u.message;
    if (!m || m.chat?.type !== 'private' || m.chat.id !== this.owner || m.from?.id !== this.owner) return;
    if (typeof m.text !== 'string') return void (await this.plain(this.t.text_only, { reply_parameters: { message_id: m.message_id } }));
    if (/^\/(start|status)$/.test(m.text)) return void (await this.plain(this.t.status(this.everyone().map((s) => s.label))));

    const message: Message = { text: m.text, forwarded: !!m.forward_origin, quote: m.quote?.text ?? m.reply_to_message?.text ?? m.reply_to_message?.caption };
    const sessions = this.everyone();
    const route = m.reply_to_message && readJson<{ session: string; project: string }>(this.file('routes', `${Number(m.reply_to_message.message_id)}.json`));
    if (!route) return sessions.length === 1 ? this.deliver(sessions[0], m.message_id, message) : this.ask(m.message_id, message, this.t.which);
    const same = sessions.filter((s) => s.project === route.project);
    const target = sessions.find((s) => s.id === route.session) ?? (same.length === 1 ? same[0] : undefined);
    return target ? this.deliver(target, m.message_id, message) : this.ask(m.message_id, message, this.t.which_closed);
  }

  private deliver(s: Waiting, id: number, m: Message): void {
    writeJson(this.file('inbox', s.id, `${id}.json`), m);
  }

  private async ask(id: number, m: Message, question: string): Promise<void> {
    writeJson(this.file('pending', `${id}.json`), m);
    await this.plain(question, {
      disable_notification: false,
      reply_parameters: { message_id: id, allow_sending_without_reply: true },
      reply_markup: { inline_keyboard: this.everyone().map((s) => [{ text: s.label, callback_data: `to:${s.id}:${id}` }]) },
    });
  }

  private async picked(q: any): Promise<void> {
    if (q.from?.id !== this.owner || q.message?.chat?.id !== this.owner) return;
    const done = (text?: string) => call(this.cfg, 'answerCallbackQuery', { callback_query_id: q.id, ...(text ? { text } : {}) }).catch(() => {});
    const [, session, id] = /^to:([0-9a-f]{8}):(\d+)$/.exec(String(q.data)) ?? [];
    const message = id && readJson<Message>(this.file('pending', `${id}.json`));
    if (!message) return void (await done(this.t.too_late));
    const edit = (text: string) => call(this.cfg, 'editMessageText', { chat_id: this.owner, message_id: q.message.message_id, text }).catch(() => {});
    const target = this.everyone().find((s) => s.id === session);
    if (target) {
      this.deliver(target, Number(id), message);
      rmSync(this.file('pending', `${id}.json`), { force: true });
      await Promise.all([done(), edit(this.t.passed(target.label))]);
    } else {
      await Promise.all([done(), edit(this.t.gone)]);
      await this.ask(Number(id), message, this.t.which);
    }
  }
}

const CONFLICT = 'Another program is already reading the messages of this Telegram bot, and a bot can have only one reader. Close it, or use another bot here.';
