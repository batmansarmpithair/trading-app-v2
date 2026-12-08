import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  Ban,
  ChevronUp,
  Edit3,
  Flag,
  MessageCircle,
  Send,
  SmilePlus,
  Trash2,
  Users,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { ApiError, apiRequest } from '../../../lib/apiClient';
import type { GlobalChatMessage } from '../../../server/types';
import { TraderAvatar, TraderIdentityMeta } from './TraderAvatar';
import type { CommunityRules, LiveChatWsEvent } from './types';

type ChatOnlineUser = {
  userId: string;
  handle: string;
  displayName: string;
  avatarUrl?: string;
  verified?: boolean;
  level: number;
};

const QUICK_EMOJIS = ['👍', '🔥', '📈', '🚀', '🎯', '💡'] as const;

export const GlobalChatPanel: React.FC<{
  wsConnected?: boolean;
  wsAuthenticated?: boolean;
  lastWsEvent?: LiveChatWsEvent | null;
  sendWs?: (payload: unknown) => boolean;
  onOpenProfile?: (identifier: string) => void;
}> = ({
  wsConnected = false,
  wsAuthenticated = false,
  lastWsEvent,
  sendWs,
  onOpenProfile,
}) => {
  const { session } = useAuth();
  const [messages, setMessages] = useState<GlobalChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [rules, setRules] = useState<CommunityRules | null>(null);
  const [selfMutedUntil, setSelfMutedUntil] = useState<string | undefined>(undefined);
  const [presence, setPresence] = useState<{
    onlineCount: number;
    onlineUsers: ChatOnlineUser[];
  }>({ onlineCount: 0, onlineUsers: [] });
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  const [typingHandles, setTypingHandles] = useState<Record<string, number>>({});
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [replyTo, setReplyTo] = useState<GlobalChatMessage | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [emojiMenuMsgId, setEmojiMenuMsgId] = useState<string | null>(null);
  const [unreadNewCount, setUnreadNewCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);

  const isMod = Boolean(
    session &&
      ['super_admin', 'admin', 'community_moderator', 'moderator'].includes(
        session.user.role
      )
  );

  const normalizePresence = (p?: {
    onlineCount?: number;
    onlineUsers?: ChatOnlineUser[];
    users?: ChatOnlineUser[];
  }) => {
    const list = Array.isArray(p?.onlineUsers)
      ? p.onlineUsers
      : Array.isArray(p?.users)
        ? p.users
        : [];
    return {
      onlineCount: typeof p?.onlineCount === 'number' ? p.onlineCount : list.length,
      onlineUsers: list,
    };
  };

  const loadMessages = async () => {
    try {
      const res = await apiRequest<{
        messages: GlobalChatMessage[];
        hasMore?: boolean;
        nextCursor?: string | null;
        rules?: CommunityRules;
        selfMutedUntil?: string;
        presence?: {
          onlineCount?: number;
          onlineUsers?: ChatOnlineUser[];
          users?: ChatOnlineUser[];
        };
        blockedUserIds?: string[];
      }>('/api/chat/messages?limit=50');
      setMessages(Array.isArray(res.messages) ? res.messages : []);
      setHasMore(Boolean(res.hasMore));
      setNextCursor(res.nextCursor ?? null);
      if (res.rules) setRules(res.rules);
      setSelfMutedUntil(res.selfMutedUntil);
      setPresence(normalizePresence(res.presence));
      setBlockedIds(Array.isArray(res.blockedUserIds) ? res.blockedUserIds : []);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Could not load global live chat.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleLoadOlder = async () => {
    if (!nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    const container = scrollContainerRef.current;
    const prevScrollHeight = container?.scrollHeight ?? 0;
    try {
      const res = await apiRequest<{
        messages: GlobalChatMessage[];
        hasMore?: boolean;
        nextCursor?: string | null;
      }>(`/api/chat/messages?limit=50&before=${encodeURIComponent(nextCursor)}`);
      setMessages((prev) => {
        const existing = new Set(prev.map((m) => m.id));
        const older = res.messages.filter((m) => !existing.has(m.id));
        return [...older, ...prev];
      });
      setHasMore(Boolean(res.hasMore));
      setNextCursor(res.nextCursor ?? null);
      requestAnimationFrame(() => {
        if (container) {
          container.scrollTop = container.scrollHeight - prevScrollHeight;
        }
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load older messages.');
    } finally {
      setLoadingOlder(false);
    }
  };

  useEffect(() => {
    void loadMessages();
  }, [wsAuthenticated]);

  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setTypingHandles((prev) => {
        const entries = Object.entries(prev).filter(([, ts]) => now - ts < 4000);
        if (entries.length === Object.keys(prev).length) return prev;
        return Object.fromEntries(entries);
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!lastWsEvent) return;
    const { type, payload } = lastWsEvent;
    if (type === 'chat:message' && payload.message) {
      const m = payload.message as GlobalChatMessage;
      setMessages((prev) =>
        prev.some((x) => x.id === m.id) ? prev : [...prev, m]
      );
      if (isNearBottomRef.current || m.userId === session?.user.id) {
        requestAnimationFrame(() => {
          feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
        });
      } else {
        setUnreadNewCount((n) => n + 1);
      }
    } else if (type === 'chat:edited' && payload.message) {
      const m = payload.message as GlobalChatMessage;
      setMessages((prev) => prev.map((x) => (x.id === m.id ? m : x)));
    } else if (type === 'chat:presence') {
      setPresence(normalizePresence(payload));
    } else if (type === 'chat:reaction') {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === payload.messageId ? { ...m, reactions: payload.reactions } : m
        )
      );
    } else if (type === 'chat:deleted') {
      setMessages((prev) => prev.filter((m) => m.id !== payload.messageId));
    } else if (
      type === 'chat:typing' &&
      payload.handle &&
      payload.userId !== session?.user.id
    ) {
      setTypingHandles((prev) => {
        const next = { ...prev };
        if (payload.isTyping) next[payload.handle] = Date.now();
        else delete next[payload.handle];
        return next;
      });
    } else if (type === 'chat:error' && payload.error) {
      setError(payload.error);
    }
  }, [lastWsEvent?.seq]);

  const visibleMessages = useMemo(
    () => messages.filter((m) => !blockedIds.includes(m.userId)),
    [messages, blockedIds]
  );

  useEffect(() => {
    if (!loading && visibleMessages.length > 0 && isNearBottomRef.current) {
      feedEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    }
  }, [loading]);

  const activeTypers = useMemo(() => {
    const now = Date.now();
    return Object.entries(typingHandles)
      .filter(([, ts]) => now - ts < 4000)
      .map(([h]) => h);
  }, [typingHandles]);

  const maxChatLen = rules?.maxChatLength ?? 500;
  const isMuted = Boolean(selfMutedUntil && Date.parse(selfMutedUntil) > Date.now());

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || sending || isMuted) return;
    setError(null);
    setSending(true);
    try {
      const res = await apiRequest<{ message: GlobalChatMessage }>(
        '/api/chat/messages',
        {
          method: 'POST',
          body: { body: clean, replyToId: replyTo?.id },
        }
      );
      setMessages((prev) =>
        prev.some((x) => x.id === res.message.id)
          ? prev
          : [...prev, res.message]
      );
      setDraft('');
      setReplyTo(null);
      sendWs?.({ type: 'chat_typing', isTyping: false });
      requestAnimationFrame(() => {
        feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleReaction = async (messageId: string, reaction: string) => {
    try {
      const res = await apiRequest<{ reactions: Record<string, string[]> }>(
        `/api/chat/messages/${messageId}/react`,
        { method: 'POST', body: { reaction } }
      );
      setMessages((prev) =>
        prev.map((item) =>
          item.id === messageId ? { ...item, reactions: res.reactions } : item
        )
      );
      setEmojiMenuMsgId(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update reaction.');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <div className="relative flex flex-col rounded-xl border border-white/[0.12] bg-[#151515] p-5 lg:col-span-9">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.1] pb-3.5">
          <div className="flex items-center gap-2.5">
            <MessageCircle className="h-4 w-4 text-[#D9D9D9]" />
            <h3 className="text-sm font-semibold text-[#F5F5F5]">
              Global Live Trader Chat
            </h3>
            {rules && rules.slowModeSeconds > 0 && (
              <span className="font-mono text-[11px] text-[#A5A5A5]">
                · Slow mode {rules.slowModeSeconds}s
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-[#A5A5A5]">
            {wsConnected && wsAuthenticated && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-emerald-400"
                title="WebSocket connected"
              />
            )}
            <span className="tabular-nums">{presence.onlineCount} online</span>
            <span aria-hidden="true">·</span>
            <span>
              {wsConnected && wsAuthenticated
                ? 'Live WebSocket'
                : wsConnected
                  ? 'Syncing'
                  : 'REST Sync'}
            </span>
          </div>
        </div>

        {isMuted && selfMutedUntil && (
          <div className="mt-3 rounded-lg border border-amber-400/35 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
            Chat posting paused until {new Date(selfMutedUntil).toLocaleString()}.
          </div>
        )}

        <div
          ref={scrollContainerRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
            isNearBottomRef.current = nearBottom;
            if (nearBottom) setUnreadNewCount(0);
          }}
          className="mt-3 h-[440px] space-y-1.5 overflow-y-auto pr-1"
        >
          {hasMore && (
            <div className="pb-2 text-center">
              <button
                type="button"
                disabled={loadingOlder}
                onClick={() => void handleLoadOlder()}
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] bg-[#202020] px-3 py-1 text-[11px] text-[#D9D9D9] hover:border-white/30 disabled:opacity-50"
              >
                <ChevronUp className="h-3.5 w-3.5" />
                <span>{loadingOlder ? 'Loading history...' : 'Load older messages'}</span>
              </button>
            </div>
          )}

          {loading ? (
            <div className="py-20 text-center text-xs text-[#A5A5A5]">
              Connecting to live trader channel...
            </div>
          ) : visibleMessages.length === 0 ? (
            <div className="py-20 text-center text-xs text-[#A5A5A5]">
              No messages yet. Share a market level or start the conversation.
            </div>
          ) : (
            visibleMessages.map((m, idx) => {
              const prev = idx > 0 ? visibleMessages[idx - 1] : null;
              const isGrouped =
                Boolean(prev) &&
                prev!.userId === m.userId &&
                !m.replyToId &&
                Date.parse(m.createdAt) - Date.parse(prev!.createdAt) < 180_000;
              const quoted = m.replyToId
                ? messages.find((q) => q.id === m.replyToId)
                : undefined;
              const isAuthor = m.userId === session?.user.id;
              const activeReactions = Object.entries(m.reactions ?? {}).filter(
                ([, users]) => users.length > 0
              );

              return (
                <div
                  key={m.id}
                  className={`group rounded-lg border border-transparent px-3 py-1.5 text-xs transition-colors hover:border-white/[0.08] hover:bg-[#101010] ${
                    isGrouped ? 'pt-0.5' : 'mt-2 pt-2'
                  }`}
                >
                  {!isGrouped && (
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenProfile?.(m.authorHandle)}
                          className="shrink-0"
                        >
                          <TraderAvatar
                            displayName={m.authorName}
                            handle={m.authorHandle}
                            avatarUrl={m.avatarUrl}
                            size="sm"
                          />
                        </button>
                        <TraderIdentityMeta
                          displayName={m.authorName}
                          handle={m.authorHandle}
                          verified={m.verified}
                          role={m.authorRole}
                          onClick={() => onOpenProfile?.(m.authorHandle)}
                        />
                        <span className="font-mono text-[10px] text-[#A5A5A5] tabular-nums">
                          {new Date(m.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-[#A5A5A5] opacity-80 group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={() => setReplyTo(m)}
                          className="hover:text-[#F5F5F5]"
                        >
                          Reply
                        </button>
                        <button
                          type="button"
                          aria-label="React to message"
                          onClick={() =>
                            setEmojiMenuMsgId((cur) => (cur === m.id ? null : m.id))
                          }
                          className="hover:text-[#F5F5F5]"
                        >
                          <SmilePlus className="h-3.5 w-3.5" />
                        </button>
                        {isAuthor && (
                          <button
                            type="button"
                            aria-label="Edit message"
                            onClick={() => {
                              setEditingMsgId(m.id);
                              setEditDraft(m.body);
                            }}
                            className="hover:text-[#F5F5F5]"
                          >
                            <Edit3 className="h-3 w-3" />
                          </button>
                        )}
                        {!isAuthor && (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest('/api/community/report', {
                                  method: 'POST',
                                  body: {
                                    targetType: 'chat_message',
                                    targetId: m.id,
                                    reason: 'Reported in global chat',
                                  },
                                });
                                setError('Message reported to moderation.');
                              }}
                              title="Report message"
                              className="hover:text-[#F5F5F5]"
                            >
                              <Flag className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest('/api/chat/block', {
                                  method: 'POST',
                                  body: { userId: m.userId },
                                });
                                setBlockedIds((prevIds) =>
                                  prevIds.includes(m.userId)
                                    ? prevIds
                                    : [...prevIds, m.userId]
                                );
                              }}
                              title="Block user"
                              className="hover:text-red-300"
                            >
                              <Ban className="h-3 w-3" />
                            </button>
                          </>
                        )}
                        {isMod && !isAuthor && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest('/api/admin/chat/mute', {
                                method: 'POST',
                                body: { userId: m.userId, minutes: 30 },
                              });
                              setError(`Muted @${m.authorHandle} for 30m.`);
                            }}
                            className="text-[10px] text-amber-300 hover:underline"
                          >
                            Mute 30m
                          </button>
                        )}
                        {(isAuthor || isMod) && (
                          <button
                            type="button"
                            aria-label="Delete message"
                            onClick={async () => {
                              await apiRequest(`/api/chat/messages/${m.id}`, {
                                method: 'DELETE',
                              });
                              setMessages((prevList) =>
                                prevList.filter((x) => x.id !== m.id)
                              );
                            }}
                            className="hover:text-red-300"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className={isGrouped ? 'pl-[42px]' : 'mt-1 pl-[42px]'}>
                    {quoted && (
                      <div className="mb-1 rounded bg-[#202020]/70 px-2.5 py-1 text-[11px] text-[#A5A5A5]">
                        Replying to @{quoted.authorHandle}: {quoted.body.slice(0, 72)}
                      </div>
                    )}

                    {editingMsgId === m.id ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          className="flex-1 rounded border border-white/[0.14] bg-[#0B0B0B] px-2.5 py-1 text-xs text-[#F5F5F5]"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await apiRequest<{ message: GlobalChatMessage }>(
                              `/api/chat/messages/${m.id}`,
                              { method: 'PATCH', body: { body: editDraft } }
                            );
                            setMessages((prevList) =>
                              prevList.map((x) => (x.id === m.id ? res.message : x))
                            );
                            setEditingMsgId(null);
                          }}
                          className="rounded bg-[#F5F5F5] px-2.5 py-1 text-[11px] font-semibold text-[#080808]"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMsgId(null)}
                          className="text-[11px] text-[#A5A5A5]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-[13px] leading-relaxed text-[#D9D9D9]">
                          {m.body}
                          {m.editedAt && (
                            <span className="ml-1.5 text-[10px] text-[#A5A5A5]">
                              (edited)
                            </span>
                          )}
                        </p>
                        {isGrouped && (
                          <div className="flex shrink-0 items-center gap-1.5 opacity-0 group-hover:opacity-100 text-[#A5A5A5]">
                            <button
                              type="button"
                              onClick={() =>
                                setEmojiMenuMsgId((cur) => (cur === m.id ? null : m.id))
                              }
                            >
                              <SmilePlus className="h-3 w-3" />
                            </button>
                            {(isAuthor || isMod) && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiRequest(`/api/chat/messages/${m.id}`, {
                                    method: 'DELETE',
                                  });
                                  setMessages((prevList) =>
                                    prevList.filter((x) => x.id !== m.id)
                                  );
                                }}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Emoji Picker Popover */}
                    {emojiMenuMsgId === m.id && (
                      <div className="mt-1.5 inline-flex items-center gap-1 rounded-lg border border-white/[0.14] bg-[#202020] p-1">
                        {QUICK_EMOJIS.map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => void handleToggleReaction(m.id, em)}
                            className="rounded px-1.5 py-0.5 text-sm hover:bg-white/10"
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Active Reactions */}
                    {activeReactions.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {activeReactions.map(([rx, userIds]) => {
                          const label =
                            rx === 'up'
                              ? '👍'
                              : rx === 'fire'
                                ? '🔥'
                                : rx === 'insight'
                                  ? '💡'
                                  : rx;
                          const reactedByMe =
                            session && userIds.includes(session.user.id);
                          return (
                            <button
                              key={rx}
                              type="button"
                              onClick={() => void handleToggleReaction(m.id, rx)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] tabular-nums transition-colors ${
                                reactedByMe
                                  ? 'border-white/35 bg-[#202020] text-[#F5F5F5]'
                                  : 'border-white/[0.1] text-[#A5A5A5] hover:border-white/25'
                              }`}
                            >
                              <span>{label}</span>
                              <span>{userIds.length}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={feedEndRef} />
        </div>

        {unreadNewCount > 0 && (
          <button
            type="button"
            onClick={() => {
              setUnreadNewCount(0);
              feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
            }}
            className="mx-auto mt-2 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-[#202020] px-3.5 py-1 text-xs font-medium text-[#F5F5F5]"
          >
            <ArrowDown className="h-3.5 w-3.5" />
            <span>
              {unreadNewCount} new {unreadNewCount === 1 ? 'message' : 'messages'}
            </span>
          </button>
        )}

        {activeTypers.length > 0 && (
          <div className="mt-1.5 text-[11px] text-[#A5A5A5]">
            {activeTypers.map((h) => `@${h}`).join(', ')} typing...
          </div>
        )}
        {error && <div className="mt-2 text-xs text-amber-300">{error}</div>}
        {replyTo && (
          <div className="mt-2 flex items-center justify-between rounded-lg border border-white/[0.1] bg-[#0B0B0B] px-3 py-1.5 text-[11px] text-[#A5A5A5]">
            <span>Replying to @{replyTo.authorHandle}</span>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              className="text-[#F5F5F5] hover:underline"
            >
              Cancel
            </button>
          </div>
        )}

        <form onSubmit={handleSend} className="mt-3 flex gap-2">
          <input
            type="text"
            disabled={isMuted}
            maxLength={maxChatLen}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (wsAuthenticated) {
                sendWs?.({ type: 'chat_typing', isTyping: e.target.value.length > 0 });
              }
            }}
            placeholder={
              isMuted
                ? 'Chat input disabled while muted'
                : 'Message the global trading floor...'
            }
            className="flex-1 rounded-lg border border-white/[0.12] bg-[#0B0B0B] px-3.5 py-2 text-xs text-[#F5F5F5] placeholder-[#A5A5A5]/70 outline-none focus:border-white/35 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={sending || isMuted || !draft.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5F5F5] px-4 py-2 text-xs font-semibold text-[#080808] transition-colors hover:bg-white disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{sending ? 'Sending...' : 'Send'}</span>
          </button>
        </form>
      </div>

      {/* Online Presence Sidebar */}
      <aside className="rounded-xl border border-white/[0.12] bg-[#151515] p-5 lg:col-span-3">
        <div className="flex items-center justify-between border-b border-white/[0.1] pb-3 text-xs font-semibold text-[#F5F5F5]">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#D9D9D9]" />
            <span>Online Traders</span>
          </div>
          <span className="font-mono text-[#A5A5A5] tabular-nums">
            {presence.onlineCount}
          </span>
        </div>
        <div className="mt-3 space-y-2 text-xs">
          {presence.onlineUsers.length === 0 ? (
            <p className="text-[#A5A5A5]">Waiting for authenticated presence...</p>
          ) : (
            presence.onlineUsers.map((u) => (
              <button
                key={u.userId}
                type="button"
                onClick={() => onOpenProfile?.(u.handle)}
                className="flex w-full items-center gap-2.5 rounded-lg border border-white/[0.08] bg-[#101010] px-3 py-2 text-left transition-colors hover:border-white/25"
              >
                <TraderAvatar
                  displayName={u.displayName}
                  handle={u.handle}
                  avatarUrl={u.avatarUrl}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-[#F5F5F5]">
                    {u.displayName || u.handle}
                  </div>
                  <div className="truncate font-mono text-[10px] text-[#A5A5A5]">
                    @{u.handle}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </aside>
    </div>
  );
};
