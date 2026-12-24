// The owner's page for receiving: a local page, open for a few minutes. It is the only thing that
// approves a project.
//
// Loopback only. The address holds a one-time code that becomes a cookie at the first visit;
// every form carries a token, and Host and Origin are checked, so another site can neither
// read the page nor post to it. There are no scripts, and nothing is loaded from the network.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { openBrowser } from './browser.js';
import { EVENTS_VARIABLE, eventsInSession, eventsInSettings, officialPluginUses, settingsPath, turnEventsOff, turnEventsOn } from './claude-settings.js';
import type { Config } from './config.js';
import { CSS } from './receive-style.js';
import { TEXTS, type Lang, type Text } from './receive-text.js';
import { approve, approved, revoke, waitingSessions } from './receive.js';

const IDLE_MS = 15 * 60_000;
const MAX_FORM = 16_384;

export interface Answer {
  approved: boolean;
  /** Whether the session that asked can subscribe now, without being opened again. */
  events?: boolean;
}

const secret = () => randomBytes(24).toString('base64url');
const same = (a: unknown, b: string) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

type Notice = keyof Text['notice'];
interface Visit {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  form: URLSearchParams;
  nonce: string;
}

class Page {
  private server!: Server;
  private origin = '';
  private code = secret();
  private cookie = secret();
  private token = secret();
  private idle?: NodeJS.Timeout;
  private waiting = new Set<(a: Answer) => void>();

  constructor(private cfg: Config, private project: string, private closed: () => void) {}

  async open(): Promise<void> {
    this.server = createServer((req, res) => {
      this.serve(req, res).catch((e) => {
        console.error('receiving page:', e.message);
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    });
    await new Promise<void>((resolve, reject) => this.server.once('error', reject).listen(0, '127.0.0.1', resolve));
    // The page must not keep the process alive after its session has gone.
    this.server.unref();
    this.server.on('connection', (s) => s.unref());
    this.origin = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    this.touch();
  }

  /** A fresh one-time address. Never given to Claude: it goes to the browser alone. */
  link(): string {
    this.code = secret();
    return `${this.origin}/?code=${this.code}`;
  }

  answer(signal: AbortSignal): Promise<Answer> {
    return new Promise((resolve) => {
      const done = (a: Answer) => {
        this.waiting.delete(done);
        resolve(a);
      };
      this.waiting.add(done);
      signal.addEventListener('abort', () => done({ approved: false }), { once: true });
    });
  }

  private settle(a: Answer): void {
    for (const done of [...this.waiting]) done(a);
  }

  private close(): void {
    clearTimeout(this.idle);
    this.settle({ approved: false });
    this.server.close();
    this.server.closeIdleConnections();
    this.closed();
  }

  private touch(): void {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.close(), IDLE_MS);
    this.idle.unref();
  }

  private get cookieName() {
    return `tn${new URL(this.origin).port}`; // cookies are shared between ports
  }

  private lang(v: Visit): Lang {
    const asked = v.url.searchParams.get('lang') ?? v.form.get('lang');
    if (asked === 'he' || asked === 'en') return asked;
    return /^\s*(he|iw)\b/i.test(v.req.headers['accept-language'] ?? '') ? 'he' : 'en';
  }

  private async serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const nonce = secret();
    for (const [k, value] of Object.entries({
      'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Opener-Policy': 'same-origin',
    })) res.setHeader(k, value);
    const refuse = () => void res.writeHead(403, { 'Content-Type': 'text/plain' }).end('Forbidden');
    if (`http://${req.headers.host}` !== this.origin || !['GET', 'POST'].includes(req.method ?? '')) return refuse();
    const v: Visit = { req, res, nonce, url: new URL(req.url ?? '/', this.origin), form: new URLSearchParams() };

    const code = v.url.searchParams.get('code');
    if (req.method === 'GET' && code !== null) {
      if (!same(code, this.code)) return this.message(v, 403, 'expired');
      this.code = secret(); // used up
      res.writeHead(303, { 'Set-Cookie': `${this.cookieName}=${this.cookie}; HttpOnly; SameSite=Strict; Path=/`, Location: '/' }).end();
      return;
    }
    const sent = (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${this.cookieName}=`));
    if (!same(sent?.slice(this.cookieName.length + 1), this.cookie)) return this.message(v, 403, 'expired');

    if (req.method === 'GET') {
      if (v.url.pathname !== '/') return void res.writeHead(404).end();
      this.touch();
      return this.show(v);
    }
    let body = '';
    for await (const part of req) if ((body += part).length > MAX_FORM) return void res.writeHead(413, { Connection: 'close' }).end();
    v.form = new URLSearchParams(body);
    if (req.headers.origin !== this.origin || !same(v.form.get('token'), this.token)) return refuse();
    this.touch();
    this.act(v);
  }

  private act(v: Visit): void {
    switch (v.url.pathname) {
      case '/approve': {
        if (v.form.get('agree') !== 'yes') return this.back(v, 'agree');
        approve(this.project, this.lang(v)); // the folder comes from the session, never from a field
        const written = eventsInSession() || turnEventsOn();
        this.settle({ approved: true, events: eventsInSession() });
        return this.back(v, !written ? 'approved_manual' : eventsInSession() ? 'approved' : 'approved_new');
      }
      case '/remove':
        revoke(v.form.get('project') ?? '');
        return this.back(v, 'changed');
      case '/events-off':
        return this.back(v, turnEventsOff() ? 'events_off' : 'events_off_failed');
      case '/reject':
      case '/done':
        v.res.on('finish', () => this.close());
        return this.message(v, 200, v.url.pathname === '/done' ? 'closed' : 'rejected');
      default:
        v.res.writeHead(404).end();
    }
  }

  private back(v: Visit, notice: Notice): void {
    v.res.writeHead(303, { Location: `/?lang=${this.lang(v)}&notice=${notice}` }).end();
  }

  private frame(v: Visit, status: number, body: (t: Text, lang: Lang) => string, inside = false): void {
    const lang = this.lang(v);
    const t = TEXTS[lang];
    const langs = (['he', 'en'] as const).map(
      (l) => `<a href="/?lang=${l}" lang="${l}" hreflang="${l}"${l === lang ? ' aria-current="true"' : ''}>${l === 'he' ? 'עברית' : 'English'}</a>`
    );
    v.res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' }).end(
      `<!doctype html><html lang="${lang}" dir="${t.dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
        `<title>${t.title}</title><link rel="icon" href="data:,"><style nonce="${v.nonce}">${CSS}</style></head><body>` +
        `<header class="site-header"><div class="container"><span class="wordmark">telegram<span>-notify</span></span><span class="chip">${t.beta}</span></div></header>` +
        `<main>${body(t, lang)}</main>` +
        (inside ? `<footer class="site-footer"><div class="container"><span>${t.local}</span><nav class="langs">${langs.join('')}</nav></div></footer>` : '') +
        '</body></html>'
    );
  }

