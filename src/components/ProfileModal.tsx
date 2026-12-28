import { useEffect, useState, type FormEvent } from 'react';
import { LogOut, Radio, X } from 'lucide-react';
import type { PublicUser } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface ProfileModalProps {
  isOpen: boolean;
  user: PublicUser | null;
  authToken: string | null;
  onClose: () => void;
  onUserUpdated: (user: PublicUser) => void;
  onOpenGoLive: () => void;
  onLogout: () => void;
}

export function ProfileModal({
  isOpen,
  user,
  authToken,
  onClose,
  onUserUpdated,
  onOpenGoLive,
  onLogout,
}: ProfileModalProps) {
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && user) {
      setDisplayName(user.displayName);
      setBio(user.bio);
      setFeedback(null);
      setError(null);
    }
  }, [isOpen, user]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen || !user) return null;

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!authToken) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ displayName, bio }),
      });
      const data = (await res.json()) as { user?: PublicUser; error?: string };
      if (!res.ok || !data.user) {
        setError(data.error || 'Gagal memperbarui profil.');
        setSaving(false);
        return;
      }
      onUserUpdated(data.user);
      setFeedback('Profil diperbarui.');
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[420px] kl-page-bg border border-slate-300/65 rounded-3xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 id="profile-modal-title" className="font-display text-lg font-bold text-slate-900">
            Edit Profil
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup profil"
            className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex items-center gap-4">
            <Avatar
              name={user.displayName}
              color={user.avatarColor}
              src={user.avatarUrl}
              size="lg"
            />
            <div className="min-w-0 flex-1">
              <p className="font-display text-lg font-bold text-slate-900 truncate">
                {user.displayName}
              </p>
              <p className="text-sm text-slate-500 truncate">@{user.username}</p>
              <p className="mt-1 text-xs text-slate-400 font-mono tabular-nums">
                {user.followingIds.length} mengikuti · {user.followersCount} pengikut
              </p>
            </div>
          </div>

          <form onSubmit={handleSave} className="space-y-3.5">
            <div>
              <label
                htmlFor="profile-display-name"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Nama tampilan
              </label>
              <input
                id="profile-display-name"
                type="text"
                required
                minLength={2}
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-slate-100 border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#FF3358]/70"
              />
            </div>
            <div>
              <label
                htmlFor="profile-bio"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Bio singkat
              </label>
              <textarea
                id="profile-bio"
                rows={2}
                maxLength={140}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#FF3358]/70 resize-none"
              />
            </div>

            {error && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-800">
                {error}
              </div>
            )}
            {feedback && (
              <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-800">
                {feedback}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full h-10 rounded-xl bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-60 font-semibold text-sm transition-colors cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan Profil'}
            </button>
          </form>

          <div className="pt-4 border-t border-slate-200 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenGoLive();
              }}
              className="h-10 rounded-xl bg-[#FF3358] hover:bg-[#E6274A] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Radio className="w-4 h-4" />
              <span>Mulai Live</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onLogout();
                onClose();
              }}
              className="h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
