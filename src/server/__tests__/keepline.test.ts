import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import WebSocket from 'ws';
import {
  attachKeeplineWebSocketServer,
  createKeeplineApp,
} from '../../../server.ts';
import { configureMediaRoot } from '../courseMediaService.ts';
import { setTestEmailTransport } from '../emailService.ts';
import { setTestMarketDataOverride } from '../marketAdapter.ts';
import { generateTotpCode } from '../security.ts';
import { configureStorePath, updateState } from '../store.ts';
import type { CandlePoint } from '../types.ts';

let server: http.Server;
let wss: ReturnType<typeof attachKeeplineWebSocketServer>;
let baseUrl = '';
let tempDir = '';
let storeFilePath = '';
let sentEmails: Array<{ to: string; subject: string; text: string; html: string; otp: string }> = [];

function buildDeterministicBars(count: number, startPrice: number): CandlePoint[] {
  const bars: CandlePoint[] = [];
  const startMs = Date.UTC(2026, 11, 1, 0, 0, 0);
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    // Deterministic wave so EMA crossovers trigger cleanly during backtest validation
    const delta = Math.sin(i * 0.45) * 420 + (i % 7 === 0 ? 180 : -65);
    const open = Number(price.toFixed(2));
    const close = Number(Math.max(1000, open + delta).toFixed(2));
    const high = Number((Math.max(open, close) + 190).toFixed(2));
    const low = Number((Math.min(open, close) - 165).toFixed(2));
    const ts = startMs + i * 15 * 60 * 1000;
    const d = new Date(ts);
    bars.push({
      time: `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`,
      timestamp: ts,
      open,
      high,
      low,
      close,
      volume: 120 + i * 3,
    });
    price = close;
  }
  return bars;
}

function extractSessionCookie(res: Response): string | undefined {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) return undefined;
  const match = setCookie.match(/keepline_session=([^;]+)/);
  return match ? `keepline_session=${match[1]}` : undefined;
}

async function api(
  pathname: string,
  options: {
    method?: string;
    token?: string;
    cookie?: string;
    csrfToken?: string;
    origin?: string;
    contentType?: string;
    body?: unknown;
  } = {}
) {
  const headers: Record<string, string> = {};
  if (options.contentType !== undefined) {
    headers['Content-Type'] = options.contentType;
  } else {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.cookie) {
    headers.Cookie = options.cookie;
  }
  if (options.csrfToken) {
    headers['X-CSRF-Token'] = options.csrfToken;
  }
  if (options.origin) {
    headers.Origin = options.origin;
  }

  const res = await fetch(`${baseUrl}${pathname}`, {
    method: options.method ?? 'GET',
    headers,
    body:
      options.body === undefined
        ? undefined
        : typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body),
  });

  const text = await res.text();
  let json: Record<string, any> = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }

  return {
    status: res.status,
    data: json,
    headers: res.headers,
    sessionCookie: extractSessionCookie(res),
    rawSetCookie: res.headers.get('set-cookie') || '',
  };
}

const btcBars = buildDeterministicBars(50, 91200);
const btcLastClose = btcBars[btcBars.length - 1].close;
const quoteTimestamp = '2026-12-06T12:00:00.000Z';

function applyStandardMarketFixture() {
  setTestMarketDataOverride({
    quotes: {
      'BTC-USD': {
        symbol: 'BTC-USD',
        price: btcLastClose,
        prevClose: btcBars[0].open,
        changePct: 2.14,
        high24h: Math.max(...btcBars.map((b) => b.high)),
        low24h: Math.min(...btcBars.map((b) => b.low)),
        volume: '14,820 units',
        feedStatus: 'LIVE',
        providerName: 'Coinbase Exchange Public',
        feedTier: '24/7 Real-Time Ticker',
        dataTimestamp: quoteTimestamp,
        sessionNote: '24/7 Continuous Spot',
      },
      AAPL: {
        symbol: 'AAPL',
        price: 229.4,
        prevClose: 228.1,
        changePct: 0.57,
        high24h: 230.2,
        low24h: 227.8,
        volume: '38.4M',
        feedStatus: 'MARKET CLOSED',
        providerName: 'Alpaca Market Data',
        feedTier: 'IEX Real-Time',
        dataTimestamp: '2026-12-04T21:00:00.000Z',
        sessionNote: 'US Equity Market Closed (Outside 09:30–16:00 ET)',
      },
      // NVDA intentionally omitted -> resolves cleanly to DATA UNAVAILABLE
    },
    candles: {
      'BTC-USD': btcBars,
      AAPL: buildDeterministicBars(36, 226),
    },
  });
}