  private message(v: Visit, status: number, what: 'expired' | 'closed' | 'rejected'): void {
    this.frame(v, status, (t) => `<section class="hero container"><span class="overline">${t.kicker}</span><h2>${t[what]}</h2>${what === 'rejected' ? `<p class="lede">${t.closed}</p>` : ''}</section>`);
  }

  private show(v: Visit): void {
    const asked = v.url.searchParams.get('notice') ?? '';
    this.frame(v, 200, (t, lang) => {
      const hidden = `<input type="hidden" name="token" value="${this.token}"><input type="hidden" name="lang" value="${lang}">`;
      const button = (path: string, label: string, cls = 'pick', project = '') =>
        `<form method="post" action="${path}">${hidden}${project && `<input type="hidden" name="project" value="${esc(project)}">`}<button class="${cls}">${label}</button></form>`;
      const notice = Object.hasOwn(t.notice, asked) ? (asked as Notice) : undefined;
      const manual = notice === 'approved_manual' || notice === 'events_off_failed';
      const { projects } = approved();
      const sessions = waitingSessions(this.cfg);
      const two = (n: number) => String(n).padStart(2, '0');
      const section = (head: string, body: string, side = '') => `<section class="container section"><div class="section-head"><h2>${head}</h2>${side}</div>${body}</section>`;
      const off = !projects.length && eventsInSettings() ? `<div class="notice"><p>${t.events_off}</p><div class="actions">${button('/events-off', t.events_off_button)}</div></div>` : '';
      return [
        `<section class="hero container"><span class="overline">${t.kicker}</span><h1>${t.title}</h1><p class="lede">${t.lead}</p></section>`,
        notice
          ? `<section class="container"><div class="notice notice--strong" role="status"><p>${t.notice[notice]}</p>${manual ? `<pre class="ltr">"${EVENTS_VARIABLE}": "1"</pre><p class="mono ltr">${esc(settingsPath())}</p>` : ''}</div></section>`
          : '',
        projects.includes(this.project) ? '' : section(t.allow, this.form(t, hidden)),
        section(
          t.approved_list,
          (projects.length
            ? `<ul class="rows">${projects.map((p, i) => `<li class="row"><span class="row-num">${two(i + 1)}</span><div class="row-body"><p class="mono ltr">${esc(p)}</p><div class="actions">${button('/remove', t.remove, 'pick pick--quiet', p)}</div></div></li>`).join('')}</ul>`
            : `<p class="muted">${t.none}</p>`) + off,
          `<span class="overline">${two(projects.length)}</span>`
        ),
        projects.length ? section(t.waiting, sessions.length ? `<ul class="log">${sessions.map((s) => `<li><strong class="ltr">${esc(s.label)}</strong> <span class="mono ltr muted">${esc(s.project)}</span></li>`).join('')}</ul>` : `<p class="muted">${t.nobody}</p>`) : '',
        `<section class="container"><div class="actions">${button('/done', t.done, 'btn btn-secondary')}<span class="hint">${t.close_help}</span></div></section>`,
      ].join('');
    }, true);
  }

  private form(t: Text, hidden: string): string {
    return `<form class="form" method="post" action="/approve">${hidden}
<div><p class="label">${t.project}</p><p class="mono ltr">${esc(this.project)}</p></div>
<p class="muted">${t.how}</p>
${officialPluginUses(this.cfg.token) ? `<p class="notice notice--strong">${t.plugin}</p>` : ''}
<div class="notice notice--strong" id="risks"><strong>${t.risks}</strong><ul>${t.risk.map(([head, rest]) => `<li><strong>${head}</strong> ${rest}</li>`).join('')}</ul></div>
<p class="muted">${t.reader}</p>${eventsInSession() || eventsInSettings() ? '' : `<p class="muted">${t.events}</p>`}
<label class="check"><input type="checkbox" name="agree" value="yes" required autocomplete="off"><span>${t.agree}</span></label>
<div class="actions"><button class="btn btn-primary" id="approve">${t.approve}</button><button class="btn btn-secondary" formaction="/reject" formnovalidate>${t.reject}</button></div>
</form>`;
  }
}

let page: Page | undefined;

/** Opens the page. In a project that is not approved, waits for the owner's answer. */
export async function openPage(cfg: Config, project: string, signal: AbortSignal): Promise<Answer> {
  if (!page) {
    const p = new Page(cfg, project, () => (page = undefined));
    await p.open();
    page = p;
  }
  const answer = approved().projects.includes(project) ? { approved: true, events: eventsInSession() } : page.answer(signal);
  openBrowser(page.link());
  return answer;
}
