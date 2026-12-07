import { Router } from 'express';
import { getEmailProviderStatus, sendVerificationOtpEmail } from './emailService.ts';
import {
  notifyUserNotifications,
  recordLoginActivity,
  syncProgressionMetrics,
} from './progression.ts';
import {
  type AuthenticatedRequest,
  checkLoginLockout,
  clearFailedLoginAttempts,
  clearSessionCookie,
  createEmailAndIpRateLimiter,
  createRateLimiter,
  createWsTicket,
  decryptSensitiveValue,
  deriveSessionCsrfToken,
  encryptSensitiveValue,
  generateSixDigitOtp,
  generateToken,
  generateTotpSecret,
  hashEmailOtp,
  hashPassword,
  hashToken,
  logEvent,
  recordFailedLoginAttempt,
  requireAuth,
  setSessionCookie,
  validateEmail,
  validatePasswordStrength,
  validateSafeUrl,
  verifyEmailOtpHash,
  verifyPassword,
  verifyTotpCode,
} from './security.ts';
import {
  SUPER_ADMIN_EMAILS,
  appendAuditLog,
  readState,
  updateState,
} from './store.ts';
import type {
  DatabaseState,
  DeskWorkspacePreferences,
  Notification,
  ProfileVisibility,
} from './types.ts';

const authLimiter = createRateLimiter(15 * 60 * 1000, 40);
const otpSendLimiter = createEmailAndIpRateLimiter(15 * 60 * 1000, 60, 12);
const otpVerifyLimiter = createEmailAndIpRateLimiter(15 * 60 * 1000, 80, 20);

const OTP_EXPIRY_MS = 5 * 60 * 1000;
const OTP_EXPIRY_MINUTES = 5;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_SENDS_PER_HOUR = 6;

export function sanitizePublicStateForUser(state: DatabaseState, userId: string) {
  const user = state.users.find((u) => u.id === userId)!;
  const profile = state.profiles.find((p) => p.userId === userId)!;
  const settings = state.settings.find((s) => s.userId === userId)!;
  const account = state.accounts.find((a) => a.userId === userId)!;
  const sessions = state.sessions
    .filter((s) => s.userId === userId)
    .map((s) => ({
      id: s.id,
      userAgent: s.userAgent,
      rememberMe: s.rememberMe,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
      lastUsedAt: s.lastUsedAt,
    }));
  const userNotifs = state.notifications.filter((n) => n.userId === userId);
  const unreadNotifs = userNotifs.filter((n) => !n.read);
  const readNotifs = userNotifs.filter((n) => n.read);
  const notifications = [...unreadNotifs, ...readNotifs]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 35);

  return {
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
      emailVerified: user.emailVerified,
      emailVerifiedAt: user.emailVerifiedAt,
      mfaEnabled: Boolean(user.mfaEnabled),
      mutedUntil: user.mutedUntil,
      createdAt: user.createdAt,
    },
    profile,
    settings,
    account,
    sessions,
    notifications,
    canClaimFirstAdmin: false,
    adminPasscodeConfigured: false,
  };
}

function buildVerificationStatusPayload(state: DatabaseState, userId: string) {
  const user = state.users.find((u) => u.id === userId);
  const providerStatus = getEmailProviderStatus();
  if (!user) {
    return null;
  }

  const now = Date.now();
  const challengesForEmail = state.emailVerificationChallenges
    .filter((c) => c.userId === user.id && c.email === user.email)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const latest = challengesForEmail[0];
  const active = challengesForEmail.find(
    (c) => !c.consumedAt && !c.invalidatedAt && Date.parse(c.expiresAt) > now
  );

  const nextResendMs = latest ? Date.parse(latest.lastSentAt) + OTP_RESEND_COOLDOWN_MS : 0;
  const cooldownRemainingSec =
    nextResendMs > now ? Math.ceil((nextResendMs - now) / 1000) : 0;

  return {
    email: user.email,
    emailVerified: user.emailVerified,
    emailVerifiedAt: user.emailVerifiedAt ?? null,
    providerConfigured: providerStatus.configured,
    provider: providerStatus.provider,
    hasActiveChallenge: Boolean(active),
    expiresAt: active ? active.expiresAt : null,
    lastSentAt: latest ? latest.lastSentAt : null,
    nextResendAt: cooldownRemainingSec > 0 ? new Date(nextResendMs).toISOString() : null,
    cooldownRemainingSec,
    attemptsRemaining: active ? Math.max(0, active.maxAttempts - active.attempts) : 0,
  };
}

