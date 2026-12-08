import React, { useEffect, useState } from 'react';
import { Calendar, Lock, UserCheck, UserPlus, X } from 'lucide-react';
import { ApiError, apiRequest } from '../../../lib/apiClient';
import { TraderAvatar, TraderIdentityMeta, formatRelativeTime } from './TraderAvatar';
import type { TraderProfileResponse } from './types';

interface FollowListUser {
  userId: string;
  displayName: string;
  handle: string;
  avatarUrl?: string;
  verified: boolean;
  bio: string;
  isFollowing: boolean;
}

interface TraderProfileModalProps {
  identifier: string | null;
  onClose: () => void;
  onSelectUser?: (handle: string) => void;
  onFollowChanged?: () => void;
}

export const TraderProfileModal: React.FC<TraderProfileModalProps> = ({
  identifier,
  onClose,
  onSelectUser,
  onFollowChanged,
}) => {
  const [data, setData] = useState<TraderProfileResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'posts' | 'followers' | 'following'>('posts');
  const [followers, setFollowers] = useState<FollowListUser[]>([]);
  const [following, setFollowing] = useState<FollowListUser[]>([]);
  const [followBusy, setFollowBusy] = useState(false);

  const loadProfile = async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<TraderProfileResponse>(
        `/api/community/users/${encodeURIComponent(id)}`
      );
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load profile.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!identifier) {
      setData(null);
      return;
    }
    setTab('posts');
    void loadProfile(identifier);
  }, [identifier]);

  useEffect(() => {
    if (!identifier || !data) return;
    if (tab === 'followers') {
      void apiRequest<{ users: FollowListUser[] }>(
        `/api/community/users/${encodeURIComponent(identifier)}/followers`
      ).then((r) => setFollowers(r.users));
    } else if (tab === 'following') {
      void apiRequest<{ users: FollowListUser[] }>(
        `/api/community/users/${encodeURIComponent(identifier)}/following`
      ).then((r) => setFollowing(r.users));
    }
  }, [tab, identifier, data?.profile.followerCount, data?.profile.followingCount]);

  if (!identifier) return null;

  const handleToggleFollow = async () => {
    if (!data || data.profile.isSelf || followBusy) return;
    setFollowBusy(true);
    try {
      const method = data.profile.isFollowing ? 'DELETE' : 'POST';
      const res = await apiRequest<{
        isFollowing: boolean;
        followerCount: number;
      }>(`/api/community/users/${encodeURIComponent(data.profile.userId)}/follow`, {
        method,
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                ...prev.profile,
                isFollowing: res.isFollowing,
                followerCount: res.followerCount,
              },
            }
          : prev
      );
      onFollowChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update follow state.');
    } finally {
      setFollowBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Trader community profile"
      onClick={onClose}
    >
      <div
        className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/[0.12] bg-[#151515] p-6 text-[#F5F5F5] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.1] pb-4">
          <span className="text-xs font-medium text-[#A5A5A5]">Trader Profile</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.12] text-[#A5A5A5] transition-colors hover:border-white/30 hover:text-[#F5F5F5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading && !data ? (
          <div className="py-16 text-center text-xs text-[#A5A5A5]">
            Loading trader profile...
          </div>
        ) : error && !data ? (
          <div className="py-12 text-center text-xs text-red-300">{error}</div>
        ) : data ? (
          <div className="mt-5 space-y-5">
            {error && (
              <div className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <TraderAvatar
                  displayName={data.profile.displayName}
                  handle={data.profile.handle}
                  avatarUrl={data.profile.avatarUrl}
                  size="lg"
                />
                <div>
                  <TraderIdentityMeta
                    displayName={data.profile.displayName}
                    handle={data.profile.handle}
                    verified={data.profile.verified}
                    role={data.profile.role}
                  />
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#A5A5A5]">
                    <span>{data.profile.experienceLevel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      Joined{' '}
                      {new Date(data.profile.joinedAt).toLocaleDateString(undefined, {
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                  </div>
                </div>
              </div>

              {!data.profile.isSelf && (
                <button
                  type="button"
                  disabled={followBusy}
                  onClick={() => void handleToggleFollow()}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    data.profile.isFollowing
                      ? 'border border-white/[0.16] bg-[#202020] text-[#F5F5F5] hover:border-white/35'
                      : 'bg-[#F5F5F5] text-[#080808] hover:bg-white'
                  }`}
                >
                  {data.profile.isFollowing ? (
                    <>
                      <UserCheck className="h-3.5 w-3.5" />
                      <span>Following</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>Follow</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {data.profile.isPrivate && !data.profile.isSelf ? (
              <div className="flex items-center gap-2 rounded-xl border border-white/[0.1] bg-[#1b1b1b] px-4 py-3 text-xs text-[#A5A5A5]">
                <Lock className="h-4 w-4 shrink-0" />
                <span>
                  This trader has set their profile visibility to private.
                </span>
              </div>
            ) : (
              data.profile.bio && (
                <p className="text-sm leading-relaxed text-[#D9D9D9]">
                  {data.profile.bio}
                </p>
              )
            )}

            <div className="flex flex-wrap items-center gap-6 border-y border-white/[0.1] py-3 text-xs">
              <div>
                <span className="font-mono font-semibold text-[#F5F5F5] tabular-nums">
                  {data.profile.postCount}
                </span>{' '}
                <span className="text-[#A5A5A5]">Posts</span>
              </div>
              <button
                type="button"
                onClick={() => setTab('followers')}
                className="hover:underline"
              >
                <span className="font-mono font-semibold text-[#F5F5F5] tabular-nums">
                  {data.profile.followerCount}
                </span>{' '}
                <span className="text-[#A5A5A5]">Followers</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('following')}
                className="hover:underline"
              >
                <span className="font-mono font-semibold text-[#F5F5F5] tabular-nums">
                  {data.profile.followingCount}
                </span>{' '}
                <span className="text-[#A5A5A5]">Following</span>
              </button>
            </div>

            {/* Public Paper Trading Stats (strictly privacy-aware) */}
            {data.profile.tradingStats ? (
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/[0.1] bg-[#101010] p-4 sm:grid-cols-4">
                <div>
                  <div className="text-[11px] text-[#A5A5A5]">Closed Trades</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-[#F5F5F5] tabular-nums">
                    {data.profile.tradingStats.closedTrades}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#A5A5A5]">Win Rate</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-[#F5F5F5] tabular-nums">
                    {data.profile.tradingStats.winRate}%
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#A5A5A5]">Paper Return</div>
                  <div
                    className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
                      data.profile.tradingStats.returnPct >= 0
                        ? 'text-emerald-400'
                        : 'text-red-400'
                    }`}
                  >
                    {data.profile.tradingStats.returnPct >= 0 ? '+' : ''}
                    {data.profile.tradingStats.returnPct}%
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#A5A5A5]">SL Discipline</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-[#F5F5F5] tabular-nums">
                    {data.profile.tradingStats.slDisciplinePct}%
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-xs text-[#A5A5A5]">
                Trading metrics are hidden by this trader&apos;s privacy preferences.
              </div>
            )}

            {/* Profile Tabs */}
            <div className="flex items-center gap-1 border-b border-white/[0.1] pb-2 text-xs">
              {(
                [
                  { id: 'posts', label: 'Posts' },
                  { id: 'followers', label: 'Followers' },
                  { id: 'following', label: 'Following' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                    tab === t.id
                      ? 'bg-[#202020] text-[#F5F5F5]'
                      : 'text-[#A5A5A5] hover:text-[#F5F5F5]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {tab === 'posts' && (
              <div className="space-y-3">
                {data.posts.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#A5A5A5]">
                    No published community posts yet.
                  </p>
                ) : (
                  data.posts.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl border border-white/[0.1] bg-[#101010] p-4 text-xs"
                    >
                      <div className="flex items-center justify-between text-[#A5A5A5]">
                        <span>
                          {p.category}
                          {p.symbol ? ` · ${p.symbol}` : ''}
                        </span>
                        <span className="font-mono">
                          {formatRelativeTime(p.createdAt)}
                        </span>
                      </div>
                      {p.title && (
                        <div className="mt-1.5 text-sm font-semibold text-[#F5F5F5]">
                          {p.title}
                        </div>
                      )}
                      <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#D9D9D9]">
                        {p.body}
                      </p>
                      <div className="mt-2.5 flex items-center gap-4 font-mono text-[11px] text-[#A5A5A5] tabular-nums">
                        <span>{p.likeCount} likes</span>
                        <span>{p.commentCount} comments</span>
                        <span>{p.repostCount} reposts</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === 'followers' && (
              <div className="space-y-2">
                {followers.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#A5A5A5]">
                    No followers yet.
                  </p>
                ) : (
                  followers.map((u) => (
                    <button
                      key={u.userId}
                      type="button"
                      onClick={() => {
                        onSelectUser?.(u.handle);
                        void loadProfile(u.handle);
                      }}
                      className="flex w-full items-center justify-between rounded-xl border border-white/[0.1] bg-[#101010] px-4 py-3 text-left hover:border-white/25"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <TraderAvatar
                          displayName={u.displayName}
                          handle={u.handle}
                          avatarUrl={u.avatarUrl}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <TraderIdentityMeta
                            displayName={u.displayName}
                            handle={u.handle}
                            verified={u.verified}
                          />
                          {u.bio && (
                            <p className="mt-0.5 truncate text-xs text-[#A5A5A5]">
                              {u.bio}
                            </p>
                          )}
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}

            {tab === 'following' && (
              <div className="space-y-2">
                {following.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#A5A5A5]">
                    Not following any traders yet.
                  </p>
                ) : (
                  following.map((u) => (
                    <button
                      key={u.userId}
                      type="button"
                      onClick={() => {
                        onSelectUser?.(u.handle);
                        void loadProfile(u.handle);
                      }}
                      className="flex w-full items-center justify-between rounded-xl border border-white/[0.1] bg-[#101010] px-4 py-3 text-left hover:border-white/25"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <TraderAvatar
                          displayName={u.displayName}
                          handle={u.handle}
                          avatarUrl={u.avatarUrl}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <TraderIdentityMeta
                            displayName={u.displayName}
                            handle={u.handle}
                            verified={u.verified}
                          />
                          {u.bio && (
                            <p className="mt-0.5 truncate text-xs text-[#A5A5A5]">
                              {u.bio}
                            </p>
                          )}
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
};
