import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  BadgeCheck,
  Edit3,
  Grid3X3,
  Heart,
  Image as ImageIcon,
  Loader2,
  Lock,
  Menu,
  Pencil,
  Play,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react';
import type { LiveRoom, PublicUser } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { EventSheet } from './EventSheet.tsx';
import { FollowListPage } from './FollowListPage.tsx';
import { GoldenPBadge } from './GoldenPBadge.tsx';
import { ProfileMenuSheet } from './ProfileMenuSheet.tsx';
import { ProfileModal } from './ProfileModal.tsx';
import { useBackButton } from '../lib/useBackButton.ts';

interface ProfileViewProps {
  user: PublicUser;
  authToken: string | null;
  rooms: LiveRoom[];
  onUserUpdated: (user: PublicUser) => void;
  onSelectPost: (roomId: string) => void;
  onSelectRoom?: (room: LiveRoom) => void;
  onOpenCreate: (tab: 'video' | 'photo' | 'live', isPrivate?: boolean) => void;
  onOpenProfile?: (userId: string) => void;
  onGoHome?: () => void;
  onLogout: () => void;
}

const TRANSPARENT_POSTER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const autoSavedCoverIds = new Set<string>();

function hasStoredVideoCover(coverImage: string | undefined): boolean {
  return Boolean(coverImage && coverImage.includes('vcover_'));
}