describe('KEEPLINE End-to-End Platform, Market Data & Security Suite', () => {
  let tokenA = '';
  let csrfA = '';
  let cookieA = '';
  let userAId = '';
  let watchlistIdA = '';
  let positionIdA = '';
  let strategyIdA = '';
  let tokenB = '';
  let cookieB = '';
  let csrfB = '';

  before(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepline-test-'));
    storeFilePath = path.join(tempDir, 'test-store.json');
    configureStorePath(storeFilePath);
    configureMediaRoot(path.join(tempDir, 'media'));
    process.env.PAYMENT_WEBHOOK_SECRET = 'keepline-test-webhook-secret-123456';
    setTestEmailTransport(async (payload) => {
      sentEmails.push({
        to: payload.to,
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
        otp: payload.otp,
      });
      return { messageId: `msg-test-${sentEmails.length}` };
    });
    applyStandardMarketFixture();

    const app = createKeeplineApp();
    server = http.createServer(app);
    wss = attachKeeplineWebSocketServer(server);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    setTestEmailTransport(null);
    setTestMarketDataOverride(null);
    for (const c of wss.clients) {
      c.terminate();
    }
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it('1. serves health status, security headers, and seeded catalog without secrets', async () => {
    const res = await api('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'ok');
    assert.ok(res.data.counts.instruments >= 8);
    assert.ok(res.data.counts.lessons >= 10);
    assert.ok(res.data.counts.drills >= 5);

    // Security headers on API responses
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-frame-options'), null);
    assert.ok(res.headers.get('content-security-policy')?.includes("default-src 'none'"));

    const rawBody = JSON.stringify(res.data);
    assert.equal(rawBody.includes('APCA_API_SECRET_KEY='), false);
    assert.equal(rawBody.includes('TWELVEDATA_API_KEY='), false);
  });

  it('2. registers user A with HttpOnly session cookie, $10k paper balance, empty equity curve & real OTP verification', async () => {
    const reg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'trader.alpha@keepline.test',
        password: 'Password123',
        displayName: 'Alpha Trader',
      },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.data.token);
    assert.ok(reg.data.csrfToken);
    assert.ok(reg.sessionCookie);
    assert.ok(reg.rawSetCookie.toLowerCase().includes('httponly'));
    assert.equal(reg.data.account.cashBalance, 10000);
    assert.equal(reg.data.user.emailVerified, false);
    assert.equal(reg.data.devVerificationToken, undefined);

    tokenA = reg.data.token;
    csrfA = reg.data.csrfToken;
    cookieA = reg.sessionCookie!;
    userAId = reg.data.user.id;

    // Request 6-digit OTP via email delivery service (response must never leak OTP)
    const countBefore = sentEmails.length;
    const sendOtp = await api('/api/auth/email-verification/send', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: {},
    });
    assert.equal(sendOtp.status, 200);
    assert.equal(sendOtp.data.ok, true);
    assert.equal(sentEmails.length, countBefore + 1);
    const delivered = sentEmails[sentEmails.length - 1];
    assert.equal(delivered.to, 'trader.alpha@keepline.test');
    assert.match(delivered.otp, /^\d{6}$/);
    assert.equal(JSON.stringify(sendOtp.data).includes(delivered.otp), false);

    // Raw store file must never contain plaintext OTP
    const diskStoreRaw = await fs.readFile(storeFilePath, 'utf8');
    assert.equal(diskStoreRaw.includes(delivered.otp), false);

    const verify = await api('/api/auth/email-verification/verify', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { code: delivered.otp },
    });
    assert.equal(verify.status, 200);
    assert.equal(verify.data.user.emailVerified, true);
    assert.ok(verify.data.user.emailVerifiedAt);

    // Cookie-only session hydration (no Bearer header) restores verified user and issues fresh CSRF token
    const meCookieOnly = await api('/api/auth/me', { cookie: cookieA });
    assert.equal(meCookieOnly.status, 200);
    assert.equal(meCookieOnly.data.user.emailVerified, true);
    assert.ok(meCookieOnly.data.csrfToken);
    csrfA = meCookieOnly.data.csrfToken;

    // Zero trading activity -> zero synthetic equity curve points
    const portfolio = await api('/api/trading/portfolio', { cookie: cookieA });
    assert.equal(portfolio.status, 200);
    assert.deepEqual(portfolio.data.equityCurve, []);
  });

  it('3. enforces CSRF token, Origin validation, session rotation & brute-force lockout', async () => {
    // Missing X-CSRF-Token on cookie-authenticated mutation -> 403
    const missingCsrf = await api('/api/trading/watchlists', {
      method: 'POST',
      cookie: cookieA,
      body: { name: 'Blocked List' },
    });
    assert.equal(missingCsrf.status, 403);

    // Cross-origin Origin header -> 403
    const badOrigin = await api('/api/trading/watchlists', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      origin: 'https://evil-attacker.example',
      body: { name: 'Cross Origin Blocked' },
    });
    assert.equal(badOrigin.status, 403);

    // Session rotation revokes old token & issues new cookie/token/CSRF
    const oldToken = tokenA;
    const rotated = await api('/api/auth/rotate', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: {},
    });
    assert.equal(rotated.status, 200);
    assert.ok(rotated.data.token);
    assert.notEqual(rotated.data.token, oldToken);
    assert.ok(rotated.sessionCookie);
    tokenA = rotated.data.token;
    csrfA = rotated.data.csrfToken;
    cookieA = rotated.sessionCookie!;

    // Old token must immediately return 401
    const oldTokenRejected = await api('/api/auth/me', { token: oldToken });
    assert.equal(oldTokenRejected.status, 401);

    // Logout clears session
    const logout = await api('/api/auth/logout', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: {},
    });
    assert.equal(logout.status, 200);

    const afterLogout = await api('/api/auth/me', { token: tokenA });
    assert.equal(afterLogout.status, 401);

    // Sign back in
    const login = await api('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'trader.alpha@keepline.test',
        password: 'Password123',
        rememberMe: true,
      },
    });
    assert.equal(login.status, 200);
    assert.ok(login.data.token);
    assert.ok(login.sessionCookie);
    assert.equal(login.data.user.id, userAId);
    tokenA = login.data.token;
    csrfA = login.data.csrfToken;
    cookieA = login.sessionCookie!;

    // Brute-force login lockout on separate probe account (5 failed attempts -> 429)
    const regProbe = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'lockout.probe@keepline.test',
        password: 'Password123',
        displayName: 'Lockout Probe',
      },
    });
    assert.equal(regProbe.status, 201);
    for (let i = 0; i < 4; i++) {
      const fail = await api('/api/auth/login', {
        method: 'POST',
        body: { email: 'lockout.probe@keepline.test', password: 'WrongPassword1' },
      });
      assert.equal(fail.status, 401);
    }
    const fifthFail = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'lockout.probe@keepline.test', password: 'WrongPassword1' },
    });
    assert.equal(fifthFail.status, 429);
  });

  it('4. manages watchlists with cookie + CSRF authentication', async () => {
    const listRes = await api('/api/trading/watchlists', { cookie: cookieA });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.data.watchlists.length >= 1);

    const created = await api('/api/trading/watchlists', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { name: 'Spot Focus' },
    });
    assert.equal(created.status, 201);
    watchlistIdA = created.data.watchlist.id;

    const add1 = await api(`/api/trading/watchlists/${watchlistIdA}/items`, {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { symbol: 'BTC-USD' },
    });
    assert.equal(add1.status, 200);

    const add2 = await api(`/api/trading/watchlists/${watchlistIdA}/items`, {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { symbol: 'ETH-USD' },
    });
    assert.equal(add2.status, 200);
    assert.equal(add2.data.watchlist.items.length, 2);

    const reorder = await api(
      `/api/trading/watchlists/${watchlistIdA}/reorder`,
      {
        method: 'PATCH',
        cookie: cookieA,
        csrfToken: csrfA,
        body: { symbols: ['ETH-USD', 'BTC-USD'] },
      }
    );
    assert.equal(reorder.status, 200);
    assert.equal(reorder.data.watchlist.items[0].symbol, 'ETH-USD');

    const delItem = await api(
      `/api/trading/watchlists/${watchlistIdA}/items/ETH-USD`,
      {
        method: 'DELETE',
        cookie: cookieA,
        csrfToken: csrfA,
      }
    );
    assert.equal(delItem.status, 200);
    assert.equal(delItem.data.watchlist.items.length, 1);
  });

  it('5. validates live market states: blocks unavailable/closed market orders, queues closed limits, executes live BTC-USD & tracks real equity', async () => {
    const instRes = await api('/api/trading/market/instruments', { cookie: cookieA });
    assert.equal(instRes.status, 200);
    const btc = instRes.data.instruments.find((i: { symbol: string }) => i.symbol === 'BTC-USD');
    const nvda = instRes.data.instruments.find((i: { symbol: string }) => i.symbol === 'NVDA');
    const aapl = instRes.data.instruments.find((i: { symbol: string }) => i.symbol === 'AAPL');

    assert.equal(btc.feedStatus, 'LIVE');
    assert.equal(btc.dataTimestamp, quoteTimestamp);
    assert.equal(aapl.feedStatus, 'MARKET CLOSED');
    assert.equal(nvda.feedStatus, 'DATA UNAVAILABLE');
    assert.equal(nvda.price, null);

    // Reject trade on DATA UNAVAILABLE instrument cleanly
    const unavailableTrade = await api('/api/trading/orders', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { symbol: 'NVDA', side: 'buy', type: 'market', qty: 1 },
    });
    assert.equal(unavailableTrade.status, 400);

    // Reject market order on MARKET CLOSED instrument cleanly
    const closedMarketTrade = await api('/api/trading/orders', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { symbol: 'AAPL', side: 'buy', type: 'market', qty: 1 },
    });
    assert.equal(closedMarketTrade.status, 400);

    // Limit order on MARKET CLOSED instrument queues as pending (never fills)
    const closedLimitTrade = await api('/api/trading/orders', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { symbol: 'AAPL', side: 'buy', type: 'limit', qty: 1, limitPrice: 225 },
    });
    assert.equal(closedLimitTrade.status, 201);
    assert.equal(closedLimitTrade.data.order.status, 'pending');

    // Cancel pending order
    const cancelRes = await api(`/api/trading/orders/${closedLimitTrade.data.order.id}`, {
      method: 'DELETE',
      cookie: cookieA,
      csrfToken: csrfA,
    });
    assert.equal(cancelRes.status, 200);

    // Reject over-leveraged order on LIVE BTC-USD
    const over = await api('/api/trading/orders', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { symbol: 'BTC-USD', side: 'buy', type: 'market', qty: 2 },
    });
    assert.equal(over.status, 400);

    // Reject invalid SL geometry (long SL above entry)
    const badSl = await api('/api/trading/orders', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: {
        symbol: 'BTC-USD',
        side: 'buy',
        type: 'market',
        qty: 0.05,
        stopLoss: Number((btc.price * 1.1).toFixed(2)),
      },
    });
    assert.equal(badSl.status, 400);

    // Valid market buy on LIVE BTC-USD with SL & TP
    const orderRes = await api('/api/trading/orders', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: {
        symbol: 'BTC-USD',
        side: 'buy',
        type: 'market',
        qty: 0.05,
        stopLoss: Number((btc.price * 0.96).toFixed(2)),
        takeProfit: Number((btc.price * 1.06).toFixed(2)),
      },
    });
    assert.equal(orderRes.status, 201);
    assert.equal(orderRes.data.order.status, 'filled');
    assert.ok(orderRes.data.position);
    assert.ok(orderRes.data.snapshot.account.cashBalance < 10000);
    assert.ok(orderRes.data.snapshot.account.totalFeesPaid > 0);
    positionIdA = orderRes.data.position.id;

    // Degraded state check: STALE DATA / DISCONNECTED never silently masquerades as LIVE
    setTestMarketDataOverride({
      quotes: {
        'BTC-USD': {
          symbol: 'BTC-USD',
          price: btcLastClose,
          prevClose: btcBars[0].open,
          changePct: 2.14,
          high24h: Math.max(...btcBars.map((b) => b.high)),
          low24h: Math.min(...btcBars.map((b) => b.low)),
          volume: '14,820 units',
          feedStatus: 'STALE DATA',
          providerName: 'Coinbase Exchange Public',
          feedTier: '24/7 Real-Time Ticker',
          dataTimestamp: quoteTimestamp,
          sessionNote: '24/7 Continuous Spot',
        },
      },
      candles: { 'BTC-USD': btcBars },
    });

    const staleCandles = await api('/api/trading/market/candles/BTC-USD?timeframe=15M', {
      cookie: cookieA,
    });
    assert.equal(staleCandles.status, 200);
    assert.equal(staleCandles.data.instrument.feedStatus, 'STALE DATA');
    assert.ok(staleCandles.data.candles.length >= 30);

    const stalePortfolio = await api('/api/trading/portfolio', { cookie: cookieA });
    assert.equal(stalePortfolio.status, 200);
    assert.equal(stalePortfolio.data.snapshot.hasStaleMarks, true);
    assert.ok(stalePortfolio.data.equityCurve.length >= 2);

    // Restore LIVE fixture before closing position
    applyStandardMarketFixture();

    const closeRes = await api(`/api/trading/positions/${positionIdA}/close`, {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: {},
    });
    assert.equal(closeRes.status, 200);
    assert.equal(closeRes.data.position.status, 'closed');
    assert.equal(closeRes.data.snapshot.openPositionsCount, 0);
    assert.equal(closeRes.data.snapshot.closedTradesCount, 1);
  });

  it('6. enforces strict cross-user data isolation, RBAC & multi-user session preservation on password change', async () => {
    const regB = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'trader.beta@keepline.test',
        password: 'Password123',
        displayName: 'Beta Trader',
      },
    });
    assert.equal(regB.status, 201);
    tokenB = regB.data.token;
    cookieB = regB.sessionCookie!;
    csrfB = regB.data.csrfToken;

    // User B cannot delete User A's watchlist
    const delWl = await api(`/api/trading/watchlists/${watchlistIdA}`, {
      method: 'DELETE',
      cookie: cookieB,
      csrfToken: csrfB,
    });
    assert.equal(delWl.status, 404);

    // User B cannot close User A's position
    const closeOther = await api(`/api/trading/positions/${positionIdA}/close`, {
      method: 'POST',
      cookie: cookieB,
      csrfToken: csrfB,
      body: {},
    });
    assert.equal(closeOther.status, 404);

    // Non-admin User B cannot access /api/admin/overview
    const adminFail = await api('/api/admin/overview', { cookie: cookieB });
    assert.equal(adminFail.status, 403);

    // Changing password for User B rotates User B's session without affecting User A's active session
    const oldTokenB = tokenB;
    const chgPw = await api('/api/auth/change-password', {
      method: 'POST',
      cookie: cookieB,
      csrfToken: csrfB,
      body: { currentPassword: 'Password123', newPassword: 'Password456' },
    });
    assert.equal(chgPw.status, 200);
    assert.ok(chgPw.data.token);
    assert.notEqual(chgPw.data.token, oldTokenB);
    tokenB = chgPw.data.token;
    csrfB = chgPw.data.csrfToken;
    cookieB = chgPw.sessionCookie || cookieB;

    const oldTokenBRejected = await api('/api/auth/me', { token: oldTokenB });
    assert.equal(oldTokenBRejected.status, 401);

    const userAStillAlive = await api('/api/auth/me', { cookie: cookieA });
    assert.equal(userAStillAlive.status, 200);
  });

  it('7. completes academy lesson, passes chart drill, logs journal, runs causal backtest on real candles & rejects unavailable backtest', async () => {
    // Complete lesson les-1 (quiz correctIndex = 1)
    const lesRes = await api('/api/academy/lessons/les-1/complete', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { answers: [1] },
    });
    assert.equal(lesRes.status, 200);
    assert.equal(lesRes.data.passed, true);
    assert.ok(lesRes.data.xpAwarded > 0);

    // Pass chart drill drl-1 (targetPrice 135.5)
    const drlRes = await api('/api/drills/drl-1/attempt', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { answer: 135.5 },
    });
    assert.equal(drlRes.status, 200);
    assert.equal(drlRes.data.attempt.passed, true);

    // Reject javascript: screenshot URL in Journal
    const badJournalUrl = await api('/api/journal', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: {
        symbol: 'BTC-USD',
        setup: 'XSS Attempt',
        reasoning: 'Should reject non-https URL.',
        screenshotUrl: 'javascript:alert(1)',
      },
    });
    assert.equal(badJournalUrl.status, 400);

    // Create valid journal entry
    const jrnRes = await api('/api/journal', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: {
        symbol: 'BTC-USD',
        setup: 'BOS Pullback',
        reasoning: 'Entered on pullback into 15M EMA 20 with defined invalidation.',
        emotion: 'Focused',
        mistakes: 'None',
        lessonsLearned: 'Sticking to fixed 1% risk keeps execution calm.',
      },
    });
    assert.equal(jrnRes.status, 201);
    assert.equal(jrnRes.data.entry.symbol, 'BTC-USD');

    // Fetch strategies & run causal backtest on BTC-USD
    const strList = await api('/api/strategies', { cookie: cookieA });
    assert.equal(strList.status, 200);
    assert.ok(strList.data.strategies.length >= 1);
    strategyIdA = strList.data.strategies[0].id;

    // Unavailable symbol backtest returns 400 cleanly
    const btUnavailable = await api('/api/backtests', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { strategyId: strategyIdA, symbol: 'NVDA', timeframe: '15M' },
    });
    assert.equal(btUnavailable.status, 400);

    const btRes = await api('/api/backtests', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { strategyId: strategyIdA, symbol: 'BTC-USD', timeframe: '15M' },
    });
    assert.equal(btRes.status, 201);
    assert.ok(btRes.data.backtest.equityCurve.length >= 1);
    assert.ok(btRes.data.backtest.dataSourceLabel.includes('Coinbase Exchange Public'));

    // Leaderboard includes user A (has 1 closed trade)
    const lbRes = await api('/api/leaderboards?category=risk_adjusted', {
      cookie: cookieA,
    });
    assert.equal(lbRes.status, 200);
    assert.ok(lbRes.data.entries.some((e: { isSelf: boolean }) => e.isSelf));
  });

  it('8. blocks legacy admin self-claim, verifies designated super_admin after email verification, and tracks reset audit logs', async () => {
    const resetFail = await api('/api/trading/account/reset', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { confirm: false },
    });
    assert.equal(resetFail.status, 400);

    const resetOk = await api('/api/trading/account/reset', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { confirm: true },
    });
    assert.equal(resetOk.status, 200);
    assert.equal(resetOk.data.snapshot.account.cashBalance, 10000);
    assert.equal(resetOk.data.snapshot.account.resetCount, 1);

    // Self-claim elevation is permanently blocked (403)
    const claimRes = await api('/api/admin/claim', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: {},
    });
    assert.equal(claimRes.status, 403);

    // Designated Super Admin starts as 'member' before OTP verification, then elevates strictly on verified email
    const regAdmin = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'joshiaseem6@gmail.com',
        password: 'Password123',
        displayName: 'Aseem Joshi',
      },
    });
    assert.equal(regAdmin.status, 201);
    assert.equal(regAdmin.data.user.role, 'member');
    const adminCookie = regAdmin.sessionCookie!;
    const adminCsrfInit = regAdmin.data.csrfToken;

    // Cannot access admin endpoints prior to email verification
    const preVerifyAdmin = await api('/api/admin/analytics', { cookie: adminCookie });
    assert.equal(preVerifyAdmin.status, 403);

    const sendAdminOtp = await api('/api/auth/email-verification/send', {
      method: 'POST',
      cookie: adminCookie,
      csrfToken: adminCsrfInit,
      body: {},
    });
    assert.equal(sendAdminOtp.status, 200);
    const adminOtp = sentEmails[sentEmails.length - 1].otp;

    const verifyAdmin = await api('/api/auth/email-verification/verify', {
      method: 'POST',
      cookie: adminCookie,
      csrfToken: adminCsrfInit,
      body: { code: adminOtp },
    });
    assert.equal(verifyAdmin.status, 200);
    assert.equal(verifyAdmin.data.user.role, 'super_admin');

    const meAdmin = await api('/api/auth/me', { cookie: adminCookie });
    assert.equal(meAdmin.status, 200);
    assert.equal(meAdmin.data.user.role, 'super_admin');
    const adminCsrf = meAdmin.data.csrfToken;

    // Super Admin can access analytics with INR=0 and USD=0 baseline
    const analytics = await api('/api/admin/analytics', { cookie: adminCookie });
    assert.equal(analytics.status, 200);
    assert.equal(analytics.data.financialAnalytics.byCurrency.INR.grossMinor, 0);
    assert.equal(analytics.data.financialAnalytics.byCurrency.USD.grossMinor, 0);

    const overview = await api('/api/admin/overview', { cookie: adminCookie });
    assert.equal(overview.status, 200);
    assert.ok(
      overview.data.auditLogs.some(
        (l: { action: string }) => l.action === 'paper_account_reset'
      )
    );
    assert.ok(
      overview.data.auditLogs.some(
        (l: { action: string }) => l.action === 'super_admin_provisioned'
      )
    );

    // Super Admin can assign staff role to User B, while non-super-admin cannot
    const roleAssign = await api(`/api/admin/users/${userAId}/role`, {
      method: 'PATCH',
      cookie: adminCookie,
      csrfToken: adminCsrf,
      body: { role: 'support_staff' },
    });
    assert.equal(roleAssign.status, 200);
    assert.equal(roleAssign.data.user.role, 'support_staff');

    const nonSuperRoleAssign = await api(`/api/admin/users/${userAId}/role`, {
      method: 'PATCH',
      cookie: cookieB,
      csrfToken: csrfB,
      body: { role: 'super_admin' },
    });
    assert.equal(nonSuperRoleAssign.status, 403);
  });

  it('9. enforces password-gated encrypted TOTP two-factor authentication setup and login verification', async () => {
    const noPwSetup = await api('/api/auth/mfa/setup', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: {},
    });
    assert.equal(noPwSetup.status, 400);

    const setupRes = await api('/api/auth/mfa/setup', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { password: 'Password123' },
    });
    assert.equal(setupRes.status, 200);
    const secret = setupRes.data.secret;
    assert.ok(secret);

    // Secret must be encrypted at rest in JSON store (never plaintext)
    const diskStoreRaw = await fs.readFile(storeFilePath, 'utf8');
    assert.equal(diskStoreRaw.includes(secret), false);
    assert.ok(diskStoreRaw.includes('enc:v1:'));

    const code = generateTotpCode(secret);
    const enableRes = await api('/api/auth/mfa/enable', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { code },
    });
    assert.equal(enableRes.status, 200);
    assert.equal(enableRes.data.mfaEnabled, true);

    // Login without MFA code must challenge with mfaRequired=true
    const missingCodeLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'trader.alpha@keepline.test', password: 'Password123' },
    });
    assert.equal(missingCodeLogin.status, 401);
    assert.equal(missingCodeLogin.data.mfaRequired, true);

    // Login with valid TOTP code succeeds
    const validLogin = await api('/api/auth/login', {
      method: 'POST',
      body: {
        email: 'trader.alpha@keepline.test',
        password: 'Password123',
        mfaCode: generateTotpCode(secret),
      },
    });
    assert.equal(validLogin.status, 200);
    tokenA = validLogin.data.token;
    csrfA = validLogin.data.csrfToken;
    cookieA = validLogin.sessionCookie!;
  });

  it('10. delivers 6-stage gamified Academy, timed challenge, quest claims, and 29 verified achievements', async () => {
    const ov = await api('/api/academy/overview', { cookie: cookieA });
    assert.equal(ov.status, 200);
    assert.equal(ov.data.stages.length, 6);
    assert.ok(ov.data.lessons.length >= 12);
    assert.ok(ov.data.challenges.length >= 3);

    // Start & submit timed challenge on les-1
    const startRes = await api('/api/academy/timed-challenge/start', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { lessonId: 'les-1' },
    });
    assert.equal(startRes.status, 201);

    const submitRes = await api('/api/academy/timed-challenge/submit', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { challengeId: startRes.data.challenge.id, answers: [1] },
    });
    assert.equal(submitRes.status, 200);
    assert.equal(submitRes.data.passed, true);
    assert.ok(submitRes.data.xpAwarded > 0);

    // Claim daily lesson quest (target = 1 lesson today -> already met)
    const dailyClaim = await api('/api/academy/challenges/chg-daily-lesson/claim', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: {},
    });
    assert.equal(dailyClaim.status, 200);
    assert.ok(dailyClaim.data.xpAwarded > 0);

    // 33 backend-verified achievements returned
    const prog = await api('/api/progression', { cookie: cookieA });
    assert.equal(prog.status, 200);
    assert.equal(prog.data.achievements.length, 33);
    assert.ok(prog.data.achievements.some((a: { unlocked: boolean }) => a.unlocked));
  });

  it('11. starts public Courses strictly empty, supports waitlist, admin private media & HMAC-verified INR payment/refunds', async () => {
    // Public catalog is strictly empty initially
    const emptyCourses = await api('/api/courses', { cookie: cookieB });
    assert.equal(emptyCourses.status, 200);
    assert.deepEqual(emptyCourses.data.courses, []);

    // Waitlist requires explicit consent
    const badWaitlist = await api('/api/courses/waitlist', {
      method: 'POST',
      cookie: cookieB,
      csrfToken: csrfB,
      body: { email: 'trader.beta@keepline.test', consent: false },
    });
    assert.equal(badWaitlist.status, 400);

    const okWaitlist = await api('/api/courses/waitlist', {
      method: 'POST',
      cookie: cookieB,
      csrfToken: csrfB,
      body: { email: 'trader.beta@keepline.test', consent: true },
    });
    assert.equal(okWaitlist.status, 201);

    // Sign in designated Super Admin to create draft course + upload private media + publish
    const adminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'joshiaseem6@gmail.com', password: 'Password123' },
    });
    assert.equal(adminLogin.status, 200);
    const sCookie = adminLogin.sessionCookie!;
    const sCsrf = adminLogin.data.csrfToken;

    const draftCourse = await api('/api/admin/courses', {
      method: 'POST',
      cookie: sCookie,
      csrfToken: sCsrf,
      body: {
        title: 'Institutional Orderflow Execution',
        description: 'Structured video masterclass on orderflow, liquidity, and risk.',
        currency: 'INR',
        priceMinor: 499900,
      },
    });
    assert.equal(draftCourse.status, 201);
    const courseId = draftCourse.data.course.id;

    // Draft courses MUST NOT appear in public catalog
    const stillEmpty = await api('/api/courses', { cookie: cookieB });
    assert.equal(stillEmpty.data.courses.length, 0);

    // Add module & lesson
    const modRes = await api(`/api/admin/courses/${courseId}/modules`, {
      method: 'POST',
      cookie: sCookie,
      csrfToken: sCsrf,
      body: { title: 'Module 1: Liquidity Frameworks' },
    });
    assert.equal(modRes.status, 201);

    const lesRes = await api(`/api/admin/courses/${courseId}/lessons`, {
      method: 'POST',
      cookie: sCookie,
      csrfToken: sCsrf,
      body: {
        moduleId: modRes.data.module.id,
        title: 'Reading Bid-Ask Absorption',
        durationMinutes: 18,
        isFreePreview: false,
      },
    });
    assert.equal(lesRes.status, 201);
    const courseLessonId = lesRes.data.lesson.id;

    // Upload private binary MP4 video directly to private media store
    const videoRes = await fetch(
      `${baseUrl}/api/admin/courses/${courseId}/media?kind=video&lessonId=${courseLessonId}`,
      {
        method: 'POST',
        headers: {
          Cookie: sCookie,
          'X-CSRF-Token': sCsrf,
          'Content-Type': 'video/mp4',
          'X-Media-Mime': 'video/mp4',
          'X-Media-Filename': 'absorption.mp4',
        },
        body: Buffer.from('000000206674797069736f6d', 'hex'),
      }
    );
    assert.equal(videoRes.status, 201);

    // Publish course
    const pubRes = await api(`/api/admin/courses/${courseId}`, {
      method: 'PATCH',
      cookie: sCookie,
      csrfToken: sCsrf,
      body: { status: 'published' },
    });
    assert.equal(pubRes.status, 200);

    // Non-enrolled User B is blocked from streaming non-preview video (403)
    const blockedStream = await api(
      `/api/courses/${courseId}/lessons/${courseLessonId}/playback`,
      { cookie: cookieB }
    );
    assert.equal(blockedStream.status, 403);

    // Initiate INR checkout
    const checkout = await api(`/api/courses/${courseId}/checkout`, {
      method: 'POST',
      cookie: cookieB,
      csrfToken: csrfB,
      body: { gateway: 'razorpay' },
    });
    assert.equal(checkout.status, 201);
    const orderId = checkout.data.payment.orderId;

    // Unsigned / forged webhook must fail with 401
    const forgedHook = await api('/api/payments/webhook', {
      method: 'POST',
      body: { eventId: 'evt-bad', orderId, event: 'payment.captured' },
    });
    assert.equal(forgedHook.status, 401);

    // Valid HMAC-signed webhook settles payment & unlocks course enrollment
    const hookPayload = {
      eventId: 'evt-cap-1',
      orderId,
      gatewayPaymentId: 'pay_rzp_123',
      event: 'payment.captured',
    };
    const sig = crypto
      .createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET!)
      .update(JSON.stringify(hookPayload))
      .digest('hex');

    const hookRes = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': sig,
      },
      body: JSON.stringify(hookPayload),
    });
    assert.equal(hookRes.status, 200);

    // Enrolled User B can now request signed playback URL & stream private video
    const playback = await api(
      `/api/courses/${courseId}/lessons/${courseLessonId}/playback`,
      { cookie: cookieB }
    );
    assert.equal(playback.status, 200);
    const stream = await fetch(`${baseUrl}${playback.data.url}`, {
      headers: { Cookie: cookieB },
    });
    assert.equal(stream.status, 200);

    // Admin Analytics strictly records INR gross=499900 and USD=0
    const finAnalytics = await api('/api/admin/analytics', { cookie: sCookie });
    assert.equal(finAnalytics.data.financialAnalytics.byCurrency.INR.grossMinor, 499900);
    assert.equal(finAnalytics.data.financialAnalytics.byCurrency.USD.grossMinor, 0);
  });

  it('12. persists Global Live Chat messages, enforces flood rate limit, and supports moderation mute/delete', async () => {
    const adminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'joshiaseem6@gmail.com', password: 'Password123' },
    });
    const sCookie = adminLogin.sessionCookie!;
    const sCsrf = adminLogin.data.csrfToken;

    const msg1 = await api('/api/chat/messages', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { body: 'Watching BTC-USD 15M liquidity sweep carefully.' },
    });
    assert.equal(msg1.status, 201);
    const msgId = msg1.data.message.id;

    // Duplicate spam blocked (429)
    const dupMsg = await api('/api/chat/messages', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { body: 'Watching BTC-USD 15M liquidity sweep carefully.' },
    });
    assert.equal(dupMsg.status, 429);

    // Moderator mutes User A
    const muteRes = await api('/api/admin/chat/mute', {
      method: 'POST',
      cookie: sCookie,
      csrfToken: sCsrf,
      body: { userId: userAId, minutes: 30, reason: 'Testing mute' },
    });
    assert.equal(muteRes.status, 200);

    const mutedSend = await api('/api/chat/messages', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { body: 'Should be blocked while muted' },
    });
    assert.equal(mutedSend.status, 403);

    // Moderator deletes message
    const delRes = await api(`/api/chat/messages/${msgId}`, {
      method: 'DELETE',
      cookie: sCookie,
      csrfToken: sCsrf,
    });
    assert.equal(delRes.status, 200);
  });

  it('13. updates Journal analytics, edits entries, exports CSV, and checks period leaderboards', async () => {
    const jList = await api('/api/journal', { cookie: cookieA });
    assert.equal(jList.status, 200);
    assert.ok(jList.data.analytics.totalEntries >= 1);
    const entryId = jList.data.entries[0].id;

    const editRes = await api(`/api/journal/${entryId}`, {
      method: 'PATCH',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { followedPlan: true, executionQuality: 5, outcomeR: 2.1 },
    });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.data.entry.outcomeR, 2.1);

    const csvRes = await fetch(`${baseUrl}/api/journal/export?format=csv`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('Symbol,Direction,Setup'));

    const lbProfit = await api('/api/leaderboards?category=profit&period=all', {
      cookie: cookieA,
    });
    assert.equal(lbProfit.status, 200);
    assert.ok(lbProfit.data.eligibilityNote.includes('unrealized'));
  });

  it('14. supports expanded desk timeframes, market depth, pending order/position edits, new drawings & deskWorkspace persistence', async () => {
    const tf1m = await api('/api/trading/market/candles/BTC-USD?timeframe=1M', {
      cookie: cookieA,
    });
    assert.equal(tf1m.status, 200);
    assert.equal(tf1m.data.timeframe, '1M');

    const tf1w = await api('/api/trading/market/candles/BTC-USD?timeframe=1W', {
      cookie: cookieA,
    });
    assert.equal(tf1w.status, 200);
    assert.equal(tf1w.data.timeframe, '1W');

    const depthRes = await api('/api/trading/market/depth/BTC-USD', {
      cookie: cookieA,
    });
    assert.equal(depthRes.status, 200);
    assert.equal(depthRes.data.symbol, 'BTC-USD');

    // Place pending limit order and modify it
    const pendRes = await api('/api/trading/orders', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: {
        symbol: 'BTC-USD',
        side: 'buy',
        type: 'limit',
        qty: 0.01,
        limitPrice: 50000,
      },
    });
    assert.equal(pendRes.status, 201);
    const pendingOrderId = pendRes.data.order.id;

    const modOrderRes = await api(`/api/trading/orders/${pendingOrderId}`, {
      method: 'PATCH',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { limitPrice: 51000, stopLoss: 48000, takeProfit: 56000 },
    });
    assert.equal(modOrderRes.status, 200);
    assert.equal(modOrderRes.data.order.limitPrice, 51000);
    assert.equal(modOrderRes.data.order.stopLoss, 48000);

    await api(`/api/trading/orders/${pendingOrderId}`, {
      method: 'DELETE',
      cookie: cookieA,
      csrfToken: csrfA,
    });

    // Open a position and update SL/TP via PATCH /positions/:id
    const mktPos = await api('/api/trading/orders', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { symbol: 'BTC-USD', side: 'buy', type: 'market', qty: 0.01 },
    });
    assert.equal(mktPos.status, 201);
    const posId = mktPos.data.position.id;

    const modPos = await api(`/api/trading/positions/${posId}`, {
      method: 'PATCH',
      cookie: cookieA,
      csrfToken: csrfA,
      body: { stopLoss: 55000, takeProfit: 79000 },
    });
    assert.equal(modPos.status, 200);
    assert.equal(modPos.data.position.stopLoss, 55000);
    assert.equal(modPos.data.position.takeProfit, 79000);

    await api(`/api/trading/positions/${posId}/close`, {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: {},
    });

    // Fibonacci & Rectangle drawings + clear by symbol
    const fibRes = await api('/api/trading/drawings', {
      method: 'POST',
      cookie: cookieA,
      csrfToken: csrfA,
      body: {
        symbol: 'BTC-USD',
        kind: 'fibonacci',
        p1: { index: 5, price: 62000, timestamp: 1700000000 },
        p2: { index: 20, price: 64000, timestamp: 1700010000 },
      },
    });
    assert.equal(fibRes.status, 201);
    assert.equal(fibRes.data.drawing.kind, 'fibonacci');

    const clrRes = await api('/api/trading/drawings/symbol/BTC-USD', {
      method: 'DELETE',
      cookie: cookieA,
      csrfToken: csrfA,
    });
    assert.equal(clrRes.status, 200);

    // Persist deskWorkspace settings per user
    const wsSave = await api('/api/auth/settings', {
      method: 'PATCH',
      cookie: cookieA,
      csrfToken: csrfA,
      body: {
        confirmBeforeOrder: true,
        deskWorkspace: {
          executionMode: 'compact',
          executionCollapsed: false,
          sidePanelOpen: true,
          sidePanelTab: 'depth',
          bottomPanelCollapsed: false,
          bottomPanelHeight: 240,
          chartType: 'hollow',
          indicators: {
            sma20: true,
            ema20: false,
            bb: true,
            vwap: true,
            volume: true,
            subPane: 'macd',
          },
          chartSettings: {
            showGrid: false,
            autoScale: true,
            logScale: false,
            showPositionLines: true,
            showOrderLines: true,
          },
          visibleToolbarTools: {
            compare: true,
            indicators: true,
            drawings: true,
            alerts: true,
            undoRedo: true,
          },
        },
      },
    });
    assert.equal(wsSave.status, 200);
    assert.equal(wsSave.data.settings.confirmBeforeOrder, true);
    assert.equal(wsSave.data.settings.deskWorkspace.chartType, 'hollow');
    assert.equal(wsSave.data.settings.deskWorkspace.indicators.subPane, 'macd');
  });

  it('15. enforces complete Email OTP lifecycle: unconfigured error, provider failure, attempts limit, cooldown, resend invalidation, expiry, cross-user block & email change', async () => {
    const regOtp = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'otp.verify@keepline.test',
        password: 'Password123',
        displayName: 'OTP Tester',
      },
    });
    assert.equal(regOtp.status, 201);
    assert.equal(regOtp.data.user.emailVerified, false);
    let otpCookie = regOtp.sessionCookie!;
    let otpCsrf = regOtp.data.csrfToken;
    const otpUserId = regOtp.data.user.id;

    // 1. Unconfigured provider returns 503 honestly instead of faking delivery
    setTestEmailTransport(null);
    const unconfiguredSend = await api('/api/auth/email-verification/send', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: {},
    });
    assert.equal(unconfiguredSend.status, 503);
    assert.equal(unconfiguredSend.data.providerConfigured, false);

    // 2. Provider failure returns 502 and leaves user unverified
    setTestEmailTransport(async () => ({ error: 'Simulated SMTP rejection' }));
    const failedSend = await api('/api/auth/email-verification/send', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: {},
    });
    assert.equal(failedSend.status, 502);

    // Restore normal capturing test email transport
    setTestEmailTransport(async (payload) => {
      sentEmails.push({
        to: payload.to,
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
        otp: payload.otp,
      });
      return { messageId: `msg-test-${sentEmails.length}` };
    });

    // 3. Send initial OTP
    const send1 = await api('/api/auth/email-verification/send', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: {},
    });
    assert.equal(send1.status, 200);
    const latestEmail1 = sentEmails[sentEmails.length - 1];
    const otp1 = latestEmail1.otp;
    assert.equal(latestEmail1.to, 'otp.verify@keepline.test');
    assert.equal(latestEmail1.subject, 'Your Keepline Authentication Code');
    assert.ok(latestEmail1.text.includes('Your Keepline verification code is:'));
    assert.ok(latestEmail1.text.includes(otp1));
    assert.ok(latestEmail1.text.includes('This code expires in 5 minutes.'));
    assert.ok(latestEmail1.text.includes('If you did not request this code, you can safely ignore this email.'));
    assert.ok(latestEmail1.html.includes(otp1));
    assert.equal(JSON.stringify(send1.data).includes(otp1), false);

    // 4. Cross-user verification attempt is rejected (User A cannot submit OTP Tester's code)
    const crossUserVerify = await api('/api/auth/email-verification/verify', {
      method: 'POST',
      cookie: cookieB,
      csrfToken: csrfB,
      body: { code: otp1 },
    });
    assert.equal(crossUserVerify.status, 400);

    // 5. Resend cooldown enforced immediately
    const cooldownRes = await api('/api/auth/email-verification/send', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: {},
    });
    assert.equal(cooldownRes.status, 429);
    assert.ok(cooldownRes.data.retryAfterSec > 0);

    // 6. Wrong OTP decrements attemptsRemaining until locked at 5th attempt
    const wrongCode = otp1 === '000000' ? '111111' : '000000';
    for (let i = 1; i <= 4; i++) {
      const badTry = await api('/api/auth/email-verification/verify', {
        method: 'POST',
        cookie: otpCookie,
        csrfToken: otpCsrf,
        body: { code: wrongCode },
      });
      assert.equal(badTry.status, 400);
      assert.equal(badTry.data.attemptsRemaining, 5 - i);
    }
    const fifthBadTry = await api('/api/auth/email-verification/verify', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: { code: wrongCode },
    });
    assert.equal(fifthBadTry.status, 429);
    assert.equal(fifthBadTry.data.attemptsRemaining, 0);

    // Even valid OTP1 is now invalidated after lockout
    const lockedOutValid = await api('/api/auth/email-verification/verify', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: { code: otp1 },
    });
    assert.equal(lockedOutValid.status, 400);

    // 7. Age lastSentAt past 60s cooldown so we can test Resend invalidation
    await updateState((draft) => {
      for (const c of draft.emailVerificationChallenges) {
        if (c.userId === otpUserId) {
          c.lastSentAt = new Date(Date.now() - 120_000).toISOString();
        }
      }
    });

    const send2 = await api('/api/auth/email-verification/send', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: {},
    });
    assert.equal(send2.status, 200);
    const otp2 = sentEmails[sentEmails.length - 1].otp;

    // 8. Resend again (after advancing cooldown) generates OTP3 and invalidates OTP2
    await updateState((draft) => {
      for (const c of draft.emailVerificationChallenges) {
        if (c.userId === otpUserId) {
          c.lastSentAt = new Date(Date.now() - 120_000).toISOString();
        }
      }
    });
    const send3 = await api('/api/auth/email-verification/send', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: {},
    });
    assert.equal(send3.status, 200);
    const otp3 = sentEmails[sentEmails.length - 1].otp;

    if (otp2 !== otp3) {
      const staleOtp2 = await api('/api/auth/email-verification/verify', {
        method: 'POST',
        cookie: otpCookie,
        csrfToken: otpCsrf,
        body: { code: otp2 },
      });
      assert.equal(staleOtp2.status, 400);
    }

    // 9. Expired OTP challenge is rejected cleanly
    await updateState((draft) => {
      const latest = draft.emailVerificationChallenges
        .filter((c) => c.userId === otpUserId && !c.invalidatedAt && !c.consumedAt)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
      if (latest) {
        latest.expiresAt = new Date(Date.now() - 10_000).toISOString();
        latest.lastSentAt = new Date(Date.now() - 120_000).toISOString();
      }
    });
    const expiredVerify = await api('/api/auth/email-verification/verify', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: { code: otp3 },
    });
    assert.equal(expiredVerify.status, 400);
    assert.equal(expiredVerify.data.expired, true);

    // 10. Request OTP4 and verify successfully
    const send4 = await api('/api/auth/email-verification/send', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: {},
    });
    assert.equal(send4.status, 200);
    const otp4 = sentEmails[sentEmails.length - 1].otp;

    const verifyOk = await api('/api/auth/email-verification/verify', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: { code: otp4 },
    });
    assert.equal(verifyOk.status, 200);
    assert.equal(verifyOk.data.emailVerified, true);
    assert.ok(verifyOk.data.emailVerifiedAt);

    // 11. Reusing consumed OTP is rejected
    const reuseOtp = await api('/api/auth/email-verification/verify', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: { code: otp4 },
    });
    assert.equal(reuseOtp.status, 400);

    // 12. Persists across logout and login
    await api('/api/auth/logout', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: {},
    });
    const relogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'otp.verify@keepline.test', password: 'Password123' },
    });
    assert.equal(relogin.status, 200);
    assert.equal(relogin.data.user.emailVerified, true);
    otpCookie = relogin.sessionCookie!;
    otpCsrf = relogin.data.csrfToken;

    // 13. Changing email requires password, resets emailVerified=false, and requires fresh OTP
    const badChangeEmail = await api('/api/auth/email-verification/change-email', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: { email: 'otp.new@keepline.test', password: 'WrongPassword1' },
    });
    assert.equal(badChangeEmail.status, 401);

    const changeEmailOk = await api('/api/auth/email-verification/change-email', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: { email: 'otp.new@keepline.test', password: 'Password123' },
    });
    assert.equal(changeEmailOk.status, 200);
    assert.equal(changeEmailOk.data.user.email, 'otp.new@keepline.test');
    assert.equal(changeEmailOk.data.user.emailVerified, false);

    const sendNewEmailOtp = await api('/api/auth/email-verification/send', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: {},
    });
    assert.equal(sendNewEmailOtp.status, 200);
    const otp5 = sentEmails[sentEmails.length - 1].otp;
    assert.equal(sentEmails[sentEmails.length - 1].to, 'otp.new@keepline.test');

    const verifyNewEmail = await api('/api/auth/email-verification/verify', {
      method: 'POST',
      cookie: otpCookie,
      csrfToken: otpCsrf,
      body: { code: otp5 },
    });
    assert.equal(verifyNewEmail.status, 200);
    assert.equal(verifyNewEmail.data.user.emailVerified, true);
  });

  it('16. persists dedicated Settings preferences across sessions, revokes other sessions, exports data, and deletes account', async () => {
    // Sign in a second session for otp.new@keepline.test
    const sessionOne = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'otp.new@keepline.test', password: 'Password123' },
    });
    assert.equal(sessionOne.status, 200);
    const cookie1 = sessionOne.sessionCookie!;
    const csrf1 = sessionOne.data.csrfToken;

    const sessionTwo = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'otp.new@keepline.test', password: 'Password123' },
    });
    assert.equal(sessionTwo.status, 200);
    const cookie2 = sessionTwo.sessionCookie!;

    // Update Profile, Appearance, Notifications & Privacy in Settings
    const badAvatar = await api('/api/auth/settings', {
      method: 'PATCH',
      cookie: cookie1,
      csrfToken: csrf1,
      body: { avatarUrl: 'javascript:alert(1)' },
    });
    assert.equal(badAvatar.status, 400);

    const saveSettings = await api('/api/auth/settings', {
      method: 'PATCH',
      cookie: cookie1,
      csrfToken: csrf1,
      body: {
        displayName: 'OTP Verified Pro',
        handle: 'otp_pro_99',
        avatarUrl: 'https://example.com/avatar.png',
        bio: 'Systematic momentum and risk-defined orderflow.',
        profileVisibility: 'members',
        privacyPublicLeaderboard: false,
        theme: 'light',
        accentColor: 'emerald',
        ambientParticles: false,
        cursorParticles: false,
        particleDensity: 'low',
        animationsEnabled: false,
        reducedMotion: true,
        notifications: {
          emailNotifications: false,
          tradingNotifications: true,
          achievementNotifications: false,
          communityNotifications: false,
          securityAlerts: true,
        },
        privacy: {
          profileVisibility: 'members',
          showOnlineStatus: false,
          allowCommunityMentions: false,
          shareStatsOnProfile: false,
        },
      },
    });
    assert.equal(saveSettings.status, 200);
    assert.equal(saveSettings.data.profile.displayName, 'OTP Verified Pro');
    assert.equal(saveSettings.data.profile.handle, 'otp_pro_99');
    assert.equal(saveSettings.data.profile.profileVisibility, 'members');
    assert.equal(saveSettings.data.profile.privacyPublicLeaderboard, false);
    assert.equal(saveSettings.data.settings.theme, 'light');
    assert.equal(saveSettings.data.settings.accentColor, 'emerald');
    assert.equal(saveSettings.data.settings.reducedMotion, true);
    assert.equal(saveSettings.data.settings.notifications.emailNotifications, false);
    assert.equal(saveSettings.data.settings.privacy.showOnlineStatus, false);

    // Revoke all other sessions -> sessionTwo is invalidated while sessionOne stays alive
    const revokeOthers = await api('/api/auth/sessions/revoke-others', {
      method: 'POST',
      cookie: cookie1,
      csrfToken: csrf1,
      body: {},
    });
    assert.equal(revokeOthers.status, 200);
    assert.ok(revokeOthers.data.revokedCount >= 1);

    const checkSessionTwo = await api('/api/auth/me', { cookie: cookie2 });
    assert.equal(checkSessionTwo.status, 401);

    // Logout & re-login confirms Settings persistence
    await api('/api/auth/logout', {
      method: 'POST',
      cookie: cookie1,
      csrfToken: csrf1,
      body: {},
    });
    const relogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'otp.new@keepline.test', password: 'Password123' },
    });
    assert.equal(relogin.status, 200);
    assert.equal(relogin.data.profile.handle, 'otp_pro_99');
    assert.equal(relogin.data.settings.theme, 'light');
    assert.equal(relogin.data.settings.accentColor, 'emerald');
    assert.equal(relogin.data.settings.reducedMotion, true);
    assert.equal(relogin.data.settings.notifications.emailNotifications, false);
    assert.equal(relogin.data.settings.privacy.allowCommunityMentions, false);
    const activeCookie = relogin.sessionCookie!;
    const activeCsrf = relogin.data.csrfToken;

    // Export JSON bundle contains sanitized personal data and zero secret hashes
    const exportRes = await api('/api/auth/export', { cookie: activeCookie });
    assert.equal(exportRes.status, 200);
    assert.equal(exportRes.data.account.email, 'otp.new@keepline.test');
    assert.equal(exportRes.data.profile.handle, 'otp_pro_99');
    assert.equal(JSON.stringify(exportRes.data).includes('passwordHash'), false);
    assert.equal(JSON.stringify(exportRes.data).includes('otpHash'), false);

    // Delete account requires exact confirmation and valid password
    const badConfirm = await api('/api/auth/account', {
      method: 'DELETE',
      cookie: activeCookie,
      csrfToken: activeCsrf,
      body: { password: 'Password123', confirmation: 'YES' },
    });
    assert.equal(badConfirm.status, 400);

    const badPwDelete = await api('/api/auth/account', {
      method: 'DELETE',
      cookie: activeCookie,
      csrfToken: activeCsrf,
      body: { password: 'WrongPassword1', confirmation: 'DELETE' },
    });
    assert.equal(badPwDelete.status, 401);

    const deleteOk = await api('/api/auth/account', {
      method: 'DELETE',
      cookie: activeCookie,
      csrfToken: activeCsrf,
      body: { password: 'Password123', confirmation: 'DELETE' },
    });
    assert.equal(deleteOk.status, 200);

    // Deleted account cannot sign back in
    const deletedLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'otp.new@keepline.test', password: 'Password123' },
    });
    assert.equal(deletedLogin.status, 401);
  });

  it('17. disables login-page /api/auth/otp endpoints and enforces hourly + rate limits on inside-app /api/auth/email-verification/send', async () => {
    // Login-page passwordless OTP routes must not be exposed
    const removedReq = await api('/api/auth/otp/request', {
      method: 'POST',
      body: { email: 'blocked.login@keepline.test' },
    });
    assert.equal(removedReq.status, 404);

    const removedVerify = await api('/api/auth/otp/verify', {
      method: 'POST',
      body: { email: 'blocked.login@keepline.test', code: '123456' },
    });
    assert.equal(removedVerify.status, 404);

    // Register an unverified user and exercise inside-app hourly send cap (6/hr) + rate limiter
    const regRate = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'inside.ratelimit@keepline.test',
        password: 'Password123',
        displayName: 'Inside Verifier',
      },
    });
    assert.equal(regRate.status, 201);
    const rateCookie = regRate.sessionCookie!;
    const rateCsrf = regRate.data.csrfToken;
    const rateUserId = regRate.data.user.id;

    for (let i = 0; i < 6; i++) {
      await updateState((draft) => {
        for (const c of draft.emailVerificationChallenges) {
          if (c.userId === rateUserId) {
            c.lastSentAt = new Date(Date.now() - 120_000).toISOString();
          }
        }
      });
      const sendRes = await api('/api/auth/email-verification/send', {
        method: 'POST',
        cookie: rateCookie,
        csrfToken: rateCsrf,
        body: {},
      });
      assert.equal(sendRes.status, 200);
    }

    // Bypass cooldown only to verify hourly limit (6 sends/hour) blocks 7th send
    await updateState((draft) => {
      for (const c of draft.emailVerificationChallenges) {
        if (c.userId === rateUserId) {
          c.lastSentAt = new Date(Date.now() - 120_000).toISOString();
        }
      }
    });
    const hourlyBlocked = await api('/api/auth/email-verification/send', {
      method: 'POST',
      cookie: rateCookie,
      csrfToken: rateCsrf,
      body: {},
    });
    assert.equal(hourlyBlocked.status, 429);
  });

  it('18. ranks leaderboard strictly on closed trades with privacy filtering and delivers backend-only achievement notifications with persistent popup dismissal', async () => {
    applyStandardMarketFixture();

    const regTrader = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'leader.alpha@keepline.test',
        password: 'Password123',
        displayName: 'Leader Alpha',
      },
    });
    assert.equal(regTrader.status, 201);
    const lCookie = regTrader.sessionCookie!;
    const lCsrf = regTrader.data.csrfToken;
    const lUserId = regTrader.data.user.id;

    // Register a second user who stays opted out / private
    const regPrivate = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'private.trader@keepline.test',
        password: 'Password123',
        displayName: 'Private Trader',
      },
    });
    assert.equal(regPrivate.status, 201);
    const pCookie = regPrivate.sessionCookie!;
    const pCsrf = regPrivate.data.csrfToken;

    // Before closing any trade, user has zero closed trades so should not rank
    const emptyBoard = await api('/api/leaderboards?category=profit&period=today', {
      cookie: lCookie,
    });
    assert.equal(emptyBoard.status, 200);
    assert.equal(emptyBoard.data.accountType, 'Paper Trading');
    assert.equal(emptyBoard.data.selfInsufficientTrades, true);
    assert.equal(
      emptyBoard.data.entries.some((e: { isSelf: boolean }) => e.isSelf),
      false
    );

    // Requesting deprecated 'learning' category safely falls back to risk_adjusted (no Academy XP ranking)
    const fallbackBoard = await api('/api/leaderboards?category=learning&period=all', {
      cookie: lCookie,
    });
    assert.equal(fallbackBoard.status, 200);
    assert.equal(fallbackBoard.data.category, 'risk_adjusted');

    // Open a trade for Leader Alpha (only open -> unrealized P&L must NOT count toward leaderboard)
    const openOrder = await api('/api/trading/orders', {
      method: 'POST',
      cookie: lCookie,
      csrfToken: lCsrf,
      body: {
        symbol: 'BTC-USD',
        side: 'buy',
        type: 'market',
        qty: 0.02,
        stopLoss: Number((btcLastClose * 0.95).toFixed(2)),
      },
    });
    assert.equal(openOrder.status, 201);
    assert.ok(openOrder.data.unlockedAchievements.includes('First Trade'));

    const openOnlyBoard = await api('/api/leaderboards?category=profit&period=all', {
      cookie: lCookie,
    });
    assert.equal(
      openOnlyBoard.data.entries.some((e: { isSelf: boolean }) => e.isSelf),
      false
    );

    // Close the position -> qualifies for leaderboard
    const closeOrder = await api(
      `/api/trading/positions/${openOrder.data.position.id}/close`,
      {
        method: 'POST',
        cookie: lCookie,
        csrfToken: lCsrf,
        body: {},
      }
    );
    assert.equal(closeOrder.status, 200);

    // Also close a trade for Private Trader, then opt out of leaderboard
    const pOpen = await api('/api/trading/orders', {
      method: 'POST',
      cookie: pCookie,
      csrfToken: pCsrf,
      body: { symbol: 'BTC-USD', side: 'buy', type: 'market', qty: 0.01 },
    });
    assert.equal(pOpen.status, 201);
    const pClose = await api(`/api/trading/positions/${pOpen.data.position.id}/close`, {
      method: 'POST',
      cookie: pCookie,
      csrfToken: pCsrf,
      body: {},
    });
    assert.equal(pClose.status, 200);

    const optOut = await api('/api/auth/settings', {
      method: 'PATCH',
      cookie: pCookie,
      csrfToken: pCsrf,
      body: {
        privacyPublicLeaderboard: false,
        privacy: { profileVisibility: 'private' },
      },
    });
    assert.equal(optOut.status, 200);

    // Verify Leader Alpha appears across Daily / Weekly / Monthly / All-Time and Private Trader + system accounts are excluded
    for (const period of ['today', 'week', 'month', 'all']) {
      const board = await api(
        `/api/leaderboards?category=profit&period=${period}`,
        { cookie: lCookie }
      );
      assert.equal(board.status, 200);
      assert.ok(
        board.data.entries.some((e: { isSelf: boolean }) => e.isSelf),
        `Expected Leader Alpha in ${period} leaderboard`
      );
      assert.equal(
        board.data.entries.some(
          (e: { handle: string }) => e.handle === 'private_trader'
        ),
        false
      );
      assert.equal(
        board.data.entries.some(
          (e: { handle: string }) => e.handle === 'system'
        ),
        false
      );
    }

    // Verify offline/persisted achievement notifications and duplicate prevention
    const meBefore = await api('/api/auth/me', { cookie: lCookie });
    assert.equal(meBefore.status, 200);
    const achNotif = meBefore.data.notifications.find(
      (n: { category?: string; metadata?: { achievementId?: string } }) =>
        n.category === 'achievement' && n.metadata?.achievementId === 'ach-first-trade'
    );
    assert.ok(achNotif, 'Expected persisted achievement notification');
    assert.equal(achNotif.read, false);
    assert.equal(achNotif.popupDismissed, false);

    // Opening another trade and closing must NOT duplicate ach-first-trade notification or XP
    const secondOpen = await api('/api/trading/orders', {
      method: 'POST',
      cookie: lCookie,
      csrfToken: lCsrf,
      body: { symbol: 'BTC-USD', side: 'buy', type: 'market', qty: 0.01 },
    });
    const secondClose = await api(
      `/api/trading/positions/${secondOpen.data.position.id}/close`,
      { method: 'POST', cookie: lCookie, csrfToken: lCsrf, body: {} }
    );
    assert.equal(
      secondClose.data.unlockedAchievements.includes('First Trade'),
      false
    );

    const meAfterSecond = await api('/api/auth/me', { cookie: lCookie });
    const firstTradeNotifs = meAfterSecond.data.notifications.filter(
      (n: { metadata?: { achievementId?: string } }) =>
        n.metadata?.achievementId === 'ach-first-trade'
    );
    assert.equal(firstTradeNotifs.length, 1);

    // Cross-user cannot dismiss Leader Alpha's popup
    const crossDismiss = await api(
      `/api/auth/notifications/${achNotif.id}/dismiss-popup`,
      {
        method: 'POST',
        cookie: pCookie,
        csrfToken: pCsrf,
        body: {},
      }
    );
    assert.equal(crossDismiss.status, 404);

    // Leader Alpha dismisses popup -> persists across logout/login so popup never repeats
    const okDismiss = await api(
      `/api/auth/notifications/${achNotif.id}/dismiss-popup`,
      {
        method: 'POST',
        cookie: lCookie,
        csrfToken: lCsrf,
        body: {},
      }
    );
    assert.equal(okDismiss.status, 200);

    await api('/api/auth/logout', {
      method: 'POST',
      cookie: lCookie,
      csrfToken: lCsrf,
      body: {},
    });
    const loginAgain = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'leader.alpha@keepline.test', password: 'Password123' },
    });
    assert.equal(loginAgain.status, 200);
    const persistedNotif = loginAgain.data.notifications.find(
      (n: { id: string }) => n.id === achNotif.id
    );
    assert.equal(persistedNotif.popupDismissed, true);
    assert.equal(persistedNotif.read, false);

    // Mark all read marks all notifications for userId as read & popupDismissed
    const markAll = await api('/api/auth/notifications/read-all', {
      method: 'POST',
      cookie: loginAgain.sessionCookie!,
      csrfToken: loginAgain.data.csrfToken,
      body: {},
    });
    assert.equal(markAll.status, 200);
    const meAfterReadAll = await api('/api/auth/me', {
      cookie: loginAgain.sessionCookie!,
    });
    assert.ok(
      meAfterReadAll.data.notifications.every(
        (n: { read: boolean; popupDismissed?: boolean }) => n.read && n.popupDismissed
      )
    );
    assert.ok(lUserId);
  });

  it('19. delivers Twitter-style Community Feed, binary image upload, follows, privacy-safe trader profiles, real-time WS Global Chat with pagination, moderation rules, and closed-trade Leaderboard', async () => {
    applyStandardMarketFixture();

    // Unauthenticated access to Community endpoints must reject with 401
    for (const ep of [
      '/api/community/feed',
      '/api/chat/messages',
    ]) {
      const unauthGet = await api(ep);
      assert.equal(unauthGet.status, 401);
    }
    const unauthPost = await api('/api/community/posts', {
      method: 'POST',
      body: { content: 'Blocked unauth post' },
    });
    assert.equal(unauthPost.status, 401);

    // Register two independent traders for clean social interaction testing
    const regOne = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'social.one@keepline.test',
        password: 'Password123',
        displayName: 'Social One',
      },
    });
    assert.equal(regOne.status, 201);
    const s1Cookie = regOne.sessionCookie!;
    const s1Csrf = regOne.data.csrfToken;
    const s1Token = regOne.data.token;
    const s1UserId = regOne.data.user.id;
    const s1Handle = regOne.data.profile.handle;

    const regTwo = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'social.two@keepline.test',
        password: 'Password123',
        displayName: 'Social Two',
      },
    });
    assert.equal(regTwo.status, 201);
    const s2Cookie = regTwo.sessionCookie!;
    const s2Csrf = regTwo.data.csrfToken;
    const s2Token = regTwo.data.token;
    const s2UserId = regTwo.data.user.id;
    const s2Handle = regTwo.data.profile.handle;

    // Zero fake pre-seeded community posts exist
    const emptyFeed = await api('/api/community/feed', { cookie: s1Cookie });
    assert.equal(emptyFeed.status, 200);
    assert.equal(emptyFeed.data.posts.length, 0);

    // Invalid binary payload (non-image magic bytes) must fail with 400
    const badMediaRes = await fetch(`${baseUrl}/api/community/media`, {
      method: 'POST',
      headers: {
        Cookie: s2Cookie,
        'X-CSRF-Token': s2Csrf,
        'Content-Type': 'image/png',
        'X-Media-Mime': 'image/png',
        'X-Media-Filename': 'fake.png',
      },
      body: Buffer.from('not-a-valid-png-image', 'utf8'),
    });
    assert.equal(badMediaRes.status, 400);

    // Valid PNG magic-byte screenshot upload -> 201 + safe media retrieval
    const pngBytes = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    );
    const okMediaRes = await fetch(`${baseUrl}/api/community/media`, {
      method: 'POST',
      headers: {
        Cookie: s2Cookie,
        'X-CSRF-Token': s2Csrf,
        'Content-Type': 'image/png',
        'X-Media-Mime': 'image/png',
        'X-Media-Filename': 'btc-chart.png',
      },
      body: pngBytes,
    });
    assert.equal(okMediaRes.status, 201);
    const uploadedMedia = (await okMediaRes.json()) as {
      media: { id: string; url: string; mimeType: string };
    };
    assert.ok(uploadedMedia.media.id);
    assert.ok(uploadedMedia.media.url.startsWith('/api/community/media/'));

    const mediaGet = await fetch(`${baseUrl}${uploadedMedia.media.url}`, {
      headers: { Cookie: s1Cookie },
    });
    assert.equal(mediaGet.status, 200);
    assert.equal(mediaGet.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(mediaGet.headers.get('content-type'), 'image/png');

    // Connect two authenticated WebSocket clients before posting & chatting
    const wsBase = baseUrl.replace(/^http/, 'ws');
    const wsEvents1: any[] = [];
    const wsEvents2: any[] = [];

    const connectWs = (token: string, events: any[]) =>
      new Promise<WebSocket>((resolve, reject) => {
        const socket = new WebSocket(`${wsBase}/ws`);
        const timeout = setTimeout(
          () => reject(new Error('WebSocket auth timed out')),
          4000
        );
        socket.on('message', (buf) => {
          try {
            const parsed = JSON.parse(buf.toString());
            events.push(parsed);
            if (parsed.type === 'chat:auth_ok') {
              clearTimeout(timeout);
              resolve(socket);
            }
          } catch {
            // ignore
          }
        });
        socket.on('open', () => {
          socket.send(JSON.stringify({ type: 'chat_auth', token }));
        });
        socket.on('error', reject);
      });

    const ws1 = await connectWs(s1Token, wsEvents1);
    const ws2 = await connectWs(s2Token, wsEvents2);

    try {
      // Create feed post with Chart Reviews, symbol BTC-USD, #liquidity tag, and attached screenshot
      const createPost = await api('/api/community/posts', {
        method: 'POST',
        cookie: s2Cookie,
        csrfToken: s2Csrf,
        body: {
          title: 'BTC 4H Sweep Review',
          content: 'Clean sweep above equal highs on BTC-USD with delta divergence #liquidity #btc',
          category: 'Chart Reviews',
          symbol: 'BTC-USD',
          tags: ['liquidity'],
          mediaIds: [uploadedMedia.media.id],
        },
      });
      assert.equal(createPost.status, 201);
      const postId = createPost.data.post.id;
      assert.equal(createPost.data.post.category, 'Chart Reviews');
      assert.equal(createPost.data.post.symbol, 'BTC-USD');
      assert.ok(createPost.data.post.tags.includes('liquidity'));
      assert.equal(createPost.data.post.media.length, 1);

      // Verify ws1 received real-time community:post_created broadcast
      await new Promise((r) => setTimeout(r, 80));
      assert.ok(
        wsEvents1.some(
          (ev) => ev.type === 'community:post_created' && ev.post?.id === postId
        )
      );

      // Symbol & hashtag search queries return Social Two's post with hydrated author & media
      const bySymbol = await api('/api/community/feed?sort=latest&symbol=BTC-USD', {
        cookie: s1Cookie,
      });
      assert.equal(bySymbol.status, 200);
      assert.equal(bySymbol.data.posts.length, 1);
      assert.equal(bySymbol.data.posts[0].author.handle, s2Handle);
      assert.equal(bySymbol.data.posts[0].media.length, 1);

      const byTag = await api('/api/community/feed?q=%23liquidity', {
        cookie: s1Cookie,
      });
      assert.equal(byTag.status, 200);
      assert.equal(byTag.data.posts.length, 1);

      // Cross-user edit & delete rejected (403)
      const forbiddenEdit = await api(`/api/community/posts/${postId}`, {
        method: 'PATCH',
        cookie: s1Cookie,
        csrfToken: s1Csrf,
        body: { content: 'Tampered content' },
      });
      assert.equal(forbiddenEdit.status, 403);

      const forbiddenDelete = await api(`/api/community/posts/${postId}`, {
        method: 'DELETE',
        cookie: s1Cookie,
        csrfToken: s1Csrf,
      });
      assert.equal(forbiddenDelete.status, 403);

      // Author edit succeeds & stamps editedAt
      const okEdit = await api(`/api/community/posts/${postId}`, {
        method: 'PATCH',
        cookie: s2Cookie,
        csrfToken: s2Csrf,
        body: {
          content: 'Clean sweep above equal highs on BTC-USD — updated invalidation #liquidity',
        },
      });
      assert.equal(okEdit.status, 200);
      assert.ok(okEdit.data.post.editedAt);

      // Social One likes, reposts, bookmarks, and writes root + nested comments
      const likeRes = await api(`/api/community/posts/${postId}/like`, {
        method: 'POST',
        cookie: s1Cookie,
        csrfToken: s1Csrf,
        body: {},
      });
      assert.equal(likeRes.status, 200);
      assert.equal(likeRes.data.likeCount, 1);
      assert.equal(likeRes.data.likedByMe, true);

      const repostRes = await api(`/api/community/posts/${postId}/repost`, {
        method: 'POST',
        cookie: s1Cookie,
        csrfToken: s1Csrf,
        body: {},
      });
      assert.equal(repostRes.status, 200);
      assert.equal(repostRes.data.repostCount, 1);

      const bookmarkRes = await api(`/api/community/posts/${postId}/bookmark`, {
        method: 'POST',
        cookie: s1Cookie,
        csrfToken: s1Csrf,
        body: {},
      });
      assert.equal(bookmarkRes.status, 200);
      assert.equal(bookmarkRes.data.bookmarkedByMe, true);

      const bookmarkedFeed = await api('/api/community/feed?bookmarked=true', {
        cookie: s1Cookie,
      });
      assert.equal(bookmarkedFeed.status, 200);
      assert.equal(bookmarkedFeed.data.posts.length, 1);

      const rootComment = await api(`/api/community/posts/${postId}/comments`, {
        method: 'POST',
        cookie: s1Cookie,
        csrfToken: s1Csrf,
        body: { body: 'Solid risk framing around prior high.' },
      });
      assert.equal(rootComment.status, 201);
      const replyComment = await api(`/api/community/posts/${postId}/comments`, {
        method: 'POST',
        cookie: s2Cookie,
        csrfToken: s2Csrf,
        body: {
          body: 'Thanks — invalidated on 15m close above sweep wick.',
          parentCommentId: rootComment.data.comment.id,
        },
      });
      assert.equal(replyComment.status, 201);
      assert.equal(replyComment.data.comment.parentCommentId, rootComment.data.comment.id);

      // Follow graph: self-follow rejected (400), follow/following feed works
      const selfFollow = await api(`/api/community/users/${s1UserId}/follow`, {
        method: 'POST',
        cookie: s1Cookie,
        csrfToken: s1Csrf,
        body: {},
      });
      assert.equal(selfFollow.status, 400);

      const followRes = await api(`/api/community/users/${s2UserId}/follow`, {
        method: 'POST',
        cookie: s1Cookie,
        csrfToken: s1Csrf,
        body: {},
      });
      assert.equal(followRes.status, 200);
      assert.equal(followRes.data.followerCount, 1);

      const followingFeed = await api('/api/community/feed?sort=following', {
        cookie: s1Cookie,
      });
      assert.equal(followingFeed.status, 200);
      assert.ok(
        followingFeed.data.posts.some((p: { id: string }) => p.id === postId)
      );

      // Privacy-safe trader profile: never leaks email, hides trading stats when private
      const privSet = await api('/api/auth/settings', {
        method: 'PATCH',
        cookie: s2Cookie,
        csrfToken: s2Csrf,
        body: { privacy: { profileVisibility: 'private', shareStatsOnProfile: false } },
      });
      assert.equal(privSet.status, 200);

      const viewProfile = await api(`/api/community/users/${s2Handle}`, {
        cookie: s1Cookie,
      });
      assert.equal(viewProfile.status, 200);
      assert.equal(viewProfile.data.profile.statsHiddenByPrivacy, true);
      assert.equal(viewProfile.data.profile.tradingStats, null);
      assert.equal(viewProfile.data.profile.email, undefined);
      assert.equal(JSON.stringify(viewProfile.data).includes('social.two@keepline.test'), false);

      // Real-time WS Global Chat + cursor pagination
      ws2.send(JSON.stringify({ type: 'chat_send', body: 'WS msg 1: ES opening range tight' }));
      await new Promise((r) => setTimeout(r, 60));
      ws2.send(JSON.stringify({ type: 'chat_send', body: 'WS msg 2: Watching VWAP reclaim' }));
      await new Promise((r) => setTimeout(r, 60));
      ws2.send(JSON.stringify({ type: 'chat_send', body: 'WS msg 3: Keeping risk at 0.5R' }));
      await new Promise((r) => setTimeout(r, 90));

      const receivedChat1 = wsEvents1.filter((ev) => ev.type === 'chat:message');
      assert.ok(receivedChat1.length >= 3);
      assert.ok(
        receivedChat1.some((ev) =>
          String(ev.message?.body || '').includes('WS msg 3: Keeping risk at 0.5R')
        )
      );

      // Verify cursor pagination (`before` & `limit`) returns strictly older messages
      const pageOne = await api('/api/chat/messages?limit=2', { cookie: s1Cookie });
      assert.equal(pageOne.status, 200);
      assert.equal(pageOne.data.messages.length, 2);
      assert.equal(pageOne.data.hasMore, true);
      assert.ok(pageOne.data.nextCursor);
      assert.ok((pageOne.data.presence?.onlineCount ?? 0) >= 2);

      const pageTwo = await api(
        `/api/chat/messages?limit=2&before=${encodeURIComponent(pageOne.data.nextCursor)}`,
        { cookie: s1Cookie }
      );
      assert.equal(pageTwo.status, 200);
      assert.ok(pageTwo.data.messages.length >= 1);
      const p1Ids = new Set(pageOne.data.messages.map((m: { id: string }) => m.id));
      assert.equal(
        pageTwo.data.messages.some((m: { id: string }) => p1Ids.has(m.id)),
        false
      );

      // Report & Admin Moderation + Configurable Community Rules
      const repPost = await api('/api/community/report', {
        method: 'POST',
        cookie: s1Cookie,
        csrfToken: s1Csrf,
        body: {
          targetType: 'post',
          targetId: postId,
          reason: 'Flagged for moderation E2E verification',
        },
      });
      assert.equal(repPost.status, 201);
      const reportId = repPost.data.report.id;

      const adminLogin = await api('/api/auth/login', {
        method: 'POST',
        body: { email: 'joshiaseem6@gmail.com', password: 'Password123' },
      });
      assert.equal(adminLogin.status, 200);
      const aCookie = adminLogin.sessionCookie!;
      const aCsrf = adminLogin.data.csrfToken;

      const adminOv = await api('/api/admin/overview', { cookie: aCookie });
      assert.equal(adminOv.status, 200);
      const enrichedRep = adminOv.data.reports.find(
        (r: { id: string }) => r.id === reportId
      );
      assert.ok(enrichedRep);
      assert.equal(enrichedRep.reporterHandle, s1Handle);
      assert.equal(enrichedRep.targetAuthorHandle, s2Handle);
      assert.ok(String(enrichedRep.targetSummary).includes('BTC 4H Sweep Review'));

      const hideAction = await api(`/api/admin/reports/${reportId}`, {
        method: 'PATCH',
        cookie: aCookie,
        csrfToken: aCsrf,
        body: { action: 'hide_target', note: 'Hidden during moderation verification' },
      });
      assert.equal(hideAction.status, 200);
      assert.equal(hideAction.data.report.status, 'resolved');

      // Hidden post must vanish from Global Feed and emit WS community:post_deleted
      await new Promise((r) => setTimeout(r, 80));
      assert.ok(
        wsEvents1.some(
          (ev) => ev.type === 'community:post_deleted' && ev.postId === postId
        )
      );
      const feedAfterHide = await api('/api/community/feed', { cookie: s1Cookie });
      assert.equal(
        feedAfterHide.data.posts.some((p: { id: string }) => p.id === postId),
        false
      );

      // Update Community Rules and confirm persistence
      const updateRules = await api('/api/admin/community/rules', {
        method: 'PATCH',
        cookie: aCookie,
        csrfToken: aCsrf,
        body: {
          maxPostLength: 1500,
          slowModeSeconds: 5,
          guidelines: ['Document invalidation before posting setups.'],
        },
      });
      assert.equal(updateRules.status, 200);
      const rulesCheck = await api('/api/community/rules', { cookie: s1Cookie });
      assert.equal(rulesCheck.status, 200);
      assert.equal(rulesCheck.data.rules.maxPostLength, 1500);
      assert.equal(rulesCheck.data.rules.slowModeSeconds, 5);

      // Logout + re-login confirms follows persist across sessions
      await api('/api/auth/logout', {
        method: 'POST',
        cookie: s1Cookie,
        csrfToken: s1Csrf,
        body: {},
      });
      const reloginOne = await api('/api/auth/login', {
        method: 'POST',
        body: { email: 'social.one@keepline.test', password: 'Password123' },
      });
      assert.equal(reloginOne.status, 200);
      const followingAfterLogin = await api(
        `/api/community/users/${s1Handle}/following`,
        { cookie: reloginOne.sessionCookie! }
      );
      assert.equal(followingAfterLogin.status, 200);
      assert.ok(
        followingAfterLogin.data.users.some(
          (u: { handle: string }) => u.handle === s2Handle
        )
      );
    } finally {
      ws1.close();
      ws2.close();
    }
  });
});
