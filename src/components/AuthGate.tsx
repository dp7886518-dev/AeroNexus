import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  PlaneTakeoff,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api, ApiError, setSessionToken } from '../lib/api.ts';
import {
  clearGmailToken,
  connectGmailAccount,
  describeGmailAuthError,
  disconnectGmailAccount,
  getGmailAccessToken,
  initGmailAuth,
  signInWithGoogleIdentity,
} from '../lib/gmailAuth.ts';
import type { AuthStatus, UserProfile } from '../types.ts';
import { ErrorBoundary } from './common/ErrorBoundary.tsx';

const OrbitalHeroScene = lazy(() => import('./3d/OrbitalHeroScene.tsx'));

interface AuthGateProps {
  authStatus: AuthStatus;
  sessionNotice?: string | null;
  onAuthenticated: (user: UserProfile, expiresAt: string) => void;
}

type AuthStep = 'login' | 'forgot' | 'otp';

interface OtpChallengeState {
  challengeId: string;
  maskedEmail: string;
  expiresAt: string;
}

interface PendingEmailConfirm {
  kind: 'forgot' | 'resend';
  recipient: string;
}

function isGmailFormat(value: string): boolean {
  const domain = value.trim().toLowerCase().split('@')[1];
  return domain === 'gmail.com' || domain === 'googlemail.com';
}

function GoogleLogoSvg() {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="w-[18px] h-[18px] shrink-0 block"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
      <path fill="none" d="M0 0h48v48H0z" />
    </svg>
  );
}

