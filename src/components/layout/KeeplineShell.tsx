import React, { useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  Briefcase,
  CandlestickChart,
  Compass,
  Crosshair,
  FlaskConical,
  GraduationCap,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  MessageCircle,
  MessageSquare,
  Radio,
  Settings,
  Shield,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../lib/apiClient';
import type { MarketFeedStatus, UserRole } from '../../server/types';
import { FeedStatusBadge } from '../keepline/FeedStatusBadge';

export type KeeplinePage =
  | 'dashboard'
  | 'trading'
  | 'portfolio'
  | 'watchlist'
  | 'courses'
  | 'drills'
  | 'strategies'
  | 'backtesting'
  | 'journal'
  | 'community'
  | 'chat'
  | 'profile'
  | 'settings'
  | 'admin';

const ADMIN_PORTAL_ROLES: UserRole[] = [
  'super_admin',
  'admin',
  'course_manager',
  'community_moderator',
  'support_staff',
  'moderator',
];

const PRIMARY_NAV: { id: KeeplinePage; label: string }[] = [
  { id: 'dashboard', label: 'Overview' },
  { id: 'trading', label: 'Trading Desk' },
  { id: 'portfolio', label: 'Portfolio' },
  { id: 'courses', label: 'Courses' },
  { id: 'journal', label: 'Journal' },
  { id: 'community', label: 'Community' },
];

const ALL_NAV_GROUPS: {
  label: string;
  adminOnly?: boolean;
  items: {
    id: KeeplinePage;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[];
}[] = [
  {
    label: 'Markets & Execution',
    items: [
      { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
      { id: 'trading', label: 'Trading Desk', icon: CandlestickChart },
      { id: 'portfolio', label: 'Portfolio & Ledger', icon: Briefcase },
      { id: 'watchlist', label: 'Watchlists', icon: ListChecks },
    ],
  },
  {
    label: 'Research & Strategy',
    items: [
      { id: 'courses', label: 'Courses', icon: GraduationCap },
      { id: 'drills', label: 'Chart Drills', icon: Crosshair },
      { id: 'strategies', label: 'Strategy Lab', icon: FlaskConical },
      { id: 'backtesting', label: 'Backtesting', icon: BarChart3 },
      { id: 'journal', label: 'Trading Journal', icon: Compass },
    ],
  },
  {
    label: 'Community',
    items: [
      { id: 'community', label: 'Community & Leaderboard', icon: MessageSquare },
      { id: 'chat', label: 'Global Live Chat', icon: MessageCircle },
    ],
  },
  {
    label: 'Account',
    items: [
      { id: 'profile', label: 'Trader Profile', icon: User },
      { id: 'settings', label: 'Settings & Security', icon: Settings },
    ],
  },
  {
    label: 'Operations',
    adminOnly: true,
    items: [{ id: 'admin', label: 'Admin Portal', icon: Shield }],
  },
];

const PAGE_LABELS: Record<KeeplinePage, string> = {
  dashboard: 'Overview',
  trading: 'Trading Desk',
  portfolio: 'Portfolio & Ledger',
  watchlist: 'Watchlists',
  courses: 'Courses',
  drills: 'Chart Drills',
  strategies: 'Strategy Lab',
  backtesting: 'Backtesting',
  journal: 'Trading Journal',
  community: 'Community',
  chat: 'Global Live Chat',
  profile: 'Trader Profile',
  settings: 'Settings & Security',
  admin: 'Keepline Admin Portal',
};

interface KeeplineShellProps {
  activePage: KeeplinePage;
  onNavigate: (page: KeeplinePage) => void;
  onOpenVerifyEmail: () => void;
  wsConnected: boolean;
  feedSummaryStatus: MarketFeedStatus;
  children: React.ReactNode;
}

export const KeeplineShell: React.FC<KeeplineShellProps> = ({
  activePage,
  onNavigate,
  onOpenVerifyEmail,
  wsConnected,
  feedSummaryStatus,
  children,
}) => {
  const { session, logout, refreshMe, markNotificationLocal } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 28);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const notifications = session?.notifications ?? [];
  const activeAchievementToast = !notifOpen
    ? notifications.find(
        (n) => n.category === 'achievement' && !n.read && !n.popupDismissed
      )
    : undefined;

  const handleDismissAchievementPopup = async (id: string) => {
    markNotificationLocal(id, { popupDismissed: true });
    try {
      await apiRequest(`/api/auth/notifications/${id}/dismiss-popup`, {
        method: 'POST',
      });
    } catch {
      // Keep local dismissal to avoid nagging the user
    }
  };

  useEffect(() => {
    if (!activeAchievementToast) return;
    const id = activeAchievementToast.id;
    const timer = setTimeout(() => {
      void handleDismissAchievementPopup(id);
    }, 5500);
    return () => clearTimeout(timer);
  }, [activeAchievementToast?.id]);

  if (!session) return null;
  const { user, profile } = session;
  const isStaff = ADMIN_PORTAL_ROLES.includes(user.role);
  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleMarkRead = async (id: string) => {
    markNotificationLocal(id, { read: true, popupDismissed: true });
    try {
      await apiRequest(`/api/auth/notifications/${id}/read`, { method: 'POST' });
    } catch {
      await refreshMe();
    }
  };

  const handleMarkAllRead = async () => {
    markNotificationLocal('all', { read: true, popupDismissed: true });
    try {
      await apiRequest('/api/auth/notifications/read-all', { method: 'POST' });
    } catch {
      await refreshMe();
    }
  };

  const navigateAndClose = (page: KeeplinePage) => {
    onNavigate(page);
    setDrawerOpen(false);
  };

  const isTradingTerminal = activePage === 'trading';
  const isImmersiveOverview = activePage === 'dashboard';

  return (
    <div
      className={
        isTradingTerminal
          ? 'relative z-10 h-screen w-screen overflow-hidden bg-[#080808] text-[#F5F5F5]'
          : isImmersiveOverview
            ? 'relative z-10 flex min-h-screen flex-col bg-[#080808] text-[#F5F5F5]'
            : 'bg-keepline-fluted relative z-10 flex min-h-screen flex-col text-[#F5F5F5]'
      }
    >
      {/* Top Navigation */}
      <header
        className={
          isTradingTerminal
            ? 'pointer-events-none fixed inset-x-0 top-0 z-30 flex justify-center px-3'
            : isImmersiveOverview
              ? `fixed inset-x-0 top-0 z-30 w-full transition-colors duration-300 ${
                  scrolled
                    ? 'border-b border-white/[0.12] bg-[#080808]/92 py-3'
                    : 'bg-gradient-to-b from-[#080808]/88 via-[#080808]/40 to-transparent py-4'
                }`
              : 'sticky top-0 z-30 w-full pt-4 pb-2'
        }
      >
        <div
          className={
            isTradingTerminal
              ? 'glass-notch pointer-events-auto flex h-10 w-fit max-w-full items-center justify-between gap-3 sm:gap-5 rounded-b-[20px] px-4 sm:px-5'
              : 'mx-auto flex w-full max-w-[1380px] items-center justify-between gap-4 px-5 sm:px-8'
          }
        >
          {/* Brand Mark */}
          <button
            type="button"
            onClick={() => navigateAndClose('dashboard')}
            className="group flex items-center gap-2 text-left whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E56B4E]/60 rounded"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4 text-slate-200 transition-transform duration-200 group-hover:scale-105"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              aria-hidden="true"
            >
              <path
                d="M3 14c2.5-4 4.5-4 7 0s4.5 4 7 0 2.5-2.5 4-4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="font-display text-[14px] font-semibold tracking-[0.14em] text-white">
              KEEPLINE
            </span>
          </button>

          {/* Center Primary Navigation */}
          <nav
            aria-label="Primary navigation"
            className={
              isTradingTerminal
                ? 'hidden items-center gap-0.5 border-x border-white/[0.1] px-2.5 lg:flex'
                : isImmersiveOverview
                  ? `hidden items-center gap-1 rounded-full border px-2 py-1 transition-colors duration-300 lg:flex ${
                      scrolled
                        ? 'border-white/[0.12] bg-[#151515]/95'
                        : 'border-white/[0.12] bg-[#151515]/90'
                    }`
                  : 'hidden items-center gap-1 rounded-full border border-white/[0.12] bg-[#151515]/85 px-2 py-1.5 backdrop-blur-xl shadow-[0_14px_34px_-12px_rgba(0,0,0,0.75)] lg:flex'
            }
          >
            {PRIMARY_NAV.map((item) => {
              const active = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateAndClose(item.id)}
                  className={
                    isTradingTerminal
                      ? `inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'border border-zinc-300/40 bg-zinc-200/15 text-zinc-100'
                            : 'border border-transparent text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                        }`
                      : `relative inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-zinc-200/12 text-white'
                            : 'text-zinc-300/80 hover:bg-white/[0.05] hover:text-white'
                        }`
                  }
                >
                  <span>{item.label}</span>
                  {active && !isTradingTerminal && (
                    <span
                      className="absolute inset-x-4 -bottom-[1px] h-[1.5px] rounded-full bg-zinc-200"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Utility Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isStaff && (
              <button
                type="button"
                onClick={() => navigateAndClose('admin')}
                className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors md:flex whitespace-nowrap shrink-0 ${
                  isTradingTerminal || isImmersiveOverview ? '' : 'backdrop-blur-lg'
                } ${
                  activePage === 'admin'
                    ? 'border-white/30 bg-[#202020] text-[#F5F5F5]'
                    : 'border-white/[0.12] bg-[#151515]/90 text-[#D9D9D9] hover:border-white/30'
                }`}
              >
                <Shield className="h-3.5 w-3.5 text-[#D9D9D9]" />
                <span>Admin</span>
              </button>
            )}

            <div
              className={`hidden items-center gap-1.5 rounded-full border border-white/[0.12] px-2.5 py-1 sm:flex whitespace-nowrap ${
                isTradingTerminal
                  ? 'bg-white/[0.04]'
                  : isImmersiveOverview
                    ? 'bg-[#151515]/90'
                    : 'bg-white/[0.04] backdrop-blur-lg'
              }`}
            >
              <Radio
                className={`h-3.5 w-3.5 ${
                  wsConnected && feedSummaryStatus === 'LIVE'
                    ? 'text-emerald-400'
                    : 'text-[#A5A5A5]'
                }`}
              />
              <FeedStatusBadge status={feedSummaryStatus} compact />
            </div>

            {/* Notifications Circular Control + Achievement Unlocked Toast */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                className={`relative flex items-center justify-center rounded-full border border-white/[0.12] text-[#D9D9D9] transition-colors hover:border-white/30 hover:text-[#F5F5F5] ${
                  isTradingTerminal
                    ? 'h-7 w-7 bg-white/[0.04] hover:bg-white/[0.08]'
                    : isImmersiveOverview
                      ? 'h-9 w-9 bg-[#151515]/90 hover:bg-[#202020]'
                      : 'h-9 w-9 bg-white/[0.04] hover:bg-white/[0.08] backdrop-blur-xl'
                }`}
              >
                <Bell className={isTradingTerminal ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
                {unreadCount > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-zinc-200 px-1 font-mono text-[10px] font-semibold text-zinc-950">
                    {unreadCount}
                  </span>
                )}
              </button>

              {/* Subtle Bell-Anchored Achievement Unlocked Toast */}
              {activeAchievementToast && (
                <div
                  role="status"
                  aria-live="polite"
                  className="fixed right-3 top-14 z-40 w-[290px] rounded-xl border border-zinc-300/25 bg-[#0b0b0e]/95 px-3.5 py-2.5 text-xs shadow-[0_18px_40px_-10px_rgba(0,0,0,0.85)] backdrop-blur-xl transition-all duration-200 sm:absolute sm:right-0 sm:top-full sm:mt-2.5 sm:w-[310px]"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-300/30 bg-zinc-200/10 text-zinc-200">
                      <Award className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-300">
                          Achievement Unlocked
                        </span>
                        <button
                          type="button"
                          aria-label="Dismiss notification"
                          onClick={() =>
                            void handleDismissAchievementPopup(
                              activeAchievementToast.id
                            )
                          }
                          className="text-zinc-400 transition-colors hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-0.5 truncate font-semibold text-zinc-100">
                        {activeAchievementToast.metadata?.achievementTitle ||
                          activeAchievementToast.title.replace(
                            /^Achievement Unlocked:\s*/i,
                            ''
                          )}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-zinc-400">
                        {activeAchievementToast.body}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {notifOpen && (
                <div className="glass-panel-popover absolute right-0 mt-2.5 z-40 w-80 rounded-2xl p-4">
                  <div className="flex items-center justify-between border-b border-white/[0.1] pb-2.5 text-xs font-semibold text-slate-100">
                    <span>Workspace Alerts</span>
                    <div className="flex items-center gap-3">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleMarkAllRead()}
                          className="text-[11px] font-medium text-zinc-200 hover:underline"
                        >
                          Mark all read
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-zinc-400 hover:text-white"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-0.5">
                    {notifications.length === 0 ? (
                      <p className="py-5 text-center text-xs text-zinc-400">
                        No notifications yet.
                      </p>
                    ) : (
                      notifications.map((n) => {
                        const isAchievement = n.category === 'achievement';
                        return (
                          <div
                            key={n.id}
                            className={`rounded-xl border px-3 py-2.5 text-xs ${
                              n.read
                                ? 'border-white/[0.06] bg-white/[0.02] text-zinc-400'
                                : isAchievement
                                  ? 'border-zinc-300/35 bg-zinc-200/[0.08] text-zinc-100'
                                  : 'border-zinc-300/25 bg-white/[0.05] text-zinc-100'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 font-medium">
                              {isAchievement && (
                                <Award className="h-3.5 w-3.5 shrink-0 text-zinc-200" />
                              )}
                              <span className="truncate">{n.title}</span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-zinc-300/80">
                              {n.body}
                            </div>
                            {!n.read && (
                              <button
                                type="button"
                                onClick={() => void handleMarkRead(n.id)}
                                className="mt-1.5 text-[11px] font-medium text-zinc-200 hover:underline"
                              >
                                Mark read
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Direct Settings Page Link */}
            <button
              type="button"
              onClick={() => navigateAndClose('settings')}
              aria-label="Account Settings"
              title="Settings"
              className={`flex items-center justify-center rounded-full border transition-colors ${
                isTradingTerminal
                  ? 'h-7 w-7'
                  : isImmersiveOverview
                    ? 'h-9 w-9'
                    : 'h-9 w-9 backdrop-blur-xl'
              } ${
                activePage === 'settings'
                  ? 'border-white/30 bg-[#202020] text-[#F5F5F5]'
                  : isImmersiveOverview
                    ? 'border-white/[0.12] bg-[#151515]/90 text-[#D9D9D9] hover:border-white/30 hover:bg-[#202020] hover:text-[#F5F5F5]'
                    : 'border-white/[0.12] bg-white/[0.04] text-[#D9D9D9] hover:border-white/30 hover:bg-white/[0.08] hover:text-[#F5F5F5]'
              }`}
            >
              <Settings className={isTradingTerminal ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
            </button>

            {/* Workspace Command Drawer Trigger */}
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open workspace menu"
              className={`flex items-center gap-1.5 rounded-full border border-white/[0.12] px-2.5 text-xs font-medium text-[#F5F5F5] transition-colors hover:border-white/30 hover:text-white whitespace-nowrap shrink-0 ${
                isTradingTerminal
                  ? 'h-7 bg-white/[0.04] hover:bg-white/[0.08]'
                  : isImmersiveOverview
                    ? 'h-9 px-3 bg-[#151515]/90 hover:bg-[#202020]'
                    : 'h-9 px-3 bg-white/[0.04] hover:bg-white/[0.08] backdrop-blur-xl'
              }`}
            >
              <Menu className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Workspace</span>
            </button>
          </div>
        </div>

        {/* Sub-page breadcrumb / quick bar when visiting non-overview pages (omitted in full-screen Trading Desk) */}
        {activePage !== 'dashboard' && !isTradingTerminal && (
          <div className="mx-auto mt-2.5 flex w-full max-w-[1380px] items-center justify-between px-5 sm:px-8">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <button
                type="button"
                onClick={() => navigateAndClose('dashboard')}
                className="hover:text-slate-100 transition-colors"
              >
                Overview
              </button>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-slate-100">
                {PAGE_LABELS[activePage]}
              </span>
            </div>
            <span className="hidden font-mono text-[11px] text-slate-400 sm:inline">
              {profile.displayName} · @{profile.handle}
            </span>
          </div>
        )}
      </header>

      {/* Slide-out Glass Workspace Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className={
              isTradingTerminal
                ? 'fixed inset-0 bg-black/25 backdrop-blur-[2px]'
                : 'fixed inset-0 bg-black/65 backdrop-blur-xs'
            }
            onClick={() => setDrawerOpen(false)}
          />
          <aside
            className={`${
              isTradingTerminal ? 'glass-panel-popover' : 'keepline-glass-card'
            } relative z-10 flex h-full w-80 max-w-full flex-col justify-between rounded-l-2xl border-r-0 p-5`}
          >
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              <div className="flex items-center justify-between border-b border-white/[0.1] pb-4">
                <div>
                  <div className="font-display text-sm font-semibold tracking-[0.14em] text-white">
                    KEEPLINE
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-400">
                    All Workspace Modules
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close workspace menu"
                  onClick={() => setDrawerOpen(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 text-slate-300 hover:border-white/25 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-5 space-y-5">
                {ALL_NAV_GROUPS.filter((g) => !g.adminOnly || isStaff).map((group) => (
                  <div key={group.label}>
                    <div className="px-2 pb-2 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-400">
                      {group.label}
                    </div>
                    <div className="space-y-1">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        const active = activePage === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => navigateAndClose(item.id)}
                            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium transition-colors ${
                              active
                                ? 'bg-white/[0.1] text-white'
                                : 'text-slate-300/85 hover:bg-white/[0.05] hover:text-white'
                            }`}
                          >
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                active ? 'text-zinc-100' : 'text-zinc-400'
                              }`}
                            />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-4 border-t border-white/[0.1] pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="truncate font-medium text-slate-100">
                  {profile.displayName}
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  @{profile.handle}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void logout()}
                className="mt-3.5 flex w-full items-center justify-between rounded-xl border border-white/[0.12] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-white/25 hover:text-white"
              >
                <span>Sign Out</span>
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Email Verification Reminder (Portfolio also renders dedicated full banner) */}
      {!user.emailVerified && !isTradingTerminal && activePage !== 'portfolio' && (
        <div
          className={
            isImmersiveOverview
              ? 'pointer-events-none fixed inset-x-0 top-[68px] z-20 mx-auto flex w-full max-w-[1380px] justify-end px-5 sm:px-8'
              : 'mx-auto mt-1 flex w-full max-w-[1380px] px-5 sm:px-8'
          }
        >
          <div
            className={
              isImmersiveOverview
                ? 'pointer-events-auto flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-300/25 bg-[#0b0b0e]/95 px-3.5 py-2 text-xs text-zinc-200 shadow-lg'
                : 'flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-300/20 bg-zinc-200/[0.06] px-4 py-2 text-xs text-zinc-200 backdrop-blur-md'
            }
          >
            <span>
              Email verification pending for{' '}
              <span className="font-mono">{user.email}</span>
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onOpenVerifyEmail}
                className="rounded-full bg-zinc-200 px-3 py-1 text-xs font-semibold text-zinc-950 hover:bg-white"
              >
                Verify Email
              </button>
              <button
                type="button"
                onClick={() => navigateAndClose('settings')}
                className="font-medium text-zinc-300 hover:text-white hover:underline"
              >
                Settings
              </button>
            </div>
          </div>
        </div>
      )}

      <main
        className={
          isTradingTerminal
            ? 'absolute inset-0 h-full w-full overflow-hidden'
            : isImmersiveOverview
              ? 'w-full flex-1'
              : 'mx-auto w-full max-w-[1380px] flex-1 px-5 pb-12 pt-4 sm:px-8'
        }
      >
        {children}
      </main>
    </div>
  );
};
