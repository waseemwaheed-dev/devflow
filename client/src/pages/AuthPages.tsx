import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { ArrowRight, Check, LogOut, MailCheck } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../api/client';
import { useAuth } from '../lib/auth';
import { Avatar, FieldError, PageLoader, Spinner } from '../components/ui';
import { useInviteActions, useInvitePreview, useMyInvitations } from './OnboardingPages';
import { clearWelcomeFlag, markJustRegistered, readWelcomeFlag } from '../lib/welcome';

const FONT = "'Plus Jakarta Sans', Inter, system-ui, sans-serif";
const INPUT =
  'box-border h-[46px] w-full rounded-xl border-[1.5px] border-slate-200 bg-white px-3.5 text-[15px] text-slate-900 placeholder:text-slate-400 transition focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/15';
const LABEL = 'mb-1.5 block text-[13px] font-semibold text-slate-700';
const PRIMARY =
  'mt-1.5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 text-[15px] font-bold text-white shadow-[0_10px_24px_-8px_rgba(99,102,241,0.7)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60';

function withNext(path: string, next: string) {
  return `${path}${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`;
}

/** Dark gradient backdrop, dotted texture and top bar shared by the auth screens. */
function AuthBackdrop({ flip, headerText, headerLink, headerRight, children }: { flip?: boolean; headerText?: string; headerLink?: { to: string; label: string }; headerRight?: ReactNode; children: ReactNode }) {
  const bg = flip
    ? 'radial-gradient(620px 460px at 88% 6%, rgba(99,102,241,0.55), transparent 70%), radial-gradient(560px 440px at 6% 94%, rgba(168,85,247,0.45), transparent 70%), radial-gradient(380px 300px at 10% 14%, rgba(14,165,233,0.22), transparent 70%), #0B0B1F'
    : 'radial-gradient(600px 420px at 12% 8%, rgba(99,102,241,0.55), transparent 70%), radial-gradient(560px 440px at 92% 90%, rgba(168,85,247,0.45), transparent 70%), radial-gradient(400px 300px at 85% 12%, rgba(14,165,233,0.25), transparent 70%), #0B0B1F';
  return (
    <div className="relative flex min-h-full flex-col overflow-hidden text-slate-900" style={{ fontFamily: FONT, background: bg }}>
      <div aria-hidden className="pointer-events-none absolute inset-0" style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.09) 1px, transparent 1px)', backgroundSize: '26px 26px' }} />
      <header className="keep-light relative flex flex-wrap items-center justify-between gap-3 px-5 py-6 sm:px-10">
        <span className="flex items-center gap-2.5 text-[19px] font-extrabold tracking-tight text-white">
          <span className="flex size-[34px] items-center justify-center rounded-[10px] bg-gradient-to-br from-indigo-400 to-purple-500">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" aria-hidden>
              <rect x="3" y="4" width="5" height="16" rx="1.5" />
              <rect x="10" y="4" width="5" height="10" rx="1.5" />
              <rect x="17" y="4" width="4" height="6" rx="1.5" />
            </svg>
          </span>
          DevFlow
        </span>
        {headerRight ?? (
          <span className="text-sm text-indigo-200">
            {headerText}{' '}
            {headerLink && (
              <Link to={headerLink.to} className="ml-1.5 rounded-full border border-indigo-200/35 px-3.5 py-2 font-semibold text-white transition hover:bg-white/10">
                {headerLink.label}
              </Link>
            )}
          </span>
        )}
      </header>
      {children}
    </div>
  );
}

const CARD = 'rounded-3xl bg-white shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6),0_0_0_1px_rgba(255,255,255,0.1)]';
const FLOAT = 'pointer-events-none absolute hidden rounded-2xl border border-white/15 bg-white/[0.08] text-indigo-100 backdrop-blur-sm xl:block';