function initializeNewUserAccount(
  draft: DatabaseState,
  params: {
    userId: string;
    email: string;
    passwordHash: string;
    displayName: string;
    emailVerified: boolean;
    emailVerifiedAt?: string;
    nowIso: string;
  }
) {
  const { userId, email, passwordHash, displayName, emailVerified, emailVerifiedAt, nowIso } =
    params;
  const accountId = `acc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const todayKey = nowIso.slice(0, 10);

  const handleBase =
    displayName
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 12) || 'trader';
  let handle = `${handleBase}_${Math.floor(100 + Math.random() * 900)}`;
  while (draft.profiles.some((p) => p.handle.toLowerCase() === handle.toLowerCase())) {
    handle = `${handleBase}_${Math.floor(1000 + Math.random() * 9000)}`;
  }

  const isSuperAdmin = emailVerified && SUPER_ADMIN_EMAILS.has(email.toLowerCase());

  draft.users.push({
    id: userId,
    email,
    passwordHash,
    role: isSuperAdmin ? 'super_admin' : 'member',
    status: 'active',
    emailVerified,
    emailVerifiedAt,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  draft.profiles.push({
    userId,
    displayName,
    handle,
    bio: 'Paper-trading portfolio & quantitative discipline workspace.',
    experienceLevel: 'Foundational',
    level: 1,
    xp: 0,
    xpToNext: 250,
    learningStreakDays: 1,
    lastActivityDate: todayKey,
    loginDays: [todayKey],
    streakFreezeAvailable: 1,
    privacyPublicLeaderboard: true,
    profileVisibility: 'public',
  });

  draft.settings.push({
    userId,
    defaultRiskPct: 1.0,
    defaultOrderType: 'market',
    confirmBeforeOrder: false,
    ambientParticles: true,
    cursorParticles: true,
    particleDensity: 'medium',
    theme: 'dark',
    accentColor: 'gold',
    animationsEnabled: true,
    reducedMotion: false,
    notifications: {
      emailNotifications: true,
      tradingNotifications: true,
      achievementNotifications: true,
      communityNotifications: true,
      securityAlerts: true,
    },
    privacy: {
      profileVisibility: 'public',
      showOnlineStatus: true,
      allowCommunityMentions: true,
      shareStatsOnProfile: true,
    },
  });

  draft.accounts.push({
    id: accountId,
    userId,
    initialBalance: 10000,
    cashBalance: 10000,
    realizedPnl: 0,
    totalFeesPaid: 0,
    resetCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  draft.accountTransactions.push({
    id: `atx-${Date.now()}`,
    accountId,
    userId,
    type: 'initial_deposit',
    amount: 10000,
    balanceAfter: 10000,
    note: 'Initial virtual paper-trading allocation ($10,000)',
    createdAt: nowIso,
  });

  draft.watchlists.push({
    id: `wl-${Date.now()}`,
    userId,
    name: 'Core Watchlist',
    items: [
      { symbol: 'BTC-USD', sortOrder: 0, addedAt: nowIso },
      { symbol: 'ETH-USD', sortOrder: 1, addedAt: nowIso },
      { symbol: 'SOL-USD', sortOrder: 2, addedAt: nowIso },
      { symbol: 'NVDA', sortOrder: 3, addedAt: nowIso },
      { symbol: 'SPY', sortOrder: 4, addedAt: nowIso },
    ],
    createdAt: nowIso,
  });

  draft.strategies.push({
    id: `str-${Date.now()}`,
    userId,
    name: '4H Structure Pullback',
    description:
      'Wait for higher-timeframe BOS, enter on 15M pullback into EMA 20 discount with 1% fixed risk.',
    instruments: ['BTC-USD', 'ETH-USD', 'NVDA'],
    timeframe: '15M',
    indicators: ['EMA 20', 'RSI 14', 'VWAP'],
    entryRules: 'Price above EMA 20 with pullback holding prior swing support.',
    exitRules: 'Scale out at 2.0R target or close on structural break.',
    stopLossPct: 1.2,
    takeProfitPct: 2.6,
    riskPerTradePct: 1.0,
    version: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  draft.notifications.push({
    id: `not-${Date.now()}`,
    userId,
    title: 'Welcome to KEEPLINE',
    body: emailVerified
      ? 'Your $10,000 paper-trading account is active and email verified.'
      : 'Your $10,000 paper-trading account is active. Verify your email address to secure your account.',
    category: 'account',
    read: false,
    popupDismissed: true,
    createdAt: nowIso,
  });
}

export function createAuthRouter(): Router {
  const router = Router();

  // Registration: creates user (role='member'), profile, settings, $10,000 paper account & default watchlist
  router.post('/register', authLimiter, async (req, res) => {
    try {
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');
      const displayName = String(req.body?.displayName ?? '').trim();

      if (!validateEmail(email)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (displayName.length < 2 || displayName.length > 48) {
        return res.status(400).json({ error: 'Full name must be between 2 and 48 characters.' });
      }
      const pwErr = validatePasswordStrength(password);
      if (pwErr) {
        return res.status(400).json({ error: pwErr });
      }

      const passwordHash = await hashPassword(password);
      const rawSessionToken = generateToken();
      const sessionId = `ses-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const sessionTokenHash = hashToken(rawSessionToken);
      const rawCsrfToken = deriveSessionCsrfToken(sessionId, sessionTokenHash);
      const userId = `usr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const now = new Date();
      const nowIso = now.toISOString();
      const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

      const created = await updateState((draft) => {
        if (draft.users.some((u) => u.email === email)) {
          return { conflict: true as const };
        }

        initializeNewUserAccount(draft, {
          userId,
          email,
          passwordHash,
          displayName,
          emailVerified: false,
          nowIso,
        });

        draft.sessions.push({
          id: sessionId,
          userId,
          tokenHash: sessionTokenHash,
          csrfTokenHash: hashToken(rawCsrfToken),
          userAgent: String(req.headers['user-agent'] || 'Web Browser').slice(0, 120),
          rememberMe: false,
          createdAt: nowIso,
          expiresAt,
          lastUsedAt: nowIso,
        });

        syncProgressionMetrics(draft, userId);

        appendAuditLog(draft, {
          userId,
          action: 'user_registered',
          resource: 'users',
          details: `Account initialized for ${email} with $10,000 virtual capital`,
        });

        return { conflict: false as const, data: sanitizePublicStateForUser(draft, userId) };
      });

      if (created.conflict) {
        return res.status(409).json({ error: 'An account with that email already exists.' });
      }

      setSessionCookie(res, req, rawSessionToken, false);
      logEvent('info', 'auth_register_success', { userId });
      res.status(201).json({
        token: rawSessionToken,
        csrfToken: rawCsrfToken,
        wsTicket: createWsTicket(userId, sessionId),
        ...created.data,
      });
    } catch (err) {
      logEvent('error', 'auth_register_error', { error: String(err) });
      res.status(500).json({ error: 'Unable to create account right now.' });
    }
  });

  // Login with brute-force lockout protection + encrypted server-side TOTP MFA check
  router.post('/login', authLimiter, async (req, res) => {
    try {
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');
      const mfaCode = String(req.body?.mfaCode ?? '').trim();
      const rememberMe = Boolean(req.body?.rememberMe);

      if (!validateEmail(email) || !password) {
        return res.status(400).json({ error: 'Valid email and password are required.' });
      }

      const lockedSec = checkLoginLockout(email);
      if (lockedSec > 0) {
        return res.status(429).json({
          error: `Account temporarily locked after repeated failed attempts. Retry in ${lockedSec}s.`,
        });
      }

      const state = await readState();
      const user = state.users.find((u) => u.email === email);
      if (!user) {
        const nowLocked = recordFailedLoginAttempt(email);
        if (nowLocked) {
          return res.status(429).json({
            error: 'Too many failed sign-in attempts. Account temporarily locked for 5 minutes.',
          });
        }
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      if (user.status === 'suspended') {
        return res.status(403).json({ error: 'This account has been suspended.' });
      }

      const ok = await verifyPassword(password, user.passwordHash);
      if (!ok) {
        const nowLocked = recordFailedLoginAttempt(email);
        await updateState((draft) => {
          appendAuditLog(draft, {
            userId: user.id,
            action: nowLocked ? 'login_lockout' : 'login_failed',
            resource: 'sessions',
            details: nowLocked
              ? `Account locked for 5m after 5 consecutive failed logins (${email})`
              : `Failed login attempt for ${email}`,
          });
        });
        if (nowLocked) {
          return res.status(429).json({
            error: 'Too many failed sign-in attempts. Account temporarily locked for 5 minutes.',
          });
        }
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      if (user.mfaEnabled && user.mfaSecret) {
        if (!mfaCode) {
          return res.status(401).json({
            mfaRequired: true,
            error: 'Enter your 6-digit authenticator MFA code.',
          });
        }
        const decryptedSecret = decryptSensitiveValue(user.mfaSecret);
        if (!decryptedSecret || !verifyTotpCode(decryptedSecret, mfaCode)) {
          return res.status(401).json({
            mfaRequired: true,
            error: 'Invalid MFA authenticator code.',
          });
        }
      }

      clearFailedLoginAttempts(email);

      const rawSessionToken = generateToken();
      const sessionId = `ses-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const sessionTokenHash = hashToken(rawSessionToken);
      const rawCsrfToken = deriveSessionCsrfToken(sessionId, sessionTokenHash);
      const now = new Date();
      const ttlMs = (rememberMe ? 30 : 1) * 24 * 60 * 60 * 1000;
      const expiresAt = new Date(now.getTime() + ttlMs).toISOString();

      const payload = await updateState((draft) => {
        draft.sessions.push({
          id: sessionId,
          userId: user.id,
          tokenHash: sessionTokenHash,
          csrfTokenHash: hashToken(rawCsrfToken),
          userAgent: String(req.headers['user-agent'] || 'Web Browser').slice(0, 120),
          rememberMe,
          createdAt: now.toISOString(),
          expiresAt,
          lastUsedAt: now.toISOString(),
        });

        recordLoginActivity(draft, user.id);
        syncProgressionMetrics(draft, user.id);

        appendAuditLog(draft, {
          userId: user.id,
          action: 'login_success',
          resource: 'sessions',
          details: `Signed in (${rememberMe ? '30-day' : '24-hour'} session)`,
        });

        return sanitizePublicStateForUser(draft, user.id);
      });

      setSessionCookie(res, req, rawSessionToken, rememberMe);
      res.json({
        token: rawSessionToken,
        csrfToken: rawCsrfToken,
        wsTicket: createWsTicket(user.id, sessionId),
        ...payload,
      });
    } catch (err) {
      logEvent('error', 'auth_login_error', { error: String(err) });
      res.status(500).json({ error: 'Sign in failed. Please try again.' });
    }
  });

  // Current Authenticated Session
  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    let csrfToken = '';
    const state = await updateState((draft) => {
      const ses = draft.sessions.find((s) => s.id === req.authSessionId);
      if (ses) {
        csrfToken = deriveSessionCsrfToken(ses.id, ses.tokenHash);
        ses.csrfTokenHash = hashToken(csrfToken);
        ses.lastUsedAt = new Date().toISOString();
      }
      recordLoginActivity(draft, req.authUser!.id);
      syncProgressionMetrics(draft, req.authUser!.id);
      return draft;
    });
    res.json({
      csrfToken,
      wsTicket: req.authSessionId
        ? createWsTicket(req.authUser!.id, req.authSessionId)
        : undefined,
      ...sanitizePublicStateForUser(state, req.authUser!.id),
    });
  });

  // Rotate current session ID & token atomically
  router.post('/rotate', requireAuth, async (req: AuthenticatedRequest, res) => {
    const nextToken = generateToken();
    const nextSessionId = `ses-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nextTokenHash = hashToken(nextToken);
    const nextCsrf = deriveSessionCsrfToken(nextSessionId, nextTokenHash);
    const now = new Date();

    const rotated = await updateState((draft) => {
      const idx = draft.sessions.findIndex((s) => s.id === req.authSessionId);
      if (idx === -1) return null;
      const old = draft.sessions[idx];
      const ttlMs = (old.rememberMe ? 30 : 1) * 24 * 60 * 60 * 1000;
      const newSession = {
        id: nextSessionId,
        userId: old.userId,
        tokenHash: nextTokenHash,
        csrfTokenHash: hashToken(nextCsrf),
        userAgent: String(req.headers['user-agent'] || old.userAgent).slice(0, 120),
        rememberMe: old.rememberMe,
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
        lastUsedAt: now.toISOString(),
        rotatedFromId: old.id,
      };
      draft.sessions.splice(idx, 1, newSession);
      appendAuditLog(draft, {
        userId: old.userId,
        action: 'session_rotated',
        resource: 'sessions',
        details: `Rotated session ${old.id} -> ${newSession.id}`,
      });
      return {
        rememberMe: old.rememberMe,
        data: sanitizePublicStateForUser(draft, old.userId),
      };
    });

    if (!rotated) {
      return res.status(401).json({ error: 'Session not found.' });
    }

    setSessionCookie(res, req, nextToken, rotated.rememberMe);
    res.json({
      token: nextToken,
      csrfToken: nextCsrf,
      wsTicket: createWsTicket(req.authUser!.id, nextSessionId),
      ...rotated.data,
    });
  });

  // Logout current session
  router.post('/logout', requireAuth, async (req: AuthenticatedRequest, res) => {
    await updateState((draft) => {
      draft.sessions = draft.sessions.filter((s) => s.id !== req.authSessionId);
      appendAuditLog(draft, {
        userId: req.authUser!.id,
        action: 'logout',
        resource: 'sessions',
        details: 'User signed out',
      });
    });
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  // Revoke all other sessions except current
  router.post('/sessions/revoke-others', requireAuth, async (req: AuthenticatedRequest, res) => {
    const result = await updateState((draft) => {
      const before = draft.sessions.filter((s) => s.userId === req.authUser!.id).length;
      draft.sessions = draft.sessions.filter(
        (s) => s.userId !== req.authUser!.id || s.id === req.authSessionId
      );
      const after = draft.sessions.filter((s) => s.userId === req.authUser!.id).length;
      const revokedCount = Math.max(0, before - after);
      appendAuditLog(draft, {
        userId: req.authUser!.id,
        action: 'sessions_revoked_others',
        resource: 'sessions',
        details: `Signed out of ${revokedCount} other active session(s)`,
      });
      return {
        revokedCount,
        ...sanitizePublicStateForUser(draft, req.authUser!.id),
      };
    });
    res.json({ ok: true, ...result });
  });

  // Revoke another active session
  router.delete('/sessions/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const sessionId = String(req.params.id);
    const removed = await updateState((draft) => {
      const before = draft.sessions.length;
      draft.sessions = draft.sessions.filter(
        (s) => !(s.id === sessionId && s.userId === req.authUser!.id)
      );
      return draft.sessions.length < before;
    });
    if (!removed) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    res.json({ ok: true });
  });

  // --- Email Ownership Verification Lifecycle (Authenticated Users) ---

  router.get('/email-verification/status', requireAuth, async (req: AuthenticatedRequest, res) => {
    const state = await readState();
    const status = buildVerificationStatusPayload(state, req.authUser!.id);
    if (!status) {
      return res.status(404).json({ error: 'Account not found.' });
    }
    res.json(status);
  });

  router.post(
    '/email-verification/send',
    requireAuth,
    otpSendLimiter,
    async (req: AuthenticatedRequest, res) => {
      try {
        const state = await readState();
        const user = state.users.find((u) => u.id === req.authUser!.id);
        const profile = state.profiles.find((p) => p.userId === req.authUser!.id);
        if (!user) {
          return res.status(404).json({ error: 'Account not found.' });
        }
        if (user.emailVerified) {
          return res.status(400).json({ error: 'Your email address is already verified.' });
        }

        const now = Date.now();
        const userChallenges = state.emailVerificationChallenges
          .filter((c) => c.userId === user.id && c.email === user.email)
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

        const latest = userChallenges[0];
        if (latest) {
          const elapsedMs = now - Date.parse(latest.lastSentAt);
          if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
            const retryAfterSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000);
            return res.status(429).json({
              error: `Please wait ${retryAfterSec}s before requesting a new verification code.`,
              retryAfterSec,
            });
          }
        }

        const oneHourAgo = now - 60 * 60 * 1000;
        const recentSends = state.emailVerificationChallenges.filter(
          (c) => (c.userId === user.id || c.email === user.email) && Date.parse(c.createdAt) >= oneHourAgo
        ).length;
        if (recentSends >= OTP_MAX_SENDS_PER_HOUR) {
          return res.status(429).json({
            error: 'Hourly verification code limit reached. Please try again later.',
            retryAfterSec: 300,
          });
        }

        const challengeId = `evc-${now}-${Math.random().toString(36).slice(2, 8)}`;
        const otp = generateSixDigitOtp();
        const otpHash = hashEmailOtp(challengeId, user.id, user.email, otp, 'email_verify');
        const nowIso = new Date(now).toISOString();
        const expiresAt = new Date(now + OTP_EXPIRY_MS).toISOString();
        const nextResendAt = new Date(now + OTP_RESEND_COOLDOWN_MS).toISOString();

        const delivery = await sendVerificationOtpEmail({
          to: user.email,
          displayName: profile?.displayName || 'Trader',
          otp,
          expiresMinutes: OTP_EXPIRY_MINUTES,
        });

        if (!delivery.ok) {
          const statusCode = delivery.configured ? 502 : 503;
          return res.status(statusCode).json({
            error: delivery.error || 'Unable to send verification email.',
            providerConfigured: delivery.configured,
          });
        }

        await updateState((draft) => {
          // Invalidate any prior unconsumed challenges for this user
          for (const c of draft.emailVerificationChallenges) {
            if ((c.userId === user.id || c.email === user.email) && !c.consumedAt && !c.invalidatedAt) {
              c.invalidatedAt = nowIso;
            }
          }

          draft.emailVerificationChallenges.push({
            id: challengeId,
            userId: user.id,
            authSessionId: req.authSessionId,
            email: user.email,
            otpHash,
            challengeType: 'email_verify',
            requestedIp: String(req.ip || 'unknown').slice(0, 64),
            expiresAt,
            attempts: 0,
            maxAttempts: OTP_MAX_ATTEMPTS,
            createdAt: nowIso,
            lastSentAt: nowIso,
            sendCount: recentSends + 1,
          });

          // Trim historical challenges older than 7 days to keep store compact
          const cutoff = now - 7 * 24 * 60 * 60 * 1000;
          draft.emailVerificationChallenges = draft.emailVerificationChallenges.filter(
            (c) => Date.parse(c.createdAt) >= cutoff
          );

          appendAuditLog(draft, {
            userId: user.id,
            action: 'email_verification_otp_sent',
            resource: 'users',
            details: `Sent 6-digit verification code to ${user.email}`,
          });
        });

        res.json({
          ok: true,
          email: user.email,
          expiresAt,
          nextResendAt,
          cooldownRemainingSec: Math.ceil(OTP_RESEND_COOLDOWN_MS / 1000),
          attemptsRemaining: OTP_MAX_ATTEMPTS,
          providerConfigured: true,
          message: `Verification code sent to ${user.email}.`,
        });
      } catch (err) {
        logEvent('error', 'email_otp_send_error', { error: String(err) });
        res.status(500).json({ error: 'Failed to process verification code request.' });
      }
    }
  );

  router.post(
    '/email-verification/verify',
    requireAuth,
    otpVerifyLimiter,
    async (req: AuthenticatedRequest, res) => {
      const rawCode = String(req.body?.code ?? '').trim();
      if (!/^\d{6}$/.test(rawCode)) {
        return res.status(400).json({ error: 'Enter a valid 6-digit verification code.' });
      }

      const now = Date.now();
      const nowIso = new Date(now).toISOString();

      const createdNotifs: Notification[] = [];
      const outcome = await updateState((draft) => {
        const user = draft.users.find((u) => u.id === req.authUser!.id);
        if (!user) {
          return { status: 401, error: 'Account not found.' };
        }
        if (user.emailVerified) {
          return { status: 400, error: 'Email address is already verified.' };
        }

        const active = draft.emailVerificationChallenges
          .filter(
            (c) =>
              c.userId === user.id &&
              c.email === user.email &&
              !c.consumedAt &&
              !c.invalidatedAt
          )
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];

        if (!active) {
          return {
            status: 400,
            error: 'No active verification code found. Please request a new code.',
          };
        }

        if (Date.parse(active.expiresAt) <= now) {
          active.invalidatedAt = nowIso;
          return {
            status: 400,
            error: 'Verification code has expired. Please request a new code.',
            expired: true,
          };
        }

        if (active.attempts >= active.maxAttempts) {
          active.invalidatedAt = nowIso;
          return {
            status: 429,
            error: 'Maximum verification attempts exceeded. Please request a new code.',
            attemptsRemaining: 0,
          };
        }

        const matched = verifyEmailOtpHash(
          active.id,
          user.id,
          user.email,
          rawCode,
          active.otpHash,
          active.challengeType ?? 'email_verify'
        );

        if (!matched) {
          active.attempts += 1;
          const remaining = Math.max(0, active.maxAttempts - active.attempts);
          if (remaining === 0) {
            active.invalidatedAt = nowIso;
          }
          appendAuditLog(draft, {
            userId: user.id,
            action: 'email_verification_otp_failed',
            resource: 'users',
            details: `Incorrect verification code submitted (${remaining} attempt(s) remaining)`,
          });
          return {
            status: remaining === 0 ? 429 : 400,
            error:
              remaining === 0
                ? 'Too many incorrect attempts. This code has been invalidated; request a new code.'
                : `Invalid verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
            attemptsRemaining: remaining,
          };
        }

        // Mark verified and consume challenge
        active.consumedAt = nowIso;
        for (const c of draft.emailVerificationChallenges) {
          if (c.userId === user.id && c.id !== active.id && !c.consumedAt && !c.invalidatedAt) {
            c.invalidatedAt = nowIso;
          }
        }

        user.emailVerified = true;
        user.emailVerifiedAt = nowIso;
        user.updatedAt = nowIso;

        if (SUPER_ADMIN_EMAILS.has(user.email.toLowerCase())) {
          user.role = 'super_admin';
          appendAuditLog(draft, {
            userId: user.id,
            action: 'super_admin_provisioned',
            resource: 'users',
            details: `Designated super admin verified and activated via OTP: ${user.email}`,
          });
        } else {
          appendAuditLog(draft, {
            userId: user.id,
            action: 'email_verified',
            resource: 'users',
            details: `Email ownership verified via 6-digit OTP (${user.email})`,
          });
        }

        syncProgressionMetrics(draft, user.id, createdNotifs);

        return {
          status: 200,
          payload: {
            ok: true,
            emailVerified: true,
            emailVerifiedAt: nowIso,
            ...sanitizePublicStateForUser(draft, user.id),
          },
        };
      });

      if (outcome.status !== 200) {
        return res.status(outcome.status).json({
          error: outcome.error,
          attemptsRemaining: outcome.attemptsRemaining,
          expired: outcome.expired,
        });
      }

      notifyUserNotifications(req.authUser!.id, createdNotifs);
      res.json(outcome.payload);
    }
  );

  router.post(
    '/email-verification/change-email',
    requireAuth,
    authLimiter,
    async (req: AuthenticatedRequest, res) => {
      const nextEmail = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');

      if (!validateEmail(nextEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (!password) {
        return res.status(400).json({ error: 'Current password is required to change your email.' });
      }

      const passwordOk = await verifyPassword(password, req.authUser!.passwordHash);
      if (!passwordOk) {
        return res.status(401).json({ error: 'Current password is incorrect.' });
      }

      const nowIso = new Date().toISOString();
      const outcome = await updateState((draft) => {
        const user = draft.users.find((u) => u.id === req.authUser!.id);
        if (!user) {
          return { status: 404, error: 'Account not found.' };
        }
        if (user.email === nextEmail) {
          return { status: 400, error: 'New email matches your current email address.' };
        }
        if (draft.users.some((u) => u.id !== user.id && u.email === nextEmail)) {
          return { status: 409, error: 'An account with that email already exists.' };
        }

        const oldEmail = user.email;
        user.email = nextEmail;
        user.emailVerified = false;
        user.emailVerifiedAt = undefined;
        user.updatedAt = nowIso;

        for (const c of draft.emailVerificationChallenges) {
          if (c.userId === user.id && !c.consumedAt && !c.invalidatedAt) {
            c.invalidatedAt = nowIso;
          }
        }

        syncProgressionMetrics(draft, user.id);

        appendAuditLog(draft, {
          userId: user.id,
          action: 'email_changed',
          resource: 'users',
          details: `Registered email updated from ${oldEmail} to ${nextEmail} (re-verification required)`,
        });

        return {
          status: 200,
          payload: {
            ok: true,
            ...sanitizePublicStateForUser(draft, user.id),
          },
        };
      });

      if (outcome.status !== 200) {
        return res.status(outcome.status).json({ error: outcome.error });
      }

      res.json(outcome.payload);
    }
  );

  // MFA Setup (TOTP) - Password-protected enrollment flow & AES-256-GCM encrypted at rest
  router.post('/mfa/setup', requireAuth, async (req: AuthenticatedRequest, res) => {
    const password = String(req.body?.password ?? '');
    if (!password) {
      return res
        .status(400)
        .json({ error: 'Confirm your current password to begin two-factor enrollment.' });
    }
    const ok = await verifyPassword(password, req.authUser!.passwordHash);
    if (!ok) {
      return res.status(401).json({ error: 'Incorrect password.' });
    }

    const secret = generateTotpSecret();
    const encryptedSecret = encryptSensitiveValue(secret);

    await updateState((draft) => {
      const u = draft.users.find((x) => x.id === req.authUser!.id);
      if (u) {
        u.mfaSecret = encryptedSecret;
        u.updatedAt = new Date().toISOString();
      }
    });
    const label = encodeURIComponent(`Keepline:${req.authUser!.email}`);
    const otpauthUrl = `otpauth://totp/${label}?secret=${secret}&issuer=Keepline`;
    res.json({ secret, otpauthUrl });
  });

  router.post('/mfa/enable', requireAuth, async (req: AuthenticatedRequest, res) => {
    const code = String(req.body?.code ?? '').trim();
    const result = await updateState((draft) => {
      const u = draft.users.find((x) => x.id === req.authUser!.id);
      if (!u || !u.mfaSecret) {
        return { error: 'Run MFA setup first.', status: 400 };
      }
      const decryptedSecret = decryptSensitiveValue(u.mfaSecret);
      if (!decryptedSecret || !verifyTotpCode(decryptedSecret, code)) {
        return { error: 'Invalid 6-digit authenticator code.', status: 400 };
      }
      // Ensure stored secret is encrypted at rest
      if (!u.mfaSecret.startsWith('enc:v1:')) {
        u.mfaSecret = encryptSensitiveValue(decryptedSecret);
      }
      u.mfaEnabled = true;
      u.updatedAt = new Date().toISOString();
      appendAuditLog(draft, {
        userId: u.id,
        action: 'mfa_enabled',
        resource: 'users',
        details: 'Two-factor TOTP authenticator enabled',
      });
      return { ok: true };
    });
    if ('error' in result) {
      return res.status(result.status ?? 400).json({ error: result.error });
    }
    res.json({ ok: true, mfaEnabled: true });
  });

  router.post('/mfa/disable', requireAuth, async (req: AuthenticatedRequest, res) => {
    const password = String(req.body?.password ?? '');
    const ok = await verifyPassword(password, req.authUser!.passwordHash);
    if (!ok) {
      return res.status(401).json({ error: 'Incorrect password.' });
    }
    await updateState((draft) => {
      const u = draft.users.find((x) => x.id === req.authUser!.id);
      if (u) {
        u.mfaEnabled = false;
        u.mfaSecret = undefined;
        u.updatedAt = new Date().toISOString();
        appendAuditLog(draft, {
          userId: u.id,
          action: 'mfa_disabled',
          resource: 'users',
          details: 'Two-factor TOTP authenticator disabled',
        });
      }
    });
    res.json({ ok: true, mfaEnabled: false });
  });

  // Forgot password
  router.post('/forgot-password', authLimiter, async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    if (!validateEmail(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }

    const rawResetToken = generateToken();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    const issued = await updateState((draft) => {
      const user = draft.users.find((u) => u.email === email);
      if (!user) return false;
      draft.verificationTokens.push({
        id: `tok-${Date.now()}`,
        userId: user.id,
        type: 'password_reset',
        tokenHash: hashToken(rawResetToken),
        expiresAt,
      });
      appendAuditLog(draft, {
        userId: user.id,
        action: 'password_reset_requested',
        resource: 'users',
        details: 'Password reset token generated',
      });
      return true;
    });

    res.json({
      ok: true,
      message:
        'If an account exists for that email, a password reset token has been generated.',
      ...(issued ? { devResetToken: rawResetToken } : {}),
    });
  });

  // Reset password
  router.post('/reset-password', authLimiter, async (req, res) => {
    const rawToken = String(req.body?.token ?? '').trim();
    const newPassword = String(req.body?.newPassword ?? '');

    if (!rawToken) {
      return res.status(400).json({ error: 'Reset token is required.' });
    }
    const pwErr = validatePasswordStrength(newPassword);
    if (pwErr) {
      return res.status(400).json({ error: pwErr });
    }

    const tokenHash = hashToken(rawToken);
    const newHash = await hashPassword(newPassword);

    const result = await updateState((draft) => {
      const tok = draft.verificationTokens.find(
        (t) => t.tokenHash === tokenHash && t.type === 'password_reset' && !t.usedAt
      );
      if (!tok || new Date(tok.expiresAt).getTime() <= Date.now()) {
        return false;
      }
      tok.usedAt = new Date().toISOString();
      const user = draft.users.find((u) => u.id === tok.userId);
      if (!user) return false;
      user.passwordHash = newHash;
      user.updatedAt = new Date().toISOString();
      draft.sessions = draft.sessions.filter((s) => s.userId !== user.id);
      appendAuditLog(draft, {
        userId: user.id,
        action: 'password_reset_completed',
        resource: 'users',
        details: 'Password updated and prior sessions invalidated',
      });
      return true;
    });

    if (!result) {
      return res.status(400).json({ error: 'Reset token is invalid or expired.' });
    }
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  // Update account profile, appearance, notifications, privacy & deskWorkspace settings
  router.patch('/settings', requireAuth, async (req: AuthenticatedRequest, res) => {
    const userId = req.authUser!.id;
    const displayName =
      req.body?.displayName !== undefined
        ? String(req.body.displayName).trim()
        : undefined;
    const handle =
      req.body?.handle !== undefined
        ? String(req.body.handle).trim().toLowerCase()
        : undefined;
    const bio =
      req.body?.bio !== undefined ? String(req.body.bio).trim().slice(0, 240) : undefined;
    const rawAvatarUrl =
      req.body?.avatarUrl !== undefined ? String(req.body.avatarUrl).trim() : undefined;
    const experienceLevel = req.body?.experienceLevel;
    const privacyPublicLeaderboard = req.body?.privacyPublicLeaderboard;
    const profileVisibility = req.body?.profileVisibility as ProfileVisibility | undefined;
    const defaultRiskPct = req.body?.defaultRiskPct;
    const defaultOrderType = req.body?.defaultOrderType;
    const confirmBeforeOrder = req.body?.confirmBeforeOrder;
    const ambientParticles = req.body?.ambientParticles;
    const cursorParticles = req.body?.cursorParticles;
    const particleDensity = req.body?.particleDensity;
    const theme = req.body?.theme;
    const accentColor = req.body?.accentColor;
    const animationsEnabled = req.body?.animationsEnabled;
    const reducedMotion = req.body?.reducedMotion;
    const rawNotifications = req.body?.notifications as
      | Partial<NonNullable<DatabaseState['settings'][number]['notifications']>>
      | undefined;
    const rawPrivacy = req.body?.privacy as
      | Partial<NonNullable<DatabaseState['settings'][number]['privacy']>>
      | undefined;
    const rawWorkspace = req.body?.deskWorkspace as
      | Partial<DeskWorkspacePreferences>
      | undefined;

    if (displayName !== undefined && (displayName.length < 2 || displayName.length > 48)) {
      return res.status(400).json({ error: 'Display name must be 2–48 characters.' });
    }

    if (handle !== undefined && !/^[a-z0-9_]{3,24}$/.test(handle)) {
      return res.status(400).json({
        error: 'Username must be 3–24 characters using lowercase letters, numbers, or underscores.',
      });
    }

    let safeAvatarUrl: string | undefined;
    if (rawAvatarUrl !== undefined) {
      if (rawAvatarUrl === '') {
        safeAvatarUrl = '';
      } else {
        const validated = validateSafeUrl(rawAvatarUrl);
        if (!validated) {
          return res.status(400).json({
            error: 'Profile image URL must be a valid https:// URL or relative /assets/ path.',
          });
        }
        safeAvatarUrl = validated;
      }
    }

    const updated = await updateState((draft) => {
      const profile = draft.profiles.find((p) => p.userId === userId);
      const settings = draft.settings.find((s) => s.userId === userId);

      if (handle !== undefined) {
        const handleTaken = draft.profiles.some(
          (p) => p.userId !== userId && p.handle.toLowerCase() === handle
        );
        if (handleTaken) {
          return { conflictError: 'That username is already taken.' };
        }
      }

      const resolvedVisibility: ProfileVisibility | undefined =
        profileVisibility === 'public' ||
        profileVisibility === 'members' ||
        profileVisibility === 'private'
          ? profileVisibility
          : rawPrivacy?.profileVisibility === 'public' ||
              rawPrivacy?.profileVisibility === 'members' ||
              rawPrivacy?.profileVisibility === 'private'
            ? rawPrivacy.profileVisibility
            : undefined;

      if (profile) {
        if (displayName !== undefined) profile.displayName = displayName;
        if (handle !== undefined) profile.handle = handle;
        if (bio !== undefined) profile.bio = bio;
        if (safeAvatarUrl !== undefined) {
          profile.avatarUrl = safeAvatarUrl || undefined;
        }
        if (
          experienceLevel === 'Foundational' ||
          experienceLevel === 'Intermediate' ||
          experienceLevel === 'Advanced'
        ) {
          profile.experienceLevel = experienceLevel;
        }
        if (typeof privacyPublicLeaderboard === 'boolean') {
          profile.privacyPublicLeaderboard = privacyPublicLeaderboard;
        }
        if (resolvedVisibility) {
          profile.profileVisibility = resolvedVisibility;
        }
      }

      if (settings) {
        if (typeof defaultRiskPct === 'number' && defaultRiskPct >= 0.25 && defaultRiskPct <= 5) {
          settings.defaultRiskPct = defaultRiskPct;
        }
        if (
          defaultOrderType === 'market' ||
          defaultOrderType === 'limit' ||
          defaultOrderType === 'stop' ||
          defaultOrderType === 'stop_limit'
        ) {
          settings.defaultOrderType = defaultOrderType;
        }
        if (typeof confirmBeforeOrder === 'boolean') {
          settings.confirmBeforeOrder = confirmBeforeOrder;
        }
        if (typeof ambientParticles === 'boolean') {
          settings.ambientParticles = ambientParticles;
        }
        if (typeof cursorParticles === 'boolean') {
          settings.cursorParticles = cursorParticles;
        }
        if (
          particleDensity === 'low' ||
          particleDensity === 'medium' ||
          particleDensity === 'high'
        ) {
          settings.particleDensity = particleDensity;
        }
        if (theme === 'dark' || theme === 'light') {
          settings.theme = theme;
        }
        if (
          accentColor === 'gold' ||
          accentColor === 'terracotta' ||
          accentColor === 'emerald' ||
          accentColor === 'blue'
        ) {
          settings.accentColor = accentColor;
        }
        if (typeof animationsEnabled === 'boolean') {
          settings.animationsEnabled = animationsEnabled;
        }
        if (typeof reducedMotion === 'boolean') {
          settings.reducedMotion = reducedMotion;
        }
        if (rawNotifications && typeof rawNotifications === 'object') {
          const prev = settings.notifications ?? {
            emailNotifications: true,
            tradingNotifications: true,
            achievementNotifications: true,
            communityNotifications: true,
            securityAlerts: true,
          };
          settings.notifications = {
            emailNotifications:
              typeof rawNotifications.emailNotifications === 'boolean'
                ? rawNotifications.emailNotifications
                : prev.emailNotifications,
            tradingNotifications:
              typeof rawNotifications.tradingNotifications === 'boolean'
                ? rawNotifications.tradingNotifications
                : prev.tradingNotifications,
            achievementNotifications:
              typeof rawNotifications.achievementNotifications === 'boolean'
                ? rawNotifications.achievementNotifications
                : prev.achievementNotifications,
            communityNotifications:
              typeof rawNotifications.communityNotifications === 'boolean'
                ? rawNotifications.communityNotifications
                : prev.communityNotifications,
            securityAlerts:
              typeof rawNotifications.securityAlerts === 'boolean'
                ? rawNotifications.securityAlerts
                : prev.securityAlerts,
          };
        }
        if (rawPrivacy || resolvedVisibility) {
          const prev = settings.privacy ?? {
            profileVisibility: profile?.profileVisibility ?? 'public',
            showOnlineStatus: true,
            allowCommunityMentions: true,
            shareStatsOnProfile: true,
          };
          settings.privacy = {
            profileVisibility: resolvedVisibility ?? prev.profileVisibility,
            showOnlineStatus:
              typeof rawPrivacy?.showOnlineStatus === 'boolean'
                ? rawPrivacy.showOnlineStatus
                : prev.showOnlineStatus,
            allowCommunityMentions:
              typeof rawPrivacy?.allowCommunityMentions === 'boolean'
                ? rawPrivacy.allowCommunityMentions
                : prev.allowCommunityMentions,
            shareStatsOnProfile:
              typeof rawPrivacy?.shareStatsOnProfile === 'boolean'
                ? rawPrivacy.shareStatsOnProfile
                : prev.shareStatsOnProfile,
          };
        }
        if (rawWorkspace && typeof rawWorkspace === 'object') {
          const prev = settings.deskWorkspace;
          const nextMode =
            rawWorkspace.executionMode === 'compact' ||
            rawWorkspace.executionMode === 'expanded'
              ? rawWorkspace.executionMode
              : prev?.executionMode ?? 'expanded';
          const nextSideTab =
            rawWorkspace.sidePanelTab === 'watchlist' ||
            rawWorkspace.sidePanelTab === 'depth' ||
            rawWorkspace.sidePanelTab === 'alerts' ||
            rawWorkspace.sidePanelTab === 'info'
              ? rawWorkspace.sidePanelTab
              : prev?.sidePanelTab ?? 'watchlist';
          const nextChartType =
            rawWorkspace.chartType === 'candles' ||
            rawWorkspace.chartType === 'hollow' ||
            rawWorkspace.chartType === 'bars' ||
            rawWorkspace.chartType === 'line' ||
            rawWorkspace.chartType === 'area'
              ? rawWorkspace.chartType
              : prev?.chartType ?? 'candles';
          const nextSubPane =
            rawWorkspace.indicators?.subPane === 'none' ||
            rawWorkspace.indicators?.subPane === 'rsi' ||
            rawWorkspace.indicators?.subPane === 'macd'
              ? rawWorkspace.indicators.subPane
              : prev?.indicators?.subPane ?? 'rsi';

          const rawPos = rawWorkspace.executionPosition;
          const nextExecPos =
            rawPos &&
            typeof rawPos.x === 'number' &&
            typeof rawPos.y === 'number' &&
            Number.isFinite(rawPos.x) &&
            Number.isFinite(rawPos.y)
              ? {
                  x: Math.max(0, Math.min(4000, Math.round(rawPos.x))),
                  y: Math.max(0, Math.min(3000, Math.round(rawPos.y))),
                }
              : prev?.executionPosition;

          settings.deskWorkspace = {
            executionMode: nextMode,
            executionOpen:
              typeof rawWorkspace.executionOpen === 'boolean'
                ? rawWorkspace.executionOpen
                : prev?.executionOpen ?? true,
            executionCollapsed:
              typeof rawWorkspace.executionCollapsed === 'boolean'
                ? rawWorkspace.executionCollapsed
                : prev?.executionCollapsed ?? false,
            executionPosition: nextExecPos,
            sidePanelOpen:
              typeof rawWorkspace.sidePanelOpen === 'boolean'
                ? rawWorkspace.sidePanelOpen
                : prev?.sidePanelOpen ?? false,
            sidePanelTab: nextSideTab,
            bottomPanelCollapsed:
              typeof rawWorkspace.bottomPanelCollapsed === 'boolean'
                ? rawWorkspace.bottomPanelCollapsed
                : prev?.bottomPanelCollapsed ?? false,
            bottomPanelHeight:
              typeof rawWorkspace.bottomPanelHeight === 'number' &&
              Number.isFinite(rawWorkspace.bottomPanelHeight)
                ? Math.min(440, Math.max(130, Math.round(rawWorkspace.bottomPanelHeight)))
                : prev?.bottomPanelHeight ?? 200,
            chartType: nextChartType,
            indicators: {
              sma20: Boolean(
                rawWorkspace.indicators?.sma20 ?? prev?.indicators?.sma20 ?? true
              ),
              ema20: Boolean(
                rawWorkspace.indicators?.ema20 ?? prev?.indicators?.ema20 ?? true
              ),
              bb: Boolean(rawWorkspace.indicators?.bb ?? prev?.indicators?.bb ?? false),
              vwap: Boolean(
                rawWorkspace.indicators?.vwap ?? prev?.indicators?.vwap ?? false
              ),
              volume: Boolean(
                rawWorkspace.indicators?.volume ?? prev?.indicators?.volume ?? true
              ),
              subPane: nextSubPane,
            },
            chartSettings: {
              showGrid: Boolean(
                rawWorkspace.chartSettings?.showGrid ??
                  prev?.chartSettings?.showGrid ??
                  true
              ),
              autoScale: Boolean(
                rawWorkspace.chartSettings?.autoScale ??
                  prev?.chartSettings?.autoScale ??
                  true
              ),
              logScale: Boolean(
                rawWorkspace.chartSettings?.logScale ??
                  prev?.chartSettings?.logScale ??
                  false
              ),
              showPositionLines: Boolean(
                rawWorkspace.chartSettings?.showPositionLines ??
                  prev?.chartSettings?.showPositionLines ??
                  true
              ),
              showOrderLines: Boolean(
                rawWorkspace.chartSettings?.showOrderLines ??
                  prev?.chartSettings?.showOrderLines ??
                  true
              ),
            },
            visibleToolbarTools: {
              compare: Boolean(
                rawWorkspace.visibleToolbarTools?.compare ??
                  prev?.visibleToolbarTools?.compare ??
                  true
              ),
              indicators: Boolean(
                rawWorkspace.visibleToolbarTools?.indicators ??
                  prev?.visibleToolbarTools?.indicators ??
                  true
              ),
              drawings: Boolean(
                rawWorkspace.visibleToolbarTools?.drawings ??
                  prev?.visibleToolbarTools?.drawings ??
                  true
              ),
              alerts: Boolean(
                rawWorkspace.visibleToolbarTools?.alerts ??
                  prev?.visibleToolbarTools?.alerts ??
                  true
              ),
              undoRedo: Boolean(
                rawWorkspace.visibleToolbarTools?.undoRedo ??
                  prev?.visibleToolbarTools?.undoRedo ??
                  true
              ),
            },
            activeLayoutId:
              typeof rawWorkspace.activeLayoutId === 'string'
                ? rawWorkspace.activeLayoutId.slice(0, 48)
                : prev?.activeLayoutId,
            savedLayouts: Array.isArray(rawWorkspace.savedLayouts)
              ? rawWorkspace.savedLayouts.slice(0, 8)
              : prev?.savedLayouts,
          };
        }
      }

      syncProgressionMetrics(draft, userId);
      return { payload: sanitizePublicStateForUser(draft, userId) };
    });

    if ('conflictError' in updated) {
      return res.status(409).json({ error: updated.conflictError });
    }

    res.json(updated.payload);
  });

  // Change password while signed in -> auto-rotates current session and revokes all other sessions
  router.post('/change-password', requireAuth, async (req: AuthenticatedRequest, res) => {
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');

    const pwErr = validatePasswordStrength(newPassword);
    if (pwErr) {
      return res.status(400).json({ error: pwErr });
    }

    const ok = await verifyPassword(currentPassword, req.authUser!.passwordHash);
    if (!ok) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    const newHash = await hashPassword(newPassword);
    const nextToken = generateToken();
    const nextSessionId = `ses-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nextTokenHash = hashToken(nextToken);
    const nextCsrf = deriveSessionCsrfToken(nextSessionId, nextTokenHash);
    const now = new Date();

    const rotated = await updateState((draft) => {
      const u = draft.users.find((x) => x.id === req.authUser!.id);
      if (!u) return { rememberMe: false };
      u.passwordHash = newHash;
      u.updatedAt = now.toISOString();

      const currentSes = draft.sessions.find((s) => s.id === req.authSessionId);
      const rememberMe = currentSes?.rememberMe ?? false;
      const ttlMs = (rememberMe ? 30 : 1) * 24 * 60 * 60 * 1000;

      draft.sessions = [
        ...draft.sessions.filter((s) => s.userId !== u.id),
        {
          id: nextSessionId,
          userId: u.id,
          tokenHash: nextTokenHash,
          csrfTokenHash: hashToken(nextCsrf),
          userAgent: String(req.headers['user-agent'] || 'Web Browser').slice(0, 120),
          rememberMe,
          createdAt: now.toISOString(),
          expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
          lastUsedAt: now.toISOString(),
          rotatedFromId: req.authSessionId,
        },
      ];

      appendAuditLog(draft, {
        userId: u.id,
        action: 'password_changed_and_sessions_rotated',
        resource: 'users',
        details: 'Password updated, other sessions revoked, current session rotated',
      });
      return { rememberMe };
    });

    setSessionCookie(res, req, nextToken, rotated.rememberMe);
    res.json({ ok: true, token: nextToken, csrfToken: nextCsrf });
  });

  // Export authenticated user's personal data (JSON)
  router.get('/export', requireAuth, async (req: AuthenticatedRequest, res) => {
    const userId = req.authUser!.id;
    const state = await readState();
    const sanitized = sanitizePublicStateForUser(state, userId);

    const exportBundle = {
      exportedAt: new Date().toISOString(),
      account: sanitized.user,
      profile: sanitized.profile,
      settings: sanitized.settings,
      paperAccount: sanitized.account,
      accountTransactions: state.accountTransactions.filter((t) => t.userId === userId),
      orders: state.orders.filter((o) => o.userId === userId),
      positions: state.positions.filter((p) => p.userId === userId),
      trades: state.trades.filter((t) => t.userId === userId),
      journalEntries: state.journalEntries.filter((j) => j.userId === userId),
      strategies: state.strategies.filter((s) => s.userId === userId),
      backtests: state.backtests.filter((b) => b.userId === userId),
      watchlists: state.watchlists.filter((w) => w.userId === userId),
      securityAuditEvents: state.auditLogs
        .filter((a) => a.userId === userId)
        .slice(0, 100),
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="keepline-export-${userId}.json"`
    );
    res.send(JSON.stringify(exportBundle, null, 2));
  });

  // Delete authenticated user's account
  router.delete('/account', requireAuth, async (req: AuthenticatedRequest, res) => {
    const password = String(req.body?.password ?? '');
    const confirmation = String(req.body?.confirmation ?? '').trim();

    if (confirmation !== 'DELETE') {
      return res.status(400).json({ error: 'Type DELETE to confirm permanent account deletion.' });
    }
    if (!password) {
      return res.status(400).json({ error: 'Password is required to delete your account.' });
    }

    const ok = await verifyPassword(password, req.authUser!.passwordHash);
    if (!ok) {
      return res.status(401).json({ error: 'Incorrect password.' });
    }

    const userId = req.authUser!.id;
    const email = req.authUser!.email;

    await updateState((draft) => {
      draft.users = draft.users.filter((u) => u.id !== userId);
      draft.sessions = draft.sessions.filter((s) => s.userId !== userId);
      draft.verificationTokens = draft.verificationTokens.filter((t) => t.userId !== userId);
      draft.emailVerificationChallenges = draft.emailVerificationChallenges.filter(
        (c) => c.userId !== userId
      );
      draft.profiles = draft.profiles.filter((p) => p.userId !== userId);
      draft.settings = draft.settings.filter((s) => s.userId !== userId);
      draft.accounts = draft.accounts.filter((a) => a.userId !== userId);
      draft.accountTransactions = draft.accountTransactions.filter((t) => t.userId !== userId);
      draft.watchlists = draft.watchlists.filter((w) => w.userId !== userId);
      draft.priceAlerts = draft.priceAlerts.filter((a) => a.userId !== userId);
      draft.drawings = draft.drawings.filter((d) => d.userId !== userId);
      draft.notifications = draft.notifications.filter((n) => n.userId !== userId);
      draft.userBlocks = draft.userBlocks.filter(
        (b) => b.blockerUserId !== userId && b.blockedUserId !== userId
      );
      appendAuditLog(draft, {
        action: 'account_deleted',
        resource: 'users',
        details: `Account deleted by user (${email})`,
      });
    });

    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  // Mark notification read
  router.post('/notifications/:id/read', requireAuth, async (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const found = await updateState((draft) => {
      const n = draft.notifications.find(
        (item) => item.id === id && item.userId === req.authUser!.id
      );
      if (!n) return false;
      n.read = true;
      n.popupDismissed = true;
      return true;
    });
    if (!found) {
      return res.status(404).json({ error: 'Notification not found.' });
    }
    res.json({ ok: true });
  });

  // Dismiss achievement popup without deleting bell record
  router.post(
    '/notifications/:id/dismiss-popup',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const id = String(req.params.id);
      const found = await updateState((draft) => {
        const n = draft.notifications.find(
          (item) => item.id === id && item.userId === req.authUser!.id
        );
        if (!n) return false;
        n.popupDismissed = true;
        return true;
      });
      if (!found) {
        return res.status(404).json({ error: 'Notification not found.' });
      }
      res.json({ ok: true });
    }
  );

  // Mark all notifications read
  router.post('/notifications/read-all', requireAuth, async (req: AuthenticatedRequest, res) => {
    await updateState((draft) => {
      for (const n of draft.notifications) {
        if (n.userId === req.authUser!.id) {
          n.read = true;
          n.popupDismissed = true;
        }
      }
    });
    res.json({ ok: true });
  });

  return router;
}