export function VideoThumbnail({
  video,
  authToken,
  canSaveCover,
}: {
  video: LiveRoom;
  authToken?: string | null;
  canSaveCover?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const [frameReady, setFrameReady] = useState(false);
  const [savedCoverUrl, setSavedCoverUrl] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const effectiveCover =
    savedCoverUrl || (hasStoredVideoCover(video.coverImage) ? video.coverImage : null);

  const tryPersistCover = (el: HTMLVideoElement) => {
    if (!canSaveCover || !authToken || effectiveCover || autoSavedCoverIds.has(video.id)) return;
    if (el.videoWidth <= 0 || el.videoHeight <= 0) return;
    // Only capture automatically for same-origin videos to avoid tainted canvas errors
    const srcUrl = video.videoUrl || '';
    if (srcUrl.startsWith('http') && !srcUrl.startsWith(window.location.origin)) return;

    try {
      const maxW = 480;
      const scale = Math.min(1, maxW / el.videoWidth);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(el.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(el.videoHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
      const coverSnapshot = canvas.toDataURL('image/jpeg', 0.78);
      if (!coverSnapshot.startsWith('data:image/jpeg;base64,') || coverSnapshot.length > 240_000) {
        return;
      }
      autoSavedCoverIds.add(video.id);
      void fetch(`/api/videos/${encodeURIComponent(video.id)}/cover`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ coverSnapshot }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json()) as { room?: LiveRoom };
          if (data.room?.coverImage && hasStoredVideoCover(data.room.coverImage)) {
            setSavedCoverUrl(data.room.coverImage);
          }
        })
        .catch(() => {
          autoSavedCoverIds.delete(video.id);
        });
    } catch {
      // Ignore canvas capture errors
    }
  };

  if (effectiveCover && !imgFailed) {
    return (
      <img
        src={effectiveCover}
        alt={video.title}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="w-full h-full object-cover"
      />
    );
  }

  return (
    <div className="relative w-full h-full bg-gradient-to-br from-slate-800 via-slate-900 to-black">
      {!frameReady && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Play className="w-6 h-6 text-white/35 fill-white/15" />
        </div>
      )}
      {video.videoUrl && (
        <video
          ref={videoRef}
          src={`${video.videoUrl}#t=0.1`}
          muted
          playsInline
          preload="auto"
          poster={TRANSPARENT_POSTER}
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            if (Number.isFinite(el.duration) && el.duration > 0.25 && el.currentTime < 0.05) {
              try {
                el.currentTime = 0.1;
              } catch {
                // Keep default frame
              }
            }
          }}
          onLoadedData={(e) => {
            setFrameReady(true);
            tryPersistCover(e.currentTarget);
          }}
          onSeeked={(e) => {
            setFrameReady(true);
            tryPersistCover(e.currentTarget);
          }}
          className={`w-full h-full object-cover transition-opacity duration-200 ${
            frameReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

const ALLOWED_AVATAR_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_RAW_AVATAR_BYTES = 12 * 1024 * 1024;

function readFileAsSquareAvatarDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        reject(new Error('Berkas gambar kosong.'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('Gambar tidak dapat dibuka.'));
      img.onload = () => {
        const size = Math.min(512, Math.max(128, Math.min(img.width, img.height)));
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.88));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function ProfileView({
  user,
  authToken,
  onUserUpdated,
  onSelectPost,
  onSelectRoom,
  onOpenCreate,
  onOpenProfile,
  onGoHome,
  onLogout,
}: ProfileViewProps) {
  const [posts, setPosts] = useState<LiveRoom[]>([]);
  const [totalLikes, setTotalLikes] = useState(0);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'videos' | 'photos' | 'private'>(() => {
    try {
      const saved = window.localStorage.getItem('kliplive_profile_tab');
      if (saved === 'photos' || saved === 'private' || saved === 'videos') return saved;
    } catch {
      // Ignore storage failures
    }
    return 'videos';
  });
  const [followPage, setFollowPage] = useState<'following' | 'followers' | null>(() => {
    try {
      const saved = window.localStorage.getItem('kliplive_profile_follow');
      if (saved === 'following' || saved === 'followers') return saved;
    } catch {
      // Ignore storage failures
    }
    return null;
  });
  const [editOpen, setEditOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('kliplive_profile_edit') === '1';
    } catch {
      return false;
    }
  });
  const [menuOpen, setMenuOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('kliplive_profile_menu') === '1';
    } catch {
      return false;
    }
  });
  const [eventsInitialPage, setEventsInitialPage] = useState<'events' | 'withdraw' | 'history'>(
    () => {
      try {
        const saved = window.localStorage.getItem('kliplive_events_page');
        if (saved === 'withdraw' || saved === 'history' || saved === 'events') return saved;
      } catch {
        // Ignore storage failures
      }
      return 'events';
    }
  );
  const [eventsOpen, setEventsOpen] = useState<boolean>(() => {
    try {
      return (
        window.location.hash === '#events' ||
        window.localStorage.getItem('kliplive_events_open') === '1'
      );
    } catch {
      return false;
    }
  });
  const [copied, setCopied] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarFeedback, setAvatarFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const avatarFeedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (avatarFeedbackTimerRef.current !== null) {
        window.clearTimeout(avatarFeedbackTimerRef.current);
      }
    };
  }, []);

  function showAvatarFeedback(type: 'success' | 'error', message: string) {
    setAvatarFeedback({ type, message });
    if (avatarFeedbackTimerRef.current !== null) {
      window.clearTimeout(avatarFeedbackTimerRef.current);
    }
    avatarFeedbackTimerRef.current = window.setTimeout(() => {
      setAvatarFeedback(null);
      avatarFeedbackTimerRef.current = null;
    }, 3200);
  }

  function triggerAvatarPicker() {
    if (avatarUploading) return;
    avatarInputRef.current?.click();
  }

  async function handleAvatarFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !authToken) return;

    if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
      showAvatarFeedback('error', 'Pilih foto dengan format JPG, PNG, atau WebP.');
      return;
    }
    if (file.size > MAX_RAW_AVATAR_BYTES) {
      showAvatarFeedback('error', 'Ukuran foto terlalu besar (maks. 12 MB).');
      return;
    }

    setAvatarUploading(true);
    setAvatarFeedback(null);
    try {
      const dataUrl = await readFileAsSquareAvatarDataUrl(file);
      const res = await fetch('/api/auth/avatar', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ dataUrl }),
      });
      const data = (await res.json()) as { user?: PublicUser; error?: string };
      if (!res.ok || !data.user) {
        showAvatarFeedback('error', data.error || 'Gagal mengganti foto profil.');
        return;
      }
      onUserUpdated(data.user);
      showAvatarFeedback('success', 'Foto profil berhasil diperbarui.');
    } catch {
      showAvatarFeedback('error', 'Gagal memproses atau mengunggah foto.');
    } finally {
      setAvatarUploading(false);
    }
  }

  const eventsUrl =
    typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}#events`
      : '#events';

  useBackButton(Boolean(followPage), () => setFollowPage(null), 'profile-follow');
  useBackButton(editOpen, () => setEditOpen(false), 'profile-edit');
  useBackButton(menuOpen, () => setMenuOpen(false), 'profile-menu');
  useBackButton(
    eventsOpen,
    () => {
      setEventsInitialPage('events');
      setEventsOpen(false);
    },
    'events',
    eventsUrl
  );

  function openEvents(initialPage: 'events' | 'withdraw' | 'history' = 'events') {
    setEventsInitialPage(initialPage);
    setEventsOpen(true);
  }

  function closeEvents() {
    setEventsInitialPage('events');
    setEventsOpen(false);
  }

  useEffect(() => {
    try {
      window.localStorage.setItem('kliplive_profile_tab', activeTab);
    } catch {
      // Ignore storage failures
    }
  }, [activeTab]);

  useEffect(() => {
    try {
      if (followPage) window.localStorage.setItem('kliplive_profile_follow', followPage);
      else window.localStorage.removeItem('kliplive_profile_follow');
    } catch {
      // Ignore storage failures
    }
  }, [followPage]);

  useEffect(() => {
    try {
      if (editOpen) window.localStorage.setItem('kliplive_profile_edit', '1');
      else window.localStorage.removeItem('kliplive_profile_edit');
    } catch {
      // Ignore storage failures
    }
  }, [editOpen]);

  useEffect(() => {
    try {
      if (menuOpen) window.localStorage.setItem('kliplive_profile_menu', '1');
      else window.localStorage.removeItem('kliplive_profile_menu');
    } catch {
      // Ignore storage failures
    }
  }, [menuOpen]);

  useEffect(() => {
    try {
      if (eventsOpen) {
        window.localStorage.setItem('kliplive_events_open', '1');
        window.localStorage.setItem('kliplive_events_page', eventsInitialPage);
      } else {
        window.localStorage.removeItem('kliplive_events_open');
        window.localStorage.removeItem('kliplive_events_page');
        if (window.location.hash === '#events') {
          window.history.replaceState(
            window.history.state,
            '',
            `${window.location.pathname}${window.location.search}`
          );
        }
      }
    } catch {
      // Ignore storage/history failures
    }
  }, [eventsOpen, eventsInitialPage]);

  useEffect(() => {
    let active = true;
    async function loadMyPosts() {
      if (!authToken) return;
      try {
        setLoading(true);
        const res = await fetch('/api/users/me/posts', {
          credentials: 'include',
          headers: { Authorization: `Bearer ${authToken}` },
        });
        const data = (await res.json()) as { posts?: LiveRoom[]; totalLikes?: number };
        if (!active) return;
        setPosts(data.posts ?? []);
        setTotalLikes(data.totalLikes ?? 0);
      } catch {
        // Ignore transient failure
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadMyPosts();
    return () => {
      active = false;
    };
  }, [authToken]);

  const videoPosts = posts.filter((p) => p.kind === 'video' && !p.isPrivate);
  const photoPosts = posts.filter((p) => p.kind === 'photo');
  const privateVideoPosts = posts.filter((p) => p.kind === 'video' && Boolean(p.isPrivate));

  async function handleDeleteVideo(videoId: string) {
    if (!authToken) return;
    try {
      const res = await fetch(`/api/videos/${encodeURIComponent(videoId)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      if (res.ok) {
        setPosts((prev) => prev.filter((p) => p.id !== videoId));
      }
    } catch {
      // Ignore transient error
    }
  }

  async function handleShareProfile() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?creator=${user.username}`);
    } catch {
      // Ignore clipboard failure
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  if (followPage) {
    return (
      <FollowListPage
        mode={followPage}
        user={user}
        authToken={authToken}
        currentUserId={user.id}
        onBack={() => setFollowPage(null)}
        onUserUpdated={onUserUpdated}
        onOpenProfile={onOpenProfile}
      />
    );
  }

  return (
    <section className="flex-1 min-h-0 overflow-y-auto bg-[#0B0C10]">
      {/* Mobile TikTok Top Profile Bar */}
      <div className="md:hidden sticky top-0 z-20 h-11 px-3 bg-[#111319]/95 backdrop-blur-md border-b border-white/[0.08] grid grid-cols-[1fr_auto_1fr] items-center">
        <div className="flex items-center gap-0.5 justify-self-start">
          <button
            type="button"
            onClick={() => onOpenCreate('video')}
            aria-label="Buat postingan atau live"
            className="w-9 h-9 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-zinc-100 cursor-pointer"
          >
            <Pencil className="w-[18px] h-[18px]" />
          </button>
          <button
            type="button"
            onClick={() => openEvents('events')}
            aria-label="Event dan Saldo"
            title="Event & Saldo"
            className="w-9 h-9 rounded-full hover:bg-white/[0.08] flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
          >
            <GoldenPBadge size="sm" />
          </button>
        </div>

        <div className="flex items-center gap-1 min-w-0 justify-self-center">
          <h1 className="font-display text-[15px] font-bold text-white truncate">
            {user.displayName}
          </h1>
          {user.isVerified && <BadgeCheck className="w-4 h-4 text-[#38BDF8] shrink-0" />}
        </div>

        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Menu profil"
          title="Menu"
          className="justify-self-end w-9 h-9 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>
      </div>

      <input
        ref={avatarInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => void handleAvatarFileChange(e)}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />

      <div className="max-w-4xl mx-auto px-0 sm:px-6 md:px-8 pt-4 md:pt-7 pb-8">
        {/* Mobile Centered TikTok Identity Block */}
        <div className="md:hidden px-4 pb-5 flex flex-col items-center text-center">
          <div className="relative">
            <Avatar
              name={user.displayName}
              color={user.avatarColor}
              src={user.avatarUrl}
              size="xl"
            />
            <button
              type="button"
              onClick={triggerAvatarPicker}
              disabled={avatarUploading}
              aria-label="Ganti foto profil"
              title="Ganti foto profil"
              className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[#FF3358] hover:bg-[#E6274A] disabled:opacity-75 border-[2.5px] border-[#0B0C10] text-white flex items-center justify-center shadow cursor-pointer transition-colors"
            >
              {avatarUploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={2.5} />
              ) : (
                <Plus className="w-4 h-4" strokeWidth={2.75} />
              )}
            </button>
          </div>

          {avatarFeedback && (
            <p
              role="status"
              className={`mt-2 text-xs font-medium ${
                avatarFeedback.type === 'success' ? 'text-emerald-300' : 'text-rose-400'
              }`}
            >
              {avatarFeedback.message}
            </p>
          )}

          <p className="mt-2.5 text-[15px] font-semibold text-white">@{user.username}</p>

          {/* 3-Column Stats Row with Hairline Dividers */}
          <div className="mt-4 w-full max-w-[300px] grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center">
            <button
              type="button"
              onClick={() => setFollowPage('following')}
              className="py-1 cursor-pointer"
            >
              <div className="font-display text-[17px] font-bold tabular-nums text-white leading-tight">
                {formatCompactCount(user.followingIds.length)}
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
                {formatCompactCount(user.followersCount)}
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

          {/* TikTok Mobile Light Action Buttons */}
          <div className="mt-4 flex items-center justify-center gap-1.5">
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="h-10 px-5 rounded-xl bg-[#13151C] hover:bg-white/[0.08] border border-white/[0.1] text-[13px] font-semibold text-white whitespace-nowrap transition-colors shadow-sm cursor-pointer"
            >
              Edit profil
            </button>
            <button
              type="button"
              onClick={handleShareProfile}
              className="h-10 px-5 rounded-xl bg-[#13151C] hover:bg-white/[0.08] border border-white/[0.1] text-[13px] font-semibold text-white whitespace-nowrap transition-colors shadow-sm cursor-pointer"
            >
              {copied ? 'Tautan disalin' : 'Bagikan profil'}
            </button>
          </div>

          {/* Bio */}
          {user.bio ? (
            <p className="mt-3.5 max-w-xs text-[13px] text-zinc-300 leading-relaxed">{user.bio}</p>
          ) : (
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="mt-3 px-3 py-1 rounded bg-[#13151C] hover:bg-white/[0.08] border border-white/[0.08] text-xs text-zinc-400 hover:text-white transition-colors cursor-pointer"
            >
              + Tambah bio
            </button>
          )}
        </div>

        {/* Desktop TikTok Web Horizontal Profile Header */}
        <div className="hidden md:flex items-start gap-6 pb-6">
          <Avatar
            name={user.displayName}
            color={user.avatarColor}
            src={user.avatarUrl}
            size="2xl"
          />

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-display text-2xl font-extrabold text-white tracking-tight truncate">
                @{user.username}
              </h1>
              {user.isVerified && <BadgeCheck className="w-5 h-5 text-[#38BDF8] shrink-0" />}
            </div>
            <p className="mt-0.5 text-[15px] font-semibold text-zinc-400">{user.displayName}</p>

            {/* Desktop Action Row */}
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="h-9 px-4 rounded-xl bg-[#13151C] hover:bg-white/[0.08] border border-white/[0.1] text-sm font-semibold text-white flex items-center gap-2 whitespace-nowrap transition-colors shadow-sm cursor-pointer"
              >
                <Edit3 className="w-4 h-4" />
                <span>Edit profil</span>
              </button>
              <button
                type="button"
                onClick={handleShareProfile}
                className="h-9 px-4 rounded-xl bg-[#13151C] hover:bg-white/[0.08] border border-white/[0.1] text-sm font-semibold text-white flex items-center gap-2 whitespace-nowrap transition-colors shadow-sm cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>{copied ? 'Disalin' : 'Bagikan'}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenCreate('video')}
                className="h-9 px-4 rounded-xl bg-[#FF3358] hover:bg-[#E6274A] text-sm font-semibold text-white flex items-center gap-1.5 whitespace-nowrap transition-colors shadow-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Unggah / Live</span>
              </button>
              <button
                type="button"
                onClick={() => openEvents('events')}
                aria-label="Event dan Saldo"
                title="Event & Saldo"
                className="h-9 px-3.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/30 text-sm font-semibold text-amber-200 flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
              >
                <GoldenPBadge size="xs" />
                <span>Event</span>
              </button>
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label="Menu profil"
                title="Menu"
                className="h-9 w-9 rounded-xl bg-[#13151C] hover:bg-white/[0.08] border border-white/[0.1] text-zinc-300 hover:text-white flex items-center justify-center transition-colors shadow-sm cursor-pointer"
              >
                <Menu className="w-4 h-4" />
              </button>
            </div>

            {/* Desktop Inline Stats */}
            <div className="mt-4 flex items-center gap-6 text-[15px]">
              <button
                type="button"
                onClick={() => setFollowPage('following')}
                className="flex items-baseline gap-1.5 hover:underline cursor-pointer"
              >
                <span className="font-display font-bold text-white tabular-nums">
                  {formatCompactCount(user.followingIds.length)}
                </span>
                <span className="text-zinc-400 text-sm">Mengikuti</span>
              </button>
              <button
                type="button"
                onClick={() => setFollowPage('followers')}
                className="flex items-baseline gap-1.5 hover:underline cursor-pointer"
              >
                <span className="font-display font-bold text-white tabular-nums">
                  {formatCompactCount(user.followersCount)}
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

            {/* Desktop Bio */}
            {user.bio ? (
              <p className="mt-3 max-w-xl text-sm text-zinc-300 leading-relaxed">{user.bio}</p>
            ) : (
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="mt-3 text-xs text-zinc-400 hover:text-white transition-colors cursor-pointer"
              >
                + Tambah bio profil
              </button>
            )}
          </div>
        </div>

        {/* TikTok-Style Content Tabs Bar: Video | Foto | Video Privat */}
        <div
          className="grid grid-cols-3 md:flex md:items-center md:gap-8 border-b border-white/[0.08]"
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
            <Grid3X3 className="w-4 h-4 shrink-0" />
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
            <ImageIcon className="w-4 h-4 shrink-0" />
            <span>Foto</span>
            <span className="text-[11px] font-mono tabular-nums text-zinc-400">
              ({photoPosts.length})
            </span>
            {activeTab === 'photos' && (
              <span className="absolute bottom-0 inset-x-4 md:inset-x-0 h-[2px] bg-[#232734]" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'private'}
            onClick={() => setActiveTab('private')}
            className={`relative h-11 md:px-2 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'private' ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Lock className="w-4 h-4 shrink-0" />
            <span>Video Privat</span>
            <span className="text-[11px] font-mono tabular-nums text-zinc-400">
              ({privateVideoPosts.length})
            </span>
            {activeTab === 'private' && (
              <span className="absolute bottom-0 inset-x-4 md:inset-x-0 h-[2px] bg-[#232734]" />
            )}
          </button>
        </div>

        {/* Tab Body */}
        <div className="pt-[2px] md:pt-4">
          {loading ? (
            <p className="py-14 text-center text-sm text-zinc-400">Memuat konten...</p>
          ) : activeTab === 'videos' ? (
            videoPosts.length === 0 ? (
              <div className="py-16 px-4 text-center space-y-3">
                <div className="mx-auto w-14 h-14 rounded-full bg-[#13151C] border border-white/[0.08] flex items-center justify-center text-zinc-500">
                  <Grid3X3 className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-zinc-100">
                  Belum ada video yang diposting
                </p>
                <p className="text-xs text-zinc-400 max-w-xs mx-auto">
                  Unggah video publik agar bisa dilihat semua orang di Beranda dan profil Anda.
                </p>
                <button
                  type="button"
                  onClick={() => onOpenCreate('video', false)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#FF3358] hover:bg-[#E6274A] text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Unggah Video</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-3 md:grid-cols-4 gap-[2px] sm:gap-1.5">
                {videoPosts.map((vid) => (
                  <div
                    key={vid.id}
                    className="group relative aspect-[3/4] overflow-hidden bg-[#222633]"
                  >
                    <button
                      type="button"
                      onClick={() => (onSelectRoom ? onSelectRoom(vid) : onSelectPost(vid.id))}
                      className="w-full h-full block cursor-pointer"
                    >
                      <VideoThumbnail
                        video={vid}
                        authToken={authToken}
                        canSaveCover={vid.hostId === user.id}
                      />
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 to-transparent" />
                      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] font-semibold text-white font-mono tabular-nums">
                        <span className="flex items-center gap-1 drop-shadow">
                          <Play className="w-3 h-3 fill-white" />
                          <span>{formatCompactCount(vid.viewersCount)}</span>
                        </span>
                        <span className="flex items-center gap-1 drop-shadow">
                          <Heart className="w-3 h-3" />
                          <span>{formatCompactCount(vid.likesCount)}</span>
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteVideo(vid.id)}
                      aria-label="Hapus video"
                      className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/70 text-zinc-200 hover:bg-[#FF3358] hover:text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )
          ) : activeTab === 'photos' ? (
            photoPosts.length === 0 ? (
              <div className="py-16 px-4 text-center space-y-3">
                <div className="mx-auto w-14 h-14 rounded-full bg-[#13151C] border border-white/[0.08] flex items-center justify-center text-zinc-500">
                  <ImageIcon className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-zinc-100">
                  Belum ada foto yang diposting
                </p>
                <p className="text-xs text-zinc-400 max-w-xs mx-auto">
                  Unggah foto agar tampil publik di Beranda dan saat orang mengunjungi profil Anda.
                </p>
                <button
                  type="button"
                  onClick={() => onOpenCreate('photo', false)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#FF3358] hover:bg-[#E6274A] text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Unggah Foto</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-3 md:grid-cols-4 gap-[2px] sm:gap-1.5">
                {photoPosts.map((photo) => (
                  <div
                    key={photo.id}
                    className="group relative aspect-[3/4] overflow-hidden bg-[#222633]"
                  >
                    <button
                      type="button"
                      onClick={() => (onSelectRoom ? onSelectRoom(photo) : onSelectPost(photo.id))}
                      className="w-full h-full block cursor-pointer"
                    >
                      <img
                        src={photo.imageUrl || photo.coverImage}
                        alt={photo.title}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 to-transparent" />
                      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] font-semibold text-white font-mono tabular-nums">
                        <span className="flex items-center gap-1 drop-shadow">
                          <ImageIcon className="w-3 h-3" />
                          <span>{formatCompactCount(photo.viewersCount)}</span>
                        </span>
                        <span className="flex items-center gap-1 drop-shadow">
                          <Heart className="w-3 h-3" />
                          <span>{formatCompactCount(photo.likesCount)}</span>
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteVideo(photo.id)}
                      aria-label="Hapus foto"
                      className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/70 text-zinc-200 hover:bg-[#FF3358] hover:text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )
          ) : privateVideoPosts.length === 0 ? (
            <div className="py-16 px-4 text-center space-y-3">
              <div className="mx-auto w-14 h-14 rounded-full bg-[#13151C] border border-white/[0.08] flex items-center justify-center text-zinc-500">
                <Lock className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-zinc-100">
                Belum ada video privat
              </p>
              <p className="text-xs text-zinc-400 max-w-xs mx-auto">
                Video privat hanya terlihat di akun Anda sendiri dan tidak tampil bagi orang lain.
              </p>
              <button
                type="button"
                onClick={() => onOpenCreate('video', true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#232734] hover:bg-[#232734] text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>Unggah Video Privat</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-3 md:grid-cols-4 gap-[2px] sm:gap-1.5">
              {privateVideoPosts.map((vid) => (
                <div
                  key={vid.id}
                  className="group relative aspect-[3/4] overflow-hidden bg-[#222633]"
                >
                  <button
                    type="button"
                    onClick={() => (onSelectRoom ? onSelectRoom(vid) : onSelectPost(vid.id))}
                    className="w-full h-full block cursor-pointer"
                  >
                    <VideoThumbnail
                      video={vid}
                      authToken={authToken}
                      canSaveCover={vid.hostId === user.id}
                    />
                    <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/70 text-[9px] font-bold text-white uppercase">
                      <Lock className="w-2.5 h-2.5" />
                      Privat
                    </span>
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 to-transparent" />
                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] font-semibold text-white font-mono tabular-nums">
                      <span className="flex items-center gap-1 drop-shadow">
                        <Play className="w-3 h-3 fill-white" />
                        <span>{formatCompactCount(vid.viewersCount)}</span>
                      </span>
                      <span className="flex items-center gap-1 drop-shadow">
                        <Heart className="w-3 h-3" />
                        <span>{formatCompactCount(vid.likesCount)}</span>
                      </span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteVideo(vid.id)}
                    aria-label="Hapus video privat"
                    className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/70 text-zinc-200 hover:bg-[#FF3358] hover:text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ProfileModal
        isOpen={editOpen}
        user={user}
        authToken={authToken}
        onClose={() => setEditOpen(false)}
        onUserUpdated={onUserUpdated}
        onOpenGoLive={() => onOpenCreate('live')}
        onLogout={onLogout}
      />

      <ProfileMenuSheet
        isOpen={menuOpen}
        user={user}
        authToken={authToken}
        posts={posts}
        totalLikes={totalLikes}
        onClose={() => setMenuOpen(false)}
        onUserUpdated={onUserUpdated}
        onOpenCreate={onOpenCreate}
        onSelectPost={onSelectPost}
        onOpenEvents={() => openEvents('events')}
        onOpenWithdrawalHistory={() => openEvents('history')}
        onLogout={onLogout}
      />

      <EventSheet
        isOpen={eventsOpen}
        initialPage={eventsInitialPage}
        onPageChange={(nextPage) => setEventsInitialPage(nextPage)}
        user={user}
        authToken={authToken}
        onClose={() => closeEvents()}
        onUserUpdated={onUserUpdated}
        onOpenCreate={(tab) => {
          closeEvents();
          onOpenCreate(tab);
        }}
        onGoHome={() => {
          closeEvents();
          onGoHome?.();
        }}
      />
    </section>
  );
}
