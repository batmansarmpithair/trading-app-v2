import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Download,
  KeyRound,
  Lock,
  LogOut,
  MailCheck,
  Palette,
  Shield,
  ShieldAlert,
  Sliders,
  Trash2,
  Upload,
  User,
  UserCog,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  ApiError,
  apiRequest,
  downloadAuthenticatedFile,
  setApiToken,
  setCsrfToken,
  uploadCommunityMediaWithProgress,
} from '../../lib/apiClient';
import type { ProfileVisibility } from '../../server/types';

export type SettingsSectionId =
  | 'profile'
  | 'security'
  | 'appearance'
  | 'notifications'
  | 'privacy'
  | 'account';

interface SettingsViewProps {
  onOpenVerifyEmail?: () => void;
}

const NAV_ITEMS: {
  id: SettingsSectionId;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'profile',
    label: 'Account & Profile',
    description: 'Identity, username, avatar & bio',
    icon: User,
  },
  {
    id: 'security',
    label: 'Security',
    description: 'Password, 2FA, sessions & email',
    icon: Shield,
  },
  {
    id: 'appearance',
    label: 'Appearance',
    description: 'Theme, accent, chart & motion',
    icon: Palette,
  },
  {
    id: 'notifications',
    label: 'Notifications',
    description: 'Email, trading & security alerts',
    icon: Bell,
  },
  {
    id: 'privacy',
    label: 'Privacy',
    description: 'Visibility, community & data export',
    icon: Lock,
  },
  {
    id: 'account',
    label: 'Account Management',
    description: 'Account status, sign out & deletion',
    icon: UserCog,
  },
];

