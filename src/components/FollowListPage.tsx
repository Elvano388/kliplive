import { useEffect, useState } from 'react';
import { ArrowLeft, BadgeCheck, Loader2, UserPlus, Users } from 'lucide-react';
import type { PublicUser } from '../types.ts';
import { Avatar } from './Avatar.tsx';

export interface FollowAccountItem {
  id: string;
  username: string;
  displayName: string;
  avatarColor: string;
  avatarUrl: string | null;
  bio: string;
  followersCount: number;
  isVerified: boolean;
  isFollowing: boolean;
}

interface FollowListPageProps {
  mode: 'following' | 'followers';
  user: PublicUser;
  authToken: string | null;
  targetUserId?: string;
  targetUsername?: string;
  currentUserId?: string | null;
  onBack: () => void;
  onUserUpdated: (user: PublicUser) => void;
  onOpenProfile?: (userId: string) => void;
  onRequireAuth?: (reason: string) => void;
}

export function FollowListPage({
  mode,
  user,
  authToken,
  targetUserId,
  targetUsername,
  currentUserId,
  onBack,
  onUserUpdated,
  onOpenProfile,
  onRequireAuth,
}: FollowListPageProps) {
  const [items, setItems] = useState<FollowAccountItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const isFollowingPage = mode === 'following';
  const title = isFollowingPage ? 'Mengikuti' : 'Pengikut';

  useEffect(() => {
    let active = true;
    async function loadList() {
      if (!targetUserId && !authToken) {
        setLoading(false);
        setError('Silakan masuk kembali untuk melihat daftar akun.');
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const endpoint = targetUserId
          ? `/api/users/${encodeURIComponent(targetUserId)}/${isFollowingPage ? 'following' : 'followers'}`
          : isFollowingPage
          ? '/api/users/me/following'
          : '/api/users/me/followers';
        const res = await fetch(endpoint, {
          credentials: 'include',
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
        });
        const data = (await res.json()) as { users?: FollowAccountItem[]; error?: string };
        if (!active) return;
        if (!res.ok) {
          setError(data.error || 'Gagal memuat daftar akun.');
          setItems([]);
          return;
        }
        setItems(Array.isArray(data.users) ? data.users : []);
      } catch {
        if (!active) return;
        setError('Koneksi bermasalah. Coba lagi sebentar.');
        setItems([]);
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadList();
    return () => {
      active = false;
    };
  }, [authToken, isFollowingPage, targetUserId]);

  async function handleToggleFollow(targetId: string) {
    if (!authToken) {
      onRequireAuth?.('Masuk untuk mengikuti akun kreator.');
      return;
    }
    if (busyId) return;
    setBusyId(targetId);
    setError(null);
    try {
      const res = await fetch(`/api/creators/${encodeURIComponent(targetId)}/follow`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      const data = (await res.json()) as {
        following?: boolean;
        followingIds?: string[];
        followersCount?: number;
        error?: string;
      };
      if (!res.ok || typeof data.following !== 'boolean') {
        setError(data.error || 'Gagal memperbarui status ikuti.');
        return;
      }

      setItems((prev) =>
        prev.map((item) =>
          item.id === targetId
            ? {
                ...item,
                isFollowing: data.following!,
                followersCount:
                  typeof data.followersCount === 'number'
                    ? data.followersCount
                    : item.followersCount,
              }
            : item
        )
      );

      if (Array.isArray(data.followingIds)) {
        onUserUpdated({ ...user, followingIds: data.followingIds });
      }
    } catch {
      setError('Gagal terhubung ke server. Coba lagi.');
    } finally {
      setBusyId(null);
    }
  }

  const headerCount = loading
    ? isFollowingPage
      ? user.followingIds.length
      : user.followersCount
    : items.length;

  return (
    <section className="flex-1 min-h-0 flex flex-col bg-[#0B0C10]">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-20 h-13 px-3 sm:px-6 bg-[#111319]/95 backdrop-blur-md border-b border-white/[0.08] grid grid-cols-[auto_1fr_auto] items-center">
        <button
          type="button"
          onClick={onBack}
          aria-label="Kembali ke profil"
          className="w-9 h-9 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-zinc-200 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="flex items-center justify-center gap-1.5 min-w-0 px-2">
          <h1 className="font-display text-[15px] font-bold text-white truncate">
            {targetUsername ? `${title} · @${targetUsername}` : title}
          </h1>
          <span className="text-[13px] font-mono tabular-nums text-zinc-400">
            ({headerCount})
          </span>
        </div>

        <div className="w-9" aria-hidden="true" />
      </header>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto live-scroll">
        <div className="max-w-2xl mx-auto px-3 sm:px-6 py-4 space-y-3">
          {error && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs font-medium text-rose-200"
            >
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-zinc-400">
              <Loader2 className="w-6 h-6 animate-spin text-[#FF3358]" />
              <p className="text-sm">Memuat daftar {title.toLowerCase()}...</p>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 px-4 text-center space-y-2.5 rounded-2xl bg-[#13151C] border border-white/[0.08]">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-white/[0.05] flex items-center justify-center text-zinc-400">
                {isFollowingPage ? (
                  <UserPlus className="w-6 h-6" />
                ) : (
                  <Users className="w-6 h-6" />
                )}
              </div>
              <p className="text-sm font-semibold text-white">
                {isFollowingPage ? 'Belum mengikuti siapa pun' : 'Belum ada pengikut'}
              </p>
              <p className="text-xs text-zinc-400 max-w-xs mx-auto">
                {isFollowingPage
                  ? 'Ikuti kreator favorit Anda di Beranda agar akunnya muncul di halaman ini.'
                  : 'Pengguna yang mengikuti akun Anda akan tampil di halaman ini.'}
              </p>
            </div>
          ) : (
            <ul className="rounded-2xl bg-[#13151C] border border-white/[0.08] divide-y divide-white/[0.06] overflow-hidden">
              {items.map((item) => {
                const isBusy = busyId === item.id;
                const actionLabel = item.isFollowing
                  ? 'Mengikuti'
                  : isFollowingPage
                  ? 'Ikuti'
                  : 'Ikuti balik';

                const isSelf = Boolean(currentUserId && item.id === currentUserId);
                return (
                  <li
                    key={item.id}
                    className="px-4 py-3.5 flex items-center gap-3 hover:bg-white/[0.03] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProfile?.(item.id)}
                      disabled={!onOpenProfile}
                      className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer disabled:cursor-default"
                    >
                      <Avatar
                        name={item.displayName}
                        color={item.avatarColor}
                        src={item.avatarUrl}
                        size="md"
                      />

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1 min-w-0">
                          <p className="text-sm font-semibold text-white truncate">
                            {item.displayName}
                          </p>
                          {item.isVerified && (
                            <BadgeCheck className="w-4 h-4 text-[#38BDF8] shrink-0" />
                          )}
                        </div>
                        <p className="text-xs text-zinc-400 truncate">@{item.username}</p>
                        {item.bio && (
                          <p className="mt-0.5 text-[11px] text-zinc-500 truncate">{item.bio}</p>
                        )}
                      </div>
                    </button>

                    {!isSelf && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleFollow(item.id)}
                        className={`h-8 min-w-[92px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60 ${
                          item.isFollowing
                            ? 'bg-white/[0.08] hover:bg-white/[0.14] text-zinc-200 border border-white/[0.1]'
                            : 'bg-[#FF3358] hover:bg-[#E6274A] text-white'
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          actionLabel
                        )}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
