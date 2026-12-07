import React, { useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ApiError, apiRequest } from '../../lib/apiClient';
import type { AuthSessionState } from '../../context/AuthContext';
import { ModernAuthShell } from '../ui/modern-login-signup';

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

interface AuthScreenProps {
  initialMode?: 'login' | 'register';
  onBackToLanding?: () => void;
}

const inputCls =
  'w-full rounded-md border border-[#333] bg-black px-3.5 py-2.5 text-sm text-white placeholder:text-[#666] outline-none transition-colors focus:border-[#666]';

export const AuthScreen: React.FC<AuthScreenProps> = ({
  initialMode = 'login',
  onBackToLanding,
}) => {
  const { applyAuthResponse } = useAuth();
  const [mode, setMode] = useState<AuthMode>(initialMode);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  const [tokenInput, setTokenInput] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [devTokenNotice, setDevTokenNotice] = useState<string | null>(null);

  const clearFeedback = () => {
    setError(null);
    setInfoMessage(null);
    setDevTokenNotice(null);
  };

  const switchMode = (next: AuthMode) => {
    clearFeedback();
    setMfaRequired(false);
    setMfaCode('');
    setMode(next);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setLoading(true);
    try {
      const res = await apiRequest<AuthSessionState & { token: string }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: {
            email,
            password,
            rememberMe,
            ...(mfaCode.trim() ? { mfaCode: mfaCode.trim() } : {}),
          },
        }
      );
      applyAuthResponse(res);
    } catch (err) {
      if (err instanceof ApiError && err.mfaRequired) {
        setMfaRequired(true);
      }
      setError(err instanceof ApiError ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<AuthSessionState & { token: string }>(
        '/api/auth/register',
        {
          method: 'POST',
          body: { displayName, email, password },
        }
      );
      applyAuthResponse(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setLoading(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        message: string;
        devResetToken?: string;
      }>('/api/auth/forgot-password', {
        method: 'POST',
        body: { email },
      });
      setInfoMessage(res.message);
      if (res.devResetToken) {
        setDevTokenNotice(res.devResetToken);
        setTokenInput(res.devResetToken);
      }
      setMode('reset');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Request failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setLoading(true);
    try {
      await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: { token: tokenInput, newPassword },
      });
      setInfoMessage('Password updated. Sign in with your new credentials.');
      setPassword('');
      setNewPassword('');
      setMode('login');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Password reset failed.');
    } finally {
      setLoading(false);
    }
  };

  const title =
    mode === 'login'
      ? 'Sign in to Account'
      : mode === 'register'
        ? 'Sign up for Account'
        : mode === 'forgot'
          ? 'Recover Account'
          : 'Set a New Password';

  const subtitle =
    mode === 'login'
      ? 'Sign in to your Keepline desk and portfolio.'
      : mode === 'register'
        ? 'Create your paper-trading account ($10,000 virtual capital).'
        : mode === 'forgot'
          ? 'Enter your email to generate a reset token.'
          : 'Apply your reset token and choose a strong password.';

  const footer = (
    <div className="w-full">
      <div className="mb-4 h-px w-full bg-[#222]" />
      {mode === 'login' && (
        <div className="text-center text-sm text-[#888]">
          Don&apos;t have an account?{' '}
          <button
            type="button"
            onClick={() => switchMode('register')}
            className="font-medium text-white hover:underline"
          >
            Sign Up
          </button>
        </div>
      )}
      {mode === 'register' && (
        <div className="text-center text-sm text-[#888]">
          Already have an account?{' '}
          <button
            type="button"
            onClick={() => switchMode('login')}
            className="font-medium text-white hover:underline"
          >
            Sign In
          </button>
        </div>
      )}
      {(mode === 'forgot' || mode === 'reset') && (
        <div className="text-center text-sm text-[#888]">
          Remembered your password?{' '}
          <button
            type="button"
            onClick={() => switchMode('login')}
            className="font-medium text-white hover:underline"
          >
            Back to Sign In
          </button>
        </div>
      )}
      <p className="mt-3 text-center text-[11px] leading-relaxed text-[#666]">
        Paper-trading simulation · Verify email anytime inside your workspace.
      </p>
    </div>
  );

  return (
    <ModernAuthShell
      title={title}
      subtitle={subtitle}
      onBack={onBackToLanding}
      backLabel="Home"
      footer={footer}
    >
      {error && (
        <div
          role="alert"
          className="mb-3.5 rounded-md border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-200"
        >
          {error}
        </div>
      )}

      {infoMessage && (
        <div className="mb-3.5 flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span>{infoMessage}</span>
        </div>
      )}

      {devTokenNotice && (
        <div className="mb-3.5 rounded-md border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-100">
          <div className="font-medium text-amber-300">
            Development Reset Token (No SMTP configured)
          </div>
          <div className="mt-1 break-all font-mono text-[11px] text-neutral-200">
            {devTokenNotice}
          </div>
        </div>
      )}

      {mode === 'login' && (
        <form onSubmit={handleLogin} className="flex w-full flex-col gap-2.5">
          <input
            id="login-email"
            type="email"
            required
            autoComplete="email"
            aria-label="Email Address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@work-email.com"
            className={inputCls}
          />

          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              aria-label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className={`${inputCls} pr-10`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#666] transition-colors hover:text-neutral-300"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>

          {mfaRequired && (
            <input
              id="login-mfa"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={6}
              required
              aria-label="Authenticator 6-Digit MFA Code"
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              placeholder="6-digit MFA code"
              className={`${inputCls} text-center font-mono tracking-[0.25em]`}
            />
          )}

          <div className="flex items-center justify-between py-1 text-xs text-[#888]">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-3.5 w-3.5 accent-white"
              />
              <span>Keep signed in (30d)</span>
            </label>
            <button
              type="button"
              onClick={() => switchMode('forgot')}
              className="text-[#888] transition-colors hover:text-white"
            >
              Forgot password?
            </button>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="mt-1 w-full rounded-md bg-[#ededed] py-2.5 text-sm font-medium text-black transition-colors hover:bg-white disabled:opacity-50"
          >
            {loading ? 'Signing In...' : 'Sign In'}
          </button>
        </form>
      )}

      {mode === 'register' && (
        <form onSubmit={handleRegister} className="flex w-full flex-col gap-2.5">
          <input
            id="reg-name"
            type="text"
            required
            aria-label="Full Name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Full Name"
            className={inputCls}
          />

          <input
            id="reg-email"
            type="email"
            required
            autoComplete="email"
            aria-label="Email Address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@work-email.com"
            className={inputCls}
          />

          <div className="relative">
            <input
              id="reg-pass"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="new-password"
              aria-label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password (8+ chars, upper, lower & number)"
              className={`${inputCls} pr-10`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#666] transition-colors hover:text-neutral-300"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>

          <input
            id="reg-confirm"
            type={showPassword ? 'text' : 'password'}
            required
            autoComplete="new-password"
            aria-label="Confirm Password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirm Password"
            className={inputCls}
          />

          <button
            type="submit"
            disabled={loading}
            className="mt-1 w-full rounded-md bg-[#ededed] py-2.5 text-sm font-medium text-black transition-colors hover:bg-white disabled:opacity-50"
          >
            {loading ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>
      )}

      {mode === 'forgot' && (
        <form onSubmit={handleForgot} className="flex w-full flex-col gap-2.5">
          <input
            id="forgot-email"
            type="email"
            required
            aria-label="Registered Email Address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@work-email.com"
            className={inputCls}
          />
          <button
            type="submit"
            disabled={loading}
            className="mt-1 w-full rounded-md bg-[#ededed] py-2.5 text-sm font-medium text-black transition-colors hover:bg-white disabled:opacity-50"
          >
            {loading ? 'Generating Token...' : 'Request Password Reset'}
          </button>
        </form>
      )}

      {mode === 'reset' && (
        <form onSubmit={handleReset} className="flex w-full flex-col gap-2.5">
          <input
            id="reset-token"
            type="text"
            required
            aria-label="Reset Token"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="Reset Token"
            className={`${inputCls} font-mono text-xs`}
          />
          <input
            id="reset-new-pass"
            type="password"
            required
            aria-label="New Password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New Password (8+ chars, upper, lower & number)"
            className={inputCls}
          />
          <button
            type="submit"
            disabled={loading}
            className="mt-1 w-full rounded-md bg-[#ededed] py-2.5 text-sm font-medium text-black transition-colors hover:bg-white disabled:opacity-50"
          >
            {loading ? 'Updating Password...' : 'Reset Password'}
          </button>
        </form>
      )}
    </ModernAuthShell>
  );
};