export function AuthGate({ authStatus, sessionNotice, onAuthenticated }: AuthGateProps) {
  const isBootstrap = authStatus.needsBootstrap;

  const [step, setStep] = useState<AuthStep>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passcode, setPasscode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotHint, setShowForgotHint] = useState(false);

  const [gmailEmail, setGmailEmail] = useState<string | null>(null);
  const [connectingGmail, setConnectingGmail] = useState(false);
  const [gmailNotice, setGmailNotice] = useState<string | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<PendingEmailConfirm | null>(null);

  const [otpChallenge, setOtpChallenge] = useState<OtpChallengeState | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [resending, setResending] = useState(false);

  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return initGmailAuth(
      (user) => {
        setGmailEmail(user.email || 'Connected Google Account');
      },
      () => {
        setGmailEmail(null);
      }
    );
  }, []);

  useEffect(() => {
    if (step !== 'otp' || !otpChallenge) return;
    const tick = () => {
      const remaining = Math.max(0, Math.floor((Date.parse(otpChallenge.expiresAt) - Date.now()) / 1000));
      setSecondsLeft(remaining);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [step, otpChallenge]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setTimeout(() => setResendCooldown((v) => Math.max(0, v - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [resendCooldown]);

  function openForgotFlow() {
    setError(null);
    setGmailNotice(null);
    setShowForgotHint(false);
    setStep('forgot');
  }

  function backToLogin() {
    setError(null);
    setGmailNotice(null);
    setOtpChallenge(null);
    setOtpCode('');
    setNewPassword('');
    setStep('login');
  }

  async function handleConnectGmail() {
    setError(null);
    setGmailNotice(null);
    setConnectingGmail(true);
    try {
      const { user } = await connectGmailAccount();
      const connectedAddress = user.email || 'Connected Google Account';
      setGmailEmail(connectedAddress);
      if (!email.trim() && user.email) {
        setEmail(user.email);
      }
      setGmailNotice(`Gmail connected (${connectedAddress}). Ready to send your recovery OTP.`);
    } catch (err) {
      setGmailNotice(describeGmailAuthError(err));
    } finally {
      setConnectingGmail(false);
    }
  }

  async function handleGoogleSignIn() {
    setError(null);
    setShowForgotHint(false);
    setGoogleSigningIn(true);
    try {
      const { idToken } = await signInWithGoogleIdentity();
      const res = await api.loginWithGoogle(idToken);
      setSessionToken(res.token, res.expiresAt, res.user);
      onAuthenticated(res.user, res.expiresAt);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 403 || err.status === 401) {
          await disconnectGmailAccount();
        }
        setError(err.message);
      } else {
        setError(describeGmailAuthError(err, 'signin'));
      }
    } finally {
      setGoogleSigningIn(false);
    }
  }

  async function handleDisconnectGmail() {
    await disconnectGmailAccount();
    setGmailEmail(null);
    setGmailNotice('Gmail disconnected. Reconnect anytime to send a recovery OTP.');
  }

  async function performForgotOtpRequest() {
    const token = getGmailAccessToken();
    if (!token) {
      setError('Connect Gmail with Sign in with Google first so your OTP can be emailed.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await api.requestForgotOtp({ email: email.trim() }, token);
      setOtpChallenge({
        challengeId: res.challengeId,
        maskedEmail: res.maskedEmail,
        expiresAt: res.expiresAt,
      });
      setOtpCode('');
      setNewPassword('');
      setResendCooldown(30);
      setStep('otp');
    } catch (err) {
      if (err instanceof ApiError && err.gmailTokenInvalid) {
        clearGmailToken();
        setGmailEmail(null);
      }
      setError(err instanceof ApiError ? err.message : 'Unable to send OTP to Gmail.');
    } finally {
      setSubmitting(false);
    }
  }

  async function performResendRequest() {
    if (!otpChallenge) return;
    const token = getGmailAccessToken();
    if (!token) {
      setError('Reconnect Gmail with Sign in with Google to resend your OTP email.');
      return;
    }

    setError(null);
    setResending(true);
    try {
      const res = await api.resendOtp({ challengeId: otpChallenge.challengeId }, token);
      setOtpChallenge({
        challengeId: res.challengeId,
        maskedEmail: res.maskedEmail,
        expiresAt: res.expiresAt,
      });
      setOtpCode('');
      setResendCooldown(30);
    } catch (err) {
      if (err instanceof ApiError && err.gmailTokenInvalid) {
        clearGmailToken();
        setGmailEmail(null);
      }
      setError(err instanceof ApiError ? err.message : 'Unable to resend verification code.');
    } finally {
      setResending(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (isBootstrap) {
      setSubmitting(true);
      try {
        const res = await api.bootstrapAdmin({
          fullName: fullName.trim(),
          email: email.trim(),
          password,
          passcode: passcode.trim() || undefined,
        });
        setSessionToken(res.token, res.expiresAt, res.user);
        onAuthenticated(res.user, res.expiresAt);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Unable to create administrator account.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (step === 'login') {
      setSubmitting(true);
      setShowForgotHint(false);
      try {
        const res = await api.login({
          email: email.trim(),
          password,
        });
        setSessionToken(res.token, res.expiresAt, res.user);
        onAuthenticated(res.user, res.expiresAt);
      } catch (err) {
        const message = err instanceof ApiError ? err.message : 'Unable to sign in.';
        setError(message);
        if (err instanceof ApiError && err.status === 401) {
          setShowForgotHint(true);
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (step === 'forgot') {
      const trimmedEmail = email.trim().toLowerCase();
      if (!isGmailFormat(trimmedEmail)) {
        setError('OTP recovery is only available for registered Gmail accounts (@gmail.com).');
        return;
      }
      if (!getGmailAccessToken() || !gmailEmail) {
        setError('Click "Sign in with Google" above first so AeroNexus can email the OTP to your Gmail inbox.');
        return;
      }
      setPendingConfirm({ kind: 'forgot', recipient: trimmedEmail });
      return;
    }

    if (step === 'otp' && otpChallenge) {
      setSubmitting(true);
      try {
        const res = await api.verifyOtp({
          challengeId: otpChallenge.challengeId,
          otp: otpCode.trim(),
          newPassword: newPassword ? newPassword : undefined,
        });
        setSessionToken(res.token, res.expiresAt, res.user);
        onAuthenticated(res.user, res.expiresAt);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Unable to verify OTP code.');
      } finally {
        setSubmitting(false);
      }
    }
  }

  function handleResendClick() {
    if (!otpChallenge || resendCooldown > 0 || resending) return;
    if (!getGmailAccessToken() || !gmailEmail) {
      setError('Reconnect Gmail on the previous screen to resend your OTP email.');
      return;
    }
    setPendingConfirm({ kind: 'resend', recipient: otpChallenge.maskedEmail });
  }

  async function handleConfirmSendEmail() {
    const action = pendingConfirm;
    setPendingConfirm(null);
    if (!action) return;
    if (action.kind === 'forgot') {
      await performForgotOtpRequest();
    } else {
      await performResendRequest();
    }
  }

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');
  const hasGmailToken = Boolean(gmailEmail && getGmailAccessToken());

  return (
    <div className="min-h-screen bg-[#070B14] text-[#F4F7FC] flex flex-col lg:flex-row">
      {/* Left cinematic 3D orbital command showcase */}
      <div className="relative lg:w-[56%] bg-[#090F1B] border-b lg:border-b-0 lg:border-r border-[#1D2B44] overflow-hidden flex flex-col justify-between px-8 py-10 lg:px-14 lg:py-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 left-1/4 w-[420px] h-[420px] rounded-full bg-[#2785FF]/14 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 right-0 w-[360px] h-[360px] rounded-full bg-[#00D9FF]/10 blur-3xl"
        />

        <div className="relative z-10 flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#2785FF] to-[#00D9FF] flex items-center justify-center text-[#050C17]">
            <PlaneTakeoff className="w-4 h-4" />
          </span>
          <span className="text-xl font-display font-semibold tracking-tight text-[#F4F7FC]">
            AeroNexus
          </span>
        </div>

        <div className="relative z-10 my-8 grid grid-cols-1 xl:grid-cols-12 gap-6 items-center">
          <div className="xl:col-span-6">
            <p className="text-xs font-mono text-[#00D9FF] tracking-wide">
              India &amp; Global Operations Network
            </p>
            <h1 className="mt-3 text-3xl lg:text-4xl font-display font-semibold tracking-tight text-[#F4F7FC] leading-[1.12] [text-wrap:balance]">
              Intelligent Airport Disruption Management &amp; Recovery
            </h1>
            <p className="mt-4 text-sm text-[#91A0B5] leading-relaxed max-w-md">
              Unified aviation command platform combining real-time feeds, an interactive 3D
              global globe and digital twin, and a six-agent recovery pipeline. Sign in directly
              with your password, or recover access via Gmail OTP if forgotten.
            </p>
          </div>

          <div className="xl:col-span-6 h-[250px] sm:h-[300px]">
            <ErrorBoundary fallbackTitle="3D Globe Unavailable">
              <Suspense
                fallback={
                  <div className="w-full h-full flex items-center justify-center text-xs font-mono text-[#91A0B5]">
                    Loading orbital network...
                  </div>
                }
              >
                <OrbitalHeroScene activeAirportCode="HYD" />
              </Suspense>
            </ErrorBoundary>
          </div>
        </div>

        <div className="relative z-10 pt-6 border-t border-[#1D2B44] grid grid-cols-1 sm:grid-cols-3 gap-5">
          <div>
            <p className="text-[11px] font-mono text-[#91A0B5]">Global Coverage</p>
            <p className="mt-1 text-lg font-display font-semibold text-[#F4F7FC] tabular-nums">
              128 Airports
            </p>
            <p className="mt-0.5 text-xs text-[#91A0B5]">55 India · 73 Worldwide</p>
          </div>
          <div>
            <p className="text-[11px] font-mono text-[#91A0B5]">Digital Twin</p>
            <p className="mt-1 text-lg font-display font-semibold text-[#00D9FF]">3D Interactive</p>
            <p className="mt-0.5 text-xs text-[#91A0B5]">Globe, corridors &amp; gates</p>
          </div>
          <div>
            <p className="text-[11px] font-mono text-[#91A0B5]">Multi-Agent AI</p>
            <p className="mt-1 text-lg font-display font-semibold text-[#A288FF]">6 Specialists</p>
            <p className="mt-0.5 text-xs text-[#91A0B5]">Approval-gated recovery</p>
          </div>
        </div>
      </div>

      {/* Right auth panel */}
      <div className="flex-1 flex items-center justify-center px-6 py-12 lg:px-12">
        <motion.div
          key={isBootstrap ? 'bootstrap-step' : step}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-md anx-panel rounded-2xl p-7 sm:p-8"
        >
          <div className="flex items-center gap-2 text-[#00D9FF] text-xs font-mono">
            {isBootstrap ? (
              <ShieldCheck className="w-4 h-4" />
            ) : step === 'otp' ? (
              <KeyRound className="w-4 h-4" />
            ) : step === 'forgot' ? (
              <Mail className="w-4 h-4" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
            <span>
              {isBootstrap
                ? 'Initial Administrator Setup'
                : step === 'forgot'
                ? 'Forgot Password · Registered Gmail Only'
                : step === 'otp'
                ? 'Verify Gmail OTP'
                : 'Operations Sign-In'}
            </span>
          </div>

          <h2 className="mt-3 text-2xl font-display font-semibold text-[#F4F7FC] tracking-tight">
            {isBootstrap
              ? 'Claim Command Access'
              : step === 'forgot'
              ? 'Recover Access with Gmail OTP'
              : step === 'otp'
              ? 'Check Your Gmail Inbox'
              : 'Sign in to AeroNexus'}
          </h2>
          <p className="mt-2 text-sm text-[#91A0B5] leading-relaxed">
            {isBootstrap
              ? `Sign in immediately with any verified Google account. Password-based initial administrator setup is reserved for ${authStatus.primaryOwnerEmail || 'dp7886518@gmail.com'}.`
              : step === 'forgot'
              ? 'Only active @gmail.com accounts can receive a one-time recovery code.'
              : step === 'otp'
              ? `Enter the 6-digit code emailed to ${otpChallenge?.maskedEmail}. You can also set a new password optionally.`
              : `Sign in with any verified Google account or your AeroNexus password. Admin privileges are managed by ${authStatus.primaryOwnerEmail || 'dp7886518@gmail.com'}.`}
          </p>

          {sessionNotice && step === 'login' && (
            <div className="mt-5 px-4 py-3 rounded-lg bg-[#FFB547]/10 border border-[#FFB547]/40 text-[#FFD796] text-xs">
              {sessionNotice}
            </div>
          )}

          {(isBootstrap || step === 'login') && (
            <div className="mt-5 space-y-3">
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={googleSigningIn || submitting}
                className="w-full h-11 px-4 rounded-lg bg-white hover:bg-[#F7F8F8] active:bg-[#EBECEE] border border-[#747775] text-[#1F1F1F] text-sm font-medium flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed shadow-sm"
              >
                <GoogleLogoSvg />
                <span>{googleSigningIn ? 'Verifying Google Account...' : 'Sign in with Google'}</span>
              </button>
              <div className="flex items-center gap-3 text-[11px] font-mono text-[#6B7E99]">
                <span className="flex-1 h-px bg-[#1D2B44]" />
                <span>{isBootstrap ? 'OR CLAIM ADMIN WITH PASSWORD' : 'OR USE PASSWORD'}</span>
                <span className="flex-1 h-px bg-[#1D2B44]" />
              </div>
            </div>
          )}

          {/* Gmail connection card shown only in Forgot Password flow */}
          {!isBootstrap && step === 'forgot' && (
            <div className="mt-5 rounded-xl bg-[#070B14] border border-[#1D2B44] p-3.5 space-y-2.5">
              {hasGmailToken ? (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-[#22C98A] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-[#22C98A]">Gmail Connected</p>
                      <p className="text-xs font-mono text-[#CBD6E6] truncate">{gmailEmail}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDisconnectGmail()}
                    className="text-[11px] text-[#91A0B5] hover:text-[#F4F7FC] px-2 py-1 rounded-md border border-[#1D2B44] hover:border-[#2C4063] cursor-pointer shrink-0"
                  >
                    Disconnect
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void handleConnectGmail()}
                    disabled={connectingGmail}
                    className="w-full h-10 px-3 rounded-[4px] bg-white hover:bg-[#F7F8F8] active:bg-[#EBECEE] border border-[#747775] text-[#1F1F1F] text-sm font-medium flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed shadow-sm"
                  >
                    <GoogleLogoSvg />
                    <span>{connectingGmail ? 'Connecting Gmail...' : 'Sign in with Google'}</span>
                  </button>
                  <p className="text-[11px] text-[#91A0B5] leading-snug">
                    Authorizes sending your recovery OTP via Gmail with your permission.
                  </p>
                </>
              )}
              {gmailNotice && !hasGmailToken && (
                <p className="text-[11px] text-[#FFB547] leading-snug">{gmailNotice}</p>
              )}
            </div>
          )}

          {step === 'otp' && otpChallenge && (
            <div className="mt-5 px-4 py-3 rounded-lg bg-[#22C98A]/10 border border-[#22C98A]/35 text-xs flex items-start gap-2.5">
              <Mail className="w-4 h-4 text-[#22C98A] shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-[#22C98A]">OTP Sent to Gmail</p>
                <p className="mt-0.5 text-[11px] text-[#CBD6E6]">
                  Check <span className="font-mono">{otpChallenge.maskedEmail}</span> (and spam folder) for your 6-digit recovery code.
                </p>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-5 px-4 py-3 rounded-lg bg-[#FF5268]/10 border border-[#FF5268]/40 text-[#FF98A5] text-xs space-y-2"
            >
              <p>{error}</p>
              {showForgotHint && step === 'login' && (
                <button
                  type="button"
                  onClick={openForgotFlow}
                  className="inline-flex items-center gap-1.5 text-[#00D9FF] hover:text-[#66E7FF] font-semibold cursor-pointer underline underline-offset-2"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Forgot password? Get in with Gmail OTP</span>
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {(isBootstrap || step === 'login') && (
              <>
                {isBootstrap && (
                  <div>
                    <label htmlFor="fullName" className="block text-xs font-medium text-[#CBD6E6] mb-1.5">
                      Full Name
                    </label>
                    <input
                      id="fullName"
                      type="text"
                      required
                      minLength={2}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Duty Director Name"
                      autoComplete="name"
                      className="w-full h-11 px-3.5 rounded-lg bg-[#070B14] border border-[#1D2B44] text-sm text-[#F4F7FC] placeholder:text-[#5F7390] focus:outline-none focus:border-[#00D9FF] transition-colors"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="email" className="block text-xs font-medium text-[#CBD6E6] mb-1.5">
                    Work Email
                  </label>
                  <input
                    id="email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={
                      isBootstrap
                        ? authStatus.primaryOwnerEmail || 'dp7886518@gmail.com'
                        : 'dp7886518@gmail.com'
                    }
                    autoComplete="email"
                    className="w-full h-11 px-3.5 rounded-lg bg-[#070B14] border border-[#1D2B44] text-sm text-[#F4F7FC] placeholder:text-[#5F7390] focus:outline-none focus:border-[#00D9FF] transition-colors"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="password" className="block text-xs font-medium text-[#CBD6E6]">
                      Password
                    </label>
                    {!isBootstrap && (
                      <button
                        type="button"
                        onClick={openForgotFlow}
                        className="text-[11px] font-medium text-[#00D9FF] hover:text-[#66E7FF] cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={isBootstrap ? 8 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={isBootstrap ? 'Minimum 8 characters' : 'Enter your password'}
                      autoComplete={isBootstrap ? 'new-password' : 'current-password'}
                      className="w-full h-11 pl-3.5 pr-11 rounded-lg bg-[#070B14] border border-[#1D2B44] text-sm text-[#F4F7FC] placeholder:text-[#5F7390] focus:outline-none focus:border-[#00D9FF] transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md text-[#91A0B5] hover:text-[#F4F7FC] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {isBootstrap && authStatus.passcodeRequired && (
                  <div>
                    <label htmlFor="passcode" className="block text-xs font-medium text-[#CBD6E6] mb-1.5">
                      Admin Setup Passcode
                    </label>
                    <input
                      id="passcode"
                      type="password"
                      required
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      placeholder="Configured server setup passcode"
                      className="w-full h-11 px-3.5 rounded-lg bg-[#070B14] border border-[#1D2B44] text-sm text-[#F4F7FC] placeholder:text-[#5F7390] focus:outline-none focus:border-[#00D9FF] transition-colors"
                    />
                  </div>
                )}
              </>
            )}

            {!isBootstrap && step === 'forgot' && (
              <div>
                <label htmlFor="forgotEmail" className="block text-xs font-medium text-[#CBD6E6] mb-1.5">
                  Registered Management Gmail
                </label>
                <input
                  id="forgotEmail"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="your.name@gmail.com"
                  autoComplete="email"
                  className="w-full h-11 px-3.5 rounded-lg bg-[#070B14] border border-[#1D2B44] text-sm text-[#F4F7FC] placeholder:text-[#5F7390] focus:outline-none focus:border-[#00D9FF] transition-colors"
                />
                <p className="mt-1.5 text-[11px] text-[#6B7E99]">
                  Must be an active <span className="font-mono">@gmail.com</span> address added under Users &amp; Access.
                </p>
              </div>
            )}

            {!isBootstrap && step === 'otp' && (
              <>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="otpCode" className="block text-xs font-medium text-[#CBD6E6]">
                      6-Digit Gmail OTP
                    </label>
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        secondsLeft <= 30 ? 'text-[#FF5268]' : 'text-[#91A0B5]'
                      }`}
                    >
                      {secondsLeft > 0 ? `Expires in ${mm}:${ss}` : 'Expired'}
                    </span>
                  </div>
                  <input
                    id="otpCode"
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    autoFocus
                    required
                    autoComplete="one-time-code"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="• • • • • •"
                    className="w-full h-12 px-4 rounded-lg bg-[#070B14] border border-[#1D2B44] text-center font-mono text-xl tracking-[0.45em] text-[#F4F7FC] placeholder:text-[#445670] focus:outline-none focus:border-[#00D9FF] transition-colors"
                  />
                </div>

                <div>
                  <label htmlFor="newPassword" className="block text-xs font-medium text-[#CBD6E6] mb-1.5">
                    Set New Password <span className="text-[#6B7E99] font-normal">(optional)</span>
                  </label>
                  <div className="relative">
                    <input
                      id="newPassword"
                      type={showNewPassword ? 'text' : 'password'}
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Leave blank to sign in without changing"
                      autoComplete="new-password"
                      className="w-full h-11 pl-3.5 pr-11 rounded-lg bg-[#070B14] border border-[#1D2B44] text-sm text-[#F4F7FC] placeholder:text-[#5F7390] focus:outline-none focus:border-[#00D9FF] transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md text-[#91A0B5] hover:text-[#F4F7FC] cursor-pointer"
                    >
                      {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={
                submitting ||
                (!isBootstrap && step === 'otp' && (otpCode.length !== 6 || secondsLeft <= 0)) ||
                (!isBootstrap && step === 'forgot' && !hasGmailToken)
              }
              className="w-full h-11 mt-2 rounded-lg bg-gradient-to-r from-[#2785FF] to-[#00D9FF] hover:brightness-110 disabled:opacity-60 text-[#050C17] font-semibold text-sm transition-all cursor-pointer disabled:cursor-not-allowed"
            >
              {submitting
                ? isBootstrap
                  ? 'Creating Administrator...'
                  : step === 'forgot'
                  ? 'Sending OTP to Gmail...'
                  : step === 'otp'
                  ? 'Verifying OTP...'
                  : 'Signing In...'
                : isBootstrap
                ? 'Create Administrator & Enter'
                : step === 'forgot'
                ? 'Send OTP to Gmail'
                : step === 'otp'
                ? 'Verify OTP & Enter Command Centre'
                : 'Sign In to Command Centre'}
            </button>

            {!isBootstrap && (step === 'forgot' || step === 'otp') && (
              <div className="flex items-center justify-between pt-2 text-xs">
                <button
                  type="button"
                  onClick={backToLogin}
                  className="inline-flex items-center gap-1.5 text-[#91A0B5] hover:text-[#F4F7FC] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Sign-In</span>
                </button>
                {step === 'otp' && (
                  <button
                    type="button"
                    disabled={resendCooldown > 0 || resending}
                    onClick={handleResendClick}
                    className="inline-flex items-center gap-1.5 text-[#00D9FF] hover:text-[#66E7FF] disabled:text-[#5F7390] disabled:cursor-not-allowed cursor-pointer font-medium"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                    <span>{resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend OTP'}</span>
                  </button>
                )}
              </div>
            )}
          </form>

          <p className="mt-5 text-xs text-[#6B7E99] leading-relaxed">
            {step === 'otp'
              ? 'Recovery codes are hashed, expire in 5 minutes, lock after 5 wrong tries, and work once.'
              : step === 'forgot'
              ? 'OTP recovery never displays codes in the browser — delivery happens strictly through Gmail for registered management accounts.'
              : 'Any verified Google account can sign in immediately. Administrators can promote roles, assign hubs, or suspend accounts in Users & Access.'}
          </p>
        </motion.div>
      </div>

      {/* Explicit user confirmation modal before sending recovery OTP email through Gmail */}
      {pendingConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="gmail-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-sm anx-panel rounded-2xl p-6 space-y-4 border border-[#1D2B44]">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-[#00D9FF]">
                <Mail className="w-5 h-5 shrink-0" />
                <h3 id="gmail-confirm-title" className="text-base font-display font-semibold text-[#F4F7FC]">
                  Send Recovery OTP via Gmail?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                aria-label="Cancel sending email"
                className="text-[#91A0B5] hover:text-[#F4F7FC] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#CBD6E6] leading-relaxed">
              AeroNexus will send a single-use 6-digit recovery code to{' '}
              <span className="font-mono text-[#00D9FF]">{pendingConfirm.recipient}</span> using
              your connected Gmail account (
              <span className="font-mono text-[#F4F7FC]">{gmailEmail}</span>).
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="h-9 px-3.5 rounded-lg border border-[#1D2B44] text-xs font-medium text-[#CBD6E6] hover:bg-[#111C2D] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSendEmail()}
                className="h-9 px-4 rounded-lg bg-gradient-to-r from-[#2785FF] to-[#00D9FF] text-[#050C17] text-xs font-semibold hover:brightness-110 cursor-pointer"
              >
                Send OTP Email
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
