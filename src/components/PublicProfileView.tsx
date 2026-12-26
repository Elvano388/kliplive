import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Grid3X3,
  Heart,
  Image as ImageIcon,
  Loader2,
  Play,
  Share2,
} from 'lucide-react';
import type { LiveRoom, PublicUser } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { FollowListPage } from './FollowListPage.tsx';
import { VideoThumbnail } from './ProfileView.tsx';
import { useBackButton } from '../lib/useBackButton.ts';

interface PublicProfileViewProps {
  targetUserId: string;
  currentUser: PublicUser | null;
  authToken: string | null;
  onBack: () => void;
  onSelectPost: (room: LiveRoom) => void;
  onOpenProfile: (userId: string) => void;
  onUserUpdated: (user: PublicUser) => void;
  onRequireAuth: (reason: string) => void;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function PublicProfileView({
  targetUserId,
  currentUser,
  authToken,
  onBack,
  onSelectPost,
  onOpenProfile,
  onUserUpdated,
  onRequireAuth,
}: PublicProfileViewProps) {
  const [profile, setProfile] = useState<PublicUser | null>(null);
  const [posts, setPosts] = useState<LiveRoom[]>([]);
  const [totalLikes, setTotalLikes] = useState(0);
  const [isFollowing, setIsFollowing] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [followBusy, setFollowBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<'videos' | 'photos'>(() => {
    try {
      const raw = window.localStorage.getItem('kliplive_public_profile_state');
      if (raw) {
        const parsed = JSON.parse(raw) as { userId?: string; tab?: string };
        if (parsed.userId === targetUserId && parsed.tab === 'photos') return 'photos';
      }
    } catch {
      // Ignore storage errors
    }
    return 'videos';
  });
  const [followPage, setFollowPage] = useState<'following' | 'followers' | null>(() => {
    try {
      const raw = window.localStorage.getItem('kliplive_public_profile_state');
      if (raw) {
        const parsed = JSON.parse(raw) as { userId?: string; followPage?: string | null };
        if (
          parsed.userId === targetUserId &&
          (parsed.followPage === 'following' || parsed.followPage === 'followers')
        ) {
          return parsed.followPage;
        }
      }
    } catch {
      // Ignore storage errors
    }
    return null;
  });

  useBackButton(Boolean(followPage), () => setFollowPage(null), 'public-follow');

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem('kliplive_public_profile_state');
      if (raw) {
        const parsed = JSON.parse(raw) as {
          userId?: string;
          tab?: string;
          followPage?: string | null;
        };
        if (parsed.userId === targetUserId) {
          setActiveTab(parsed.tab === 'photos' ? 'photos' : 'videos');
          setFollowPage(
            parsed.followPage === 'following' || parsed.followPage === 'followers'
              ? parsed.followPage
              : null
          );
          return;
        }
      }
    } catch {
      // Ignore storage errors
    }
    setFollowPage(null);
    setActiveTab('videos');
  }, [targetUserId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        'kliplive_public_profile_state',
        JSON.stringify({ userId: targetUserId, tab: activeTab, followPage })
      );
    } catch {
      // Ignore storage errors
    }
  }, [targetUserId, activeTab, followPage]);

  useEffect(() => {
    let active = true;
    async function loadProfile() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/users/${encodeURIComponent(targetUserId)}/profile`, {
          credentials: 'include',
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
        });
        const data = (await res.json()) as {
          profile?: PublicUser;
          posts?: LiveRoom[];
          totalLikes?: number;
          isFollowing?: boolean;
          isOwner?: boolean;
          error?: string;
        };
        if (!active) return;
        if (!res.ok || !data.profile) {
          setError(data.error || 'Profil tidak ditemukan.');
          setProfile(null);
          return;
        }
        setProfile(data.profile);
        setPosts((data.posts ?? []).filter((p) => !p.isPrivate));
        setTotalLikes(data.totalLikes ?? 0);
        setIsFollowing(Boolean(data.isFollowing));
        setIsOwner(Boolean(data.isOwner));
      } catch {
        if (!active) return;
        setError('Gagal memuat profil. Periksa koneksi Anda.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadProfile();
    return () => {
      active = false;
    };
  }, [targetUserId, authToken]);

  async function handleToggleFollow() {
    if (!profile) return;
    if (!authToken || !currentUser) {
      onRequireAuth('Masuk untuk mengikuti akun kreator.');
      return;
    }
    if (followBusy) return;
    setFollowBusy(true);
    try {
      const res = await fetch(`/api/creators/${encodeURIComponent(profile.id)}/follow`, {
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
      };
      if (res.ok && typeof data.following === 'boolean') {
        setIsFollowing(data.following);
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                followersCount:
                  typeof data.followersCount === 'number'
                    ? data.followersCount
                    : prev.followersCount,
              }
            : prev
        );
        if (Array.isArray(data.followingIds)) {
          onUserUpdated({ ...currentUser, followingIds: data.followingIds });
        }
      }
    } catch {
      // Ignore transient failure
    } finally {
      setFollowBusy(false);
    }
  }

  async function handleShareProfile() {
    if (!profile) return;
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/?creator=${encodeURIComponent(profile.username)}`
      );
    } catch {
      // Ignore clipboard failure
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  if (followPage && profile) {
    return (
      <FollowListPage
        mode={followPage}
        user={profile}
        authToken={authToken}
        targetUserId={profile.id}
        targetUsername={profile.username}
        currentUserId={currentUser?.id ?? null}
        onBack={() => setFollowPage(null)}
        onUserUpdated={onUserUpdated}
        onOpenProfile={(uid) => {
          setFollowPage(null);
          onOpenProfile(uid);
        }}
        onRequireAuth={onRequireAuth}
      />
    );
  }

  const videoPosts = posts.filter((p) => p.kind === 'video' && !p.isPrivate);
  const photoPosts = posts.filter((p) => p.kind === 'photo' && !p.isPrivate);
  const shownPosts = activeTab === 'videos' ? videoPosts : photoPosts;

  return (
    <section className="flex-1 min-h-0 overflow-y-auto bg-[#0B0C10]">
      {/* Sticky Read-Only Profile Header */}
      <header className="sticky top-0 z-20 h-12 px-3 sm:px-6 bg-[#111319]/95 backdrop-blur-md border-b border-white/[0.08] grid grid-cols-[auto_1fr_auto] items-center">
        <button
          type="button"
          onClick={onBack}
          aria-label="Kembali"
          className="w-9 h-9 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-zinc-100 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="flex items-center justify-center gap-1 min-w-0 px-2">
          <h1 className="font-display text-[15px] font-bold text-white truncate">
            {profile ? profile.displayName : 'Profil Kreator'}
          </h1>
          {profile?.isVerified && <BadgeCheck className="w-4 h-4 text-[#38BDF8] shrink-0" />}
        </div>

        <button
          type="button"
          onClick={() => void handleShareProfile()}
          disabled={!profile}
          aria-label="Bagikan profil"
          className="w-9 h-9 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-zinc-300 cursor-pointer disabled:opacity-40"
        >
          <Share2 className="w-4 h-4" />
        </button>
      </header>

      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-2 text-zinc-400">
          <Loader2 className="w-6 h-6 animate-spin text-[#FF3358]" />
          <p className="text-sm">Memuat profil...</p>
        </div>
      ) : error || !profile ? (
        <div className="py-20 px-6 text-center space-y-3">
          <p className="text-sm font-semibold text-zinc-100">
            {error || 'Profil tidak dapat ditampilkan.'}
          </p>
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 rounded-lg bg-[#232734] text-white text-xs font-semibold cursor-pointer"
          >
            Kembali
          </button>
        </div>
      ) : (
        <div className="max-w-4xl mx-auto px-0 sm:px-6 md:px-8 pt-5 md:pt-7 pb-10">
          {/* Mobile Centered Read-Only Identity */}
          <div className="md:hidden px-4 pb-5 flex flex-col items-center text-center">
            <Avatar
              name={profile.displayName}
              color={profile.avatarColor}
              src={profile.avatarUrl}
              size="xl"
            />
            <p className="mt-2.5 text-[15px] font-semibold text-white">@{profile.username}</p>

            <div className="mt-4 w-full max-w-[300px] grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center">
              <button
                type="button"
                onClick={() => setFollowPage('following')}
                className="py-1 cursor-pointer"
              >
                <div className="font-display text-[17px] font-bold tabular-nums text-white leading-tight">
                  {formatCompactCount(profile.followingIds.length)}
                </div>
                <div className="mt-0.5 text-[12px] text-zinc-400">Mengikuti</div>
              </button>
              <div className="w-px h-4 bg-zinc-600" aria-hidden="true" />
              <button
                type="button"
                onClick={() => setFollowPage('followers')}
                className="py-1 cursor-pointer"
              >
                <div className="font-display text-[17px] font-bold tabular-nums text-white leading-tight">
                  {formatCompactCount(profile.followersCount)}
                </div>
                <div className="mt-0.5 text-[12px] text-zinc-400">Pengikut</div>
              </button>
              <div className="w-px h-4 bg-zinc-600" aria-hidden="true" />
              <div className="py-1">
                <div className="font-display text-[17px] font-bold tabular-nums text-white leading-tight">
                  {formatCompactCount(totalLikes)}
                </div>
                <div className="mt-0.5 text-[12px] text-zinc-400">Suka</div>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-center gap-2">
              {!isOwner && (
                <button
                  type="button"
                  disabled={followBusy}
                  onClick={() => void handleToggleFollow()}
                  className={`h-10 min-w-[132px] px-5 rounded-[6px] text-[13px] font-semibold whitespace-nowrap transition-colors shadow-sm cursor-pointer disabled:opacity-60 ${
                    isFollowing
                      ? 'bg-[#13151C] hover:bg-white/[0.08] border border-white/[0.08] text-white'
                      : 'bg-[#FF3358] hover:bg-[#E6274A] text-white'
                  }`}
                >
                  {isFollowing ? 'Mengikuti' : 'Ikuti'}
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleShareProfile()}
                className="h-10 px-5 rounded-[6px] bg-[#13151C] hover:bg-white/[0.08] border border-white/[0.08] text-[13px] font-semibold text-white whitespace-nowrap transition-colors shadow-sm cursor-pointer"
              >
                {copied ? 'Disalin' : 'Bagikan'}
              </button>
            </div>

            {profile.bio && (
              <p className="mt-3.5 max-w-xs text-[13px] text-zinc-300 leading-relaxed">
                {profile.bio}
              </p>
            )}
          </div>

          {/* Desktop Horizontal Read-Only Identity */}
          <div className="hidden md:flex items-start gap-6 pb-6">
            <Avatar
              name={profile.displayName}
              color={profile.avatarColor}
              src={profile.avatarUrl}
              size="2xl"
            />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-2xl font-extrabold text-white tracking-tight truncate">
                  @{profile.username}
                </h2>
                {profile.isVerified && <BadgeCheck className="w-5 h-5 text-[#38BDF8] shrink-0" />}
              </div>
              <p className="mt-0.5 text-[15px] font-semibold text-zinc-400">
                {profile.displayName}
              </p>

              <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
                {!isOwner && (
                  <button
                    type="button"
                    disabled={followBusy}
                    onClick={() => void handleToggleFollow()}
                    className={`h-9 min-w-[124px] px-5 rounded-[4px] text-sm font-semibold transition-colors shadow-sm cursor-pointer disabled:opacity-60 ${
                      isFollowing
                        ? 'bg-[#13151C] hover:bg-white/[0.08] border border-white/[0.08] text-white'
                        : 'bg-[#FF3358] hover:bg-[#E6274A] text-white'
                    }`}
                  >
                    {isFollowing ? 'Mengikuti' : 'Ikuti'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleShareProfile()}
                  className="h-9 px-4 rounded-[4px] bg-[#13151C] hover:bg-white/[0.08] border border-white/[0.08] text-sm font-semibold text-white flex items-center gap-2 transition-colors shadow-sm cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>{copied ? 'Disalin' : 'Bagikan'}</span>
                </button>
              </div>

              <div className="mt-4 flex items-center gap-6 text-[15px]">
                <button
                  type="button"
                  onClick={() => setFollowPage('following')}
                  className="flex items-baseline gap-1.5 hover:underline cursor-pointer"
                >
                  <span className="font-display font-bold text-white tabular-nums">
                    {formatCompactCount(profile.followingIds.length)}
                  </span>
                  <span className="text-zinc-400 text-sm">Mengikuti</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFollowPage('followers')}
                  className="flex items-baseline gap-1.5 hover:underline cursor-pointer"
                >
                  <span className="font-display font-bold text-white tabular-nums">
                    {formatCompactCount(profile.followersCount)}
                  </span>
                  <span className="text-zinc-400 text-sm">Pengikut</span>
                </button>
                <div className="flex items-baseline gap-1.5">
                  <span className="font-display font-bold text-white tabular-nums">
                    {formatCompactCount(totalLikes)}
                  </span>
                  <span className="text-zinc-400 text-sm">Suka</span>
                </div>
              </div>

              {profile.bio && (
                <p className="mt-3 max-w-xl text-sm text-zinc-300 leading-relaxed">
                  {profile.bio}
                </p>
              )}
            </div>
          </div>

          {/* Tabs: Video & Foto ONLY (Private videos are never visible here) */}
          <div
            className="grid grid-cols-2 md:flex md:items-center md:gap-8 border-b border-white/[0.08]"
            role="tablist"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'videos'}
              onClick={() => setActiveTab('videos')}
              className={`relative h-11 md:px-2 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'videos' ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <Grid3X3 className="w-4 h-4" />
              <span>Video</span>
              <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                ({videoPosts.length})
              </span>
              {activeTab === 'videos' && (
                <span className="absolute bottom-0 inset-x-4 md:inset-x-0 h-[2px] bg-[#232734]" />
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'photos'}
              onClick={() => setActiveTab('photos')}
              className={`relative h-11 md:px-2 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'photos' ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <ImageIcon className="w-4 h-4" />
              <span>Foto</span>
              <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                ({photoPosts.length})
              </span>
              {activeTab === 'photos' && (
                <span className="absolute bottom-0 inset-x-4 md:inset-x-0 h-[2px] bg-[#232734]" />
              )}
            </button>
          </div>

          <div className="pt-[2px] md:pt-4">
            {shownPosts.length === 0 ? (
              <div className="py-16 px-4 text-center space-y-2.5">
                <div className="mx-auto w-14 h-14 rounded-full bg-[#13151C] border border-white/[0.08] flex items-center justify-center text-zinc-500">
                  {activeTab === 'videos' ? (
                    <Grid3X3 className="w-6 h-6" />
                  ) : (
                    <ImageIcon className="w-6 h-6" />
                  )}
                </div>
                <p className="text-sm font-semibold text-zinc-100">
                  {activeTab === 'videos' ? 'Belum ada video publik' : 'Belum ada foto'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-3 md:grid-cols-4 gap-[2px] sm:gap-1.5">
                {shownPosts.map((post) => (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => onSelectPost(post)}
                    className="group relative aspect-[3/4] overflow-hidden bg-[#222633] block cursor-pointer text-left"
                  >
                    {post.kind === 'photo' ? (
                      <img
                        src={post.imageUrl || post.coverImage}
                        alt={post.title}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <VideoThumbnail video={post} />
                    )}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 to-transparent" />
                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] font-semibold text-white font-mono tabular-nums">
                      <span className="flex items-center gap-1 drop-shadow">
                        {post.kind === 'photo' ? (
                          <ImageIcon className="w-3 h-3" />
                        ) : (
                          <Play className="w-3 h-3 fill-white" />
                        )}
                        <span>{formatCompactCount(post.viewersCount)}</span>
                      </span>
                      <span className="flex items-center gap-1 drop-shadow">
                        <Heart className="w-3 h-3" />
                        <span>{formatCompactCount(post.likesCount)}</span>
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
