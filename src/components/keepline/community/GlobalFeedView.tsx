import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Edit3,
  Flag,
  Heart,
  ImagePlus,
  MessageCircle,
  Repeat2,
  Search,
  Send,
  Share2,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import {
  ApiError,
  apiRequest,
  uploadCommunityMediaWithProgress,
} from '../../../lib/apiClient';
import type { CommunityCategory } from '../../../server/types';
import { TraderAvatar, TraderIdentityMeta, formatRelativeTime } from './TraderAvatar';
import {
  COMMUNITY_CATEGORIES,
  type CommunityRules,
  type FeedMediaItem,
  type FeedPost,
  type LiveChatWsEvent,
} from './types';

type FeedSort = 'latest' | 'popular' | 'following' | 'trending' | 'bookmarks';

interface GlobalFeedViewProps {
  lastWsEvent?: LiveChatWsEvent | null;
  onOpenProfile: (identifier: string) => void;
}

export const GlobalFeedView: React.FC<GlobalFeedViewProps> = ({
  lastWsEvent,
  onOpenProfile,
}) => {
  const { session, refreshMe } = useAuth();
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [rules, setRules] = useState<CommunityRules>({
    maxPostLength: 2000,
    maxChatLength: 500,
    maxImagesPerPost: 4,
    maxImageMb: 5,
    allowImageUploads: true,
    slowModeSeconds: 0,
    guidelines: [],
  });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [queuedNewPosts, setQueuedNewPosts] = useState<FeedPost[]>([]);

  // Filters & search
  const [sort, setSort] = useState<FeedSort>('latest');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [symbolFilter, setSymbolFilter] = useState<string>('');
  const [tagFilter, setTagFilter] = useState<string>('');
  const [searchQ, setSearchQ] = useState<string>('');

  // Composer state
  const [content, setContent] = useState('');
  const [title, setTitle] = useState('');
  const [showTitleInput, setShowTitleInput] = useState(false);
  const [category, setCategory] = useState<CommunityCategory>('Market Analysis');
  const [symbol, setSymbol] = useState('');
  const [uploadedMedia, setUploadedMedia] = useState<FeedMediaItem[]>([]);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [publishing, setPublishing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Per-post UI interactions
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [replyParentId, setReplyParentId] = useState<Record<string, string | undefined>>({});
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [reportingPostId, setReportingPostId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [copiedPostId, setCopiedPostId] = useState<string | null>(null);
  const [lightboxMedia, setLightboxMedia] = useState<FeedMediaItem | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isMod = Boolean(
    session &&
      ['super_admin', 'admin', 'community_moderator', 'moderator'].includes(
        session.user.role
      )
  );

  const loadFeed = async (targetPage = 1, append = false) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('page', String(targetPage));
      params.set('limit', '15');
      if (sort === 'bookmarks') {
        params.set('bookmarked', 'true');
        params.set('sort', 'latest');
      } else {
        params.set('sort', sort);
      }
      if (categoryFilter !== 'All') params.set('category', categoryFilter);
      if (symbolFilter) params.set('symbol', symbolFilter);
      if (tagFilter) params.set('tag', tagFilter);
      if (searchQ.trim()) params.set('q', searchQ.trim());

      const res = await apiRequest<{
        posts: FeedPost[];
        rules?: CommunityRules;
        pagination: { page: number; hasMore: boolean };
      }>(`/api/community/feed?${params.toString()}`);

      if (res.rules) setRules(res.rules);
      setHasMore(Boolean(res.pagination?.hasMore));
      setPage(res.pagination?.page ?? targetPage);
      if (append) {
        setPosts((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          return [...prev, ...res.posts.filter((p) => !existingIds.has(p.id))];
        });
      } else {
        setPosts(res.posts);
        setQueuedNewPosts([]);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load community feed.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadFeed(1, false);
  }, [sort, categoryFilter, symbolFilter, tagFilter, searchQ]);

  // Real-time feed synchronization via shared WebSocket
  useEffect(() => {
    if (!lastWsEvent) return;
    const { type, payload } = lastWsEvent;

    if (type === 'community:post_created' && payload.post) {
      const incoming = payload.post as FeedPost;
      if (incoming.userId === session?.user.id) {
        setPosts((prev) =>
          prev.some((p) => p.id === incoming.id) ? prev : [incoming, ...prev]
        );
      } else if (sort === 'latest' && categoryFilter === 'All' && !searchQ && !symbolFilter && !tagFilter) {
        setQueuedNewPosts((prev) =>
          prev.some((p) => p.id === incoming.id) ? prev : [incoming, ...prev]
        );
      }
    } else if (type === 'community:post_updated' && payload.post) {
      const updated = payload.post as FeedPost;
      setPosts((prev) =>
        prev.map((p) => (p.id === updated.id ? { ...updated, comments: p.comments } : p))
      );
    } else if (type === 'community:post_deleted' && payload.postId) {
      setPosts((prev) => prev.filter((p) => p.id !== payload.postId));
      setQueuedNewPosts((prev) => prev.filter((p) => p.id !== payload.postId));
    } else if (type === 'community:post_engagement' && payload.postId) {
      setPosts((prev) =>
        prev.map((p) => {
          if (p.id !== payload.postId) return p;
          const uid = session?.user.id ?? '';
          return {
            ...p,
            likesUserIds: payload.likesUserIds ?? p.likesUserIds,
            likeCount: payload.likeCount ?? p.likeCount,
            repostUserIds: payload.repostUserIds ?? p.repostUserIds,
            repostCount: payload.repostCount ?? p.repostCount,
            bookmarkCount: payload.bookmarkCount ?? p.bookmarkCount,
            likedByMe: payload.likesUserIds ? payload.likesUserIds.includes(uid) : p.likedByMe,
            repostedByMe: payload.repostUserIds
              ? payload.repostUserIds.includes(uid)
              : p.repostedByMe,
          };
        })
      );
    } else if (type === 'community:comment_created' && payload.postId && payload.comment) {
      setPosts((prev) =>
        prev.map((p) => {
          if (p.id !== payload.postId) return p;
          if (p.comments.some((c) => c.id === payload.comment.id)) return p;
          return {
            ...p,
            commentCount: payload.commentCount ?? p.commentCount + 1,
            comments: [...p.comments, payload.comment],
          };
        })
      );
    } else if (type === 'community:comment_deleted' && payload.postId) {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === payload.postId
            ? {
                ...p,
                commentCount: payload.commentCount ?? Math.max(0, p.commentCount - 1),
                comments: p.comments.filter((c) => c.id !== payload.commentId),
              }
            : p
        )
      );
    } else if (type === 'community:follow_updated' && payload.followerId === session?.user.id) {
      setPosts((prev) =>
        prev.map((p) =>
          p.userId === payload.followingId
            ? { ...p, followingAuthor: Boolean(payload.isFollowing) }
            : p
        )
      );
    }
  }, [lastWsEvent?.seq]);

  const handleImagePick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    const remaining = Math.max(0, rules.maxImagesPerPost - uploadedMedia.length);
    const selected = Array.from(files).slice(0, remaining);
    if (selected.length === 0) {
      setError(`Maximum ${rules.maxImagesPerPost} images allowed per post.`);
      return;
    }

    for (const file of selected) {
      setUploadProgress(5);
      try {
        const res = await uploadCommunityMediaWithProgress<{ media: FeedMediaItem }>(
          file,
          (pct) => setUploadProgress(pct)
        );
        setUploadedMedia((prev) => [...prev, res.media]);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Image upload failed.');
      } finally {
        setUploadProgress(null);
      }
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handlePublishPost = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = content.trim();
    if (!clean || publishing) return;
    setError(null);
    setNotice(null);
    setPublishing(true);
    try {
      const res = await apiRequest<{ post: FeedPost }>('/api/community/posts', {
        method: 'POST',
        body: {
          title: title.trim(),
          content: clean,
          category,
          symbol: symbol.trim().toUpperCase(),
          mediaIds: uploadedMedia.map((m) => m.id),
        },
      });
      setContent('');
      setTitle('');
      setShowTitleInput(false);
      setSymbol('');
      setUploadedMedia([]);
      setPosts((prev) =>
        prev.some((p) => p.id === res.post.id) ? prev : [res.post, ...prev]
      );
      setNotice('Post published to Global Feed.');
      void refreshMe();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to publish post.');
    } finally {
      setPublishing(false);
    }
  };

  const handleToggleLike = async (postId: string) => {
    try {
      const res = await apiRequest<{
        likesUserIds: string[];
        likeCount: number;
        likedByMe: boolean;
      }>(`/api/community/posts/${postId}/like`, { method: 'POST' });
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? {
                ...p,
                likesUserIds: res.likesUserIds,
                likeCount: res.likeCount,
                likedByMe: res.likedByMe,
              }
            : p
        )
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update like.');
    }
  };

  const handleToggleRepost = async (postId: string) => {
    try {
      const res = await apiRequest<{
        repostUserIds: string[];
        repostCount: number;
        repostedByMe: boolean;
      }>(`/api/community/posts/${postId}/repost`, { method: 'POST' });
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? {
                ...p,
                repostUserIds: res.repostUserIds,
                repostCount: res.repostCount,
                repostedByMe: res.repostedByMe,
              }
            : p
        )
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update repost.');
    }
  };

  const handleToggleBookmark = async (postId: string) => {
    try {
      const res = await apiRequest<{
        bookmarkedByMe: boolean;
        bookmarkCount: number;
        bookmarkUserIds: string[];
      }>(`/api/community/posts/${postId}/bookmark`, { method: 'POST' });
      setPosts((prev) => {
        const mapped = prev.map((p) =>
          p.id === postId
            ? {
                ...p,
                bookmarkedByMe: res.bookmarkedByMe,
                bookmarkCount: res.bookmarkCount,
                bookmarkUserIds: res.bookmarkUserIds,
              }
            : p
        );
        return sort === 'bookmarks'
          ? mapped.filter((p) => p.bookmarkedByMe)
          : mapped;
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update bookmark.');
    }
  };

  const handleToggleFollow = async (targetUserId: string, currentlyFollowing: boolean) => {
    try {
      const res = await apiRequest<{ isFollowing: boolean }>(
        `/api/community/users/${encodeURIComponent(targetUserId)}/follow`,
        { method: currentlyFollowing ? 'DELETE' : 'POST' }
      );
      setPosts((prev) =>
        prev.map((p) =>
          p.userId === targetUserId ? { ...p, followingAuthor: res.isFollowing } : p
        )
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update follow.');
    }
  };

  const handleSharePost = async (post: FeedPost) => {
    const shareUrl = `${window.location.origin}/community?post=${encodeURIComponent(post.id)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedPostId(post.id);
      setTimeout(() => setCopiedPostId((cur) => (cur === post.id ? null : cur)), 2000);
    } catch {
      setNotice(`Share link: ${shareUrl}`);
    }
  };

  const handleSaveEdit = async (postId: string) => {
    if (!editContent.trim()) return;
    try {
      const res = await apiRequest<{ post: FeedPost }>(`/api/community/posts/${postId}`, {
        method: 'PATCH',
        body: { title: editTitle.trim(), content: editContent.trim() },
      });
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...res.post, comments: p.comments } : p))
      );
      setEditingPostId(null);
      setNotice('Post updated.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update post.');
    }
  };

  const handleDeletePost = async (postId: string) => {
    try {
      await apiRequest(`/api/community/posts/${postId}`, { method: 'DELETE' });
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      setNotice('Post removed.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to delete post.');
    }
  };

  const handleReportPost = async (postId: string) => {
    const cleanReason = reportReason.trim() || 'Inappropriate or misleading trading content';
    try {
      await apiRequest('/api/community/report', {
        method: 'POST',
        body: { targetType: 'post', targetId: postId, reason: cleanReason },
      });
      setReportingPostId(null);
      setReportReason('');
      setNotice('Report submitted to Keepline moderation.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to submit report.');
    }
  };

  // Real symbol & hashtag counts derived strictly from loaded posts
  const { activeSymbols, activeHashtags } = useMemo(() => {
    const symCounts = new Map<string, number>();
    const tagCounts = new Map<string, number>();
    for (const p of posts) {
      if (p.symbol) symCounts.set(p.symbol, (symCounts.get(p.symbol) ?? 0) + 1);
      for (const t of p.tags ?? []) {
        tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
      }
    }
    return {
      activeSymbols: Array.from(symCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8),
      activeHashtags: Array.from(tagCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10),
    };
  }, [posts]);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Main Feed Column */}
      <div className="space-y-4 lg:col-span-8">
        {/* Post Composer */}
        <form
          onSubmit={handlePublishPost}
          className="rounded-xl border border-white/[0.12] bg-[#151515] p-5"
        >
          <div className="flex items-start gap-3">
            <TraderAvatar
              displayName={session?.profile.displayName}
              handle={session?.profile.handle}
              avatarUrl={session?.profile.avatarUrl}
              size="md"
            />
            <div className="min-w-0 flex-1 space-y-3">
              {showTitleInput && (
                <input
                  type="text"
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Headline (optional)"
                  className="w-full rounded-lg border border-white/[0.12] bg-[#0B0B0B] px-3 py-2 text-sm font-medium text-[#F5F5F5] placeholder-[#A5A5A5]/70 outline-none focus:border-white/35"
                />
              )}

              <textarea
                rows={3}
                maxLength={rules.maxPostLength}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Share a chart setup, market observation, or risk discipline note... Use #hashtags to categorize."
                className="w-full resize-none rounded-lg border border-white/[0.12] bg-[#0B0B0B] px-3.5 py-2.5 text-sm leading-relaxed text-[#F5F5F5] placeholder-[#A5A5A5]/70 outline-none focus:border-white/35"
              />

              {/* Attached Image Previews */}
              {uploadedMedia.length > 0 && (
                <div className="grid grid-cols-2 gap-2.5">
                  {uploadedMedia.map((m) => (
                    <div
                      key={m.id}
                      className="group relative overflow-hidden rounded-lg border border-white/[0.12] bg-[#0B0B0B]"
                    >
                      <img
                        src={m.url}
                        alt={m.originalName}
                        referrerPolicy="no-referrer"
                        className="h-36 w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setUploadedMedia((prev) => prev.filter((x) => x.id !== m.id))
                        }
                        aria-label={`Remove ${m.originalName}`}
                        className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/80 text-[#F5F5F5] hover:bg-black"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {uploadProgress !== null && (
                <div className="space-y-1">
                  <div className="flex justify-between font-mono text-[11px] text-[#A5A5A5]">
                    <span>Uploading chart screenshot...</span>
                    <span className="tabular-nums">{uploadProgress}%</span>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
                    <div
                      className="h-full bg-[#F5F5F5] transition-all duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Composer Controls Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  {rules.allowImageUploads && (
                    <>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        multiple
                        className="hidden"
                        onChange={(e) => void handleImagePick(e.target.files)}
                      />
                      <button
                        type="button"
                        disabled={
                          uploadedMedia.length >= rules.maxImagesPerPost ||
                          uploadProgress !== null
                        }
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#202020] px-3 py-1.5 text-xs font-medium text-[#D9D9D9] transition-colors hover:border-white/30 hover:text-[#F5F5F5] disabled:opacity-40 whitespace-nowrap shrink-0"
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        <span>Chart Image</span>
                      </button>
                    </>
                  )}

                  <select
                    aria-label="Post category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as CommunityCategory)}
                    className="rounded-lg border border-white/[0.12] bg-[#202020] px-2.5 py-1.5 text-xs text-[#D9D9D9] outline-none focus:border-white/30"
                  >
                    {COMMUNITY_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    maxLength={20}
                    value={symbol}
                    onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                    placeholder="Symbol (e.g. BTC-USD)"
                    className="w-32 rounded-lg border border-white/[0.12] bg-[#0B0B0B] px-2.5 py-1.5 font-mono text-xs text-[#F5F5F5] placeholder-[#A5A5A5]/60 outline-none focus:border-white/30"
                  />

                  <button
                    type="button"
                    onClick={() => setShowTitleInput((v) => !v)}
                    className="text-xs text-[#A5A5A5] hover:text-[#F5F5F5] whitespace-nowrap"
                  >
                    {showTitleInput ? 'Hide headline' : '+ Headline'}
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  <span className="font-mono text-[11px] text-[#A5A5A5] tabular-nums">
                    {content.length}/{rules.maxPostLength}
                  </span>
                  <button
                    type="submit"
                    disabled={publishing || !content.trim() || uploadProgress !== null}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5F5F5] px-4 py-1.5 text-xs font-semibold text-[#080808] transition-colors hover:bg-white disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{publishing ? 'Posting...' : 'Post'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </form>

        {/* Search & Discovery Controls */}
        <div className="space-y-3 rounded-xl border border-white/[0.12] bg-[#151515] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.1] bg-[#0B0B0B] p-1 text-xs">
              {(
                [
                  { id: 'latest', label: 'Latest' },
                  { id: 'popular', label: 'Popular' },
                  { id: 'following', label: 'Following' },
                  { id: 'trending', label: 'Trending' },
                  { id: 'bookmarks', label: 'Bookmarks' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSort(s.id)}
                  className={`rounded-md px-3 py-1.5 font-medium transition-colors whitespace-nowrap shrink-0 ${
                    sort === s.id
                      ? 'bg-[#202020] text-[#F5F5F5]'
                      : 'text-[#A5A5A5] hover:text-[#F5F5F5]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A5A5A5]" />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Search posts, @user, symbol, #tag"
                className="w-full rounded-lg border border-white/[0.12] bg-[#0B0B0B] py-1.5 pl-8 pr-3 text-xs text-[#F5F5F5] placeholder-[#A5A5A5]/70 outline-none focus:border-white/30"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(['All', ...COMMUNITY_CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === cat
                    ? 'border-white/30 bg-[#202020] text-[#F5F5F5]'
                    : 'border-white/[0.08] bg-transparent text-[#A5A5A5] hover:border-white/20 hover:text-[#F5F5F5]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {(symbolFilter || tagFilter) && (
            <div className="flex flex-wrap items-center gap-3 border-t border-white/[0.08] pt-2.5 text-xs text-[#D9D9D9]">
              {symbolFilter && (
                <span>
                  Filtering symbol: <strong className="font-mono">{symbolFilter}</strong>
                </span>
              )}
              {tagFilter && (
                <span>
                  Filtering hashtag: <strong className="font-mono">#{tagFilter}</strong>
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  setSymbolFilter('');
                  setTagFilter('');
                }}
                className="text-[#A5A5A5] underline hover:text-[#F5F5F5]"
              >
                Clear filters
              </button>
            </div>
          )}
        </div>

        {notice && (
          <div className="rounded-xl border border-white/20 bg-[#202020] px-4 py-2.5 text-xs text-[#F5F5F5]">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-red-400/35 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
            {error}
          </div>
        )}

        {/* Real-time incoming posts banner */}
        {queuedNewPosts.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setPosts((prev) => {
                const ids = new Set(prev.map((p) => p.id));
                return [...queuedNewPosts.filter((p) => !ids.has(p.id)), ...prev];
              });
              setQueuedNewPosts([]);
            }}
            className="w-full rounded-xl border border-white/25 bg-[#202020] py-2.5 text-xs font-semibold text-[#F5F5F5] transition-colors hover:bg-[#2a2a2a]"
          >
            Show {queuedNewPosts.length} new{' '}
            {queuedNewPosts.length === 1 ? 'post' : 'posts'}
          </button>
        )}

        {/* Feed Timeline */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-36 animate-pulse rounded-xl border border-white/[0.08] bg-[#151515]"
              />
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="rounded-xl border border-white/[0.12] bg-[#151515] px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#F5F5F5]">
              {sort === 'following'
                ? 'No posts from traders you follow yet.'
                : sort === 'bookmarks'
                  ? 'No bookmarked posts yet.'
                  : 'No community posts match your filters yet.'}
            </p>
            <p className="mt-1.5 text-xs text-[#A5A5A5]">
              {sort === 'following'
                ? 'Explore the Latest feed and follow traders whose analysis you value.'
                : 'Publish the first analysis, chart review, or risk takeaway above.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {posts.map((post) => {
              const isAuthor = post.userId === session?.user.id;
              const isEditing = editingPostId === post.id;
              const isReporting = reportingPostId === post.id;
              const commentsExpanded = Boolean(openComments[post.id]);
              const rootComments = post.comments.filter((c) => !c.parentCommentId);

              return (
                <article
                  key={post.id}
                  className="rounded-xl border border-white/[0.12] bg-[#151515] p-5 transition-colors hover:border-white/20"
                >
                  {/* Author Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(post.author.handle)}
                        className="shrink-0 focus-visible:outline-none"
                      >
                        <TraderAvatar
                          displayName={post.author.displayName}
                          handle={post.author.handle}
                          avatarUrl={post.author.avatarUrl}
                          size="md"
                        />
                      </button>
                      <div className="min-w-0">
                        <TraderIdentityMeta
                          displayName={post.author.displayName}
                          handle={post.author.handle}
                          verified={post.author.verified}
                          role={post.author.role}
                          onClick={() => onOpenProfile(post.author.handle)}
                        />
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#A5A5A5]">
                          <span>{post.category}</span>
                          {post.symbol && (
                            <>
                              <span aria-hidden="true">·</span>
                              <button
                                type="button"
                                onClick={() => setSymbolFilter(post.symbol!)}
                                className="font-mono text-[#D9D9D9] hover:underline"
                              >
                                {post.symbol}
                              </button>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono" title={post.createdAt}>
                            {formatRelativeTime(post.createdAt)}
                          </span>
                          {post.editedAt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>edited</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 text-xs text-[#A5A5A5]">
                      {!isAuthor && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleToggleFollow(post.userId, post.followingAuthor)
                          }
                          className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                            post.followingAuthor
                              ? 'border-white/[0.14] bg-[#202020] text-[#D9D9D9]'
                              : 'border-white/25 text-[#F5F5F5] hover:bg-white hover:text-[#080808]'
                          }`}
                        >
                          {post.followingAuthor ? (
                            <>
                              <UserCheck className="h-3 w-3" />
                              <span>Following</span>
                            </>
                          ) : (
                            <>
                              <UserPlus className="h-3 w-3" />
                              <span>Follow</span>
                            </>
                          )}
                        </button>
                      )}

                      {isAuthor && (
                        <button
                          type="button"
                          aria-label="Edit post"
                          onClick={() => {
                            setEditingPostId(post.id);
                            setEditTitle(post.title);
                            setEditContent(post.body);
                          }}
                          className="rounded p-1.5 hover:bg-white/[0.06] hover:text-[#F5F5F5]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}

                      {(isAuthor || isMod) && (
                        <button
                          type="button"
                          aria-label="Delete post"
                          onClick={() => void handleDeletePost(post.id)}
                          className="rounded p-1.5 hover:bg-white/[0.06] hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}

                      {!isAuthor && (
                        <button
                          type="button"
                          aria-label="Report post"
                          onClick={() =>
                            setReportingPostId((cur) => (cur === post.id ? null : post.id))
                          }
                          className="rounded p-1.5 hover:bg-white/[0.06] hover:text-[#F5F5F5]"
                        >
                          <Flag className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Inline Report Bar */}
                  {isReporting && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-white/[0.12] bg-[#0B0B0B] p-3 text-xs">
                      <input
                        type="text"
                        value={reportReason}
                        onChange={(e) => setReportReason(e.target.value)}
                        placeholder="Reason for moderation review (min 4 chars)..."
                        className="flex-1 min-w-[200px] rounded border border-white/[0.12] bg-[#151515] px-2.5 py-1.5 text-xs text-[#F5F5F5] outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleReportPost(post.id)}
                        className="rounded bg-[#F5F5F5] px-3 py-1.5 text-xs font-semibold text-[#080808]"
                      >
                        Submit Report
                      </button>
                      <button
                        type="button"
                        onClick={() => setReportingPostId(null)}
                        className="text-[#A5A5A5] hover:text-[#F5F5F5]"
                      >
                        Cancel
                      </button>
                    </div>
                  )}

                  {/* Body / Edit Form */}
                  {isEditing ? (
                    <div className="mt-3 space-y-2.5">
                      {post.title && (
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="w-full rounded-lg border border-white/[0.14] bg-[#0B0B0B] px-3 py-1.5 text-sm text-[#F5F5F5]"
                        />
                      )}
                      <textarea
                        rows={3}
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        className="w-full rounded-lg border border-white/[0.14] bg-[#0B0B0B] px-3 py-2 text-sm text-[#F5F5F5]"
                      />
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => void handleSaveEdit(post.id)}
                          className="rounded-lg bg-[#F5F5F5] px-3 py-1.5 font-semibold text-[#080808]"
                        >
                          Save Changes
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPostId(null)}
                          className="rounded-lg border border-white/[0.14] px-3 py-1.5 text-[#D9D9D9]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2.5">
                      {post.title && (
                        <h3 className="text-base font-semibold text-[#F5F5F5]">
                          {post.title}
                        </h3>
                      )}
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#D9D9D9]">
                        {post.body}
                      </p>

                      {post.tags && post.tags.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#A5A5A5]">
                          {post.tags.map((tg) => (
                            <button
                              key={tg}
                              type="button"
                              onClick={() => setTagFilter(tg)}
                              className="font-mono hover:text-[#F5F5F5] hover:underline"
                            >
                              #{tg}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Attached Chart Images */}
                  {post.media && post.media.length > 0 && (
                    <div
                      className={`mt-3 grid gap-2 ${
                        post.media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                      }`}
                    >
                      {post.media.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setLightboxMedia(m)}
                          className="overflow-hidden rounded-xl border border-white/[0.12] bg-[#0B0B0B] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                        >
                          <img
                            src={m.url}
                            alt={m.originalName}
                            referrerPolicy="no-referrer"
                            className={`w-full object-cover transition-transform duration-200 hover:scale-[1.01] ${
                              post.media.length === 1 ? 'max-h-[420px]' : 'h-48'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Engagement Bar */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3 text-xs text-[#A5A5A5]">
                    <div className="flex items-center gap-5">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenComments((prev) => ({
                            ...prev,
                            [post.id]: !prev[post.id],
                          }))
                        }
                        className="inline-flex items-center gap-1.5 transition-colors hover:text-[#F5F5F5]"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span className="font-mono tabular-nums">{post.commentCount}</span>
                      </button>

                      <button
                        type="button"
                        aria-label="Repost"
                        onClick={() => void handleToggleRepost(post.id)}
                        className={`inline-flex items-center gap-1.5 transition-colors ${
                          post.repostedByMe
                            ? 'text-emerald-400'
                            : 'hover:text-[#F5F5F5]'
                        }`}
                      >
                        <Repeat2 className="h-4 w-4" />
                        <span className="font-mono tabular-nums">{post.repostCount}</span>
                      </button>

                      <button
                        type="button"
                        aria-label="Like"
                        onClick={() => void handleToggleLike(post.id)}
                        className={`inline-flex items-center gap-1.5 transition-colors ${
                          post.likedByMe ? 'text-[#F5F5F5]' : 'hover:text-[#F5F5F5]'
                        }`}
                      >
                        <Heart
                          className={`h-4 w-4 ${post.likedByMe ? 'fill-current' : ''}`}
                        />
                        <span className="font-mono tabular-nums">{post.likeCount}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-4">
                      <button
                        type="button"
                        aria-label="Bookmark"
                        onClick={() => void handleToggleBookmark(post.id)}
                        className={`inline-flex items-center gap-1 transition-colors ${
                          post.bookmarkedByMe
                            ? 'text-[#F5F5F5]'
                            : 'hover:text-[#F5F5F5]'
                        }`}
                      >
                        <Bookmark
                          className={`h-4 w-4 ${post.bookmarkedByMe ? 'fill-current' : ''}`}
                        />
                        {post.bookmarkCount > 0 && (
                          <span className="font-mono tabular-nums">
                            {post.bookmarkCount}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        aria-label="Share link"
                        onClick={() => void handleSharePost(post)}
                        className="inline-flex items-center gap-1 transition-colors hover:text-[#F5F5F5]"
                      >
                        {copiedPostId === post.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            <span className="text-[11px] text-emerald-400">Copied</span>
                          </>
                        ) : (
                          <Share2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Comments & Replies */}
                  {(commentsExpanded || post.comments.length > 0) && (
                    <div className="mt-3 space-y-3 border-t border-white/[0.08] pt-3">
                      {rootComments.length > 0 && (
                        <div className="space-y-2.5">
                          {rootComments.map((c) => {
                            const replies = post.comments.filter(
                              (r) => r.parentCommentId === c.id
                            );
                            const canDeleteComment =
                              c.userId === session?.user.id || isMod;
                            return (
                              <div key={c.id} className="space-y-1.5 text-xs">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-start gap-2 min-w-0">
                                    <button
                                      type="button"
                                      onClick={() => onOpenProfile(c.authorHandle)}
                                      className="shrink-0 mt-0.5"
                                    >
                                      <TraderAvatar
                                        displayName={c.authorDisplayName}
                                        handle={c.authorHandle}
                                        avatarUrl={c.authorAvatarUrl}
                                        size="xs"
                                      />
                                    </button>
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => onOpenProfile(c.authorHandle)}
                                          className="font-semibold text-[#F5F5F5] hover:underline"
                                        >
                                          @{c.authorHandle}
                                        </button>
                                        <span className="font-mono text-[10px] text-[#A5A5A5]">
                                          {formatRelativeTime(c.createdAt)}
                                        </span>
                                      </div>
                                      <p className="mt-0.5 text-[#D9D9D9]">{c.body}</p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0 text-[11px] text-[#A5A5A5]">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenComments((p) => ({ ...p, [post.id]: true }));
                                        setReplyParentId((p) => ({ ...p, [post.id]: c.id }));
                                      }}
                                      className="hover:text-[#F5F5F5]"
                                    >
                                      Reply
                                    </button>
                                    {canDeleteComment && (
                                      <button
                                        type="button"
                                        aria-label="Delete comment"
                                        onClick={async () => {
                                          await apiRequest(`/api/community/comments/${c.id}`, {
                                            method: 'DELETE',
                                          });
                                          setPosts((prev) =>
                                            prev.map((p) =>
                                              p.id === post.id
                                                ? {
                                                    ...p,
                                                    commentCount: Math.max(
                                                      0,
                                                      p.commentCount - 1
                                                    ),
                                                    comments: p.comments.filter(
                                                      (x) => x.id !== c.id
                                                    ),
                                                  }
                                                : p
                                            )
                                          );
                                        }}
                                        className="hover:text-red-300"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {replies.map((cr) => (
                                  <div
                                    key={cr.id}
                                    className="ml-8 flex items-start justify-between gap-2 border-l border-white/[0.1] pl-3 text-xs"
                                  >
                                    <div className="min-w-0">
                                      <button
                                        type="button"
                                        onClick={() => onOpenProfile(cr.authorHandle)}
                                        className="font-semibold text-[#F5F5F5] hover:underline"
                                      >
                                        @{cr.authorHandle}
                                      </button>{' '}
                                      <span className="text-[#D9D9D9]">{cr.body}</span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {commentsExpanded && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const draftText = commentDrafts[post.id]?.trim();
                            if (!draftText) return;
                            try {
                              const res = await apiRequest<{
                                comment: FeedPost['comments'][number];
                                commentCount: number;
                              }>(`/api/community/posts/${post.id}/comments`, {
                                method: 'POST',
                                body: {
                                  content: draftText,
                                  parentCommentId: replyParentId[post.id],
                                },
                              });
                              setCommentDrafts((p) => ({ ...p, [post.id]: '' }));
                              setReplyParentId((p) => ({ ...p, [post.id]: undefined }));
                              setPosts((prev) =>
                                prev.map((p) =>
                                  p.id === post.id
                                    ? {
                                        ...p,
                                        commentCount: res.commentCount,
                                        comments: p.comments.some(
                                          (x) => x.id === res.comment.id
                                        )
                                          ? p.comments
                                          : [...p.comments, res.comment],
                                      }
                                    : p
                                )
                              );
                            } catch (err) {
                              setError(
                                err instanceof ApiError
                                  ? err.message
                                  : 'Unable to add reply.'
                              );
                            }
                          }}
                          className="space-y-1.5"
                        >
                          {replyParentId[post.id] && (
                            <div className="flex items-center justify-between text-[11px] text-[#A5A5A5]">
                              <span>Replying to comment thread</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setReplyParentId((p) => ({
                                    ...p,
                                    [post.id]: undefined,
                                  }))
                                }
                                className="hover:text-[#F5F5F5]"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                          <div className="flex gap-2">
                            <input
                              type="text"
                              maxLength={1000}
                              value={commentDrafts[post.id] ?? ''}
                              onChange={(e) =>
                                setCommentDrafts((p) => ({
                                  ...p,
                                  [post.id]: e.target.value,
                                }))
                              }
                              placeholder="Write a reply..."
                              className="flex-1 rounded-lg border border-white/[0.12] bg-[#0B0B0B] px-3 py-1.5 text-xs text-[#F5F5F5] placeholder-[#A5A5A5]/60 outline-none focus:border-white/30"
                            />
                            <button
                              type="submit"
                              className="rounded-lg border border-white/[0.14] bg-[#202020] px-3.5 py-1.5 text-xs font-medium text-[#F5F5F5] hover:bg-white hover:text-[#080808]"
                            >
                              Reply
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  )}
                </article>
              );
            })}

            {hasMore && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadFeed(page + 1, true)}
                className="w-full rounded-xl border border-white/[0.12] bg-[#151515] py-3 text-xs font-medium text-[#D9D9D9] hover:border-white/25 hover:text-[#F5F5F5] disabled:opacity-50"
              >
                {loadingMore ? 'Loading more posts...' : 'Load older posts'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Discovery & Community Guidelines Right Rail */}
      <aside className="space-y-4 lg:col-span-4">
        <div className="rounded-xl border border-white/[0.12] bg-[#151515] p-5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#A5A5A5]">
            Discussed Symbols
          </h3>
          {activeSymbols.length === 0 ? (
            <p className="mt-3 text-xs text-[#A5A5A5]">
              Tag posts with a ticker symbol such as BTC-USD or NVDA to organize market threads.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-white/[0.06]">
              {activeSymbols.map(([sym, cnt]) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setSymbolFilter((cur) => (cur === sym ? '' : sym))}
                  className="flex w-full items-center justify-between py-2 text-xs hover:text-[#F5F5F5]"
                >
                  <span className="font-mono font-medium text-[#F5F5F5]">{sym}</span>
                  <span className="font-mono text-[#A5A5A5] tabular-nums">
                    {cnt} {cnt === 1 ? 'post' : 'posts'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-white/[0.12] bg-[#151515] p-5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#A5A5A5]">
            Active Hashtags
          </h3>
          {activeHashtags.length === 0 ? (
            <p className="mt-3 text-xs text-[#A5A5A5]">
              Include #tags in your post to help traders discover setups and reviews.
            </p>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {activeHashtags.map(([tg, cnt]) => (
                <button
                  key={tg}
                  type="button"
                  onClick={() => setTagFilter((cur) => (cur === tg ? '' : tg))}
                  className={`rounded-md border px-2.5 py-1 font-mono text-xs transition-colors ${
                    tagFilter === tg
                      ? 'border-white/35 bg-[#202020] text-[#F5F5F5]'
                      : 'border-white/[0.1] text-[#D9D9D9] hover:border-white/25'
                  }`}
                >
                  #{tg} · {cnt}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-white/[0.12] bg-[#151515] p-5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#A5A5A5]">
            Community Standards
          </h3>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-[#D9D9D9]">
            {rules.guidelines.map((g, i) => (
              <li key={i} className="flex gap-2">
                <span className="font-mono text-[#A5A5A5]">0{i + 1}.</span>
                <span>{g}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      {/* Chart Image Lightbox */}
      {lightboxMedia && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
          onClick={() => setLightboxMedia(null)}
        >
          <button
            type="button"
            aria-label="Close image preview"
            onClick={() => setLightboxMedia(null)}
            className="absolute right-5 top-5 flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-[#151515] text-white"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightboxMedia.url}
            alt={lightboxMedia.originalName}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[88vh] max-w-[92vw] rounded-xl border border-white/[0.14] object-contain"
          />
        </div>
      )}
    </div>
  );
};
