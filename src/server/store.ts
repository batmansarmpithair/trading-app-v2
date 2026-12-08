import fs from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseState } from './types.ts';
import {
  DEFAULT_COMMUNITY_RULES,
  DEFAULT_XP_RULES,
  INITIAL_INSTRUMENT_CATALOG,
  SEED_ACADEMY_CHALLENGES,
  SEED_ACHIEVEMENTS,
  SEED_CHANNELS,
  SEED_COURSES,
  SEED_LESSONS,
  createInitialSeedState,
} from './seed.ts';

let storeFilePath = path.resolve(process.cwd(), '.data', 'keepline-store.json');
let cachedState: DatabaseState | null = null;
let writeQueue: Promise<unknown> = Promise.resolve();

export function configureStorePath(customPath: string): void {
  const resolved = path.resolve(customPath);
  storeFilePath = resolved;
  cachedState = null;
}

export const SUPER_ADMIN_EMAILS = new Set([
  'joshiaseem6@gmail.com',
  'sojasnayak@gmail.com',
]);

async function ensureStoreLoaded(): Promise<DatabaseState> {
  if (cachedState) {
    return cachedState;
  }
  const dir = path.dirname(storeFilePath);
  await fs.mkdir(dir, { recursive: true });

  try {
    const raw = await fs.readFile(storeFilePath, 'utf8');
    const parsed = JSON.parse(raw) as DatabaseState;
    const defaults = createInitialSeedState();

    // Always start market instruments cleanly from catalog without preserving legacy fake candles
    const freshInstruments = INITIAL_INSTRUMENT_CATALOG.map((item) => ({
      ...item,
      candles: [],
    }));

    const needsSchemaV2Migration = (parsed.schemaVersion ?? 1) < 2;
    const needsSchemaV3Migration = (parsed.schemaVersion ?? 1) < 3;
    const needsSchemaV4Migration = (parsed.schemaVersion ?? 1) < 4;
    const needsSchemaV5Migration = (parsed.schemaVersion ?? 1) < 5;
    const needsSchemaV6Migration = (parsed.schemaVersion ?? 1) < 6;

    const mergedCourses =
      needsSchemaV2Migration || !parsed.courses?.length || parsed.courses.length < SEED_COURSES.length
        ? SEED_COURSES
        : parsed.courses;

    const mergedLessons =
      needsSchemaV2Migration || !parsed.lessons?.length || parsed.lessons.length < SEED_LESSONS.length
        ? SEED_LESSONS
        : parsed.lessons;

    const existingAchById = new Map((parsed.achievements ?? []).map((a) => [a.id, a]));
    const mergedAchievements = SEED_ACHIEVEMENTS.map((seedAch) => ({
      ...seedAch,
      ...(existingAchById.get(seedAch.id) ?? {}),
    }));
    for (const customAch of parsed.achievements ?? []) {
      if (!mergedAchievements.some((a) => a.id === customAch.id)) {
        mergedAchievements.push(customAch);
      }
    }

    // Deduplicate userAchievements strictly by (userId, achievementId)
    const seenUaKeys = new Set<string>();
    const dedupedUserAchievements = (parsed.userAchievements ?? []).filter((ua) => {
      const key = `${ua.userId}::${ua.achievementId}`;
      if (seenUaKeys.has(key)) return false;
      seenUaKeys.add(key);
      return true;
    });

    const migratedNotifications = (parsed.notifications ?? []).map((n) => {
      if (n.category) return n;
      if (n.title.startsWith('Achievement Unlocked:')) {
        return {
          ...n,
          category: 'achievement' as const,
          popupDismissed: n.popupDismissed ?? n.read,
        };
      }
      return n;
    });

    const mergedChannels =
      needsSchemaV2Migration || !parsed.channels?.length || parsed.channels.length < SEED_CHANNELS.length
        ? SEED_CHANNELS
        : parsed.channels;

    // Ensure designated super admins remain super_admin once emailVerified is true
    const migratedUsers = (parsed.users ?? []).map((u) => {
      if (u.emailVerified && SUPER_ADMIN_EMAILS.has(u.email.toLowerCase())) {
        return { ...u, role: 'super_admin' as const };
      }
      return u;
    });

    const migratedProfiles = (parsed.profiles ?? []).map((p) => ({
      ...p,
      profileVisibility: p.profileVisibility ?? 'public',
    }));

    const migratedSettings = (parsed.settings ?? []).map((s) => ({
      ...s,
      theme: s.theme ?? 'dark',
      accentColor: s.accentColor ?? 'gold',
      animationsEnabled: s.animationsEnabled ?? true,
      reducedMotion: s.reducedMotion ?? false,
      notifications: {
        emailNotifications: s.notifications?.emailNotifications ?? true,
        tradingNotifications: s.notifications?.tradingNotifications ?? true,
        achievementNotifications: s.notifications?.achievementNotifications ?? true,
        communityNotifications: s.notifications?.communityNotifications ?? true,
        securityAlerts: s.notifications?.securityAlerts ?? true,
      },
      privacy: {
        profileVisibility: s.privacy?.profileVisibility ?? 'public',
        showOnlineStatus: s.privacy?.showOnlineStatus ?? true,
        allowCommunityMentions: s.privacy?.allowCommunityMentions ?? true,
        shareStatsOnProfile: s.privacy?.shareStatsOnProfile ?? true,
      },
    }));

    const migratedChallenges = (parsed.emailVerificationChallenges ?? []).map((c) => ({
      ...c,
      challengeType: c.challengeType ?? ('email_verify' as const),
    }));

    const migratedPosts = (parsed.posts ?? [])
      .filter((p) => !p.userId.startsWith('system-'))
      .map((p) => ({
        ...p,
        repostUserIds: p.repostUserIds ?? [],
        bookmarkUserIds: p.bookmarkUserIds ?? [],
        tags: p.tags ?? [],
        mediaIds: p.mediaIds ?? [],
      }));

    cachedState = {
      ...defaults,
      ...parsed,
      schemaVersion: 6,
      users: migratedUsers,
      profiles: migratedProfiles,
      settings: migratedSettings,
      emailVerificationChallenges: migratedChallenges,
      courses: mergedCourses,
      lessons: mergedLessons,
      drills: parsed.drills?.length ? parsed.drills : defaults.drills,
      missions: parsed.missions?.length ? parsed.missions : defaults.missions,
      achievements: mergedAchievements,
      userAchievements: dedupedUserAchievements,
      notifications: migratedNotifications,
      channels: mergedChannels,
      posts: migratedPosts,
      communityMedia: parsed.communityMedia ?? [],
      communityFollows: parsed.communityFollows ?? [],
      communityRules: parsed.communityRules
        ? { ...DEFAULT_COMMUNITY_RULES, ...parsed.communityRules }
        : { ...DEFAULT_COMMUNITY_RULES },
      xpRules: parsed.xpRules ? { ...DEFAULT_XP_RULES, ...parsed.xpRules } : DEFAULT_XP_RULES,
      academyChallenges: parsed.academyChallenges?.length
        ? parsed.academyChallenges
        : SEED_ACADEMY_CHALLENGES,
      timedChallenges: parsed.timedChallenges ?? [],
      challengeClaims: parsed.challengeClaims ?? [],
      videoCourses: parsed.videoCourses ?? [],
      courseModules: parsed.courseModules ?? [],
      courseLessons: parsed.courseLessons ?? [],
      courseVideoAssets: parsed.courseVideoAssets ?? [],
      courseEnrollments: parsed.courseEnrollments ?? [],
      payments: parsed.payments ?? [],
      coursePurchases: parsed.coursePurchases ?? [],
      refunds: parsed.refunds ?? [],
      courseWaitlist: parsed.courseWaitlist ?? [],
      globalChatMessages: parsed.globalChatMessages ?? [],
      chatModerationActions: parsed.chatModerationActions ?? [],
      userBlocks: parsed.userBlocks ?? [],
      leaderboardSnapshots: parsed.leaderboardSnapshots ?? [],
      instruments: freshInstruments,
    };

    if (
      needsSchemaV2Migration ||
      needsSchemaV3Migration ||
      needsSchemaV4Migration ||
      needsSchemaV5Migration ||
      needsSchemaV6Migration
    ) {
      await persistAtomic(cachedState);
    }

    return cachedState;
  } catch (err: unknown) {
    const isMissing = (err as NodeJS.ErrnoException)?.code === 'ENOENT';
    if (!isMissing) {
      throw err;
    }
    const seeded = createInitialSeedState();
    cachedState = seeded;
    await persistAtomic(seeded);
    return seeded;
  }
}

async function persistAtomic(state: DatabaseState): Promise<void> {
  const dir = path.dirname(storeFilePath);
  await fs.mkdir(dir, { recursive: true });
  const tempPath = `${storeFilePath}.${process.pid}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(state, null, 2), 'utf8');
  await fs.rename(tempPath, storeFilePath);
}

export async function readState(): Promise<DatabaseState> {
  return ensureStoreLoaded();
}

export function updateState<T>(
  mutator: (draft: DatabaseState) => T | Promise<T>
): Promise<T> {
  const task = writeQueue.then(async () => {
    const state = await ensureStoreLoaded();
    const snapshot = structuredClone(state);
    const result = await mutator(snapshot);
    await persistAtomic(snapshot);
    cachedState = snapshot;
    return result;
  });

  writeQueue = task.catch(() => undefined);
  return task;
}

export function appendAuditLog(
  draft: DatabaseState,
  entry: { userId?: string; action: string; resource: string; details: string }
): void {
  draft.auditLogs.unshift({
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    userId: entry.userId,
    action: entry.action,
    resource: entry.resource,
    details: entry.details,
    createdAt: new Date().toISOString(),
  });
  if (draft.auditLogs.length > 1000) {
    draft.auditLogs.length = 1000;
  }
}
