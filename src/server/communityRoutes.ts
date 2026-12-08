import express, { Router } from 'express';
import {
  resolveCommunityMediaPath,
  saveCommunityMediaBuffer,
  validateCommunityImageUpload,
} from './communityMediaService.ts';
import {
  computeUserAchievementMetrics,
  grantXp,
  notifyUserNotifications,
  syncProgressionMetrics,
} from './progression.ts';
import { broadcastWsEvent, getOnlinePresenceSummary } from './realtimeHub.ts';
import {
  type AuthenticatedRequest,
  requireAuth,
  requireRole,
} from './security.ts';
import { appendAuditLog, readState, updateState } from './store.ts';
import type {
  CommunityCategory,
  CommunityComment,
  CommunityPost,
  DatabaseState,
  GlobalChatMessage,
  Notification,
} from './types.ts';

const VALID_CATEGORIES: CommunityCategory[] = [
  'Market Analysis',
  'Trade Ideas',
  'Chart Reviews',
  'Risk Management',
  'Education',
  'General Discussion',
];

const ALLOWED_CHAT_REACTIONS = new Set([
  'up',
  'fire',
  'insight',
  '👍',
  '🔥',
  '📈',
  '🚀',
  '🎯',
  '💡',
]);

// Server-side in-memory rate-limit & flood guard for global live chat
const chatRateBuckets = new Map<string, number[]>();
const lastChatByUser = new Map<string, { body: string; ts: number }>();

