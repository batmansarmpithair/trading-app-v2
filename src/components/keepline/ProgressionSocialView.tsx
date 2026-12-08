import React, { useEffect, useState } from 'react';
import { ShieldCheck, Users } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../lib/apiClient';
import { CommunityLeaderboard } from './community/CommunityLeaderboard';
import { GlobalChatPanel } from './community/GlobalChatPanel';
import { GlobalFeedView } from './community/GlobalFeedView';
import { TraderAvatar, formatRelativeTime } from './community/TraderAvatar';
import { TraderProfileModal } from './community/TraderProfileModal';
import type { LiveChatWsEvent, TraderProfileResponse } from './community/types';

export type { LiveChatWsEvent };

type CommunityTab = 'feed' | 'live_chat' | 'leaderboard';

function normalizeCommunityTab(
  tab?: 'feed' | 'live_chat' | 'discussions' | 'leaderboard'
): CommunityTab {
  if (tab === 'live_chat') return 'live_chat';
  if (tab === 'leaderboard') return 'leaderboard';
  return 'feed';
}

// --- 1. Live Real P&L Community Leaderboards ---
export const LeaderboardsView: React.FC<{ leaderboardSignal?: number }> = ({
  leaderboardSignal = 0,
}) => {
  const [selectedTrader, setSelectedTrader] = useState<string | null>(null);
  return (
    <>
      <CommunityLeaderboard
        leaderboardSignal={leaderboardSignal}
        onOpenProfile={(handle) => setSelectedTrader(handle)}
      />
      <TraderProfileModal
        identifier={selectedTrader}
        onClose={() => setSelectedTrader(null)}
        onSelectUser={(handle) => setSelectedTrader(handle)}
      />
    </>
  );
};

// --- 2. Global Live Chat (WebSocket + REST Persistence + Moderation) ---
export const GlobalChatView: React.FC<{
  wsConnected?: boolean;
  wsAuthenticated?: boolean;
  lastWsEvent?: LiveChatWsEvent | null;
  sendWs?: (payload: unknown) => boolean;
}> = ({ wsConnected = false, wsAuthenticated = false, lastWsEvent, sendWs }) => {
  const [selectedTrader, setSelectedTrader] = useState<string | null>(null);
  return (
    <>
      <GlobalChatPanel
        wsConnected={wsConnected}
        wsAuthenticated={wsAuthenticated}
        lastWsEvent={lastWsEvent}
        sendWs={sendWs}
        onOpenProfile={(identifier) => setSelectedTrader(identifier)}
      />
      <TraderProfileModal
        identifier={selectedTrader}
        onClose={() => setSelectedTrader(null)}
        onSelectUser={(handle) => setSelectedTrader(handle)}
      />
    </>
  );
};