/** Decorative cards floating around the sign-in form (hidden on smaller screens). */
function FloatingCards() {
  return (
    // keep-light: these sit on the always-dark backdrop, so the dark theme must not darken their tints.
    <div aria-hidden className="keep-light">
      <div className={`${FLOAT} left-[7%] top-[30%] w-[220px] -rotate-6 p-3.5`}>
        <span className="inline-block rounded-md bg-red-500/25 px-2 py-0.5 text-[10px] font-bold text-red-200">URGENT</span>
        <span className="mt-2.5 block text-sm font-semibold text-white">Integrate Stripe gateway</span>
        <span className="mt-3 flex items-center gap-2 text-xs">
          <span className="flex size-[22px] items-center justify-center rounded-full bg-sky-500 text-[9px] font-bold text-white">SR</span>Due today
        </span>
      </div>
      <div className={`${FLOAT} bottom-[13%] left-[11%] w-[200px] rotate-[4deg] p-3.5 text-xs`}>
        <span className="flex justify-between font-semibold text-white">TallyPal<span className="text-indigo-300">62%</span></span>
        <span className="mt-2.5 block h-1.5 rounded bg-white/15">
          <span className="block h-1.5 w-[62%] rounded bg-gradient-to-r from-indigo-400 to-purple-400" />
        </span>
        <span className="mt-2 block text-indigo-300">8 of 13 tasks done</span>
      </div>
      <div className={`${FLOAT} right-[8%] top-[26%] w-[230px] rotate-[5deg] px-3.5 py-3 text-xs`}>
        <span className="flex gap-2.5">
          <span className="flex size-[30px] flex-none items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold text-white">JL</span>
          <span>
            <b className="text-white">Jordan</b> moved <b className="text-white">TALLY-16</b> to Done
            <span className="mt-0.5 block text-indigo-300">2 minutes ago</span>
          </span>
        </span>
      </div>
      <div className={`${FLOAT} bottom-[16%] right-[10%] -rotate-[4deg] !rounded-full px-3.5 py-2.5 text-xs`}>
        <span className="flex items-center gap-2.5">
          <span className="flex">
            {[['AM', 'bg-indigo-600'], ['PS', 'bg-pink-500'], ['SR', 'bg-sky-500']].map(([t, c], i) => (
              <span key={t} className={`flex size-[26px] items-center justify-center rounded-full border-2 border-indigo-950 text-[9px] font-bold text-white ${c} ${i ? '-ml-2' : ''}`}>{t}</span>
            ))}
          </span>
          4 teammates online
        </span>
      </div>
    </div>
  );
}

const GithubIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="#0F172A" aria-hidden>
    <path d="M12 .5C5.7.5.5 5.7.5 12c0 5.1 3.3 9.4 7.9 10.9.6.1.8-.3.8-.6v-2c-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.2 1.2a11 11 0 0 1 5.8 0c2.2-1.5 3.2-1.2 3.2-1.2.6 1.6.2 2.8.1 3.1.8.8 1.2 1.9 1.2 3.1 0 4.4-2.7 5.4-5.3 5.7.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6 4.6-1.5 7.9-5.8 7.9-10.9C23.5 5.7 18.3.5 12 .5z" />
  </svg>
);
const GoogleIcon = () => (
  <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden>
    <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.8 6C12.4 13.7 17.7 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
    <path fill="#FBBC05" d="M10.5 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.8-6z" />
    <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.8 6C6.6 42.6 14.6 48 24 48z" />
  </svg>
);

/** What the server has set up: Google / GitHub sign-in, and whether emails are really sent. */
const useProviders = () =>
  useQuery({ queryKey: ['providers'], queryFn: () => api<{ google: boolean; github: boolean; email?: boolean }>('/auth/providers'), staleTime: Infinity });

