import { useRef, useState, type FormEvent } from 'react';
import { Camera } from 'lucide-react';
import { api, errorMessage } from '../api/client';
import type { User } from '../api/types';
import { useAuth } from '../lib/auth';
import { useTheme, type ThemeChoice } from '../lib/theme';
import { toast } from '../lib/toast';
import { Avatar, FieldError, Spinner, avatarSrc } from '../components/ui';

const MAX_PHOTO_MB = 2;
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const CARD = 'rounded-[14px] border border-slate-200 bg-white p-[22px]';
const LABEL = 'mb-1.5 block text-[13px] font-medium';
const INPUT = 'box-border h-[42px] w-full rounded-[10px] border border-slate-300 bg-white px-3 text-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 focus:outline-none';
const READONLY = 'box-border h-[42px] w-full min-w-0 rounded-[10px] border border-slate-200 bg-slate-50 px-3 text-sm text-slate-600';
const OUTLINE_BTN = 'flex h-[38px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60';

function PhotoAndDetails({ user }: { user: User }) {
  const { setUser } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const safePhoto = user.avatarUrl ? avatarSrc(user.avatarUrl) : null;
  const photoLink = safePhoto ? new URL(safePhoto, window.location.origin).href : null;

  async function uploadPhoto(file: File | undefined) {
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type)) return toast.error('Choose a PNG, JPG, WebP or GIF image');
    if (file.size > MAX_PHOTO_MB * 1024 * 1024) return toast.error(`Photo must be ${MAX_PHOTO_MB} MB or smaller`);
    const form = new FormData();
    form.append('avatar', file);
    setPhotoBusy(true);
    try {
      const { user: updated } = await api<{ user: User }>('/auth/me/avatar', { method: 'POST', form });
      setUser(updated);
      toast.success('Profile photo updated');
    } catch (err) {
      toast.error('Upload failed', errorMessage(err));
    } finally {
      setPhotoBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function removePhoto() {
    setPhotoBusy(true);
    try {
      const { user: updated } = await api<{ user: User }>('/auth/me/avatar', { method: 'DELETE' });
      setUser(updated);
      toast.success('Profile photo removed');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPhotoBusy(false);
    }
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('name') ?? '').trim();
    if (!name) return setError('Name is required');
    setBusy(true);
    setError(null);
    try {
      const { user: updated } = await api<{ user: User }>('/auth/me', { method: 'PATCH', body: { name } });
      setUser(updated);
      toast.success('Profile updated');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className={`${CARD} flex min-w-0 flex-[1_1_340px] flex-col gap-4`}>
      <h2 className="text-[15px] font-semibold">Photo &amp; details</h2>
      <div className="flex items-center gap-4">
        <div className="relative">
          <Avatar user={user} size="xl" />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={photoBusy}
            aria-label="Change photo"
            className="absolute -right-0.5 -bottom-0.5 flex size-8 items-center justify-center rounded-full border-[3px] border-white bg-slate-900 text-white transition hover:bg-slate-700 disabled:opacity-60"
          >
            {photoBusy ? <Spinner className="size-3.5 text-white" /> : <Camera className="size-3.5" aria-hidden />}
          </button>
          <input ref={fileRef} type="file" accept={PHOTO_TYPES.join(',')} hidden onChange={(e) => uploadPhoto(e.target.files?.[0])} />
        </div>
        <div className="text-[13px] text-slate-500">
          PNG, JPG, WebP or GIF, up to {MAX_PHOTO_MB} MB.
          <br />
          {user.avatarUrl ? (
            <button type="button" onClick={removePhoto} disabled={photoBusy} className="mt-1.5 font-semibold text-red-700 hover:underline">
              Remove photo
            </button>
          ) : (
            <button type="button" onClick={() => fileRef.current?.click()} disabled={photoBusy} className="mt-1.5 font-semibold text-indigo-700 hover:underline">
              Upload a photo
            </button>
          )}
        </div>
      </div>
      <div>
        <label htmlFor="pf-name" className={LABEL}>Name</label>
        <input id="pf-name" name="name" defaultValue={user.name} key={user.name} required maxLength={80} autoComplete="name" className={INPUT} />
      </div>
      <div>
        <label htmlFor="pf-email" className={LABEL}>Email</label>
        <input id="pf-email" value={user.email} readOnly className={READONLY} />
      </div>
      {photoLink && (
        <div>
          <label htmlFor="pf-link" className={LABEL}>Photo link</label>
          <div className="flex gap-2">
            <input id="pf-link" value={photoLink} readOnly onFocus={(e) => e.currentTarget.select()} className={`${READONLY} flex-1 text-[13px]`} />
            <button
              type="button"
              className="h-[42px] rounded-[10px] border border-slate-200 bg-white px-3.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50"
              onClick={() => navigator.clipboard.writeText(photoLink).then(() => toast.success('Photo link copied')).catch(() => toast.error('Could not copy the link'))}
            >
              Copy
            </button>
          </div>
        </div>
      )}
      <FieldError message={error} />
      <button className="flex h-10 items-center gap-2 self-start rounded-lg bg-indigo-600 px-[18px] text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60" disabled={busy}>
        {busy && <Spinner className="size-4 text-white" />} Save changes
      </button>
    </form>
  );
}