function extractHashtags(text: string, explicitTags?: unknown): string[] {
  const set = new Set<string>();
  const matches = text.match(/#[a-zA-Z0-9_]{2,24}/g) ?? [];
  for (const m of matches) {
    set.add(m.slice(1).toLowerCase());
  }
  if (Array.isArray(explicitTags)) {
    for (const t of explicitTags) {
      const clean = String(t || '')
        .replace(/^#/, '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .toLowerCase()
        .slice(0, 24);
      if (clean.length >= 2) set.add(clean);
    }
  }
  return Array.from(set).slice(0, 8);
}

function hydrateComment(
  state: DatabaseState,
  c: CommunityComment
) {
  const user = state.users.find((u) => u.id === c.userId);
  const profile = state.profiles.find((p) => p.userId === c.userId);
  return {
    ...c,
    authorDisplayName: profile?.displayName ?? c.authorHandle,
    authorHandle: profile?.handle ?? c.authorHandle,
    authorAvatarUrl: profile?.avatarUrl,
    authorVerified: Boolean(user?.emailVerified),
    authorRole: user?.role ?? 'member',
    authorLevel: profile?.level ?? 1,
  };
}

export function hydrateFeedPost(
  state: DatabaseState,
  post: CommunityPost,
  viewerUserId: string,
  blockedIds: Set<string> = new Set()
) {
  const authorUser = state.users.find((u) => u.id === post.userId);
  const authorProfile = state.profiles.find((p) => p.userId === post.userId);
  const likes = Array.from(new Set(post.likesUserIds ?? []));
  const reposts = Array.from(new Set(post.repostUserIds ?? []));
  const bookmarks = Array.from(new Set(post.bookmarkUserIds ?? []));

  const visibleComments = state.comments
    .filter(
      (c) => c.postId === post.id && !c.hidden && !blockedIds.has(c.userId)
    )
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .map((c) => hydrateComment(state, c));

  const media = (post.mediaIds ?? [])
    .map((id) => state.communityMedia.find((m) => m.id === id))
    .filter((m): m is NonNullable<typeof m> => Boolean(m))
    .map((m) => ({
      id: m.id,
      url: `/api/community/media/${encodeURIComponent(m.id)}`,
      mimeType: m.mimeType,
      originalName: m.originalName,
      sizeBytes: m.sizeBytes,
    }));

  const followingAuthor = state.communityFollows.some(
    (f) => f.followerId === viewerUserId && f.followingId === post.userId
  );

  return {
    ...post,
    content: post.body,
    category: post.category ?? 'General Discussion',
    tags: post.tags ?? [],
    mediaIds: post.mediaIds ?? [],
    media,
    likesUserIds: likes,
    repostUserIds: reposts,
    bookmarkUserIds: bookmarks,
    reactions: post.reactions ?? {},
    authorHandle: authorProfile?.handle ?? post.authorHandle,
    authorLevel: authorProfile?.level ?? post.authorLevel,
    author: {
      id: post.userId,
      displayName: authorProfile?.displayName ?? post.authorHandle,
      handle: authorProfile?.handle ?? post.authorHandle,
      avatarUrl: authorProfile?.avatarUrl,
      verified: Boolean(authorUser?.emailVerified),
      role: authorUser?.role ?? 'member',
      level: authorProfile?.level ?? post.authorLevel,
    },
    likeCount: likes.length,
    commentCount: visibleComments.length,
    repostCount: reposts.length,
    bookmarkCount: bookmarks.length,
    likedByMe: likes.includes(viewerUserId),
    repostedByMe: reposts.includes(viewerUserId),
    bookmarkedByMe: bookmarks.includes(viewerUserId),
    followingAuthor,
    comments: visibleComments,
  };
}

function hydrateChatMessage(state: DatabaseState, m: GlobalChatMessage) {
  const user = state.users.find((u) => u.id === m.userId);
  const profile = state.profiles.find((p) => p.userId === m.userId);
  return {
    ...m,
    authorHandle: profile?.handle ?? m.authorHandle,
    authorName: profile?.displayName ?? m.authorName,
    authorLevel: profile?.level ?? m.authorLevel,
    authorRole: user?.role ?? m.authorRole,
    avatarUrl: profile?.avatarUrl ?? m.avatarUrl,
    verified: user ? Boolean(user.emailVerified) : Boolean(m.verified),
  };
}

export async function createPersistedChatMessage(params: {
  userId: string;
  body: string;
  replyToId?: string;
}): Promise<
  | { error: string; status: number }
  | { message: GlobalChatMessage; unlockedAchievements: string[] }
> {
  const stateNow = await readState();
  const maxChatLen = stateNow.communityRules?.maxChatLength ?? 500;
  const slowModeSeconds = stateNow.communityRules?.slowModeSeconds ?? 0;

  const cleanBody = String(params.body || '').trim();
  if (cleanBody.length < 1 || cleanBody.length > maxChatLen) {
    return {
      error: `Chat message must be 1–${maxChatLen} characters.`,
      status: 400,
    };
  }

  const nowMs = Date.now();
  const history = (chatRateBuckets.get(params.userId) ?? []).filter(
    (t) => nowMs - t < 10_000
  );
  if (history.length >= 5) {
    return {
      error: 'Slow down—maximum 5 messages every 10 seconds.',
      status: 429,
    };
  }

  const lastMsg = lastChatByUser.get(params.userId);
  if (slowModeSeconds > 0 && lastMsg && nowMs - lastMsg.ts < slowModeSeconds * 1000) {
    const waitSec = Math.ceil((slowModeSeconds * 1000 - (nowMs - lastMsg.ts)) / 1000);
    return {
      error: `Slow mode active. Wait ${waitSec}s before sending another message.`,
      status: 429,
    };
  }

  if (
    lastMsg &&
    lastMsg.body.toLowerCase() === cleanBody.toLowerCase() &&
    nowMs - lastMsg.ts < 20_000
  ) {
    return { error: 'Duplicate spam message blocked.', status: 429 };
  }

  history.push(nowMs);
  chatRateBuckets.set(params.userId, history);
  lastChatByUser.set(params.userId, { body: cleanBody, ts: nowMs });

  const createdNotifs: Notification[] = [];
  const outcome = await updateState((draft) => {
    const user = draft.users.find((u) => u.id === params.userId);
    const profile = draft.profiles.find((p) => p.userId === params.userId);
    if (!user || !profile) {
      return { error: 'Account not found.', status: 404 };
    }
    if (user.status === 'suspended') {
      return { error: 'Suspended accounts cannot post in chat.', status: 403 };
    }
    if (user.mutedUntil && Date.parse(user.mutedUntil) > Date.now()) {
      return {
        error: `You are muted until ${new Date(user.mutedUntil).toLocaleString()}.`,
        status: 403,
      };
    }

    const msg: GlobalChatMessage = {
      id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: user.id,
      authorHandle: profile.handle,
      authorName: profile.displayName,
      authorLevel: profile.level,
      authorRole: user.role,
      avatarUrl: profile.avatarUrl,
      verified: Boolean(user.emailVerified),
      body: cleanBody,
      replyToId: params.replyToId || undefined,
      reactions: {},
      deleted: false,
      createdAt: new Date().toISOString(),
    };

    draft.globalChatMessages.push(msg);
    if (draft.globalChatMessages.length > 1000) {
      draft.globalChatMessages = draft.globalChatMessages.slice(-1000);
    }

    const unlocked = syncProgressionMetrics(draft, user.id, createdNotifs);
    return { message: msg, unlockedAchievements: unlocked };
  });

  if (!('error' in outcome)) {
    broadcastWsEvent(
      {
        type: 'chat:message',
        message: outcome.message,
      },
      { requireAuth: true }
    );
    notifyUserNotifications(params.userId, createdNotifs);
  }
  return outcome;
}

export function createCommunityRouter(): Router {
  const router = Router();

  // --- Missions, Verified Achievements, XP History ---
  router.get('/progression', requireAuth, async (req: AuthenticatedRequest, res) => {
    const userId = req.authUser!.id;
    const state = await updateState((draft) => {
      syncProgressionMetrics(draft, userId);
      return draft;
    });

    const userMissions = state.userMissions.filter((m) => m.userId === userId);
    const userAchievements = state.userAchievements.filter(
      (a) => a.userId === userId
    );
    const metrics = computeUserAchievementMetrics(state, userId);
    const xpHistory = state.xpTransactions
      .filter((x) => x.userId === userId)
      .slice(0, 60);

    res.json({
      missions: state.missions.map((m) => {
        const um = userMissions.find((u) => u.missionId === m.id);
        return {
          ...m,
          progress: um?.progress ?? 0,
          claimed: um?.claimed ?? false,
          claimedAt: um?.claimedAt,
        };
      }),
      achievements: state.achievements.map((a) => {
        const ua = userAchievements.find((u) => u.achievementId === a.id);
        const liveVal = Math.min(a.target, metrics[a.metricKey] ?? 0);
        return {
          ...a,
          progress: ua ? a.target : liveVal,
          unlocked: Boolean(ua),
          unlockedAt: ua?.unlockedAt,
        };
      }),
      xpHistory,
    });
  });

  router.post(
    '/progression/missions/:id/claim',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const missionId = String(req.params.id);
      const userId = req.authUser!.id;

      const outcome = await updateState((draft) => {
        const mission = draft.missions.find((m) => m.id === missionId);
        if (!mission) return { error: 'Mission not found.', status: 404 };

        syncProgressionMetrics(draft, userId);
        const um = draft.userMissions.find(
          (u) => u.userId === userId && u.missionId === missionId
        );
        if (!um || um.progress < mission.target) {
          return { error: 'Mission requirements are not met yet.', status: 400 };
        }
        if (um.claimed) {
          return { error: 'Mission reward already claimed.', status: 400 };
        }

        um.claimed = true;
        um.claimedAt = new Date().toISOString();
        const lvlResult = grantXp(
          draft,
          userId,
          mission.xpReward,
          'mission',
          `Mission completed: ${mission.title}`
        );
        const unlocked = syncProgressionMetrics(draft, userId);
        const profile = draft.profiles.find((p) => p.userId === userId);

        return {
          xpAwarded: mission.xpReward,
          leveledUp: lvlResult.leveledUp,
          profile,
          unlockedAchievements: unlocked,
        };
      });

      if ('error' in outcome) {
        return res.status(outcome.status ?? 400).json({ error: outcome.error });
      }
      res.json(outcome);
    }
  );

  // --- Live Real P&L Community Leaderboards (Strictly Closed Paper Trades) ---
  router.get('/leaderboards', requireAuth, async (req: AuthenticatedRequest, res) => {
    const rawCategory = String(req.query.category || 'risk_adjusted');
    const category = ['risk_adjusted', 'profit', 'return', 'consistency'].includes(rawCategory)
      ? rawCategory
      : 'risk_adjusted';
    const rawPeriod = String(req.query.period || 'all');
    const period = ['today', 'week', 'month', 'all'].includes(rawPeriod) ? rawPeriod : 'all';

    const now = new Date();
    let periodStartMs = 0;
    if (period === 'today') {
      periodStartMs = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
    } else if (period === 'week') {
      periodStartMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;
    } else if (period === 'month') {
      periodStartMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;
    }

    const state = await readState();
    let selfHiddenByPrivacy = false;
    let selfInsufficientTrades = false;

    const rows = state.users
      .filter(
        (u) =>
          u.status === 'active' &&
          !u.id.startsWith('system') &&
          !u.email.toLowerCase().endsWith('@system.local')
      )
      .map((u) => {
        const profile = state.profiles.find((p) => p.userId === u.id);
        const settings = state.settings.find((s) => s.userId === u.id);
        const account = state.accounts.find((a) => a.userId === u.id);
        if (!profile || !account) return null;

        const allClosed = state.positions.filter(
          (p) => p.userId === u.id && p.status === 'closed'
        );
        const periodClosed = allClosed.filter((p) => {
          const ts = p.closedAt ? Date.parse(p.closedAt) : 0;
          return ts >= periodStartMs;
        });

        const realizedPnl = Number(
          periodClosed.reduce((sum, p) => sum + (p.realizedPnl ?? 0), 0).toFixed(2)
        );
        const returnPct = Number(
          ((realizedPnl / Math.max(1, account.initialBalance)) * 100).toFixed(2)
        );
        const wins = periodClosed.filter((p) => (p.realizedPnl ?? 0) > 0).length;
        const winRate =
          periodClosed.length > 0
            ? Number(((wins / periodClosed.length) * 100).toFixed(1))
            : 0;

        let peak = account.initialBalance;
        let running = peak;
        let maxDrawdownPct = 0;
        for (const p of [...periodClosed].reverse()) {
          running += p.realizedPnl ?? 0;
          peak = Math.max(peak, running);
          const dd = peak > 0 ? ((peak - running) / peak) * 100 : 0;
          maxDrawdownPct = Math.max(maxDrawdownPct, dd);
        }

        const slProtected = state.orders.filter(
          (o) => o.userId === u.id && o.stopLoss !== undefined
        ).length;
        const totalOrders = state.orders.filter((o) => o.userId === u.id).length;
        const slDisciplinePct =
          totalOrders > 0 ? Math.round((slProtected / totalOrders) * 100) : 0;

        const disqualifiedReset = Boolean(account.disqualifiedFromLeaderboard);
        const eligibleTrading = periodClosed.length >= 1 && !disqualifiedReset;
        const riskAdjustedScore = Number(
          (
            returnPct * 0.6 +
            winRate * 0.15 +
            slDisciplinePct * 0.25 -
            maxDrawdownPct * 0.2
          ).toFixed(2)
        );
        const consistencyScore = Number(
          (winRate * 0.5 + slDisciplinePct * 0.5).toFixed(1)
        );

        const isPrivateProfile =
          profile.profileVisibility === 'private' ||
          settings?.privacy?.profileVisibility === 'private';
        const optedOut = !profile.privacyPublicLeaderboard || isPrivateProfile;
        const isSelf = u.id === req.authUser!.id;

        if (isSelf) {
          selfHiddenByPrivacy = optedOut;
          selfInsufficientTrades = periodClosed.length === 0;
        }

        return {
          userId: isSelf ? u.id : undefined,
          isSelf,
          optedOut,
          handle: profile.handle,
          displayName: profile.displayName,
          avatarUrl: profile.avatarUrl,
          verified: Boolean(u.emailVerified),
          role: u.role,
          accountType: 'Paper Trading' as const,
          period,
          tradesCount: periodClosed.length,
          winRate,
          realizedPnl,
          returnPct,
          maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
          slDisciplinePct,
          riskAdjustedScore,
          consistencyScore,
          eligibleTrading,
          disqualifiedReset,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .filter((r) => !r.optedOut);

    const sorted =
      category === 'profit'
        ? rows
            .filter((r) => r.eligibleTrading)
            .sort((a, b) => b.realizedPnl - a.realizedPnl)
        : category === 'return'
          ? rows
              .filter((r) => r.eligibleTrading)
              .sort((a, b) => b.returnPct - a.returnPct)
          : category === 'consistency'
            ? rows
                .filter((r) => r.eligibleTrading)
                .sort((a, b) => b.consistencyScore - a.consistencyScore)
            : rows
                .filter((r) => r.eligibleTrading)
                .sort((a, b) => b.riskAdjustedScore - a.riskAdjustedScore);

    res.json({
      category,
      period,
      accountType: 'Paper Trading',
      selfHiddenByPrivacy,
      selfInsufficientTrades,
      eligibilityNote:
        'Verified closed paper trades only (unrealized P&L excluded). Accounts that reset after losses are ineligible for profit rankings.',
      entries: sorted.slice(0, 30),
    });
  });

  // --- Community Rules ---
  router.get('/community/rules', requireAuth, async (_req, res) => {
    const state = await readState();
    res.json({ rules: state.communityRules });
  });

  // --- Community Chart/Image Upload & Authenticated Serving ---
  router.post(
    '/community/media',
    requireAuth,
    express.raw({ type: ['image/*', 'application/octet-stream'], limit: '16mb' }),
    async (req: AuthenticatedRequest, res) => {
      const state = await readState();
      if (!state.communityRules.allowImageUploads) {
        return res.status(403).json({
          error: 'Community image uploads are temporarily disabled by administrators.',
        });
      }
      if (
        req.authUser!.mutedUntil &&
        Date.parse(req.authUser!.mutedUntil) > Date.now()
      ) {
        return res.status(403).json({
          error: 'Muted accounts cannot upload community media.',
        });
      }

      const mimeType = String(
        req.headers['x-media-mime'] || req.headers['content-type'] || ''
      ).split(';')[0];
      const originalName = String(req.headers['x-media-filename'] || 'chart.png');
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

      const check = validateCommunityImageUpload({
        mimeType,
        originalName,
        buffer,
        maxImageMb: state.communityRules.maxImageMb,
      });
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }

      const assetId = `cmed-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const storageKey = await saveCommunityMediaBuffer({
        userId: req.authUser!.id,
        assetId,
        ext: check.ext,
        buffer,
      });

      const saved = await updateState((draft) => {
        const media = {
          id: assetId,
          userId: req.authUser!.id,
          originalName: originalName.slice(0, 120),
          mimeType: check.mimeType,
          sizeBytes: buffer.byteLength,
          storageKey,
          createdAt: new Date().toISOString(),
        };
        draft.communityMedia.unshift(media);
        return media;
      });

      res.status(201).json({
        media: {
          id: saved.id,
          url: `/api/community/media/${encodeURIComponent(saved.id)}`,
          mimeType: saved.mimeType,
          originalName: saved.originalName,
          sizeBytes: saved.sizeBytes,
        },
      });
    }
  );

  router.get(
    '/community/media/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const mediaId = String(req.params.id);
      const state = await readState();
      const asset = state.communityMedia.find((m) => m.id === mediaId);
      if (!asset) {
        return res.status(404).json({ error: 'Media asset not found.' });
      }
      const fullPath = resolveCommunityMediaPath(asset.storageKey);
      if (!fullPath) {
        return res.status(400).json({ error: 'Invalid media path.' });
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'");
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.type(asset.mimeType);
      res.sendFile(fullPath, (err) => {
        if (err && !res.headersSent) {
          res.status(404).json({ error: 'Media file not found on disk.' });
        }
      });
    }
  );

  // --- Global Feed (Twitter-Style Feed, Sorting, Search, Discovery, Filters) ---
  async function handleGetFeed(req: AuthenticatedRequest, res: express.Response) {
    const channelId = req.query.channelId ? String(req.query.channelId) : undefined;
    const category = req.query.category ? String(req.query.category).trim() : undefined;
    const symbol = req.query.symbol ? String(req.query.symbol).trim().toUpperCase() : undefined;
    const tag = req.query.tag
      ? String(req.query.tag).replace(/^#/, '').trim().toLowerCase()
      : undefined;
    const authorFilter = req.query.author
      ? String(req.query.author).replace(/^@/, '').trim().toLowerCase()
      : undefined;
    const bookmarkedOnly = String(req.query.bookmarked || '') === 'true';
    const q = String(req.query.q || '').trim().toLowerCase();
    const sort = String(req.query.sort || 'latest').toLowerCase();
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(5, Number(req.query.limit || 20)));

    const state = await readState();
    const viewerId = req.authUser!.id;
    const blockedIds = new Set(
      state.userBlocks
        .filter((b) => b.blockerUserId === viewerId)
        .map((b) => b.blockedUserId)
    );
    const followingIds = state.communityFollows
      .filter((f) => f.followerId === viewerId)
      .map((f) => f.followingId);
    const followingSet = new Set(followingIds);

    let posts = state.posts
      .filter(
        (p) =>
          !p.hidden &&
          !p.deletedAt &&
          !blockedIds.has(p.userId) &&
          (!channelId || p.channelId === channelId)
      )
      .map((p) => hydrateFeedPost(state, p, viewerId, blockedIds))
      .filter((p) => {
        if (category && category !== 'All' && p.category !== category) return false;
        if (symbol && (p.symbol || '').toUpperCase() !== symbol) return false;
        if (tag && !(p.tags ?? []).includes(tag)) return false;
        if (
          authorFilter &&
          p.userId.toLowerCase() !== authorFilter &&
          p.author.handle.toLowerCase() !== authorFilter
        ) {
          return false;
        }
        if (bookmarkedOnly && !p.bookmarkedByMe) return false;
        if (sort === 'following') {
          if (p.userId !== viewerId && !followingSet.has(p.userId)) return false;
        }
        if (!q) return true;
        const cleanQ = q.replace(/^[@#]/, '');
        return (
          p.title.toLowerCase().includes(q) ||
          p.body.toLowerCase().includes(q) ||
          (p.setupTag || '').toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q) ||
          (p.symbol || '').toLowerCase().includes(q) ||
          p.author.handle.toLowerCase().includes(cleanQ) ||
          p.author.displayName.toLowerCase().includes(q) ||
          (p.tags ?? []).some((t) => t.includes(cleanQ))
        );
      });

    const nowMs = Date.now();
    const window72hMs = 72 * 60 * 60 * 1000;

    if (sort === 'popular' || sort === 'top') {
      posts = posts.sort((a, b) => {
        const scoreA =
          a.likeCount * 2 + a.commentCount * 3 + a.repostCount * 3 + a.bookmarkCount;
        const scoreB =
          b.likeCount * 2 + b.commentCount * 3 + b.repostCount * 3 + b.bookmarkCount;
        return (
          (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) ||
          scoreB - scoreA ||
          Date.parse(b.createdAt) - Date.parse(a.createdAt)
        );
      });
    } else if (sort === 'discussed') {
      posts = posts.sort(
        (a, b) =>
          (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) ||
          b.commentCount - a.commentCount ||
          Date.parse(b.createdAt) - Date.parse(a.createdAt)
      );
    } else if (sort === 'trending') {
      posts = posts.sort((a, b) => {
        const recentScore = (post: typeof a) => {
          const ageMs = Math.max(0, nowMs - Date.parse(post.createdAt));
          const recentComments = post.comments.filter(
            (c) => nowMs - Date.parse(c.createdAt) <= window72hMs
          ).length;
          const engagement =
            post.likeCount * 2 + recentComments * 3 + post.repostCount * 3 + post.bookmarkCount;
          const recencyWeight = ageMs <= window72hMs ? 1.5 : 0.25;
          return engagement * recencyWeight;
        };
        return (
          recentScore(b) - recentScore(a) ||
          Date.parse(b.createdAt) - Date.parse(a.createdAt)
        );
      });
    } else {
      posts = posts.sort(
        (a, b) =>
          (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) ||
          Date.parse(b.createdAt) - Date.parse(a.createdAt)
      );
    }

    const total = posts.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const paged = posts.slice((page - 1) * limit, page * limit);

    res.json({
      channels: state.channels,
      posts: paged,
      rules: state.communityRules,
      followingIds,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasMore: page < totalPages,
        nextPage: page < totalPages ? page + 1 : null,
      },
    });
  }

  router.get('/community', requireAuth, handleGetFeed);
  router.get('/community/feed', requireAuth, handleGetFeed);

  router.post('/community/posts', requireAuth, async (req: AuthenticatedRequest, res) => {
    const channelIdRaw = String(req.body?.channelId ?? '').trim();
    const rawTitle = String(req.body?.title ?? '').trim();
    const body = String(req.body?.content ?? req.body?.body ?? '').trim();
    const setupTag = String(req.body?.setupTag ?? '').trim().slice(0, 32);
    const categoryRaw = String(req.body?.category ?? 'General Discussion').trim();
    const symbolRaw = String(req.body?.symbol ?? '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9.\-/]/g, '')
      .slice(0, 20);
    const mediaIdsRaw = Array.isArray(req.body?.mediaIds)
      ? req.body.mediaIds.map((x: unknown) => String(x))
      : [];

    const preState = await readState();
    const maxLen = preState.communityRules?.maxPostLength ?? 2000;
    const maxImages = preState.communityRules?.maxImagesPerPost ?? 4;

    if (body.length < 1 || body.length > maxLen) {
      return res.status(400).json({
        error: `Post content must be between 1 and ${maxLen} characters.`,
      });
    }
    if (rawTitle.length > 120) {
      return res.status(400).json({ error: 'Post title cannot exceed 120 characters.' });
    }
    if (mediaIdsRaw.length > maxImages) {
      return res.status(400).json({
        error: `Maximum ${maxImages} images allowed per post.`,
      });
    }

    const category: CommunityCategory = VALID_CATEGORIES.includes(
      categoryRaw as CommunityCategory
    )
      ? (categoryRaw as CommunityCategory)
      : 'General Discussion';
    const tags = extractHashtags(`${rawTitle} ${body}`, req.body?.tags);

    const createdNotifs: Notification[] = [];
    const outcome = await updateState((draft) => {
      const user = draft.users.find((u) => u.id === req.authUser!.id);
      const profile = draft.profiles.find((p) => p.userId === req.authUser!.id);
      if (!user || !profile) {
        return { error: 'Account not found.', status: 404 };
      }
      if (user.status === 'suspended') {
        return { error: 'Suspended accounts cannot publish posts.', status: 403 };
      }
      if (user.mutedUntil && Date.parse(user.mutedUntil) > Date.now()) {
        return {
          error: `You are muted until ${new Date(user.mutedUntil).toLocaleString()}.`,
          status: 403,
        };
      }

      const resolvedChannelId =
        channelIdRaw && draft.channels.some((c) => c.id === channelIdRaw)
          ? channelIdRaw
          : draft.channels[0]?.id ?? 'chn-general';

      if (channelIdRaw && !draft.channels.some((c) => c.id === channelIdRaw)) {
        return { error: 'Channel not found.', status: 404 };
      }

      const validMediaIds: string[] = [];
      for (const mid of mediaIdsRaw) {
        const media = draft.communityMedia.find((m) => m.id === mid);
        if (!media || media.userId !== user.id) {
          return { error: 'Invalid or unauthorized image attachment.', status: 400 };
        }
        if (!validMediaIds.includes(mid)) validMediaIds.push(mid);
      }

      const nowIso = new Date().toISOString();
      const post: CommunityPost = {
        id: `pst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        channelId: resolvedChannelId,
        userId: user.id,
        authorHandle: profile.handle,
        authorLevel: profile.level,
        title: rawTitle,
        body,
        setupTag: setupTag || category,
        category,
        symbol: symbolRaw || undefined,
        tags,
        mediaIds: validMediaIds,
        likesUserIds: [],
        repostUserIds: [],
        bookmarkUserIds: [],
        reactions: {},
        pinned: false,
        hidden: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      draft.posts.unshift(post);
      for (const mid of validMediaIds) {
        const media = draft.communityMedia.find((m) => m.id === mid);
        if (media) media.postId = post.id;
      }

      syncProgressionMetrics(draft, user.id, createdNotifs);
      return { post: hydrateFeedPost(draft, post, user.id) };
    });

    if ('error' in outcome) {
      return res.status(outcome.status ?? 400).json({ error: outcome.error });
    }

    broadcastWsEvent(
      { type: 'community:post_created', post: outcome.post },
      { requireAuth: true }
    );
    notifyUserNotifications(req.authUser!.id, createdNotifs);
    res.status(201).json({ post: outcome.post });
  });

  router.patch(
    '/community/posts/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const postId = String(req.params.id);
      const rawTitle =
        req.body?.title !== undefined ? String(req.body.title).trim() : undefined;
      const body =
        req.body?.content !== undefined || req.body?.body !== undefined
          ? String(req.body?.content ?? req.body?.body ?? '').trim()
          : undefined;
      const categoryRaw =
        req.body?.category !== undefined ? String(req.body.category).trim() : undefined;
      const symbolRaw =
        req.body?.symbol !== undefined
          ? String(req.body.symbol)
              .trim()
              .toUpperCase()
              .replace(/[^A-Z0-9.\-/]/g, '')
              .slice(0, 20)
          : undefined;

      const preState = await readState();
      const maxLen = preState.communityRules?.maxPostLength ?? 2000;
      if (body !== undefined && (body.length < 1 || body.length > maxLen)) {
        return res.status(400).json({
          error: `Post content must be between 1 and ${maxLen} characters.`,
        });
      }
      if (rawTitle !== undefined && rawTitle.length > 120) {
        return res.status(400).json({ error: 'Title cannot exceed 120 characters.' });
      }

      const outcome = await updateState((draft) => {
        const post = draft.posts.find((p) => p.id === postId && !p.hidden && !p.deletedAt);
        if (!post) return { error: 'Post not found.', status: 404 };
        if (post.userId !== req.authUser!.id) {
          return { error: 'Only the author can edit this post.', status: 403 };
        }
        if (rawTitle !== undefined) post.title = rawTitle;
        if (body !== undefined) post.body = body;
        if (categoryRaw !== undefined) {
          post.category = VALID_CATEGORIES.includes(categoryRaw as CommunityCategory)
            ? (categoryRaw as CommunityCategory)
            : 'General Discussion';
          post.setupTag = post.category;
        }
        if (symbolRaw !== undefined) {
          post.symbol = symbolRaw || undefined;
        }
        if (body !== undefined || req.body?.tags !== undefined) {
          post.tags = extractHashtags(`${post.title} ${post.body}`, req.body?.tags);
        }
        const nowIso = new Date().toISOString();
        post.editedAt = nowIso;
        post.updatedAt = nowIso;
        return { post: hydrateFeedPost(draft, post, req.authUser!.id) };
      });

      if ('error' in outcome) {
        return res.status(outcome.status ?? 400).json({ error: outcome.error });
      }

      broadcastWsEvent(
        { type: 'community:post_updated', post: outcome.post },
        { requireAuth: true }
      );
      res.json({ post: outcome.post });
    }
  );

  router.delete(
    '/community/posts/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const postId = String(req.params.id);
      const isMod = [
        'super_admin',
        'admin',
        'community_moderator',
        'moderator',
      ].includes(req.authUser!.role);

      const outcome = await updateState((draft) => {
        const post = draft.posts.find((p) => p.id === postId && !p.deletedAt);
        if (!post) return { error: 'Post not found.', status: 404 };
        if (post.userId !== req.authUser!.id && !isMod) {
          return { error: 'Not authorized to delete this post.', status: 403 };
        }
        const nowIso = new Date().toISOString();
        post.hidden = true;
        post.deletedAt = nowIso;
        post.updatedAt = nowIso;

        if (isMod && post.userId !== req.authUser!.id) {
          draft.chatModerationActions.unshift({
            id: `cmod-${Date.now()}`,
            postId: post.id,
            targetUserId: post.userId,
            moderatorId: req.authUser!.id,
            action: 'hide_post',
            reason: 'Post removed by moderator',
            createdAt: nowIso,
          });
          appendAuditLog(draft, {
            userId: req.authUser!.id,
            action: 'community_post_deleted_mod',
            resource: 'posts',
            details: `Moderator removed post ${post.id}`,
          });
        }
        return { ok: true, id: post.id };
      });

      if ('error' in outcome) {
        return res.status(outcome.status ?? 400).json({ error: outcome.error });
      }
      broadcastWsEvent(
        { type: 'community:post_deleted', postId },
        { requireAuth: true }
      );
      res.json({ ok: true, id: postId });
    }
  );

  router.post(
    '/community/posts/:id/like',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const postId = String(req.params.id);
      const authorNotifs: { userId: string; notifs: Notification[] } = {
        userId: '',
        notifs: [],
      };
      const updated = await updateState((draft) => {
        const post = draft.posts.find(
          (p) => p.id === postId && !p.hidden && !p.deletedAt
        );
        if (!post) return null;
        const set = new Set(post.likesUserIds);
        let liked = false;
        if (set.has(req.authUser!.id)) {
          set.delete(req.authUser!.id);
        } else {
          set.add(req.authUser!.id);
          liked = true;
        }
        post.likesUserIds = Array.from(set);
        authorNotifs.userId = post.userId;

        if (liked && post.userId !== req.authUser!.id) {
          const liker = draft.profiles.find((p) => p.userId === req.authUser!.id);
          const notif: Notification = {
            id: `not-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            userId: post.userId,
            title: 'Post Liked',
            body: `@${liker?.handle ?? 'trader'} liked your post.`,
            category: 'community',
            read: false,
            popupDismissed: true,
            createdAt: new Date().toISOString(),
          };
          draft.notifications.unshift(notif);
          authorNotifs.notifs.push(notif);
        }
        syncProgressionMetrics(draft, post.userId, authorNotifs.notifs);
        return {
          likesUserIds: post.likesUserIds,
          likeCount: post.likesUserIds.length,
          likedByMe: liked,
          repostUserIds: post.repostUserIds ?? [],
          repostCount: (post.repostUserIds ?? []).length,
          bookmarkCount: (post.bookmarkUserIds ?? []).length,
        };
      });

      if (!updated) return res.status(404).json({ error: 'Post not found.' });
      if (authorNotifs.userId && authorNotifs.notifs.length > 0) {
        notifyUserNotifications(authorNotifs.userId, authorNotifs.notifs);
      }
      broadcastWsEvent(
        {
          type: 'community:post_engagement',
          postId,
          likesUserIds: updated.likesUserIds,
          likeCount: updated.likeCount,
          repostUserIds: updated.repostUserIds,
          repostCount: updated.repostCount,
          bookmarkCount: updated.bookmarkCount,
        },
        { requireAuth: true }
      );
      res.json(updated);
    }
  );

  router.post(
    '/community/posts/:id/repost',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const postId = String(req.params.id);
      const authorNotifs: { userId: string; notifs: Notification[] } = {
        userId: '',
        notifs: [],
      };
      const updated = await updateState((draft) => {
        const post = draft.posts.find(
          (p) => p.id === postId && !p.hidden && !p.deletedAt
        );
        if (!post) return null;
        const set = new Set(post.repostUserIds ?? []);
        let reposted = false;
        if (set.has(req.authUser!.id)) {
          set.delete(req.authUser!.id);
        } else {
          set.add(req.authUser!.id);
          reposted = true;
        }
        post.repostUserIds = Array.from(set);
        authorNotifs.userId = post.userId;

        if (reposted && post.userId !== req.authUser!.id) {
          const reposter = draft.profiles.find((p) => p.userId === req.authUser!.id);
          const notif: Notification = {
            id: `not-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            userId: post.userId,
            title: 'Post Reposted',
            body: `@${reposter?.handle ?? 'trader'} reposted your post.`,
            category: 'community',
            read: false,
            popupDismissed: true,
            createdAt: new Date().toISOString(),
          };
          draft.notifications.unshift(notif);
          authorNotifs.notifs.push(notif);
        }

        return {
          repostUserIds: post.repostUserIds,
          repostCount: post.repostUserIds.length,
          repostedByMe: reposted,
          likesUserIds: post.likesUserIds,
          likeCount: post.likesUserIds.length,
          bookmarkCount: (post.bookmarkUserIds ?? []).length,
        };
      });

      if (!updated) return res.status(404).json({ error: 'Post not found.' });
      if (authorNotifs.userId && authorNotifs.notifs.length > 0) {
        notifyUserNotifications(authorNotifs.userId, authorNotifs.notifs);
      }
      broadcastWsEvent(
        {
          type: 'community:post_engagement',
          postId,
          likesUserIds: updated.likesUserIds,
          likeCount: updated.likeCount,
          repostUserIds: updated.repostUserIds,
          repostCount: updated.repostCount,
          bookmarkCount: updated.bookmarkCount,
        },
        { requireAuth: true }
      );
      res.json(updated);
    }
  );

  router.post(
    '/community/posts/:id/bookmark',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const postId = String(req.params.id);
      const updated = await updateState((draft) => {
        const post = draft.posts.find(
          (p) => p.id === postId && !p.hidden && !p.deletedAt
        );
        if (!post) return null;
        const set = new Set(post.bookmarkUserIds ?? []);
        let bookmarked = false;
        if (set.has(req.authUser!.id)) {
          set.delete(req.authUser!.id);
        } else {
          set.add(req.authUser!.id);
          bookmarked = true;
        }
        post.bookmarkUserIds = Array.from(set);
        return {
          bookmarked,
          bookmarkedByMe: bookmarked,
          bookmarkUserIds: post.bookmarkUserIds,
          bookmarkCount: post.bookmarkUserIds.length,
        };
      });

      if (!updated) return res.status(404).json({ error: 'Post not found.' });
      res.json(updated);
    }
  );

  router.post(
    '/community/posts/:id/react',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const postId = String(req.params.id);
      const reaction = String(req.body?.reaction || '').trim();
      if (!['helpful', 'insightful', 'disciplined'].includes(reaction)) {
        return res.status(400).json({ error: 'Unsupported reaction.' });
      }
      const updated = await updateState((draft) => {
        const post = draft.posts.find(
          (p) => p.id === postId && !p.hidden && !p.deletedAt
        );
        if (!post) return null;
        post.reactions = post.reactions ?? {};
        const set = new Set(post.reactions[reaction] ?? []);
        if (set.has(req.authUser!.id)) set.delete(req.authUser!.id);
        else set.add(req.authUser!.id);
        post.reactions[reaction] = Array.from(set);
        return post.reactions;
      });
      if (!updated) return res.status(404).json({ error: 'Post not found.' });
      res.json({ reactions: updated });
    }
  );

  router.post(
    '/community/posts/:id/comments',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const postId = String(req.params.id);
      const body = String(req.body?.content ?? req.body?.body ?? '').trim();
      const parentCommentId = req.body?.parentCommentId
        ? String(req.body.parentCommentId)
        : undefined;

      if (body.length < 1 || body.length > 1000) {
        return res
          .status(400)
          .json({ error: 'Comment must be 1–1000 characters.' });
      }

      const createdCommenterNotifs: Notification[] = [];
      const createdReplyNotifs: { userId: string; notifs: Notification[] } = {
        userId: '',
        notifs: [],
      };
      const outcome = await updateState((draft) => {
        const user = draft.users.find((u) => u.id === req.authUser!.id);
        const profile = draft.profiles.find((p) => p.userId === req.authUser!.id);
        if (!user || !profile) return { error: 'Account not found.', status: 404 };
        if (user.status === 'suspended') {
          return { error: 'Suspended accounts cannot comment.', status: 403 };
        }
        if (user.mutedUntil && Date.parse(user.mutedUntil) > Date.now()) {
          return { error: 'Muted accounts cannot comment.', status: 403 };
        }

        const post = draft.posts.find(
          (p) => p.id === postId && !p.hidden && !p.deletedAt
        );
        if (!post) return { error: 'Post not found.', status: 404 };

        if (parentCommentId) {
          const parentExists = draft.comments.some(
            (c) => c.id === parentCommentId && c.postId === postId && !c.hidden
          );
          if (!parentExists) {
            return { error: 'Parent comment not found.', status: 404 };
          }
        }

        const item: CommunityComment = {
          id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          postId,
          parentCommentId,
          userId: req.authUser!.id,
          authorHandle: profile.handle,
          body,
          hidden: false,
          createdAt: new Date().toISOString(),
        };
        draft.comments.push(item);

        if (post.userId !== req.authUser!.id && !post.userId.startsWith('system')) {
          const replyNotif: Notification = {
            id: `not-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            userId: post.userId,
            title: 'New Community Reply',
            body: `@${profile.handle} commented: "${body.slice(0, 60)}"`,
            category: 'community',
            read: false,
            popupDismissed: true,
            createdAt: new Date().toISOString(),
          };
          draft.notifications.unshift(replyNotif);
          createdReplyNotifs.userId = post.userId;
          createdReplyNotifs.notifs.push(replyNotif);
        }
        syncProgressionMetrics(draft, req.authUser!.id, createdCommenterNotifs);

        const commentCount = draft.comments.filter(
          (c) => c.postId === postId && !c.hidden
        ).length;
        return {
          comment: hydrateComment(draft, item),
          commentCount,
        };
      });

      if ('error' in outcome) {
        return res.status(outcome.status ?? 400).json({ error: outcome.error });
      }
      notifyUserNotifications(req.authUser!.id, createdCommenterNotifs);
      if (createdReplyNotifs.userId) {
        notifyUserNotifications(createdReplyNotifs.userId, createdReplyNotifs.notifs);
      }
      broadcastWsEvent(
        {
          type: 'community:comment_created',
          postId,
          comment: outcome.comment,
          commentCount: outcome.commentCount,
        },
        { requireAuth: true }
      );
      res.status(201).json({ comment: outcome.comment, commentCount: outcome.commentCount });
    }
  );

  router.delete(
    '/community/comments/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const commentId = String(req.params.id);
      const isMod = [
        'super_admin',
        'admin',
        'community_moderator',
        'moderator',
      ].includes(req.authUser!.role);

      const outcome = await updateState((draft) => {
        const c = draft.comments.find((x) => x.id === commentId && !x.hidden);
        if (!c) return { error: 'Comment not found.', status: 404 };
        if (c.userId !== req.authUser!.id && !isMod) {
          return { error: 'Not authorized to delete this comment.', status: 403 };
        }
        c.hidden = true;
        if (isMod && c.userId !== req.authUser!.id) {
          draft.chatModerationActions.unshift({
            id: `cmod-${Date.now()}`,
            commentId: c.id,
            targetUserId: c.userId,
            moderatorId: req.authUser!.id,
            action: 'hide_comment',
            reason: 'Comment removed by moderator',
            createdAt: new Date().toISOString(),
          });
        }
        const commentCount = draft.comments.filter(
          (x) => x.postId === c.postId && !x.hidden
        ).length;
        return { postId: c.postId, commentId: c.id, commentCount };
      });

      if ('error' in outcome) {
        return res.status(outcome.status ?? 400).json({ error: outcome.error });
      }
      broadcastWsEvent(
        {
          type: 'community:comment_deleted',
          postId: outcome.postId,
          commentId: outcome.commentId,
          commentCount: outcome.commentCount,
        },
        { requireAuth: true }
      );
      res.json({ ok: true });
    }
  );

  // --- Community Trader Profiles & Follow Graph ---
  function findUserByIdentifier(state: DatabaseState, rawIdentifier: string) {
    const clean = rawIdentifier.replace(/^@/, '').trim().toLowerCase();
    const byId = state.users.find((u) => u.id.toLowerCase() === clean);
    if (byId) return byId;
    const prof = state.profiles.find((p) => p.handle.toLowerCase() === clean);
    if (!prof) return undefined;
    return state.users.find((u) => u.id === prof.userId);
  }

  router.get(
    '/community/users/:identifier',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const state = await readState();
      const targetUser = findUserByIdentifier(state, String(req.params.identifier));
      if (!targetUser || targetUser.status === 'suspended') {
        return res.status(404).json({ error: 'Trader profile not found.' });
      }
      const profile = state.profiles.find((p) => p.userId === targetUser.id);
      const settings = state.settings.find((s) => s.userId === targetUser.id);
      const account = state.accounts.find((a) => a.userId === targetUser.id);
      if (!profile) {
        return res.status(404).json({ error: 'Trader profile not found.' });
      }

      const viewerId = req.authUser!.id;
      const isSelf = viewerId === targetUser.id;
      const visibility =
        settings?.privacy?.profileVisibility ?? profile.profileVisibility ?? 'public';
      const isPrivate = visibility === 'private';
      const shareStats = settings?.privacy?.shareStatsOnProfile ?? true;
      const canViewStats = isSelf || (!isPrivate && shareStats);

      const followerCount = state.communityFollows.filter(
        (f) => f.followingId === targetUser.id
      ).length;
      const followingCount = state.communityFollows.filter(
        (f) => f.followerId === targetUser.id
      ).length;
      const isFollowing = state.communityFollows.some(
        (f) => f.followerId === viewerId && f.followingId === targetUser.id
      );

      let tradingStats: {
        closedTrades: number;
        winRate: number;
        realizedPnl: number;
        returnPct: number;
        slDisciplinePct: number;
      } | null = null;

      if (canViewStats && account) {
        const closed = state.positions.filter(
          (p) => p.userId === targetUser.id && p.status === 'closed'
        );
        const wins = closed.filter((p) => (p.realizedPnl ?? 0) > 0).length;
        const realizedPnl = Number(
          closed.reduce((sum, p) => sum + (p.realizedPnl ?? 0), 0).toFixed(2)
        );
        const returnPct = Number(
          ((realizedPnl / Math.max(1, account.initialBalance)) * 100).toFixed(2)
        );
        const winRate =
          closed.length > 0 ? Number(((wins / closed.length) * 100).toFixed(1)) : 0;
        const slProtected = state.orders.filter(
          (o) => o.userId === targetUser.id && o.stopLoss !== undefined
        ).length;
        const totalOrders = state.orders.filter((o) => o.userId === targetUser.id).length;
        const slDisciplinePct =
          totalOrders > 0 ? Math.round((slProtected / totalOrders) * 100) : 0;
        tradingStats = {
          closedTrades: closed.length,
          winRate,
          realizedPnl,
          returnPct,
          slDisciplinePct,
        };
      }

      const blockedIds = new Set(
        state.userBlocks
          .filter((b) => b.blockerUserId === viewerId)
          .map((b) => b.blockedUserId)
      );

      const userPosts =
        isPrivate && !isSelf
          ? []
          : state.posts
              .filter(
                (p) => p.userId === targetUser.id && !p.hidden && !p.deletedAt
              )
              .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
              .slice(0, 30)
              .map((p) => hydrateFeedPost(state, p, viewerId, blockedIds));

      const totalPosts = state.posts.filter(
        (p) => p.userId === targetUser.id && !p.hidden && !p.deletedAt
      ).length;

      res.json({
        profile: {
          userId: targetUser.id,
          displayName: profile.displayName,
          handle: profile.handle,
          avatarUrl: profile.avatarUrl,
          bio: isPrivate && !isSelf ? '' : profile.bio,
          experienceLevel: profile.experienceLevel,
          level: profile.level,
          verified: Boolean(targetUser.emailVerified),
          role: targetUser.role,
          joinedAt: targetUser.createdAt,
          profileVisibility: visibility,
          isPrivate,
          isSelf,
          isFollowing,
          followerCount,
          followingCount,
          postCount: totalPosts,
          statsHiddenByPrivacy: !canViewStats,
          tradingStats,
        },
        posts: userPosts,
      });
    }
  );

  router.get(
    '/community/users/:identifier/followers',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const state = await readState();
      const targetUser = findUserByIdentifier(state, String(req.params.identifier));
      if (!targetUser) return res.status(404).json({ error: 'User not found.' });
      const viewerId = req.authUser!.id;
      const list = state.communityFollows
        .filter((f) => f.followingId === targetUser.id)
        .map((f) => {
          const u = state.users.find((x) => x.id === f.followerId && x.status === 'active');
          const p = state.profiles.find((x) => x.userId === f.followerId);
          if (!u || !p) return null;
          return {
            userId: u.id,
            displayName: p.displayName,
            handle: p.handle,
            avatarUrl: p.avatarUrl,
            verified: Boolean(u.emailVerified),
            bio: p.bio,
            isFollowing: state.communityFollows.some(
              (x) => x.followerId === viewerId && x.followingId === u.id
            ),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      res.json({ users: list });
    }
  );

  router.get(
    '/community/users/:identifier/following',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const state = await readState();
      const targetUser = findUserByIdentifier(state, String(req.params.identifier));
      if (!targetUser) return res.status(404).json({ error: 'User not found.' });
      const viewerId = req.authUser!.id;
      const list = state.communityFollows
        .filter((f) => f.followerId === targetUser.id)
        .map((f) => {
          const u = state.users.find((x) => x.id === f.followingId && x.status === 'active');
          const p = state.profiles.find((x) => x.userId === f.followingId);
          if (!u || !p) return null;
          return {
            userId: u.id,
            displayName: p.displayName,
            handle: p.handle,
            avatarUrl: p.avatarUrl,
            verified: Boolean(u.emailVerified),
            bio: p.bio,
            isFollowing: state.communityFollows.some(
              (x) => x.followerId === viewerId && x.followingId === u.id
            ),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      res.json({ users: list });
    }
  );

  router.post(
    '/community/users/:id/follow',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const targetId = String(req.params.id);
      const followerId = req.authUser!.id;
      if (targetId === followerId) {
        return res.status(400).json({ error: 'You cannot follow your own account.' });
      }

      const targetNotifs: Notification[] = [];
      const outcome = await updateState((draft) => {
        const target = draft.users.find((u) => u.id === targetId && u.status === 'active');
        if (!target) return { error: 'Trader account not found.', status: 404 };
        const exists = draft.communityFollows.some(
          (f) => f.followerId === followerId && f.followingId === targetId
        );
        if (!exists) {
          draft.communityFollows.push({
            followerId,
            followingId: targetId,
            createdAt: new Date().toISOString(),
          });
          const followerProfile = draft.profiles.find((p) => p.userId === followerId);
          const notif: Notification = {
            id: `not-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            userId: targetId,
            title: 'New Follower',
            body: `@${followerProfile?.handle ?? 'trader'} started following you.`,
            category: 'community',
            read: false,
            popupDismissed: true,
            createdAt: new Date().toISOString(),
          };
          draft.notifications.unshift(notif);
          targetNotifs.push(notif);
        }
        const followerCount = draft.communityFollows.filter(
          (f) => f.followingId === targetId
        ).length;
        const followingCount = draft.communityFollows.filter(
          (f) => f.followerId === followerId
        ).length;
        return { isFollowing: true, followerCount, followingCount };
      });

      if ('error' in outcome) {
        return res.status(outcome.status ?? 400).json({ error: outcome.error });
      }
      if (targetNotifs.length > 0) {
        notifyUserNotifications(targetId, targetNotifs);
      }
      broadcastWsEvent(
        {
          type: 'community:follow_updated',
          followerId,
          followingId: targetId,
          isFollowing: true,
          followerCount: outcome.followerCount,
        },
        { requireAuth: true }
      );
      res.json(outcome);
    }
  );

  router.delete(
    '/community/users/:id/follow',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const targetId = String(req.params.id);
      const followerId = req.authUser!.id;
      const outcome = await updateState((draft) => {
        draft.communityFollows = draft.communityFollows.filter(
          (f) => !(f.followerId === followerId && f.followingId === targetId)
        );
        const followerCount = draft.communityFollows.filter(
          (f) => f.followingId === targetId
        ).length;
        const followingCount = draft.communityFollows.filter(
          (f) => f.followerId === followerId
        ).length;
        return { isFollowing: false, followerCount, followingCount };
      });
      broadcastWsEvent(
        {
          type: 'community:follow_updated',
          followerId,
          followingId: targetId,
          isFollowing: false,
          followerCount: outcome.followerCount,
        },
        { requireAuth: true }
      );
      res.json(outcome);
    }
  );

  router.post('/community/report', requireAuth, async (req: AuthenticatedRequest, res) => {
    const targetType = req.body?.targetType;
    const targetId = String(req.body?.targetId ?? '');
    const reason = String(req.body?.reason ?? '').trim();
    if (
      !['post', 'comment', 'chat_message', 'user'].includes(targetType) ||
      reason.length < 4
    ) {
      return res.status(400).json({ error: 'Valid target and report reason required.' });
    }

    const report = await updateState((draft) => {
      const item = {
        id: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        reporterUserId: req.authUser!.id,
        targetType: targetType as 'post' | 'comment' | 'chat_message' | 'user',
        targetId,
        reason: reason.slice(0, 400),
        status: 'open' as const,
        createdAt: new Date().toISOString(),
      };
      draft.reports.unshift(item);
      appendAuditLog(draft, {
        userId: req.authUser!.id,
        action: 'content_reported',
        resource: 'reports',
        details: `Reported ${targetType} ${targetId}: ${reason.slice(0, 80)}`,
      });
      return item;
    });
    res.status(201).json({ report });
  });

  // --- Global Live Chat (Authenticated + Real-time WebSocket + Cursor Pagination + Moderation) ---
  router.get('/chat/messages', requireAuth, async (req: AuthenticatedRequest, res) => {
    const state = await readState();
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 50)));
    const before = req.query.before ? String(req.query.before) : undefined;

    const blockedIds = new Set(
      state.userBlocks
        .filter((b) => b.blockerUserId === req.authUser!.id)
        .map((b) => b.blockedUserId)
    );

    const eligible = state.globalChatMessages.filter(
      (m) => !m.deleted && !blockedIds.has(m.userId)
    );

    let endIndex = eligible.length;
    if (before) {
      const idx = eligible.findIndex((m) => m.id === before);
      if (idx !== -1) {
        endIndex = idx;
      } else {
        const beforeMs = Date.parse(before);
        if (Number.isFinite(beforeMs)) {
          endIndex = eligible.filter((m) => Date.parse(m.createdAt) < beforeMs).length;
        }
      }
    }

    const startIndex = Math.max(0, endIndex - limit);
    const slice = eligible
      .slice(startIndex, endIndex)
      .map((m) => hydrateChatMessage(state, m));

    const selfMutedUntil =
      req.authUser!.mutedUntil && Date.parse(req.authUser!.mutedUntil) > Date.now()
        ? req.authUser!.mutedUntil
        : undefined;

    res.json({
      messages: slice,
      hasMore: startIndex > 0,
      nextCursor: slice[0]?.id ?? null,
      presence: getOnlinePresenceSummary(),
      blockedUserIds: Array.from(blockedIds),
      rules: state.communityRules,
      selfMutedUntil,
    });
  });

  router.post('/chat/messages', requireAuth, async (req: AuthenticatedRequest, res) => {
    const body = String(req.body?.body ?? '');
    const replyToId = req.body?.replyToId ? String(req.body.replyToId) : undefined;
    const result = await createPersistedChatMessage({
      userId: req.authUser!.id,
      body,
      replyToId,
    });
    if ('error' in result) {
      return res.status(result.status).json({ error: result.error });
    }
    res.status(201).json(result);
  });

  router.patch(
    '/chat/messages/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const msgId = String(req.params.id);
      const body = String(req.body?.body ?? '').trim();
      const preState = await readState();
      const maxLen = preState.communityRules?.maxChatLength ?? 500;
      if (body.length < 1 || body.length > maxLen) {
        return res.status(400).json({
          error: `Chat message must be 1–${maxLen} characters.`,
        });
      }

      const outcome = await updateState((draft) => {
        const msg = draft.globalChatMessages.find((m) => m.id === msgId && !m.deleted);
        if (!msg) return { error: 'Message not found.', status: 404 };
        if (msg.userId !== req.authUser!.id) {
          return { error: 'Only the author can edit this message.', status: 403 };
        }
        msg.body = body;
        msg.editedAt = new Date().toISOString();
        return { message: hydrateChatMessage(draft, msg) };
      });
      if ('error' in outcome) {
        return res.status(outcome.status ?? 400).json({ error: outcome.error });
      }
      broadcastWsEvent(
        { type: 'chat:edited', message: outcome.message },
        { requireAuth: true }
      );
      res.json(outcome);
    }
  );

  router.post(
    '/chat/messages/:id/react',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const msgId = String(req.params.id);
      const reaction = String(req.body?.reaction || '').trim();
      if (!ALLOWED_CHAT_REACTIONS.has(reaction)) {
        return res.status(400).json({ error: 'Unsupported chat reaction.' });
      }
      const updated = await updateState((draft) => {
        const msg = draft.globalChatMessages.find((m) => m.id === msgId && !m.deleted);
        if (!msg) return null;
        const set = new Set(msg.reactions[reaction] ?? []);
        if (set.has(req.authUser!.id)) set.delete(req.authUser!.id);
        else set.add(req.authUser!.id);
        msg.reactions[reaction] = Array.from(set);
        return msg;
      });
      if (!updated) return res.status(404).json({ error: 'Message not found.' });
      broadcastWsEvent(
        { type: 'chat:reaction', messageId: updated.id, reactions: updated.reactions },
        { requireAuth: true }
      );
      res.json({ reactions: updated.reactions });
    }
  );

  router.delete(
    '/chat/messages/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const msgId = String(req.params.id);
      const isMod = ['super_admin', 'admin', 'community_moderator', 'moderator'].includes(
        req.authUser!.role
      );
      const outcome = await updateState((draft) => {
        const msg = draft.globalChatMessages.find((m) => m.id === msgId);
        if (!msg) return { error: 'Message not found.', status: 404 };
        if (msg.userId !== req.authUser!.id && !isMod) {
          return { error: 'Not authorized to delete this message.', status: 403 };
        }
        msg.deleted = true;
        msg.deletedBy = req.authUser!.id;
        if (isMod && msg.userId !== req.authUser!.id) {
          draft.chatModerationActions.unshift({
            id: `cmod-${Date.now()}`,
            messageId: msg.id,
            targetUserId: msg.userId,
            moderatorId: req.authUser!.id,
            action: 'delete_message',
            reason: 'Removed by moderator',
            createdAt: new Date().toISOString(),
          });
          appendAuditLog(draft, {
            userId: req.authUser!.id,
            action: 'chat_message_deleted_mod',
            resource: 'globalChatMessages',
            details: `Moderator deleted chat message ${msg.id}`,
          });
        }
        return { ok: true, id: msg.id };
      });
      if ('error' in outcome) {
        return res.status(outcome.status ?? 400).json({ error: outcome.error });
      }
      broadcastWsEvent({ type: 'chat:deleted', messageId: msgId }, { requireAuth: true });
      res.json({ ok: true });
    }
  );

  router.post('/chat/block', requireAuth, async (req: AuthenticatedRequest, res) => {
    const blockedUserId = String(req.body?.userId || '').trim();
    if (!blockedUserId || blockedUserId === req.authUser!.id) {
      return res.status(400).json({ error: 'Valid target user required.' });
    }
    await updateState((draft) => {
      const exists = draft.userBlocks.some(
        (b) => b.blockerUserId === req.authUser!.id && b.blockedUserId === blockedUserId
      );
      if (!exists) {
        draft.userBlocks.push({
          blockerUserId: req.authUser!.id,
          blockedUserId,
          createdAt: new Date().toISOString(),
        });
      }
    });
    res.json({ ok: true });
  });

  router.delete(
    '/chat/block/:userId',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const targetId = String(req.params.userId);
      await updateState((draft) => {
        draft.userBlocks = draft.userBlocks.filter(
          (b) => !(b.blockerUserId === req.authUser!.id && b.blockedUserId === targetId)
        );
      });
      res.json({ ok: true });
    }
  );

  router.post(
    '/admin/chat/mute',
    requireAuth,
    requireRole('super_admin', 'admin', 'community_moderator', 'moderator'),
    async (req: AuthenticatedRequest, res) => {
      const targetUserId = String(req.body?.userId || '').trim();
      const minutes = Math.min(10080, Math.max(0, Number(req.body?.minutes ?? 60)));
      const reason = String(req.body?.reason || 'Community policy violation').slice(0, 200);

      const updated = await updateState((draft) => {
        const user = draft.users.find((u) => u.id === targetUserId);
        if (!user) return null;
        if (minutes === 0) {
          user.mutedUntil = undefined;
          user.muteReason = undefined;
        } else {
          user.mutedUntil = new Date(Date.now() + minutes * 60_000).toISOString();
          user.muteReason = reason;
        }
        draft.chatModerationActions.unshift({
          id: `cmod-${Date.now()}`,
          targetUserId,
          moderatorId: req.authUser!.id,
          action: minutes === 0 ? 'unmute_user' : 'mute_user',
          reason,
          expiresAt: user.mutedUntil,
          createdAt: new Date().toISOString(),
        });
        appendAuditLog(draft, {
          userId: req.authUser!.id,
          action: minutes === 0 ? 'chat_user_unmuted' : 'chat_user_muted',
          resource: 'users',
          details: `${minutes === 0 ? 'Unmuted' : `Muted ${minutes}m`} user ${user.email}: ${reason}`,
        });
        return { mutedUntil: user.mutedUntil };
      });
      if (!updated) return res.status(404).json({ error: 'User not found.' });
      res.json(updated);
    }
  );

  return router;
}
