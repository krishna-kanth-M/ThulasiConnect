import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import { useAuth } from '../features/authentication/AuthContext';
import { apiRequest, ApiError } from '../services/api';
import { Button, Card, ErrorBanner, inputClass, useToast } from '../components/ui';

export function LoginPage() {
  const { login, sessionNotice, clearSessionNotice } = useAuth();
  const navigate = useNavigate();
  const { notify } = useToast();

  const [mode, setMode] = useState<'login' | 'reset_request' | 'reset_confirm'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [devTokenNotice, setDevTokenNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    clearSessionNotice();
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      notify('Signed in to ThulasiConnect.');
      navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setError(err.detail || 'Too many login attempts. Please wait briefly before trying again.');
        } else if (err.status === 403) {
          setError(err.detail || 'This account is not authorized to access ThulasiConnect.');
        } else {
          setError(err.detail || 'Invalid email or password.');
        }
      } else {
        setError('Unable to sign in. Verify your credentials and backend connection.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelectAccount = (selectedEmail: string) => {
    setEmail(selectedEmail);
    setPassword('');
    setError(null);
    notify(`Selected ${selectedEmail}. Enter password to sign in.`, 'info');
  };

  const handleResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setDevTokenNotice(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ message: string; dev_reset_token?: string }>(
        '/api/auth/password-reset/request',
        { method: 'POST', body: { email: email.trim() }, skipAuth: true },
      );
      notify(res.message, 'info');
      if (res.dev_reset_token) {
        setResetToken(res.dev_reset_token);
        setDevTokenNotice(res.dev_reset_token);
      }
      setMode('reset_confirm');
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : 'Unable to request password reset.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/password-reset/confirm', {
        method: 'POST',
        body: { token: resetToken.trim(), new_password: newPassword },
        skipAuth: true,
      });
      notify(res.message);
      setPassword('');
      setNewPassword('');
      setResetToken('');
      setDevTokenNotice(null);
      setMode('login');
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : 'Password reset failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-[#F5F7F5]">
      {/* Brand Information Column */}
      <div className="hidden w-5/12 flex-col justify-between bg-gradient-to-br from-[#087F3D] via-[#075C32] to-[#103D28] p-10 text-white lg:flex">
        <div className="space-y-2.5">
          <div className="inline-block rounded-2xl bg-[#FFF000] px-4 py-2.5 shadow-md">
            <img
              src="/brand/thulasi-pharmacy-header-logo.jpg"
              alt="THULASI PHARMACY"
              className="h-14 w-auto object-contain select-none"
              draggable={false}
            />
          </div>
          <div className="text-sm font-semibold tracking-wide text-[#FFF000]">
            Pharmacy Operations &amp; AI CRM
          </div>
        </div>

        <div className="space-y-4">
          <span className="inline-flex items-center rounded-full bg-[#FFF000]/15 px-3 py-1 text-xs font-semibold text-[#FFF000] ring-1 ring-[#FFF000]/35">
            AI-Powered Pharmacy Desk
          </span>
          <h1 className="text-3xl font-bold leading-tight text-white">
            Accountable Call Management &amp; Pharmacy Operations.
          </h1>
          <p className="text-sm leading-relaxed text-[#E8F5E9]/90">
            Track customer medicine enquiries from call intake to verified collection with in-memory
            transcription, structured request tracking, callback reminders, and direct manager escalations.
          </p>
          <div className="rounded-xl border border-[#FFF000]/30 bg-white/10 p-4 text-xs text-white backdrop-blur-xs">
            <div className="flex items-center gap-2 font-semibold text-[#FFF000]">
              <ShieldCheck className="h-4 w-4 text-[#FFF000]" />
              <span>Zero-Audio Storage Compliance</span>
            </div>
            <p className="mt-1.5 leading-relaxed text-[#E8F5E9]/90">
              Thulasi Pharmacy never records or stores telephone audio on disk. Live speech is streamed locally in RAM
              and discarded immediately after text extraction.
            </p>
          </div>
        </div>

        <div className="text-xs text-[#E8F5E9]/70">
          Role-Based Access Control • PostgreSQL • Branch-Isolated Operations • Transcript-Only Privacy
        </div>
      </div>

      {/* Authentication Form Column */}
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-md">
          <div className="mb-6 flex flex-col items-start gap-1.5 lg:hidden">
            <div className="inline-block rounded-xl bg-[#FFF000] px-3 py-1.5 shadow-sm">
              <img
                src="/brand/thulasi-pharmacy-header-logo.jpg"
                alt="THULASI PHARMACY"
                className="h-10 w-auto object-contain select-none"
                draggable={false}
              />
            </div>
            <div className="text-xs font-semibold text-[#075C32]">Pharmacy Operations &amp; AI CRM</div>
          </div>

          <Card className="p-6 sm:p-8">
            {mode === 'login' && (
              <>
                <h2 className="text-xl font-bold text-[#172B4D]">Sign in to your workspace</h2>
                <p className="mt-1 text-xs text-[#64748B]">
                  Use your authorized Thulasi Pharmacy staff credentials.
                </p>

                {sessionNotice && !error && (
                  <div className="mt-4 rounded-xl border border-[#F59E0B]/35 bg-[#FEF3C7]/60 px-3.5 py-2.5 text-xs font-medium text-[#92400E]">
                    {sessionNotice}
                  </div>
                )}

                {error && (
                  <div className="mt-4">
                    <ErrorBanner message={error} />
                  </div>
                )}

                <form onSubmit={handleLogin} className="mt-5 space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#172B4D]" htmlFor="login-email">
                      Work Email
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#64748B]" />
                      <input
                        id="login-email"
                        type="email"
                        required
                        autoComplete="username"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@thulasipharmacy.local"
                        className={`${inputClass} pl-9`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#172B4D]" htmlFor="login-password">
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#64748B]" />
                      <input
                        id="login-password"
                        type="password"
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter password"
                        className={`${inputClass} pl-9`}
                      />
                    </div>
                  </div>

                  <Button type="submit" disabled={submitting} className="w-full" size="lg">
                    {submitting ? 'Signing in...' : 'Sign In'}
                  </Button>
                </form>

                <div className="mt-4 flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setMode('reset_request');
                    }}
                    className="font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                  >
                    Forgot / Reset Password?
                  </button>
                  <span className="text-[#64748B]">RBAC Enforced</span>
                </div>

                <div className="mt-6 border-t border-[#E2E8F0] pt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Authorized Staff Roles
                    </span>
                    <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[10px] font-medium text-[#1D4ED8]">
                      3 Core Roles
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#64748B]">
                    Select a role profile to pre-fill your work email:
                  </p>
                  <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
                    <button
                      type="button"
                      onClick={() => handleSelectAccount('pharmacist.rspuram@thulasipharmacy.local')}
                      className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F4F7FB] p-2.5 font-medium text-[#172B4D] hover:border-[#3B82F6] hover:bg-white text-left cursor-pointer"
                    >
                      <div>
                        <div className="font-semibold leading-tight">Pharmacist</div>
                        <div className="text-[10px] text-[#64748B]">RS Puram Branch</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectAccount('manager.rspuram@thulasipharmacy.local')}
                      className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F4F7FB] p-2.5 font-medium text-[#172B4D] hover:border-[#3B82F6] hover:bg-white text-left cursor-pointer"
                    >
                      <div>
                        <div className="font-semibold leading-tight">Branch Manager</div>
                        <div className="text-[10px] text-[#64748B]">Branch Supervision</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectAccount('owner@thulasipharmacy.local')}
                      className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F4F7FB] p-2.5 font-medium text-[#172B4D] hover:border-[#3B82F6] hover:bg-white text-left cursor-pointer"
                    >
                      <div>
                        <div className="font-semibold leading-tight">Owner</div>
                        <div className="text-[10px] text-[#64748B]">All Branches & Admin</div>
                      </div>
                    </button>
                  </div>
                </div>
              </>
            )}

            {mode === 'reset_request' && (
              <>
                <h2 className="text-xl font-bold text-[#172B4D]">Request Password Reset</h2>
                <p className="mt-1 text-xs text-[#172B4D]/65">
                  Enter your account email to generate a single-use 30-minute reset token.
                </p>
                {sessionNotice && !error && (
                  <div className="mt-4 rounded-xl border border-[#F59E0B]/35 bg-[#FEF3C7]/60 px-3.5 py-2.5 text-xs font-medium text-[#92400E]">
                    {sessionNotice}
                  </div>
                )}

                {error && (
                  <div className="mt-4">
                    <ErrorBanner message={error} />
                  </div>
                )}
                <form onSubmit={handleResetRequest} className="mt-5 space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#172B4D]" htmlFor="reset-email">
                      Account Email
                    </label>
                    <input
                      id="reset-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@thulasipharmacy.local"
                      className={inputClass}
                    />
                  </div>
                  <Button type="submit" disabled={submitting} className="w-full">
                    {submitting ? 'Generating token...' : 'Generate Reset Token'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full"
                    onClick={() => {
                      setError(null);
                      setMode('login');
                    }}
                  >
                    Back to Sign In
                  </Button>
                </form>
              </>
            )}

            {mode === 'reset_confirm' && (
              <>
                <h2 className="text-xl font-bold text-[#172B4D]">Confirm Password Reset</h2>
                <p className="mt-1 text-xs text-[#172B4D]/65">
                  Paste your reset token and choose a new password (minimum 8 characters).
                </p>
                {devTokenNotice && (
                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <div className="font-semibold">Local Development Mode Token</div>
                    <div className="mt-1 break-all font-mono text-[11px]">{devTokenNotice}</div>
                  </div>
                )}
                {sessionNotice && !error && (
                  <div className="mt-4 rounded-xl border border-[#F59E0B]/35 bg-[#FEF3C7]/60 px-3.5 py-2.5 text-xs font-medium text-[#92400E]">
                    {sessionNotice}
                  </div>
                )}

                {error && (
                  <div className="mt-4">
                    <ErrorBanner message={error} />
                  </div>
                )}
                <form onSubmit={handleResetConfirm} className="mt-4 space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#172B4D]" htmlFor="reset-token">
                      Reset Token
                    </label>
                    <div className="relative">
                      <KeyRound className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#172B4D]/45" />
                      <input
                        id="reset-token"
                        type="text"
                        required
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                        className={`${inputClass} pl-9 font-mono text-xs`}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#172B4D]" htmlFor="reset-new-pw">
                      New Password
                    </label>
                    <input
                      id="reset-new-pw"
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <Button type="submit" disabled={submitting} className="w-full">
                    {submitting ? 'Updating password...' : 'Update Password'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full"
                    onClick={() => {
                      setError(null);
                      setMode('login');
                    }}
                  >
                    Back to Sign In
                  </Button>
                </form>
              </>
            )}
          </Card>

          <p className="mt-4 text-center text-[11px] text-[#172B4D]/60">
            Initial development admin setup is documented in <code className="font-mono">README.md</code> using{' '}
            <code className="font-mono">python -m app.cli.bootstrap_admin</code>.
          </p>
        </div>
      </div>
    </div>
  );
}
