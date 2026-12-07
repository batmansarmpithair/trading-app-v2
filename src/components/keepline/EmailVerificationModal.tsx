import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Mail,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ApiError, apiRequest } from '../../lib/apiClient';

interface VerificationStatusResponse {
  email: string;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  providerConfigured: boolean;
  provider: string | null;
  hasActiveChallenge: boolean;
  expiresAt: string | null;
  lastSentAt: string | null;
  nextResendAt: string | null;
  cooldownRemainingSec: number;
  attemptsRemaining: number;
}

interface EmailVerificationModalProps {
  open: boolean;
  onClose: () => void;
  autoSendOnOpen?: boolean;
}

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const EmailVerificationModal: React.FC<EmailVerificationModalProps> = ({
  open,
  onClose,
  autoSendOnOpen = true,
}) => {
  const { session, applyAuthResponse, refreshMe } = useAuth();
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const [loadingStatus, setLoadingStatus] = useState(false);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [changingEmail, setChangingEmail] = useState(false);

  const [statusInfo, setStatusInfo] = useState<VerificationStatusResponse | null>(null);
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null);
  const [nextResendMs, setNextResendMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [sentConfirmation, setSentConfirmation] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verifiedTimestamp, setVerifiedTimestamp] = useState<string | null>(null);

  const [showChangeEmail, setShowChangeEmail] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [changePassword, setChangePassword] = useState('');

  const autoSentOnceRef = useRef(false);

  useEffect(() => {
    if (!open) {
      autoSentOnceRef.current = false;
      setDigits(['', '', '', '', '', '']);
      setStatusInfo(null);
      setExpiresAtMs(null);
      setNextResendMs(null);
      setError(null);
      setSentConfirmation(null);
      setVerifiedTimestamp(null);
      setShowChangeEmail(false);
      setNewEmail('');
      setChangePassword('');
      return;
    }

    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [open]);

  const sendOtp = useCallback(async () => {
    setSending(true);
    setError(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        email: string;
        expiresAt: string;
        nextResendAt: string;
        cooldownRemainingSec: number;
        attemptsRemaining: number;
        message: string;
      }>('/api/auth/email-verification/send', {
        method: 'POST',
        body: {},
      });
      setExpiresAtMs(Date.parse(res.expiresAt));
      setNextResendMs(Date.parse(res.nextResendAt));
      setSentConfirmation(res.message);
      setDigits(['', '', '', '', '', '']);
      setStatusInfo((prev) =>
        prev
          ? {
              ...prev,
              hasActiveChallenge: true,
              expiresAt: res.expiresAt,
              nextResendAt: res.nextResendAt,
              attemptsRemaining: res.attemptsRemaining,
              providerConfigured: true,
            }
          : prev
      );
      setTimeout(() => inputRefs.current[0]?.focus(), 50);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to send verification email right now.'
      );
    } finally {
      setSending(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !session) return;
    let active = true;
    setLoadingStatus(true);
    setError(null);

    void apiRequest<VerificationStatusResponse>('/api/auth/email-verification/status')
      .then(async (status) => {
        if (!active) return;
        setStatusInfo(status);
        setExpiresAtMs(status.expiresAt ? Date.parse(status.expiresAt) : null);
        setNextResendMs(status.nextResendAt ? Date.parse(status.nextResendAt) : null);

        if (status.emailVerified) {
          setVerifiedTimestamp(status.emailVerifiedAt || new Date().toISOString());
          return;
        }

        if (
          status.providerConfigured &&
          autoSendOnOpen &&
          !autoSentOnceRef.current &&
          !status.hasActiveChallenge &&
          status.cooldownRemainingSec === 0
        ) {
          autoSentOnceRef.current = true;
          await sendOtp();
        } else if (status.hasActiveChallenge) {
          setSentConfirmation(
            "Check your inbox — we've sent a six-digit verification code to your email address."
          );
          setTimeout(() => inputRefs.current[0]?.focus(), 60);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiError ? err.message : 'Unable to load verification status.'
        );
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });

    return () => {
      active = false;
    };
  }, [open, session?.user.id, autoSendOnOpen, sendOtp]);

  if (!open || !session) return null;

  const expiryRemainingSec = expiresAtMs
    ? Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000))
    : 0;
  const resendRemainingSec = nextResendMs
    ? Math.max(0, Math.ceil((nextResendMs - nowMs) / 1000))
    : 0;
  const codeString = digits.join('');
  const isVerified = Boolean(verifiedTimestamp || session.user.emailVerified);
  const hasSentCode = Boolean(sentConfirmation || statusInfo?.hasActiveChallenge);

  const handleDigitChange = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    if (cleaned.length > 1) {
      const next = [...digits];
      for (let i = 0; i < cleaned.length && index + i < 6; i++) {
        next[index + i] = cleaned[i];
      }
      setDigits(next);
      const focusIdx = Math.min(5, index + cleaned.length);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    setDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned;
      return next;
    });
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        setDigits((prev) => {
          const next = [...prev];
          next[index] = '';
          return next;
        });
      } else if (index > 0) {
        setDigits((prev) => {
          const next = [...prev];
          next[index - 1] = '';
          return next;
        });
        inputRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setDigits(next);
    const focusIdx = Math.min(5, pasted.length - 1);
    inputRefs.current[focusIdx]?.focus();
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (codeString.length !== 6 || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await apiRequest<any>('/api/auth/email-verification/verify', {
        method: 'POST',
        body: { code: codeString },
      });
      if (res.user) {
        applyAuthResponse(res);
      } else {
        await refreshMe();
      }
      setVerifiedTimestamp(res.emailVerifiedAt || new Date().toISOString());
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Verification code could not be validated.'
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleChangeEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangingEmail(true);
    setError(null);
    setSentConfirmation(null);
    try {
      const res = await apiRequest<any>('/api/auth/email-verification/change-email', {
        method: 'POST',
        body: { email: newEmail, password: changePassword },
      });
      if (res.user) {
        applyAuthResponse(res);
      } else {
        await refreshMe();
      }
      setShowChangeEmail(false);
      setNewEmail('');
      setChangePassword('');
      setExpiresAtMs(null);
      setNextResendMs(null);
      setDigits(['', '', '', '', '', '']);
      await sendOtp();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Could not update email address.'
      );
    } finally {
      setChangingEmail(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verify-email-modal-title"
    >
      <div className="keepline-glass-card relative w-full max-w-md rounded-2xl p-6 text-slate-100 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close verification modal"
          className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full border border-white/10 text-slate-400 transition-colors hover:border-white/25 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>

        {isVerified ? (
          <div className="py-4 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-emerald-500/35 bg-emerald-500/15 text-emerald-400">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <h2
              id="verify-email-modal-title"
              className="mt-4 font-display text-lg font-semibold text-white"
            >
              Email successfully verified
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              Your registered email{' '}
              <span className="font-mono text-slate-100">{session.user.email}</span> is
              verified and secured.
            </p>
            {(verifiedTimestamp || session.user.emailVerifiedAt) && (
              <div className="mt-3 font-mono text-[11px] text-emerald-300/90 tabular-nums">
                Verified on{' '}
                {new Date(
                  verifiedTimestamp || session.user.emailVerifiedAt!
                ).toLocaleString()}
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="mt-6 w-full rounded-lg bg-[#D4AF37] px-4 py-2.5 text-xs font-semibold text-[#05080E] transition-colors hover:bg-[#e0be4e]"
            >
              Return to Workspace
            </button>
          </div>
        ) : (
          <div>
            <div className="flex items-center gap-3 pr-8">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/30 bg-[#D4AF37]/10 text-[#D4AF37]">
                <Mail className="h-5 w-5" />
              </div>
              <div>
                <h2
                  id="verify-email-modal-title"
                  className="font-display text-lg font-semibold text-white"
                >
                  {hasSentCode ? 'Check your inbox' : 'Verify your email'}
                </h2>
                <p className="text-xs text-slate-400">
                  {hasSentCode
                    ? "We've sent a six-digit verification code to your email address. Enter it below to continue."
                    : 'Verify ownership of your registered email address with a six-digit verification code.'}
                </p>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#060A12]/80 px-3.5 py-2.5 text-xs">
              <span className="truncate font-mono text-slate-200">
                {session.user.email}
              </span>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setShowChangeEmail((v) => !v);
                }}
                className="shrink-0 font-medium text-[#D4AF37] hover:underline"
              >
                {showChangeEmail ? 'Cancel' : 'Change email'}
              </button>
            </div>

            {showChangeEmail ? (
              <form onSubmit={handleChangeEmailSubmit} className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-300">
                    New Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="you@domain.com"
                    className="w-full rounded-lg border border-slate-700/80 bg-[#05080E] px-3 py-2 text-xs text-slate-100 outline-none focus:border-[#D4AF37]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-300">
                    Confirm Account Password
                  </label>
                  <input
                    type="password"
                    required
                    value={changePassword}
                    onChange={(e) => setChangePassword(e.target.value)}
                    placeholder="Enter current password"
                    className="w-full rounded-lg border border-slate-700/80 bg-[#05080E] px-3 py-2 text-xs text-slate-100 outline-none focus:border-[#D4AF37]"
                  />
                </div>
                {error && (
                  <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                    {error}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={changingEmail}
                  className="w-full rounded-lg bg-[#D4AF37] px-4 py-2.5 text-xs font-semibold text-[#05080E] hover:bg-[#e0be4e] disabled:opacity-50"
                >
                  {changingEmail
                    ? 'Updating & Sending Code...'
                    : 'Update Email & Send Code'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifySubmit} className="mt-4 space-y-4">
                {loadingStatus && (
                  <div className="text-xs text-slate-400">
                    Checking email verification status...
                  </div>
                )}

                {sentConfirmation && !error && (
                  <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    <span>{sentConfirmation}</span>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-200"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                    <span>{error}</span>
                  </div>
                )}

                {statusInfo && !statusInfo.providerConfigured && !error && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <span>
                      Real email delivery requires server credentials. Set{' '}
                      <code className="font-mono">EMAIL_PROVIDER</code>,{' '}
                      <code className="font-mono">EMAIL_API_KEY</code>, and{' '}
                      <code className="font-mono">EMAIL_FROM</code> in your server
                      environment to send OTP emails.
                    </span>
                  </div>
                )}

                <div>
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-300">
                      6-Digit Verification Code
                    </span>
                    {expiresAtMs && expiryRemainingSec > 0 ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-400 tabular-nums">
                        <Clock className="h-3 w-3 text-[#D4AF37]" />
                        Expires in {formatCountdown(expiryRemainingSec)}
                      </span>
                    ) : expiresAtMs ? (
                      <span className="font-mono text-[11px] text-amber-300">
                        Code expired
                      </span>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-6 gap-2 sm:gap-2.5">
                    {digits.map((digit, idx) => (
                      <input
                        key={idx}
                        ref={(el) => {
                          inputRefs.current[idx] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                        maxLength={6}
                        aria-label={`Verification digit ${idx + 1}`}
                        value={digit}
                        onChange={(e) => handleDigitChange(idx, e.target.value)}
                        onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                        onPaste={handlePaste}
                        className="h-12 w-full rounded-lg border border-slate-700/80 bg-[#05080E] text-center font-mono text-lg font-semibold text-white outline-none transition-colors focus:border-[#D4AF37] tabular-nums"
                      />
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={
                    codeString.length !== 6 ||
                    verifying ||
                    sending ||
                    (expiresAtMs !== null && expiryRemainingSec === 0)
                  }
                  className="w-full rounded-lg bg-[#D4AF37] px-4 py-2.5 text-xs font-semibold text-[#05080E] transition-colors hover:bg-[#e0be4e] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {verifying ? 'Verifying Code...' : 'Verify Email'}
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3 text-xs">
                  <span className="text-slate-400">
                    {hasSentCode ? 'Did not receive the code?' : 'Ready to verify?'}
                  </span>
                  <button
                    type="button"
                    disabled={sending || resendRemainingSec > 0}
                    onClick={() => void sendOtp()}
                    className="inline-flex items-center gap-1.5 font-medium text-[#D4AF37] transition-colors hover:underline disabled:cursor-not-allowed disabled:text-slate-500 disabled:no-underline tabular-nums"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${sending ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {sending
                        ? 'Sending...'
                        : resendRemainingSec > 0
                          ? `Resend OTP in ${resendRemainingSec}s`
                          : hasSentCode
                            ? 'Resend OTP'
                            : 'Send Verification Code'}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