/** Google / GitHub buttons; shown only for providers the server has configured. */
function OAuthButtons({ divider }: { divider: string }) {
  const { data } = useProviders();
  if (!data || (!data.google && !data.github)) return null;
  const btn = 'flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-900 transition hover:bg-slate-50';
  return (
    <>
      <div className={`mt-6 grid gap-2.5 ${data.google && data.github ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {data.google && (
          <a href="/api/auth/oauth/google" className={btn}>
            <GoogleIcon /> Google
          </a>
        )}
        {data.github && (
          <a href="/api/auth/oauth/github" className={btn}>
            <GithubIcon /> GitHub
          </a>
        )}
      </div>
      <div className="mt-5 flex items-center gap-3 text-xs text-slate-400">
        <span className="h-px flex-1 bg-slate-200" />
        {divider}
        <span className="h-px flex-1 bg-slate-200" />
      </div>
    </>
  );
}

function PasswordInput({ id, name = 'password', autoComplete, placeholder, minLength, onChange }: { id: string; name?: string; autoComplete: string; placeholder?: string; minLength?: number; onChange?: (v: string) => void }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        name={name}
        type={show ? 'text' : 'password'}
        autoComplete={autoComplete}
        placeholder={placeholder}
        minLength={minLength}
        required
        className={`${INPUT} pr-16`}
        onChange={onChange && ((e) => onChange(e.target.value))}
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? 'Hide password' : 'Show password'}
        className="absolute right-1.5 top-1.5 h-[34px] rounded-lg bg-slate-100 px-2.5 text-xs font-bold text-slate-600 transition hover:bg-slate-200"
      >
        {show ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

function useNextPath() {
  const [params] = useSearchParams();
  const next = params.get('next');
  return next?.startsWith('/') && !next.startsWith('//') ? next : '/';
}

/** The invite token when this page was opened from an invite link (`?next=/invite/<token>`). */
function inviteTokenFrom(next: string) {
  return /^\/invite\/([\w-]+)/.exec(next)?.[1] ?? null;
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const next = useNextPath();
  const { data: invite } = useInvitePreview(inviteTokenFrom(next));
  // Set by the reset-password page: a confirmation to show and the address to sign in with.
  const flash = useLocation().state as { notice?: string; email?: string } | null;
  const startEmail = invite?.email ?? flash?.email ?? '';
  const emailRef = useRef<HTMLInputElement>(null);
  const [params] = useSearchParams();
  const [error, setError] = useState<string | null>(params.get('error'));
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await login(String(f.get('email')), String(f.get('password')));
      navigate(next, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const registerTo = withNext('/register', next);
  return (
    <AuthBackdrop headerText="New here?" headerLink={{ to: registerTo, label: 'Create account' }}>
      <FloatingCards />
      <main className="relative flex flex-1 items-center justify-center px-5 pb-12 pt-3">
        <div className={`w-full max-w-[420px] p-7 sm:p-9 ${CARD}`}>
          <div className="text-center">
            <h1 className="text-[28px] font-extrabold leading-tight tracking-tight">Welcome back</h1>
            <p className="mt-2 text-sm text-slate-500">Sign in to keep your team moving.</p>
          </div>

          {flash?.notice && (
            <p role="status" className="mt-5 rounded-xl bg-green-50 px-3.5 py-3 text-[13px] font-medium text-green-800">
              {flash.notice}
            </p>
          )}

          <OAuthButtons divider="or sign in with email" />

          <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-3.5">
            <div>
              <label className={LABEL} htmlFor="email">Email</label>
              {/* Opened from an invite link: start with the address the invite was sent to. */}
              <input ref={emailRef} id="email" name="email" type="email" autoComplete="email" placeholder="you@company.com" required className={INPUT} key={startEmail} defaultValue={startEmail} />
            </div>
            <div>
              <div className="mb-1.5 flex items-baseline justify-between">
                <label className={`${LABEL} mb-0`} htmlFor="password">Password</label>
                <Link
                  to="/forgot-password"
                  // Carry over what was typed so it needn't be typed again (router state, not the URL).
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/forgot-password', { state: { email: emailRef.current?.value.trim() ?? '' } });
                  }}
                  className="text-[13px] font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  Forgot password?
                </Link>
              </div>
              <PasswordInput id="password" autoComplete="current-password" />
            </div>
            <FieldError message={error} />
            <button className={PRIMARY} disabled={busy}>
              {busy && <Spinner className="size-4 text-white" />} Sign in
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-slate-500">
            Don't have an account?{' '}
            <Link to={registerTo} className="font-bold text-indigo-600 hover:text-indigo-800">Sign up free</Link>
          </p>
        </div>
      </main>
    </AuthBackdrop>
  );
}

const PERKS = ['Kanban boards with drag and drop', 'Invite teammates with one link', 'Due dates, priorities and notifications'];
const STRENGTH_COLORS = ['#E2E8F0', '#EF4444', '#F59E0B', '#22C55E', '#16A34A'];
const STRENGTH_LABELS = ['Use 8 or more characters', 'Weak: add letters, numbers and symbols', 'Fair: add a number or symbol', 'Good password', 'Strong password'];

function StrengthMeter({ score }: { score: number }) {
  return (
    <>
      <div aria-hidden className="mt-2.5 grid grid-cols-4 gap-1.5">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="h-1 rounded-sm transition-colors" style={{ background: i < score ? STRENGTH_COLORS[score] : '#E2E8F0' }} />
        ))}
      </div>
      <p role="status" className={`mt-1.5 text-xs font-medium ${score >= 3 ? 'text-green-700' : score === 0 ? 'text-slate-500' : 'text-amber-700'}`}>
        {STRENGTH_LABELS[score]}
      </p>
    </>
  );
}

function passwordScore(pw: string) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 14) score++;
  return score;
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const next = useNextPath();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState('');
  const score = passwordScore(pw);
  // Opened from an invite link: say which org they'll join and pre-fill the invited address,
  // since the invite can only be accepted by an account with that exact email.
  const { data: invite } = useInvitePreview(inviteTokenFrom(next));
  const [email, setEmail] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);
  useEffect(() => {
    if (invite && !emailTouched) setEmail(invite.email);
  }, [invite, emailTouched]);
  const otherEmail = !!invite && email.trim() !== '' && email.trim().toLowerCase() !== invite.email.toLowerCase();

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      // Set before the session starts: GuestOnly re-renders as soon as the user exists and sends them on.
      markJustRegistered(next);
      await register(String(f.get('name')), email.trim(), String(f.get('password')));
      navigate('/welcome', { replace: true });
    } catch (err) {
      clearWelcomeFlag();
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthBackdrop flip headerText="Already a member?" headerLink={{ to: withNext('/login', next), label: 'Sign in' }}>
      <main className="relative flex flex-1 flex-wrap items-center justify-center gap-14 px-5 pb-12 pt-2 sm:px-10">
        <div className="keep-light flex-[0_1_420px] text-indigo-100">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] px-3 py-1.5 text-xs font-semibold text-indigo-200">
            <span className="size-1.5 rounded-full bg-emerald-400" />
            {invite ? `${invite.invitedBy.name} invited you to ${invite.org.name}` : 'Free for every team'}
          </span>
          <h2 className="mt-[18px] text-4xl font-extrabold leading-[1.08] tracking-[-0.03em] text-white sm:text-[44px]">
            Plan, track and ship{' '}
            <span className="bg-gradient-to-r from-indigo-300 to-fuchsia-400 bg-clip-text text-transparent">together.</span>
          </h2>
          <p className="mt-4 text-base leading-relaxed text-indigo-300">Boards, deadlines and your whole team in one place. Set up in under a minute.</p>
          <ul className="mt-7 flex flex-col gap-3.5">
            {PERKS.map((p) => (
              <li key={p} className="flex items-center gap-3 text-[15px] text-indigo-100">
                <span className="flex size-[26px] flex-none items-center justify-center rounded-lg bg-indigo-400/20 text-indigo-300">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden>
                    <path d="M5 12l5 5 9-10" />
                  </svg>
                </span>
                {p}
              </li>
            ))}
          </ul>
        </div>

        <div className={`w-full flex-[0_1_440px] p-7 sm:p-[34px] ${CARD}`}>
          <h1 className="text-[26px] font-extrabold leading-tight tracking-tight">Create your account</h1>
          <p className="mt-1.5 text-sm text-slate-500" data-testid="register-next-step">
            {invite ? (
              <>Next, you'll join <b className="font-semibold text-slate-700">{invite.org.name}</b>.</>
            ) : (
              "Next, you'll name your organization."
            )}
          </p>

          <OAuthButtons divider="or use your email" />

          <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-3.5">
            <div>
              <label className={LABEL} htmlFor="name">Full name</label>
              <input id="name" name="name" autoComplete="name" placeholder="Alex Morgan" required className={INPUT} />
            </div>
            <div>
              <label className={LABEL} htmlFor="email">Work email</label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                required
                className={INPUT}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setEmailTouched(true);
                }}
                aria-describedby={invite ? 'email-invite-note' : undefined}
              />
              {invite &&
                (otherEmail ? (
                  <p id="email-invite-note" role="status" className="mt-1.5 text-xs font-medium text-amber-700">
                    Your invite to {invite.org.name} was sent to <b>{invite.email}</b>. With a different address you can't accept it.{' '}
                    <button
                      type="button"
                      className="font-bold text-indigo-600 underline-offset-2 hover:underline"
                      onClick={() => setEmail(invite.email)}
                    >
                      Use {invite.email}
                    </button>
                  </p>
                ) : (
                  <p id="email-invite-note" className="mt-1.5 text-xs text-slate-500">The address your invite to {invite.org.name} was sent to.</p>
                ))}
            </div>
            <div>
              <label className={LABEL} htmlFor="password">Password</label>
              <PasswordInput id="password" autoComplete="new-password" placeholder="At least 8 characters" minLength={8} onChange={setPw} />
              <StrengthMeter score={score} />
            </div>
            <FieldError message={error} />
            <button className={PRIMARY} disabled={busy}>
              {busy && <Spinner className="size-4 text-white" />} Create account
            </button>
          </form>
          <p className="mt-4 text-center text-xs leading-normal text-slate-400">By signing up you agree to the Terms and Privacy Policy.</p>
        </div>
      </main>
    </AuthBackdrop>
  );
}

/** Small centred card on the auth backdrop, for the forgot / reset password steps. */
function AuthCard({ children }: { children: ReactNode }) {
  return (
    <AuthBackdrop headerText="Remembered it?" headerLink={{ to: '/login', label: 'Sign in' }}>
      <main className="relative flex flex-1 items-center justify-center px-5 pb-12 pt-3">
        <div className={`w-full max-w-[420px] p-7 sm:p-9 ${CARD}`}>{children}</div>
      </main>
    </AuthBackdrop>
  );
}

const BACK_LINK = 'mt-5 block text-center text-sm font-semibold text-indigo-600 hover:text-indigo-800';

export function ForgotPasswordPage() {
  const startEmail = (useLocation().state as { email?: string } | null)?.email ?? '';
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email')).trim();
    setBusy(true);
    setError(null);
    try {
      await api('/auth/forgot-password', { method: 'POST', body: { email } });
      setSentTo(email);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (sentTo) {
    return (
      <AuthCard>
        <div className="text-center">
          <h1 className="text-[26px] font-extrabold leading-tight tracking-tight">Check your email</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-500" data-testid="reset-sent">
            If an account exists for <b className="font-semibold text-slate-700">{sentTo}</b>, we've sent it a link to reset the password. The link expires in
            30 minutes.
          </p>
          <p className="mt-3 text-xs leading-relaxed text-slate-400">Nothing arrived? Check spam, or make sure you used the address you signed up with.</p>
        </div>
        <button type="button" onClick={() => setSentTo(null)} className={`${BACK_LINK} w-full`}>
          Try another address
        </button>
        <Link to="/login" className="mt-2 block text-center text-sm text-slate-500 hover:text-slate-700">
          Back to sign in
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard>
      <div className="text-center">
        <h1 className="text-[26px] font-extrabold leading-tight tracking-tight">Forgot your password?</h1>
        <p className="mt-2 text-sm text-slate-500">Enter your email and we'll send you a link to choose a new one.</p>
      </div>
      <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-3.5">
        <div>
          <label className={LABEL} htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" placeholder="you@company.com" required autoFocus defaultValue={startEmail} className={INPUT} />
        </div>
        <FieldError message={error} />
        <button className={PRIMARY} disabled={busy}>
          {busy && <Spinner className="size-4 text-white" />} Send reset link
        </button>
      </form>
      <Link to="/login" className={BACK_LINK}>Back to sign in</Link>
    </AuthCard>
  );
}

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Read the token once, then drop it from the address bar so it isn't left in history or shared by accident.
  const [token] = useState(() => params.get('token') ?? '');
  useEffect(() => {
    if (params.has('token')) navigate('/reset-password', { replace: true });
  }, [params, navigate]);

  const check = useQuery({
    queryKey: ['reset-check', token],
    queryFn: () => api<{ email: string }>('/auth/reset-password/check', { method: 'POST', body: { token } }),
    enabled: !!token,
    retry: false,
    staleTime: Infinity,
  });
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const score = passwordScore(pw);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get('password'));
    if (password !== String(f.get('confirm'))) {
      setError("The two passwords don't match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { email } = await api<{ email: string }>('/auth/reset-password', { method: 'POST', body: { token, password } });
      navigate('/login', { replace: true, state: { email, notice: 'Password updated. Sign in with your new password.' } });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  if (token && check.isLoading) return <PageLoader />;
  if (!token || check.isError) {
    return (
      <AuthCard>
        <div className="text-center">
          <h1 className="text-[26px] font-extrabold leading-tight tracking-tight">Link expired</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-500" data-testid="reset-invalid">
            This password reset link is invalid, has expired, or was already used. Reset links work once, for 30 minutes.
          </p>
        </div>
        <Link to="/forgot-password" className={`${PRIMARY} mt-6`}>Send a new link</Link>
        <Link to="/login" className={BACK_LINK}>Back to sign in</Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard>
      <div className="text-center">
        <h1 className="text-[26px] font-extrabold leading-tight tracking-tight">Choose a new password</h1>
        <p className="mt-2 text-sm text-slate-500">
          For <b className="font-semibold text-slate-700">{check.data?.email}</b>. You'll be signed out everywhere else.
        </p>
      </div>
      <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-3.5">
        {/* Lets password managers save the new password under the right account. */}
        <input type="email" name="username" autoComplete="username" value={check.data?.email ?? ''} readOnly hidden />
        <div>
          <label className={LABEL} htmlFor="password">New password</label>
          <PasswordInput id="password" autoComplete="new-password" placeholder="At least 8 characters" minLength={8} onChange={setPw} />
          <StrengthMeter score={score} />
        </div>
        <div>
          <label className={LABEL} htmlFor="confirm">Confirm new password</label>
          <PasswordInput id="confirm" name="confirm" autoComplete="new-password" minLength={8} />
        </div>
        <FieldError message={error} />
        <button className={PRIMARY} disabled={busy}>
          {busy && <Spinner className="size-4 text-white" />} Update password
        </button>
      </form>
    </AuthCard>
  );
}

/** Landing page after OAuth: the server already set the refresh cookie. */
export function OAuthCallbackPage() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  useEffect(() => {
    // ?new=1: the server just created this account (first Google/GitHub sign-in).
    const isNew = params.get('new') === '1';
    if (isNew) markJustRegistered('/');
    refresh().then((ok) => {
      if (!ok) clearWelcomeFlag();
      navigate(!ok ? '/login?error=Sign-in%20failed' : isNew ? '/welcome' : '/', { replace: true });
    });
  }, []);
  return <PageLoader />;
}

// ── Welcome screen (shown once, right after an account is created) ──────────

const CONFETTI = ['#818cf8', '#c084fc', '#f472b6', '#38bdf8', '#34d399', '#fbbf24'];
const WELCOME_STEPS = ['Create your organization, or join one you were invited to', 'Add a project and plan the work on its board', 'Invite your team and assign tasks'];

/** Falling confetti behind the card; hidden when the person prefers reduced motion (index.css). */
function Confetti() {
  return (
    <div aria-hidden className="welcome-confetti pointer-events-none absolute inset-0 overflow-hidden">
      {Array.from({ length: 28 }, (_, i) => (
        <span
          key={i}
          style={{
            left: `${(i * 37) % 100}%`,
            background: CONFETTI[i % CONFETTI.length],
            animationDelay: `${(i % 7) * 0.18}s`,
            animationDuration: `${2.4 + (i % 5) * 0.35}s`,
            width: i % 3 ? 8 : 6,
            height: i % 3 ? 12 : 6,
            borderRadius: i % 3 ? 2 : 999,
          }}
        />
      ))}
    </div>
  );
}

export function WelcomePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  // Read once, then cleared: a refresh, Back or a pasted link goes to the normal home page instead.
  const [flag] = useState(readWelcomeFlag);
  useEffect(() => {
    clearWelcomeFlag();
    window.scrollTo(0, 0); // don't keep the sign-up form's scroll position
  }, []);
  const token = flag ? inviteTokenFrom(flag.next) : null;
  const { data: invite, isLoading: inviteLoading } = useInvitePreview(token);
  const { data: myInvites = [] } = useMyInvitations();
  const { data: providers } = useProviders();
  const { run, pending, error } = useInviteActions();

  if (!flag || !user) return <Navigate to="/" replace />;
  const first = user.name.trim().split(/\s+/)[0] || user.name;
  // The invite from the sign-up link, if it is still valid and meant for this address.
  const linkInvite = invite && invite.email.toLowerCase() === user.email.toLowerCase() ? invite : null;

  let action: ReactNode;
  if (token && inviteLoading) {
    action = <div className="flex h-12 items-center justify-center"><Spinner className="size-5 text-indigo-500" /></div>;
  } else if (linkInvite && token) {
    action = (
      <button className={PRIMARY} disabled={!!pending} onClick={() => run(token, 'accept')}>
        {pending ? <Spinner className="size-4 text-white" /> : null} Join {linkInvite.org.name} <ArrowRight className="size-4" aria-hidden />
      </button>
    );
  } else if (myInvites.length) {
    action = (
      <button className={PRIMARY} onClick={() => navigate('/onboarding')}>
        See your {myInvites.length === 1 ? 'invitation' : `${myInvites.length} invitations`} <ArrowRight className="size-4" aria-hidden />
      </button>
    );
  } else {
    action = (
      <button className={PRIMARY} onClick={() => navigate('/onboarding')}>
        Create your organization <ArrowRight className="size-4" aria-hidden />
      </button>
    );
  }

  return (
    <AuthBackdrop
      headerRight={
        <button onClick={logout} className="keep-light flex items-center gap-1.5 rounded-full border border-indigo-200/35 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-white/10">
          <LogOut className="size-4" aria-hidden /> Sign out
        </button>
      }
    >
      <Confetti />
      <main className="relative flex flex-1 items-center justify-center px-5 pb-14 pt-2 sm:px-10">
        <section aria-labelledby="welcome-title" className={`w-full max-w-[560px] overflow-hidden ${CARD}`}>
          <div className="keep-light bg-gradient-to-br from-indigo-500 to-violet-500 px-7 pb-8 pt-9 text-center sm:px-10">
            <span className="welcome-pop mx-auto flex size-[72px] items-center justify-center rounded-full bg-white/20 ring-8 ring-white/10">
              <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path className="welcome-check" d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            </span>
            <p className="mt-5 text-xs font-bold uppercase tracking-[0.14em] text-indigo-100">Account created</p>
            <h1 id="welcome-title" className="mt-2 text-[30px] font-extrabold leading-tight tracking-tight text-white">
              Congratulations, {first}!
            </h1>
            <p className="mt-2 text-[15px] text-indigo-100">Your DevFlow account has been created.</p>
          </div>

          <div className="px-7 pb-8 pt-6 sm:px-10">
            <div className="flex items-center gap-3.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
              <Avatar user={user} size="lg" />
              <div className="min-w-0">
                <p className="truncate text-[15px] font-semibold text-slate-900">{user.name}</p>
                <p className="truncate text-sm text-slate-500">{user.email}</p>
              </div>
              <span className="ml-auto flex flex-none items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                <Check className="size-3.5" aria-hidden /> Ready
              </span>
            </div>

            {providers?.email && (
              <p className="mt-3 flex items-center gap-2 text-[13px] text-slate-500" data-testid="welcome-email-note">
                <MailCheck className="size-4 flex-none text-indigo-500" aria-hidden />
                <span className="min-w-0 truncate">
                  We've sent a welcome email to <b className="font-semibold text-slate-700">{user.email}</b>.
                </span>
              </p>
            )}

            {linkInvite && (
              <p className="mt-5 text-sm text-slate-600">
                <b className="font-semibold text-slate-800">{linkInvite.invitedBy.name}</b> invited you to <b className="font-semibold text-slate-800">{linkInvite.org.name}</b>. Join now to see your projects.
              </p>
            )}
            {invite && !linkInvite && (
              <p role="alert" className="mt-5 rounded-xl bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-800">
                The invitation you opened was sent to {invite.email}, so this account can't use it. Ask {invite.invitedBy.name} to invite {user.email}.
              </p>
            )}
            {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700">{error}</p>}

            <div className="mt-5">{action}</div>

            <h2 className="mt-7 text-xs font-bold uppercase tracking-[0.08em] text-slate-500">What's next</h2>
            <ol className="mt-3 flex flex-col gap-2.5">
              <li className="flex items-center gap-3 text-[14px] text-slate-500">
                <span className="flex size-7 flex-none items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20"><Check className="size-4" aria-hidden /></span>
                <span className="line-through decoration-slate-300">Create your DevFlow account</span>
              </li>
              {WELCOME_STEPS.map((s, i) => (
                <li key={s} className="flex items-center gap-3 text-[14px] text-slate-700">
                  <span className="flex size-7 flex-none items-center justify-center rounded-lg bg-indigo-50 text-[13px] font-bold text-indigo-600">{i + 2}</span>
                  {s}
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>
    </AuthBackdrop>
  );
}