// --- 3. Keepline Social Community (Global Feed · Global Chat · Leaderboard) ---
export const CommunityView: React.FC<{
  initialTab?: 'feed' | 'live_chat' | 'discussions' | 'leaderboard';
  leaderboardSignal?: number;
  wsConnected?: boolean;
  wsAuthenticated?: boolean;
  lastWsEvent?: LiveChatWsEvent | null;
  sendWs?: (payload: unknown) => boolean;
}> = ({
  initialTab,
  leaderboardSignal = 0,
  wsConnected,
  wsAuthenticated,
  lastWsEvent,
  sendWs,
}) => {
  const [subTab, setSubTab] = useState<CommunityTab>(() =>
    normalizeCommunityTab(initialTab)
  );
  const [selectedTrader, setSelectedTrader] = useState<string | null>(null);

  useEffect(() => {
    if (initialTab) {
      setSubTab(normalizeCommunityTab(initialTab));
    }
  }, [initialTab]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.12] pb-4">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-[#F5F5F5]">
            Keepline Community
          </h2>
          <p className="mt-1 text-xs text-[#A5A5A5]">
            Real-time trader network, live execution room, and closed-trade paper rankings.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Community sections"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.12] bg-[#151515] p-1 text-xs"
        >
          {(
            [
              { id: 'feed', label: 'Global Feed' },
              { id: 'live_chat', label: 'Global Chat' },
              { id: 'leaderboard', label: 'Leaderboard' },
            ] as const
          ).map((t) => {
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubTab(t.id)}
                className={`rounded-md px-3.5 py-1.5 font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#202020] text-[#F5F5F5] border border-white/[0.14]'
                    : 'text-[#A5A5A5] hover:text-[#F5F5F5] border border-transparent'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {subTab === 'feed' && (
        <GlobalFeedView
          lastWsEvent={lastWsEvent}
          onOpenProfile={(identifier) => setSelectedTrader(identifier)}
        />
      )}

      {subTab === 'live_chat' && (
        <GlobalChatPanel
          wsConnected={wsConnected}
          wsAuthenticated={wsAuthenticated}
          lastWsEvent={lastWsEvent}
          sendWs={sendWs}
          onOpenProfile={(identifier) => setSelectedTrader(identifier)}
        />
      )}

      {subTab === 'leaderboard' && (
        <CommunityLeaderboard
          leaderboardSignal={leaderboardSignal}
          onOpenProfile={(handle) => setSelectedTrader(handle)}
        />
      )}

      <TraderProfileModal
        identifier={selectedTrader}
        onClose={() => setSelectedTrader(null)}
        onSelectUser={(handle) => setSelectedTrader(handle)}
      />
    </div>
  );
};

// --- 4. Authenticated Trader Profile ---
export const ProfileView: React.FC = () => {
  const { session } = useAuth();
  const [socialData, setSocialData] = useState<TraderProfileResponse | null>(null);
  const [modalTarget, setModalTarget] = useState<string | null>(null);

  useEffect(() => {
    if (!session?.profile.handle) return;
    void apiRequest<TraderProfileResponse>(
      `/api/community/users/${encodeURIComponent(session.profile.handle)}`
    )
      .then(setSocialData)
      .catch(() => setSocialData(null));
  }, [session?.profile.handle, session?.profile.bio, session?.profile.avatarUrl]);

  if (!session) return null;
  const { user, profile, account, settings } = session;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-xl border border-white/[0.12] bg-[#151515] p-6 lg:col-span-5">
          <div className="flex items-center gap-4">
            <TraderAvatar
              displayName={profile.displayName}
              handle={profile.handle}
              avatarUrl={profile.avatarUrl}
              size="lg"
            />
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-semibold text-[#F5F5F5]">
                {profile.displayName}
              </h2>
              <p className="font-mono text-xs text-[#A5A5A5]">
                @{profile.handle} · {user.role}
              </p>
              <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-[#A5A5A5]">
                <span>{profile.experienceLevel}</span>
                <span>·</span>
                <span className="capitalize">
                  {settings.privacy?.profileVisibility ??
                    profile.profileVisibility ??
                    'public'}{' '}
                  profile
                </span>
              </p>
            </div>
          </div>

          <p className="mt-4 text-xs leading-relaxed text-[#D9D9D9]">
            {profile.bio || 'No trader bio set yet. Update your bio in Settings.'}
          </p>

          <div className="mt-5 grid grid-cols-3 gap-2 border-y border-white/[0.08] py-3 text-center">
            <button
              type="button"
              onClick={() => setModalTarget(profile.handle)}
              className="rounded-lg px-2 py-1 transition-colors hover:bg-[#202020]"
            >
              <div className="font-mono text-base font-semibold text-[#F5F5F5] tabular-nums">
                {socialData?.profile.followerCount ?? 0}
              </div>
              <div className="text-[11px] text-[#A5A5A5]">Followers</div>
            </button>
            <button
              type="button"
              onClick={() => setModalTarget(profile.handle)}
              className="rounded-lg px-2 py-1 transition-colors hover:bg-[#202020]"
            >
              <div className="font-mono text-base font-semibold text-[#F5F5F5] tabular-nums">
                {socialData?.profile.followingCount ?? 0}
              </div>
              <div className="text-[11px] text-[#A5A5A5]">Following</div>
            </button>
            <div className="px-2 py-1">
              <div className="font-mono text-base font-semibold text-[#F5F5F5] tabular-nums">
                {socialData?.profile.postCount ?? 0}
              </div>
              <div className="text-[11px] text-[#A5A5A5]">Posts</div>
            </div>
          </div>

          <div className="mt-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#A5A5A5]">Email Verification</span>
              <span
                className={`inline-flex items-center gap-1 font-medium ${
                  user.emailVerified ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {user.emailVerified ? 'Verified' : 'Pending'}
              </span>
            </div>
            <div className="flex items-center justify-between text-[#A5A5A5]">
              <span>Account Resets</span>
              <span className="font-mono text-[#F5F5F5] tabular-nums">
                {account.resetCount}
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-5 lg:col-span-7">
          <div className="rounded-xl border border-white/[0.12] bg-[#151515] p-6">
            <h3 className="border-b border-white/[0.08] pb-3 text-sm font-semibold text-[#F5F5F5]">
              Paper Account &amp; Privacy Overview
            </h3>
            <div className="mt-4 grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-white/[0.08] bg-[#080808] p-4">
                <div className="text-[#A5A5A5]">Cash Balance</div>
                <div className="mt-1 font-mono text-lg font-semibold text-[#F5F5F5] tabular-nums">
                  $
                  {account.cashBalance.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
                <div className="mt-1 text-[11px] text-[#A5A5A5]">
                  Starting Capital: ${account.initialBalance.toLocaleString()}
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.08] bg-[#080808] p-4">
                <div className="text-[#A5A5A5]">Realized P&amp;L</div>
                <div
                  className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
                    account.realizedPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {account.realizedPnl >= 0 ? '+' : ''}$
                  {account.realizedPnl.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
                <div className="mt-1 text-[11px] text-[#A5A5A5]">
                  Leaderboard Status:{' '}
                  {account.disqualifiedFromLeaderboard
                    ? 'Reset Ineligible'
                    : profile.privacyPublicLeaderboard
                      ? 'Eligible'
                      : 'Private'}
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.08] bg-[#080808] p-4">
                <div className="text-[#A5A5A5]">Profile Visibility</div>
                <div className="mt-1 font-medium capitalize text-[#F5F5F5]">
                  {settings.privacy?.profileVisibility ?? profile.profileVisibility}
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.08] bg-[#080808] p-4">
                <div className="text-[#A5A5A5]">Public Leaderboard Indexing</div>
                <div className="mt-1 font-medium text-[#F5F5F5]">
                  {profile.privacyPublicLeaderboard ? 'Enabled' : 'Opted Out'}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.12] bg-[#151515] p-6">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#D9D9D9]" />
                <h3 className="text-sm font-semibold text-[#F5F5F5]">
                  Recent Community Posts
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalTarget(profile.handle)}
                className="text-xs text-[#A5A5A5] hover:text-[#F5F5F5]"
              >
                View social card
              </button>
            </div>
            {!socialData || socialData.posts.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#A5A5A5]">
                No posts published yet. Share an analysis or chart review in Community.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-white/[0.08]">
                {socialData.posts.slice(0, 5).map((post) => (
                  <div key={post.id} className="py-3 text-xs">
                    <div className="flex items-center justify-between gap-2 text-[#A5A5A5]">
                      <span>
                        {post.category}
                        {post.symbol ? ` · ${post.symbol}` : ''}
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatRelativeTime(post.createdAt)}
                      </span>
                    </div>
                    {post.title && (
                      <div className="mt-1 font-semibold text-[#F5F5F5]">{post.title}</div>
                    )}
                    <p className="mt-1 line-clamp-2 text-[#D9D9D9]">{post.content}</p>
                    <div className="mt-1.5 font-mono text-[11px] text-[#A5A5A5] tabular-nums">
                      {post.likeCount} likes · {post.commentCount} comments · {post.repostCount}{' '}
                      reposts
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <TraderProfileModal
        identifier={modalTarget}
        onClose={() => setModalTarget(null)}
        onSelectUser={(handle) => setModalTarget(handle)}
      />
    </div>
  );
};