const THEMES: { id: ThemeChoice; label: string; bg: string; bar: string; card: string }[] = [
  { id: 'light', label: 'Light', bg: '#F1F5F9', bar: '#CBD5E1', card: '#FFFFFF' },
  { id: 'dark', label: 'Dark', bg: '#0F172A', bar: '#334155', card: '#1E293B' },
];

function ThemeSection() {
  const [theme, setTheme] = useTheme();
  return (
    <section className={CARD}>
      <h2 className="text-[15px] font-semibold">Theme</h2>
      <div role="radiogroup" aria-label="Theme" className="mt-3.5 grid grid-cols-2 gap-3">
        {THEMES.map((t) => {
          const selected = theme === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setTheme(t.id)}
              className={`rounded-xl border-2 bg-white p-2.5 text-left transition ${selected ? 'border-indigo-600' : 'border-slate-200 hover:border-slate-300'}`}
            >
              {/* Fixed colours: the preview shows each theme as it looks, whatever theme is active. */}
              <span className="block h-16 rounded-lg p-2" style={{ background: t.bg }} aria-hidden>
                <span className="block h-2 w-[60%] rounded" style={{ background: t.bar }} />
                <span className="mt-2 block h-[22px] w-[85%] rounded-[5px]" style={{ background: t.card }} />
              </span>
              <span className="mt-2 block text-sm font-semibold">{t.label}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-slate-500">Saved on this device.</p>
    </section>
  );
}

function PasswordSection() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const newPassword = String(f.get('newPassword') ?? '');
    if (newPassword !== String(f.get('confirmPassword') ?? '')) return setError('New passwords do not match');
    setBusy(true);
    setError(null);
    try {
      const { signedOutSessions = 0 } = await api<{ signedOutSessions?: number }>('/auth/me', { method: 'PATCH', body: { currentPassword: f.get('currentPassword') || undefined, newPassword } });
      form.reset();
      toast.success(
        'Password updated',
        signedOutSessions > 0 ? `Signed out of ${signedOutSessions} other ${signedOutSessions === 1 ? 'session' : 'sessions'}.` : 'You weren’t signed in anywhere else.',
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className={`${CARD} flex flex-col gap-3`}>
      <h2 className="text-[15px] font-semibold">Password</h2>
      <div>
        <label htmlFor="pw-cur" className={LABEL}>Current password</label>
        <input id="pw-cur" name="currentPassword" type="password" autoComplete="current-password" className={INPUT} />
        <p className="mt-1 text-xs text-slate-500">Leave blank if you signed up with Google or GitHub.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="pw-new" className={LABEL}>New password</label>
          <input id="pw-new" name="newPassword" type="password" autoComplete="new-password" minLength={8} required className={INPUT} />
        </div>
        <div>
          <label htmlFor="pw-conf" className={LABEL}>Confirm</label>
          <input id="pw-conf" name="confirmPassword" type="password" autoComplete="new-password" minLength={8} required className={INPUT} />
        </div>
      </div>
      <FieldError message={error} />
      <button className={`${OUTLINE_BTN} self-start`} disabled={busy}>
        {busy && <Spinner className="size-4" />} Update password
      </button>
    </form>
  );
}

export function ProfilePage() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <div className="flex w-full max-w-[1000px] flex-col gap-[18px] p-4 sm:p-7">
      <div>
        <h1 className="text-2xl font-semibold">Profile &amp; theme</h1>
        <p className="mt-1 text-sm text-slate-500">How you appear to your team, and how DevFlow looks for you</p>
      </div>
      <div className="flex flex-wrap items-start gap-[18px]">
        <PhotoAndDetails user={user} />
        <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-[18px]">
          <ThemeSection />
          <PasswordSection />
        </div>
      </div>
    </div>
  );
}