const ACCENT_OPTIONS: {
  id: 'gold' | 'terracotta' | 'emerald' | 'blue';
  label: string;
  swatch: string;
}[] = [
  { id: 'gold', label: 'Institutional Gold', swatch: '#D4AF37' },
  { id: 'terracotta', label: 'Copper Terracotta', swatch: '#E56B4E' },
  { id: 'emerald', label: 'Desk Emerald', swatch: '#10B981' },
  { id: 'blue', label: 'Cobalt Blue', swatch: '#5B8DEF' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  onOpenVerifyEmail,
}) => {
  const { session, refreshMe, rotateSession, applyAuthResponse, logout } = useAuth();
  const [section, setSection] = useState<SettingsSectionId>('profile');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Account & Profile state
  const [displayName, setDisplayName] = useState(session?.profile.displayName ?? '');
  const [handle, setHandle] = useState(session?.profile.handle ?? '');
  const [avatarUrl, setAvatarUrl] = useState(session?.profile.avatarUrl ?? '');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [bio, setBio] = useState(session?.profile.bio ?? '');
  const [profileVisibility, setProfileVisibility] = useState<ProfileVisibility>(
    session?.profile.profileVisibility ??
      session?.settings.privacy?.profileVisibility ??
      'public'
  );

  // Inline Change Email inside Profile/Account
  const [showChangeEmail, setShowChangeEmail] = useState(false);
  const [nextEmail, setNextEmail] = useState('');
  const [changeEmailPassword, setChangeEmailPassword] = useState('');
  const [changingEmail, setChangingEmail] = useState(false);

  // Security: Password & Protected TOTP Enrollment
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  const [mfaEnrollPromptOpen, setMfaEnrollPromptOpen] = useState(false);
  const [mfaEnrollPassword, setMfaEnrollPassword] = useState('');
  const [mfaEnrollment, setMfaEnrollment] = useState<{
    secret: string;
    otpauthUrl: string;
  } | null>(null);
  const [mfaVerifyCode, setMfaVerifyCode] = useState('');
  const [mfaDisablePassword, setMfaDisablePassword] = useState('');
  const [mfaLoading, setMfaLoading] = useState(false);
  const [revokingOthers, setRevokingOthers] = useState(false);

  // Appearance & Chart preferences
  const [theme, setTheme] = useState<'dark' | 'light'>(
    session?.settings.theme ?? 'dark'
  );
  const [accentColor, setAccentColor] = useState<
    'gold' | 'terracotta' | 'emerald' | 'blue'
  >(session?.settings.accentColor ?? 'gold');
  const [ambient, setAmbient] = useState(session?.settings.ambientParticles ?? true);
  const [cursorFx, setCursorFx] = useState(session?.settings.cursorParticles ?? true);
  const [density, setDensity] = useState<'low' | 'medium' | 'high'>(
    session?.settings.particleDensity ?? 'medium'
  );
  const [animationsEnabled, setAnimationsEnabled] = useState(
    session?.settings.animationsEnabled ?? true
  );
  const [reducedMotion, setReducedMotion] = useState(
    session?.settings.reducedMotion ?? false
  );
  const [chartType, setChartType] = useState<
    'candles' | 'hollow' | 'bars' | 'line' | 'area'
  >(session?.settings.deskWorkspace?.chartType ?? 'candles');
  const [showGrid, setShowGrid] = useState(
    session?.settings.deskWorkspace?.chartSettings?.showGrid ?? true
  );
  const [autoScale, setAutoScale] = useState(
    session?.settings.deskWorkspace?.chartSettings?.autoScale ?? true
  );
  const [logScale, setLogScale] = useState(
    session?.settings.deskWorkspace?.chartSettings?.logScale ?? false
  );
  const [showPositionLines, setShowPositionLines] = useState(
    session?.settings.deskWorkspace?.chartSettings?.showPositionLines ?? true
  );
  const [showOrderLines, setShowOrderLines] = useState(
    session?.settings.deskWorkspace?.chartSettings?.showOrderLines ?? true
  );

  // Notifications
  const [emailNotifications, setEmailNotifications] = useState(
    session?.settings.notifications?.emailNotifications ?? true
  );
  const [tradingNotifications, setTradingNotifications] = useState(
    session?.settings.notifications?.tradingNotifications ?? true
  );
  const [achievementNotifications, setAchievementNotifications] = useState(
    session?.settings.notifications?.achievementNotifications ?? true
  );
  const [communityNotifications, setCommunityNotifications] = useState(
    session?.settings.notifications?.communityNotifications ?? true
  );
  const [securityAlerts, setSecurityAlerts] = useState(
    session?.settings.notifications?.securityAlerts ?? true
  );

  // Privacy
  const [publicBoard, setPublicBoard] = useState(
    session?.profile.privacyPublicLeaderboard ?? true
  );
  const [showOnlineStatus, setShowOnlineStatus] = useState(
    session?.settings.privacy?.showOnlineStatus ?? true
  );
  const [allowCommunityMentions, setAllowCommunityMentions] = useState(
    session?.settings.privacy?.allowCommunityMentions ?? true
  );
  const [shareStatsOnProfile, setShareStatsOnProfile] = useState(
    session?.settings.privacy?.shareStatsOnProfile ?? true
  );
  const [exporting, setExporting] = useState(false);

  // Account Deletion
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    if (!session) return;
    setDisplayName(session.profile.displayName);
    setHandle(session.profile.handle);
    setAvatarUrl(session.profile.avatarUrl ?? '');
    setBio(session.profile.bio);
    setProfileVisibility(
      session.profile.profileVisibility ??
        session.settings.privacy?.profileVisibility ??
        'public'
    );
    setTheme(session.settings.theme ?? 'dark');
    setAccentColor(session.settings.accentColor ?? 'gold');
    setAmbient(session.settings.ambientParticles);
    setCursorFx(session.settings.cursorParticles);
    setDensity(session.settings.particleDensity);
    setAnimationsEnabled(session.settings.animationsEnabled ?? true);
    setReducedMotion(session.settings.reducedMotion ?? false);
    if (session.settings.deskWorkspace) {
      setChartType(session.settings.deskWorkspace.chartType);
      setShowGrid(session.settings.deskWorkspace.chartSettings.showGrid);
      setAutoScale(session.settings.deskWorkspace.chartSettings.autoScale);
      setLogScale(session.settings.deskWorkspace.chartSettings.logScale);
      setShowPositionLines(
        session.settings.deskWorkspace.chartSettings.showPositionLines
      );
      setShowOrderLines(session.settings.deskWorkspace.chartSettings.showOrderLines);
    }
    setEmailNotifications(session.settings.notifications?.emailNotifications ?? true);
    setTradingNotifications(
      session.settings.notifications?.tradingNotifications ?? true
    );
    setAchievementNotifications(
      session.settings.notifications?.achievementNotifications ?? true
    );
    setCommunityNotifications(
      session.settings.notifications?.communityNotifications ?? true
    );
    setSecurityAlerts(session.settings.notifications?.securityAlerts ?? true);
    setPublicBoard(session.profile.privacyPublicLeaderboard);
    setShowOnlineStatus(session.settings.privacy?.showOnlineStatus ?? true);
    setAllowCommunityMentions(
      session.settings.privacy?.allowCommunityMentions ?? true
    );
    setShareStatsOnProfile(session.settings.privacy?.shareStatsOnProfile ?? true);
  }, [session?.user.id, session?.profile, session?.settings]);

  if (!session) return null;

  const clearFeedback = () => {
    setMsg(null);
    setErr(null);
  };

  const patchSettings = async (body: Record<string, unknown>, successText: string) => {
    clearFeedback();
    setSaving(true);
    try {
      const res = await apiRequest<any>('/api/auth/settings', {
        method: 'PATCH',
        body,
      });
      if (res.user) {
        applyAuthResponse(res);
      } else {
        await refreshMe();
      }
      setMsg(successText);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await patchSettings(
      {
        displayName,
        handle,
        avatarUrl,
        bio,
        profileVisibility,
      },
      'Account and profile details saved.'
    );
  };

  const handleChangeEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setChangingEmail(true);
    try {
      const res = await apiRequest<any>('/api/auth/email-verification/change-email', {
        method: 'POST',
        body: { email: nextEmail, password: changeEmailPassword },
      });
      if (res.user) {
        applyAuthResponse(res);
      } else {
        await refreshMe();
      }
      setShowChangeEmail(false);
      setNextEmail('');
      setChangeEmailPassword('');
      setMsg('Email address updated. Verify your new address with a 6-digit OTP.');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Unable to change email.');
    } finally {
      setChangingEmail(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setChangingPassword(true);
    try {
      const res = await apiRequest<{ token?: string; csrfToken?: string }>(
        '/api/auth/change-password',
        {
          method: 'POST',
          body: { currentPassword, newPassword },
        }
      );
      if (res.token) setApiToken(res.token);
      if (res.csrfToken) setCsrfToken(res.csrfToken);
      await refreshMe();
      setCurrentPassword('');
      setNewPassword('');
      setMsg('Password updated, other sessions signed out, and current session rotated.');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Password change failed.');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleBeginMfaEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setMfaLoading(true);
    try {
      const res = await apiRequest<{ secret: string; otpauthUrl: string }>(
        '/api/auth/mfa/setup',
        {
          method: 'POST',
          body: { password: mfaEnrollPassword },
        }
      );
      setMfaEnrollPassword('');
      setMfaEnrollPromptOpen(false);
      setMfaEnrollment(res);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not verify password for 2FA setup.');
    } finally {
      setMfaLoading(false);
    }
  };

  const handleConfirmEnableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setMfaLoading(true);
    try {
      await apiRequest('/api/auth/mfa/enable', {
        method: 'POST',
        body: { code: mfaVerifyCode },
      });
      setMfaEnrollment(null);
      setMfaVerifyCode('');
      await refreshMe();
      setMsg('Two-factor TOTP authentication enabled.');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Invalid authenticator code.');
    } finally {
      setMfaLoading(false);
    }
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setMfaLoading(true);
    try {
      await apiRequest('/api/auth/mfa/disable', {
        method: 'POST',
        body: { password: mfaDisablePassword },
      });
      setMfaDisablePassword('');
      await refreshMe();
      setMsg('Two-factor authentication disabled.');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not disable 2FA.');
    } finally {
      setMfaLoading(false);
    }
  };

  const handleRevokeOtherSessions = async () => {
    clearFeedback();
    setRevokingOthers(true);
    try {
      const res = await apiRequest<any>('/api/auth/sessions/revoke-others', {
        method: 'POST',
        body: {},
      });
      if (res.user) {
        applyAuthResponse(res);
      } else {
        await refreshMe();
      }
      setMsg(`Signed out of ${res.revokedCount ?? 0} other active session(s).`);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Unable to revoke other sessions.');
    } finally {
      setRevokingOthers(false);
    }
  };

  const handleSaveAppearance = async (e: React.FormEvent) => {
    e.preventDefault();
    const prevDesk = session.settings.deskWorkspace;
    await patchSettings(
      {
        theme,
        accentColor,
        ambientParticles: ambient,
        cursorParticles: cursorFx,
        particleDensity: density,
        animationsEnabled,
        reducedMotion,
        deskWorkspace: {
          ...prevDesk,
          chartType,
          chartSettings: {
            showGrid,
            autoScale,
            logScale,
            showPositionLines,
            showOrderLines,
          },
        },
      },
      'Appearance and chart preferences saved.'
    );
  };

  const handleSaveNotifications = async (e: React.FormEvent) => {
    e.preventDefault();
    await patchSettings(
      {
        notifications: {
          emailNotifications,
          tradingNotifications,
          achievementNotifications,
          communityNotifications,
          securityAlerts,
        },
      },
      'Notification preferences saved.'
    );
  };

  const handleSavePrivacy = async (e: React.FormEvent) => {
    e.preventDefault();
    await patchSettings(
      {
        privacyPublicLeaderboard: publicBoard,
        profileVisibility,
        privacy: {
          profileVisibility,
          showOnlineStatus,
          allowCommunityMentions,
          shareStatsOnProfile,
        },
      },
      'Privacy preferences saved.'
    );
  };

  const handleExportData = async () => {
    clearFeedback();
    setExporting(true);
    try {
      await downloadAuthenticatedFile(
        '/api/auth/export',
        `keepline-account-export-${session.user.id}.json`
      );
      setMsg('Personal account data export downloaded.');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setDeletingAccount(true);
    try {
      await apiRequest('/api/auth/account', {
        method: 'DELETE',
        body: {
          password: deletePassword,
          confirmation: deleteConfirmation,
        },
      });
      await logout();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Account deletion failed.');
    } finally {
      setDeletingAccount(false);
    }
  };

  const initials = (displayName || session.profile.displayName || 'KL')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-slate-100">
            Account Settings
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Manage your Keepline identity, verification status, security controls,
            workspace appearance, notifications, and privacy preferences.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          {session.user.emailVerified ? (
            <span className="inline-flex items-center gap-1.5 border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-mono text-[11px] text-emerald-300">
              <MailCheck className="h-3.5 w-3.5" />
              <span>Verified Email</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onOpenVerifyEmail?.()}
              className="inline-flex items-center gap-1.5 border border-amber-400/40 bg-amber-400/10 px-3 py-1 font-medium text-amber-200 transition-colors hover:bg-amber-400/20"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
              <span>Verify Email</span>
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div className="flex items-center gap-2 border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div
          role="alert"
          className="flex items-center gap-2 border border-red-500/35 bg-red-500/10 px-4 py-2.5 text-xs text-red-200"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
          <span>{err}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Settings Sidebar */}
        <aside className="lg:col-span-3">
          <nav
            aria-label="Settings sections"
            className="flex gap-1.5 overflow-x-auto pb-2 lg:flex-col lg:gap-1 lg:overflow-visible lg:pb-0"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    clearFeedback();
                    setSection(item.id);
                  }}
                  className={`flex shrink-0 items-center gap-3 border px-3.5 py-2.5 text-left transition-colors ${
                    active
                      ? 'border-[#D4AF37]/45 bg-[#D4AF37]/[0.09] text-white'
                      : 'border-white/[0.06] bg-[#080D16]/60 text-slate-300 hover:border-white/[0.14] hover:text-white'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[#D4AF37]' : 'text-slate-400'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold whitespace-nowrap">
                      {item.label}
                    </div>
                    <div className="hidden truncate text-[11px] text-slate-400 lg:block">
                      {item.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Content Area */}
        <div className="lg:col-span-9">
          {section === 'profile' && (
            <div className="space-y-6 border border-white/[0.08] bg-[#080D16]/80 p-6">
              <div className="border-b border-white/[0.08] pb-4">
                <h2 className="text-base font-semibold text-slate-100">
                  Account &amp; Profile
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Update your trader identity, public handle, profile image, and bio.
                </p>
              </div>

              <form onSubmit={handleSaveProfile} className="space-y-5">
                <div className="flex flex-wrap items-center gap-4 border-b border-white/[0.06] pb-5">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={displayName || 'Profile avatar'}
                      className="h-14 w-14 border border-[#D4AF37]/35 object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 items-center justify-center border border-[#D4AF37]/35 bg-[#05080E] font-display text-base font-semibold text-[#D4AF37]">
                      {initials}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <label className="mb-1 block text-xs font-medium text-slate-300">
                      Profile Image URL or Upload
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={avatarUrl}
                        onChange={(e) => setAvatarUrl(e.target.value)}
                        placeholder="https://... or upload an image (optional)"
                        className="min-w-[200px] flex-1 border border-slate-800 bg-[#05080E] px-3 py-2 text-xs text-slate-100 outline-none focus:border-[#D4AF37]"
                      />
                      <label className="inline-flex cursor-pointer items-center gap-1.5 border border-white/15 px-3 py-2 text-xs text-slate-200 hover:border-[#D4AF37]">
                        <Upload className="h-3.5 w-3.5" />
                        <span>{uploadingAvatar ? 'Uploading...' : 'Upload'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="hidden"
                          disabled={uploadingAvatar}
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (!f) return;
                            clearFeedback();
                            setUploadingAvatar(true);
                            try {
                              const res = await uploadCommunityMediaWithProgress<{
                                media: { url: string };
                              }>(f);
                              setAvatarUrl(res.media.url);
                              setMsg('Profile image uploaded. Click Save Profile to apply.');
                            } catch (uploadErr) {
                              setErr(
                                uploadErr instanceof ApiError
                                  ? uploadErr.message
                                  : 'Avatar upload failed.'
                              );
                            } finally {
                              setUploadingAvatar(false);
                            }
                          }}
                        />
                      </label>
                      {avatarUrl && (
                        <button
                          type="button"
                          onClick={() => setAvatarUrl('')}
                          className="border border-white/15 px-3 py-2 text-xs text-slate-300 hover:text-white"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-300">
                      Display Name
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={48}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full border border-slate-800 bg-[#05080E] px-3 py-2 text-xs text-slate-100 outline-none focus:border-[#D4AF37]"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-300">
                      Username
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={24}
                      value={handle}
                      onChange={(e) => setHandle(e.target.value.toLowerCase())}
                      className="w-full border border-slate-800 bg-[#05080E] px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-[#D4AF37]"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      Lowercase letters, numbers, and underscores only.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Registered Email Address
                  </label>
                  <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-800 bg-[#05080E] px-3 py-2 text-xs">
                    <span className="font-mono text-slate-200">{session.user.email}</span>
                    <div className="flex items-center gap-3">
                      {!session.user.emailVerified && (
                        <button
                          type="button"
                          onClick={() => onOpenVerifyEmail?.()}
                          className="font-medium text-amber-300 hover:underline"
                        >
                          Verify Email
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowChangeEmail((v) => !v)}
                        className="font-medium text-[#D4AF37] hover:underline"
                      >
                        {showChangeEmail ? 'Cancel Change' : 'Change Email'}
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Bio
                  </label>
                  <textarea
                    rows={3}
                    maxLength={240}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    className="w-full border border-slate-800 bg-[#05080E] px-3 py-2 text-xs text-slate-100 outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-300">
                      Public Profile Visibility
                    </label>
                    <select
                      value={profileVisibility}
                      onChange={(e) =>
                        setProfileVisibility(e.target.value as ProfileVisibility)
                      }
                      className="w-full border border-slate-800 bg-[#05080E] px-3 py-2 text-xs text-slate-100 outline-none focus:border-[#D4AF37]"
                    >
                      <option value="public">Public (All visitors &amp; leaderboards)</option>
                      <option value="members">Members Only (Signed-in traders)</option>
                      <option value="private">Private (Hidden from public profile)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-300">
                      Account Creation Date
                    </label>
                    <div className="border border-slate-800/80 bg-[#05080E]/70 px-3 py-2 font-mono text-xs text-slate-400 tabular-nums">
                      {new Date(session.user.createdAt).toLocaleString()}
                    </div>
                  </div>
                </div>

                <div className="flex justify-end border-t border-white/[0.06] pt-4">
                  <button
                    type="submit"
                    disabled={saving}
                    className="bg-[#D4AF37] px-5 py-2 text-xs font-semibold text-[#05080E] hover:bg-[#e0be4e] disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : 'Save Profile'}
                  </button>
                </div>
              </form>

              {showChangeEmail && (
                <form
                  onSubmit={handleChangeEmail}
                  className="space-y-3 border-t border-white/[0.08] pt-5"
                >
                  <h3 className="text-xs font-semibold text-slate-200">
                    Update Registered Email Address
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Changing your email resets verification status until the new address is
                    confirmed via 6-digit OTP.
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <input
                      type="email"
                      required
                      value={nextEmail}
                      onChange={(e) => setNextEmail(e.target.value)}
                      placeholder="New email address"
                      className="border border-slate-800 bg-[#05080E] px-3 py-2 text-xs text-slate-100 outline-none focus:border-[#D4AF37]"
                    />
                    <input
                      type="password"
                      required
                      value={changeEmailPassword}
                      onChange={(e) => setChangeEmailPassword(e.target.value)}
                      placeholder="Confirm current password"
                      className="border border-slate-800 bg-[#05080E] px-3 py-2 text-xs text-slate-100 outline-none focus:border-[#D4AF37]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={changingEmail}
                    className="border border-[#D4AF37]/45 bg-[#D4AF37]/15 px-4 py-2 text-xs font-semibold text-[#D4AF37] hover:bg-[#D4AF37]/25 disabled:opacity-50"
                  >
                    {changingEmail ? 'Updating...' : 'Confirm Email Change'}
                  </button>
                </form>
              )}
            </div>
          )}

          {section === 'security' && (
            <div className="space-y-6">
              {/* Email Verification Status */}
              <div className="border border-white/[0.08] bg-[#080D16]/80 p-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-100">
                      Email Verification Status
                    </h2>
                    <p className="mt-1 text-xs text-slate-400">
                      Registered email:{' '}
                      <span className="font-mono text-slate-200">{session.user.email}</span>
                    </p>
                    {session.user.emailVerified && session.user.emailVerifiedAt && (
                      <p className="mt-1 font-mono text-[11px] text-emerald-300/90 tabular-nums">
                        Verified on{' '}
                        {new Date(session.user.emailVerifiedAt).toLocaleString()}
                      </p>
                    )}
                  </div>
                  {session.user.emailVerified ? (
                    <span className="inline-flex items-center gap-1.5 border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 font-mono text-xs text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Verified</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenVerifyEmail?.()}
                      className="bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-[#05080E] hover:bg-[#e0be4e]"
                    >
                      Verify Email via OTP
                    </button>
                  )}
                </div>
              </div>

              {/* Change Password */}
              <form
                onSubmit={handleChangePassword}
                className="space-y-4 border border-white/[0.08] bg-[#080D16]/80 p-6"
              >
                <div className="border-b border-white/[0.08] pb-3">
                  <h2 className="text-base font-semibold text-slate-100">
                    Change Password
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Updating your password rotates your active token and signs out all other
                    sessions.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Current password"
                    className="border border-slate-800 bg-[#05080E] px-3 py-2 text-xs text-slate-100 outline-none focus:border-[#D4AF37]"
                  />
                  <input
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (min 8 chars, upper, lower, number)"
                    className="border border-slate-800 bg-[#05080E] px-3 py-2 text-xs text-slate-100 outline-none focus:border-[#D4AF37]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={changingPassword}
                  className="border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-semibold text-slate-100 hover:border-[#D4AF37]/50 hover:text-white disabled:opacity-50"
                >
                  {changingPassword ? 'Updating Password...' : 'Update Password'}
                </button>
              </form>

              {/* Two-Factor Authentication */}
              <div className="space-y-4 border border-white/[0.08] bg-[#080D16]/80 p-6">
                <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-[#D4AF37]" />
                    <h2 className="text-base font-semibold text-slate-100">
                      Two-Factor Authentication (TOTP)
                    </h2>
                  </div>
                  <span
                    className={`font-mono text-xs ${
                      session.user.mfaEnabled ? 'text-emerald-400' : 'text-slate-400'
                    }`}
                  >
                    {session.user.mfaEnabled ? 'ENABLED' : 'DISABLED'}
                  </span>
                </div>

                {session.user.mfaEnabled ? (
                  <form onSubmit={handleDisableMfa} className="space-y-3 text-xs">
                    <p className="text-slate-400">
                      Two-factor authentication is active on your account. Enter your
                      password to disable TOTP verification.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="password"
                        required
                        value={mfaDisablePassword}
                        onChange={(e) => setMfaDisablePassword(e.target.value)}
                        placeholder="Confirm password to disable 2FA"
                        className="min-w-[220px] flex-1 border border-slate-800 bg-[#05080E] px-3 py-2 text-xs text-slate-100 outline-none focus:border-red-400"
                      />
                      <button
                        type="submit"
                        disabled={mfaLoading}
                        className="border border-red-500/40 px-4 py-2 text-xs font-medium text-red-300 hover:bg-red-500/10 disabled:opacity-50"
                      >
                        Disable 2FA
                      </button>
                    </div>
                  </form>
                ) : mfaEnrollment ? (
                  <form onSubmit={handleConfirmEnableMfa} className="space-y-3 text-xs">
                    <div className="border border-[#D4AF37]/35 bg-[#05080E] p-4">
                      <div className="text-slate-300">
                        Scan or enter this enrollment key into your authenticator app
                        (1Password, Google Authenticator, Authy). It is shown only during
                        enrollment:
                      </div>
                      <div className="mt-2 select-all font-mono text-sm font-semibold tracking-wider text-[#D4AF37]">
                        {mfaEnrollment.secret}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={mfaVerifyCode}
                        onChange={(e) => setMfaVerifyCode(e.target.value)}
                        placeholder="Enter 6-digit authenticator code"
                        className="min-w-[200px] flex-1 border border-slate-800 bg-[#05080E] px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-[#D4AF37]"
                      />
                      <button
                        type="submit"
                        disabled={mfaLoading}
                        className="bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-[#05080E] hover:bg-[#e0be4e]"
                      >
                        Verify &amp; Enable
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMfaEnrollment(null);
                          setMfaVerifyCode('');
                        }}
                        className="border border-white/15 px-3 py-2 text-xs text-slate-300 hover:text-white"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : mfaEnrollPromptOpen ? (
                  <form onSubmit={handleBeginMfaEnrollment} className="space-y-3 text-xs">
                    <p className="text-slate-400">
                      Confirm your password to begin protected two-factor enrollment.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="password"
                        required
                        value={mfaEnrollPassword}
                        onChange={(e) => setMfaEnrollPassword(e.target.value)}
                        placeholder="Enter current password"
                        className="min-w-[220px] flex-1 border border-slate-800 bg-[#05080E] px-3 py-2 text-xs text-slate-100 outline-none focus:border-[#D4AF37]"
                      />
                      <button
                        type="submit"
                        disabled={mfaLoading}
                        className="bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-[#05080E] hover:bg-[#e0be4e]"
                      >
                        Continue Enrollment
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMfaEnrollPromptOpen(false);
                          setMfaEnrollPassword('');
                        }}
                        className="border border-white/15 px-3 py-2 text-xs text-slate-300 hover:text-white"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span className="text-slate-400">
                      Protect sign-ins with time-based one-time authenticator codes.
                    </span>
                    <button
                      type="button"
                      onClick={() => setMfaEnrollPromptOpen(true)}
                      className="border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-4 py-2 font-medium text-[#D4AF37] hover:bg-[#D4AF37]/20"
                    >
                      Begin 2FA Enrollment
                    </button>
                  </div>
                )}
              </div>

              {/* Active Sessions */}
              <div className="space-y-4 border border-white/[0.08] bg-[#080D16]/80 p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-100">
                      Active Sessions ({session.sessions.length})
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Devices currently holding valid encrypted session tokens.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        clearFeedback();
                        await rotateSession();
                        setMsg('Current session token and CSRF token rotated.');
                      }}
                      className="border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#D4AF37]/50 hover:text-[#D4AF37]"
                    >
                      Rotate Current Session
                    </button>
                    {session.sessions.length > 1 && (
                      <button
                        type="button"
                        disabled={revokingOthers}
                        onClick={() => void handleRevokeOtherSessions()}
                        className="border border-red-500/35 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/10 disabled:opacity-50"
                      >
                        {revokingOthers
                          ? 'Signing Out...'
                          : 'Sign Out All Other Sessions'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="divide-y divide-white/[0.06] text-xs">
                  {session.sessions.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-200">
                          {s.userAgent}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                          Last active {new Date(s.lastUsedAt).toLocaleString()} · Expires{' '}
                          {new Date(s.expiresAt).toLocaleDateString()}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label="Revoke session"
                        onClick={async () => {
                          await apiRequest(`/api/auth/sessions/${s.id}`, {
                            method: 'DELETE',
                          });
                          await refreshMe();
                          setMsg('Session revoked.');
                        }}
                        className="inline-flex items-center gap-1 border border-white/10 px-2.5 py-1 text-[11px] text-slate-400 hover:border-red-500/40 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Revoke</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Account Security Summary */}
              <div className="border border-white/[0.08] bg-[#080D16]/80 p-6">
                <h2 className="border-b border-white/[0.08] pb-3 text-base font-semibold text-slate-100">
                  Account Security Information
                </h2>
                <dl className="mt-4 grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-slate-400">Account Identifier</dt>
                    <dd className="mt-1 font-mono text-slate-200">{session.user.id}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Password Hashing</dt>
                    <dd className="mt-1 font-mono text-slate-200">scrypt + HMAC-SHA256</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Email Ownership</dt>
                    <dd className="mt-1 font-mono text-slate-200">
                      {session.user.emailVerified ? 'Verified via OTP' : 'Pending OTP'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Role &amp; Access</dt>
                    <dd className="mt-1 font-mono text-slate-200">{session.user.role}</dd>
                  </div>
                </dl>
              </div>
            </div>
          )}

          {section === 'appearance' && (
            <form
              onSubmit={handleSaveAppearance}
              className="space-y-6 border border-white/[0.08] bg-[#080D16]/80 p-6"
            >
              <div className="border-b border-white/[0.08] pb-4">
                <h2 className="text-base font-semibold text-slate-100">
                  Appearance &amp; Chart Preferences
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Customize theme polarity, accent colour, chart defaults, ambient
                  particles, and motion settings.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-xs font-medium text-slate-300">
                    Theme Mode
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['dark', 'light'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTheme(t)}
                        className={`border px-3 py-2 text-xs font-medium capitalize transition-colors ${
                          theme === t
                            ? 'border-[#D4AF37]/60 bg-[#D4AF37]/15 text-[#D4AF37]'
                            : 'border-slate-800 bg-[#05080E] text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        {t} Mode
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-2 block text-xs font-medium text-slate-300">
                    Accent Colour
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {ACCENT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAccentColor(opt.id)}
                        className={`flex items-center gap-2 border px-3 py-2 text-xs font-medium transition-colors ${
                          accentColor === opt.id
                            ? 'border-[#D4AF37]/60 bg-white/[0.08] text-white'
                            : 'border-slate-800 bg-[#05080E] text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <span
                          className="h-3 w-3 shrink-0 rounded-full"
                          style={{ backgroundColor: opt.swatch }}
                        />
                        <span className="truncate">{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="border-t border-white/[0.06] pt-5">
                <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <Sliders className="h-3.5 w-3.5 text-[#D4AF37]" />
                  <span>Trading Desk Chart Preferences</span>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs text-slate-400">
                      Default Chart Style
                    </label>
                    <select
                      value={chartType}
                      onChange={(e) => setChartType(e.target.value as typeof chartType)}
                      className="w-full border border-slate-800 bg-[#05080E] px-3 py-2 text-xs text-slate-100"
                    >
                      <option value="candles">Candlesticks</option>
                      <option value="hollow">Hollow Candles</option>
                      <option value="bars">OHLC Bars</option>
                      <option value="line">Line</option>
                      <option value="area">Area</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs text-slate-300">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={showGrid}
                        onChange={(e) => setShowGrid(e.target.checked)}
                        className="accent-[#D4AF37]"
                      />
                      <span>Chart grid lines</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={autoScale}
                        onChange={(e) => setAutoScale(e.target.checked)}
                        className="accent-[#D4AF37]"
                      />
                      <span>Auto-scale price</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={logScale}
                        onChange={(e) => setLogScale(e.target.checked)}
                        className="accent-[#D4AF37]"
                      />
                      <span>Logarithmic scale</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={showPositionLines}
                        onChange={(e) => setShowPositionLines(e.target.checked)}
                        className="accent-[#D4AF37]"
                      />
                      <span>Position lines</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={showOrderLines}
                        onChange={(e) => setShowOrderLines(e.target.checked)}
                        className="accent-[#D4AF37]"
                      />
                      <span>Order lines</span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="border-t border-white/[0.06] pt-5">
                <h3 className="mb-3 text-xs font-semibold text-slate-200">
                  Particles, Animations &amp; Motion
                </h3>
                <div className="grid grid-cols-1 gap-3 text-xs text-slate-300 sm:grid-cols-2">
                  <label className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={ambient}
                      onChange={(e) => setAmbient(e.target.checked)}
                      className="accent-[#D4AF37]"
                    />
                    <span>Ambient background particle atmosphere</span>
                  </label>
                  <label className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={cursorFx}
                      onChange={(e) => setCursorFx(e.target.checked)}
                      className="accent-[#D4AF37]"
                    />
                    <span>Interactive cursor particle trail</span>
                  </label>
                  <label className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={animationsEnabled}
                      onChange={(e) => setAnimationsEnabled(e.target.checked)}
                      className="accent-[#D4AF37]"
                    />
                    <span>Enable interface transitions &amp; animations</span>
                  </label>
                  <label className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={reducedMotion}
                      onChange={(e) => setReducedMotion(e.target.checked)}
                      className="accent-[#D4AF37]"
                    />
                    <span>Reduced motion accessibility mode</span>
                  </label>
                </div>

                <div className="mt-4 max-w-xs">
                  <label className="mb-1.5 block text-xs text-slate-400">
                    Particle Density
                  </label>
                  <select
                    value={density}
                    onChange={(e) =>
                      setDensity(e.target.value as 'low' | 'medium' | 'high')
                    }
                    className="w-full border border-slate-800 bg-[#05080E] px-3 py-2 text-xs text-slate-100"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end border-t border-white/[0.06] pt-4">
                <button
                  type="submit"
                  disabled={saving}
                  className="bg-[#D4AF37] px-5 py-2 text-xs font-semibold text-[#05080E] hover:bg-[#e0be4e] disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Appearance'}
                </button>
              </div>
            </form>
          )}

          {section === 'notifications' && (
            <form
              onSubmit={handleSaveNotifications}
              className="space-y-5 border border-white/[0.08] bg-[#080D16]/80 p-6"
            >
              <div className="border-b border-white/[0.08] pb-4">
                <h2 className="text-base font-semibold text-slate-100">
                  Notification Preferences
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Choose which workspace, execution, and security notifications are
                  delivered to your account.
                </p>
              </div>

              <div className="divide-y divide-white/[0.06]">
                {[
                  {
                    label: 'Email Notifications',
                    desc: 'Account updates, verification notices, and important announcements.',
                    checked: emailNotifications,
                    set: setEmailNotifications,
                  },
                  {
                    label: 'Trading Notifications',
                    desc: 'Order fills, stop-loss triggers, take-profit executions, and price alerts.',
                    checked: tradingNotifications,
                    set: setTradingNotifications,
                  },
                  {
                    label: 'Achievement Notifications',
                    desc: 'Trading milestones, discipline streaks, and risk control achievements.',
                    checked: achievementNotifications,
                    set: setAchievementNotifications,
                  },
                  {
                    label: 'Community Notifications',
                    desc: 'Replies to your research discussions and direct community mentions.',
                    checked: communityNotifications,
                    set: setCommunityNotifications,
                  },
                  {
                    label: 'Security Alerts',
                    desc: 'New sign-ins, password changes, 2FA updates, and email modifications.',
                    checked: securityAlerts,
                    set: setSecurityAlerts,
                  },
                ].map((item) => (
                  <label
                    key={item.label}
                    className="flex cursor-pointer items-center justify-between gap-4 py-3.5"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-100">
                        {item.label}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">{item.desc}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={(e) => item.set(e.target.checked)}
                      className="h-4 w-4 accent-[#D4AF37]"
                    />
                  </label>
                ))}
              </div>

              <div className="flex justify-end border-t border-white/[0.06] pt-4">
                <button
                  type="submit"
                  disabled={saving}
                  className="bg-[#D4AF37] px-5 py-2 text-xs font-semibold text-[#05080E] hover:bg-[#e0be4e] disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Notifications'}
                </button>
              </div>
            </form>
          )}

          {section === 'privacy' && (
            <div className="space-y-6">
              <form
                onSubmit={handleSavePrivacy}
                className="space-y-5 border border-white/[0.08] bg-[#080D16]/80 p-6"
              >
                <div className="border-b border-white/[0.08] pb-4">
                  <h2 className="text-base font-semibold text-slate-100">
                    Privacy &amp; Community Controls
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Control leaderboard indexing, profile visibility, and community
                    visibility.
                  </p>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Profile Visibility
                  </label>
                  <select
                    value={profileVisibility}
                    onChange={(e) =>
                      setProfileVisibility(e.target.value as ProfileVisibility)
                    }
                    className="w-full max-w-sm border border-slate-800 bg-[#05080E] px-3 py-2 text-xs text-slate-100"
                  >
                    <option value="public">Public</option>
                    <option value="members">Signed-in Members Only</option>
                    <option value="private">Private</option>
                  </select>
                </div>

                <div className="divide-y divide-white/[0.06]">
                  {[
                    {
                      label: 'Public Leaderboard Visibility',
                      desc: 'Display your username and verified return metrics on Keepline leaderboards.',
                      checked: publicBoard,
                      set: setPublicBoard,
                    },
                    {
                      label: 'Show Online Presence in Global Chat',
                      desc: 'Let other traders see when your Trading Desk session is active.',
                      checked: showOnlineStatus,
                      set: setShowOnlineStatus,
                    },
                    {
                      label: 'Allow Community Mentions',
                      desc: 'Permit community members to tag your @username in discussions.',
                      checked: allowCommunityMentions,
                      set: setAllowCommunityMentions,
                    },
                    {
                      label: 'Share Discipline Stats on Profile',
                      desc: 'Show win rate, streak length, and verified execution metrics publicly.',
                      checked: shareStatsOnProfile,
                      set: setShareStatsOnProfile,
                    },
                  ].map((item) => (
                    <label
                      key={item.label}
                      className="flex cursor-pointer items-center justify-between gap-4 py-3.5"
                    >
                      <div>
                        <div className="text-xs font-semibold text-slate-100">
                          {item.label}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          {item.desc}
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={(e) => item.set(e.target.checked)}
                        className="h-4 w-4 accent-[#D4AF37]"
                      />
                    </label>
                  ))}
                </div>

                <div className="flex justify-end border-t border-white/[0.06] pt-4">
                  <button
                    type="submit"
                    disabled={saving}
                    className="bg-[#D4AF37] px-5 py-2 text-xs font-semibold text-[#05080E] hover:bg-[#e0be4e] disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : 'Save Privacy Settings'}
                  </button>
                </div>
              </form>

              {/* Data Export & Account Deletion Request */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="border border-white/[0.08] bg-[#080D16]/80 p-5">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Data Export Request
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Download a JSON archive of your profile, settings, paper ledger,
                    orders, journal entries, and security audit trail.
                  </p>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExportData()}
                    className="mt-4 inline-flex items-center gap-2 border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-medium text-slate-100 hover:border-[#D4AF37]/50 hover:text-white disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5 text-[#D4AF37]" />
                    <span>{exporting ? 'Exporting...' : 'Download JSON Export'}</span>
                  </button>
                </div>

                <div className="border border-red-500/25 bg-[#080D16]/80 p-5">
                  <h3 className="text-sm font-semibold text-red-200">
                    Account Deletion Request
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Permanently erase your Keepline account, sessions, watchlists, and
                    stored preferences.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSection('account')}
                    className="mt-4 border border-red-500/40 px-4 py-2 text-xs font-medium text-red-300 hover:bg-red-500/10"
                  >
                    Open Account Deletion Workflow
                  </button>
                </div>
              </div>
            </div>
          )}

          {section === 'account' && (
            <div className="space-y-6">
              <div className="border border-white/[0.08] bg-[#080D16]/80 p-6">
                <h2 className="border-b border-white/[0.08] pb-3 text-base font-semibold text-slate-100">
                  Account Management
                </h2>
                <dl className="mt-4 grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-slate-400">Registered Email</dt>
                    <dd className="mt-1 font-mono text-slate-100">{session.user.email}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Verification Status</dt>
                    <dd className="mt-1 flex items-center gap-2">
                      {session.user.emailVerified ? (
                        <span className="font-mono text-emerald-400">
                          Verified
                          {session.user.emailVerifiedAt
                            ? ` (${new Date(session.user.emailVerifiedAt).toLocaleDateString()})`
                            : ''}
                        </span>
                      ) : (
                        <>
                          <span className="font-mono text-amber-300">Pending</span>
                          <button
                            type="button"
                            onClick={() => onOpenVerifyEmail?.()}
                            className="text-[#D4AF37] hover:underline"
                          >
                            Verify now
                          </button>
                        </>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Account Status</dt>
                    <dd className="mt-1 font-mono capitalize text-slate-100">
                      {session.user.status}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Member Since</dt>
                    <dd className="mt-1 font-mono text-slate-100 tabular-nums">
                      {new Date(session.user.createdAt).toLocaleDateString()}
                    </dd>
                  </div>
                </dl>

                <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
                  <span className="text-xs text-slate-400">
                    End your current encrypted browser session.
                  </span>
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="inline-flex items-center gap-2 border border-white/15 px-4 py-2 text-xs font-medium text-slate-200 hover:border-white/30 hover:text-white"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>

              <form
                onSubmit={handleDeleteAccount}
                className="space-y-4 border border-red-500/30 bg-red-500/[0.06] p-6"
              >
                <div>
                  <h3 className="text-sm font-semibold text-red-200">
                    Permanent Account Deletion
                  </h3>
                  <p className="mt-1 text-xs text-slate-300">
                    This action permanently deletes your Keepline login credentials,
                    active sessions, profile, settings, and paper-trading workspace. It
                    cannot be undone.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-slate-300">
                      Confirm Password
                    </label>
                    <input
                      type="password"
                      required
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      placeholder="Enter account password"
                      className="w-full border border-red-500/30 bg-[#05080E] px-3 py-2 text-xs text-slate-100 outline-none focus:border-red-400"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-300">
                      Type <span className="font-mono font-semibold">DELETE</span> to
                      confirm
                    </label>
                    <input
                      type="text"
                      required
                      value={deleteConfirmation}
                      onChange={(e) => setDeleteConfirmation(e.target.value)}
                      placeholder="DELETE"
                      className="w-full border border-red-500/30 bg-[#05080E] px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-red-400"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={deletingAccount || deleteConfirmation.trim() !== 'DELETE'}
                  className="bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {deletingAccount ? 'Deleting Account...' : 'Permanently Delete Account'}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
