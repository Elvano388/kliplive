import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  BadgeCheck,
  Crown,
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
import { MIN_APPROVED_TOPUP_COINS, type LiveRoom, type PublicUser } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { EventSheet } from './EventSheet.tsx';
import { FollowListPage } from './FollowListPage.tsx';
import { GoldenPBadge } from './GoldenPBadge.tsx';
import { ProfileMenuSheet } from './ProfileMenuSheet.tsx';
import { ProfileModal } from './ProfileModal.tsx';
import { ProfilePostViewer } from './ProfilePostViewer.tsx';
import { useBackButton } from '../lib/useBackButton.ts';

interface ProfileViewProps {
  user: PublicUser;
  authToken: string | null;
  rooms: LiveRoom[];
  openMenuRequest?: { page: 'menu' | 'topup'; nonce: number } | null;
  onOpenMenuRequestHandled?: () => void;
  onUserUpdated: (user: PublicUser) => void;
  onSelectPost: (roomId: string) => void;
  onSelectRoom?: (room: LiveRoom) => void;
  onLikePost?: (roomId: string) => void;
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
          <Play className="w-6 h-6 text-white/40 fill-white/15" />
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
  rooms,
  openMenuRequest,
  onOpenMenuRequestHandled,
  onUserUpdated,
  onSelectPost,
  onSelectRoom,
  onLikePost,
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
  const [openPostId, setOpenPostId] = useState<string | null>(() => {
    try {
      const saved = window.localStorage.getItem('kliplive_profile_open_post');
      return saved || null;
    } catch {
      return null;
    }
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
  const [restoreSavedMenuPage, setRestoreSavedMenuPage] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('kliplive_profile_menu') === '1';
    } catch {
      return false;
    }
  });
  const [menuInitialPage, setMenuInitialPage] = useState<'menu' | 'topup'>('menu');

  useEffect(() => {
    if (!openMenuRequest) return;
    setRestoreSavedMenuPage(false);
    setMenuInitialPage(openMenuRequest.page);
    setMenuOpen(true);
    onOpenMenuRequestHandled?.();
  }, [openMenuRequest, onOpenMenuRequestHandled]);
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
      if (openPostId) window.localStorage.setItem('kliplive_profile_open_post', openPostId);
      else window.localStorage.removeItem('kliplive_profile_open_post');
    } catch {
      // Ignore storage failures
    }
  }, [openPostId]);

  useEffect(() => {
    if (!loading && openPostId && !posts.some((p) => p.id === openPostId)) {
      setOpenPostId(null);
    }
  }, [loading, openPostId, posts]);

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
      if (menuOpen) {
        window.localStorage.setItem('kliplive_profile_menu', '1');
      } else {
        window.localStorage.removeItem('kliplive_profile_menu');
        window.localStorage.removeItem('kliplive_profile_menu_page');
        window.localStorage.removeItem('kliplive_profile_menu_history');
        window.localStorage.removeItem('kliplive_profile_topup_pkg');
      }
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
  const shownPosts =
    activeTab === 'videos'
      ? videoPosts
      : activeTab === 'photos'
        ? photoPosts
        : privateVideoPosts;
  const activeLiveRoom =
    rooms.find(
      (r) => r.isLive && r.kind !== 'video' && r.kind !== 'photo' && r.hostId === user.id
    ) ?? null;
  const viewerProfile: PublicUser = {
    ...user,
    isVip: Boolean(user.isVip || Math.max(0, Math.floor(user.approvedTopUpCoins ?? 0)) >= MIN_APPROVED_TOPUP_COINS),
  };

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
    <section className="flex-1 min-h-0 overflow-y-auto kl-page-bg">
      {/* Mobile TikTok Top Profile Bar */}
      <div className="md:hidden sticky top-0 z-20 h-11 px-3 kl-chrome-bg border-b border-slate-400/45 grid grid-cols-[1fr_auto_1fr] items-center">
        <div className="flex items-center gap-0.5 justify-self-start">
          <button
            type="button"
            onClick={() => onOpenCreate('video')}
            aria-label="Buat postingan atau live"
            className="w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-900 cursor-pointer"
          >
            <Pencil className="w-[18px] h-[18px]" />
          </button>
          <button
            type="button"
            onClick={() => openEvents('events')}
            aria-label="Event dan Saldo"
            title="Event & Saldo"
            className="w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
          >
            <GoldenPBadge size="sm" />
          </button>
        </div>

        <div className="flex items-center gap-1 min-w-0 justify-self-center">
          <h1 className="font-display text-[15px] font-bold text-slate-900 truncate">
            {user.displayName}
          </h1>
          {user.isVerified && <BadgeCheck className="w-4 h-4 text-[#38BDF8] shrink-0" />}
        </div>

        <button
          type="button"
          onClick={() => {
            setRestoreSavedMenuPage(false);
            setMenuInitialPage('menu');
            setMenuOpen(true);
          }}
          aria-label="Menu profil"
          title="Menu"
          className="justify-self-end w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-700 hover:text-slate-900 cursor-pointer"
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
            {(() => {
              const activeLiveRoom =
                rooms.find(
                  (r) =>
                    r.isLive &&
                    r.kind !== 'video' &&
                    r.kind !== 'photo' &&
                    r.hostId === user.id
                ) ?? null;
              return activeLiveRoom ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      onSelectRoom ? onSelectRoom(activeLiveRoom) : onSelectPost(activeLiveRoom.id)
                    }
                    aria-label="Kembali ke siaran langsung Anda"
                    className="block rounded-full ring-[2.5px] ring-[#FF3358] ring-offset-2 ring-offset-[#E3ECF4] cursor-pointer active:scale-95 transition-transform"
                  >
                    <Avatar
                      name={user.displayName}
                      color={user.avatarColor}
                      src={user.avatarUrl}
                      size="xl"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onSelectRoom ? onSelectRoom(activeLiveRoom) : onSelectPost(activeLiveRoom.id)
                    }
                    className="absolute -top-2 left-1/2 -translate-x-1/2 px-2 py-[2px] rounded-[5px] bg-[#FF3358] hover:bg-[#E6274A] text-white text-[9px] font-extrabold uppercase leading-none tracking-wider border border-white shadow-md whitespace-nowrap cursor-pointer active:scale-95 transition-transform"
                  >
                    LIVE
                  </button>
                </>
              ) : (
                <Avatar
                  name={user.displayName}
                  color={user.avatarColor}
                  src={user.avatarUrl}
                  size="xl"
                />
              );
            })()}
            <button
              type="button"
              onClick={triggerAvatarPicker}
              disabled={avatarUploading}
              aria-label="Ganti foto profil"
              title="Ganti foto profil"
              className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[#FF3358] hover:bg-[#E6274A] disabled:opacity-75 border-[2.5px] border-white text-white flex items-center justify-center shadow cursor-pointer transition-colors"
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
                avatarFeedback.type === 'success' ? 'text-emerald-700' : 'text-rose-600'
              }`}
            >
              {avatarFeedback.message}
            </p>
          )}

          {(() => {
            const approvedTopUp = Math.max(0, Math.floor(user.approvedTopUpCoins ?? 0));
            const isVip = Boolean(user.isVip || approvedTopUp >= MIN_APPROVED_TOPUP_COINS);
            const openTopUp = () => {
              setRestoreSavedMenuPage(false);
              setMenuInitialPage('topup');
              setMenuOpen(true);
            };
            return (
              <div className="mt-2.5 flex flex-col items-center gap-1.5">
                <div className="flex items-center justify-center gap-1.5">
                  <p className="text-[15px] font-semibold text-slate-900">@{user.username}</p>
                  {user.isVerified && (
                    <BadgeCheck className="w-4 h-4 text-[#38BDF8] shrink-0" />
                  )}
                  {isVip && (
                    <span className="inline-flex items-center gap-1 pl-0.5 pr-2 py-0.5 rounded-full bg-gradient-to-r from-[#D97706] via-[#F59E0B] to-[#EAB308] text-[#2A1400] text-[10px] font-extrabold uppercase tracking-[0.08em] border border-amber-200/80 shadow-[0_2px_8px_rgba(245,158,11,0.35)]">
                      <span className="w-3.5 h-3.5 rounded-full bg-[#3B1E00] flex items-center justify-center shrink-0">
                        <Crown className="w-2.5 h-2.5 text-[#FDE047]" strokeWidth={2.5} />
                      </span>
                      <span>VIP</span>
                    </span>
                  )}
                </div>
                {isVip ? (
                  <button
                    type="button"
                    onClick={openTopUp}
                    className="inline-flex items-center gap-1.5 pl-1 pr-3 py-1 rounded-full bg-gradient-to-r from-[#F59E0B] via-[#FBBF24] to-[#EAB308] hover:from-[#D97706] hover:to-[#CA8A04] border border-amber-200/90 text-[11px] font-extrabold tracking-[0.04em] text-[#2A1400] shadow-[0_3px_12px_rgba(245,158,11,0.35)] active:scale-95 transition-all cursor-pointer"
                  >
                    <span className="w-4 h-4 rounded-full bg-[#3B1E00] flex items-center justify-center shadow-sm shrink-0">
                      <Crown className="w-2.5 h-2.5 text-[#FDE047]" strokeWidth={2.5} />
                    </span>
                    <span>Member VIP Aktif</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={openTopUp}
                    className="group inline-flex items-center gap-1.5 pl-1 pr-3 py-1 rounded-full bg-gradient-to-r from-slate-200 via-slate-50 to-slate-200 hover:from-amber-100 hover:via-amber-50 hover:to-amber-100 border border-slate-300/90 hover:border-amber-300 text-[11px] font-extrabold tracking-[0.08em] text-slate-700 hover:text-amber-900 shadow-[0_2px_8px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.9)] active:scale-95 transition-all cursor-pointer"
                  >
                    <span className="w-4 h-4 rounded-full bg-gradient-to-br from-slate-500 to-slate-700 group-hover:from-amber-500 group-hover:to-amber-700 flex items-center justify-center shadow-sm transition-colors shrink-0">
                      <Crown className="w-2.5 h-2.5 text-white" strokeWidth={2.5} />
                    </span>
                    <span>VIP 0</span>
                  </button>
                )}
              </div>
            );
          })()}

          {/* 3-Column Stats Row with Hairline Dividers */}
          <div className="mt-4 w-full max-w-[300px] grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center">
            <button
              type="button"
              onClick={() => setFollowPage('following')}
              className="py-1 cursor-pointer"
            >
              <div className="font-display text-[17px] font-bold tabular-nums text-slate-900 leading-tight">
                {formatCompactCount(user.followingIds.length)}
              </div>
              <div className="mt-0.5 text-[12px] text-slate-500">Mengikuti</div>
            </button>
            <div className="w-px h-5 bg-slate-500/70" aria-hidden="true" />
            <button
              type="button"
              onClick={() => setFollowPage('followers')}
              className="py-1 cursor-pointer"
            >
              <div className="font-display text-[17px] font-bold tabular-nums text-slate-900 leading-tight">
                {formatCompactCount(user.followersCount)}
              </div>
              <div className="mt-0.5 text-[12px] text-slate-500">Pengikut</div>
            </button>
            <div className="w-px h-5 bg-slate-500/70" aria-hidden="true" />
            <div className="py-1">
              <div className="font-display text-[17px] font-bold tabular-nums text-slate-900 leading-tight">
                {formatCompactCount(totalLikes)}
              </div>
              <div className="mt-0.5 text-[12px] text-slate-500">Suka</div>
            </div>
          </div>

          {/* TikTok Mobile Light Action Buttons */}
          <div className="mt-4 flex items-center justify-center gap-1.5">
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="h-10 px-5 rounded-xl bg-white/85 hover:bg-white border border-slate-300/55 text-[13px] font-semibold text-slate-900 whitespace-nowrap transition-colors shadow-sm cursor-pointer"
            >
              Edit profil
            </button>
            <button
              type="button"
              onClick={handleShareProfile}
              className="h-10 px-5 rounded-xl bg-white/85 hover:bg-white border border-slate-300/55 text-[13px] font-semibold text-slate-900 whitespace-nowrap transition-colors shadow-sm cursor-pointer"
            >
              {copied ? 'Tautan disalin' : 'Bagikan profil'}
            </button>
          </div>

          {/* Bio */}
          {user.bio ? (
            <p className="mt-3.5 max-w-xs text-[13px] text-slate-700 leading-relaxed">{user.bio}</p>
          ) : (
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="mt-3 px-3 py-1 rounded bg-white hover:bg-slate-100 border border-slate-200 text-xs text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
            >
              + Tambah bio
            </button>
          )}
        </div>

        {/* Desktop TikTok Web Horizontal Profile Header */}
        <div className="hidden md:flex items-start gap-6 pb-6">
          {(() => {
            const activeLiveRoom =
              rooms.find(
                (r) =>
                  r.isLive &&
                  r.kind !== 'video' &&
                  r.kind !== 'photo' &&
                  r.hostId === user.id
              ) ?? null;
            return activeLiveRoom ? (
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onSelectRoom ? onSelectRoom(activeLiveRoom) : onSelectPost(activeLiveRoom.id)
                  }
                  aria-label="Kembali ke siaran langsung Anda"
                  className="block rounded-full ring-[3px] ring-[#FF3358] ring-offset-[3px] ring-offset-[#E3ECF4] cursor-pointer hover:scale-[1.02] active:scale-95 transition-transform"
                >
                  <Avatar
                    name={user.displayName}
                    color={user.avatarColor}
                    src={user.avatarUrl}
                    size="2xl"
                  />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSelectRoom ? onSelectRoom(activeLiveRoom) : onSelectPost(activeLiveRoom.id)
                  }
                  className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 px-2.5 py-[3px] rounded-[5px] bg-[#FF3358] hover:bg-[#E6274A] text-white text-[10px] font-extrabold uppercase leading-none tracking-wider border-2 border-white shadow-md whitespace-nowrap cursor-pointer active:scale-95 transition-transform"
                >
                  LIVE
                </button>
              </div>
            ) : (
              <Avatar
                name={user.displayName}
                color={user.avatarColor}
                src={user.avatarUrl}
                size="2xl"
              />
            );
          })()}

          <div className="flex-1 min-w-0">
            {(() => {
              const approvedTopUp = Math.max(0, Math.floor(user.approvedTopUpCoins ?? 0));
              const isVip = Boolean(user.isVip || approvedTopUp >= MIN_APPROVED_TOPUP_COINS);
              const openTopUp = () => {
                setRestoreSavedMenuPage(false);
                setMenuInitialPage('topup');
                setMenuOpen(true);
              };
              return (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="font-display text-2xl font-extrabold text-slate-900 tracking-tight truncate">
                      @{user.username}
                    </h1>
                    {user.isVerified && <BadgeCheck className="w-5 h-5 text-[#38BDF8] shrink-0" />}
                    {isVip ? (
                      <button
                        type="button"
                        onClick={openTopUp}
                        className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#F59E0B] via-[#FBBF24] to-[#EAB308] hover:from-[#D97706] hover:to-[#CA8A04] border border-amber-200/90 text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#2A1400] shadow-[0_2px_10px_rgba(245,158,11,0.35)] active:scale-95 transition-all cursor-pointer"
                      >
                        <span className="w-4 h-4 rounded-full bg-[#3B1E00] flex items-center justify-center shadow-sm shrink-0">
                          <Crown className="w-2.5 h-2.5 text-[#FDE047]" strokeWidth={2.5} />
                        </span>
                        <span>VIP</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={openTopUp}
                        className="group inline-flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full bg-gradient-to-r from-slate-200 via-slate-50 to-slate-200 hover:from-amber-100 hover:via-amber-50 hover:to-amber-100 border border-slate-300/90 hover:border-amber-300 text-[11px] font-extrabold tracking-[0.08em] text-slate-700 hover:text-amber-900 shadow-[0_2px_8px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.9)] active:scale-95 transition-all cursor-pointer"
                      >
                        <span className="w-4 h-4 rounded-full bg-gradient-to-br from-slate-500 to-slate-700 group-hover:from-amber-500 group-hover:to-amber-700 flex items-center justify-center shadow-sm transition-colors shrink-0">
                          <Crown className="w-2.5 h-2.5 text-white" strokeWidth={2.5} />
                        </span>
                        <span>VIP 0</span>
                      </button>
                    )}
                  </div>
                  <p className="mt-0.5 text-[15px] font-semibold text-slate-500">
                    {user.displayName}
                  </p>
                </>
              );
            })()}

            {/* Desktop Action Row */}
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="h-9 px-4 rounded-xl bg-white/85 hover:bg-white border border-slate-300/55 text-sm font-semibold text-slate-900 flex items-center gap-2 whitespace-nowrap transition-colors shadow-sm cursor-pointer"
              >
                <Edit3 className="w-4 h-4" />
                <span>Edit profil</span>
              </button>
              <button
                type="button"
                onClick={handleShareProfile}
                className="h-9 px-4 rounded-xl bg-white/85 hover:bg-white border border-slate-300/55 text-sm font-semibold text-slate-900 flex items-center gap-2 whitespace-nowrap transition-colors shadow-sm cursor-pointer"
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
                className="h-9 px-3.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/30 text-sm font-semibold text-amber-800 flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
              >
                <GoldenPBadge size="xs" />
                <span>Event</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setRestoreSavedMenuPage(false);
                  setMenuInitialPage('menu');
                  setMenuOpen(true);
                }}
                aria-label="Menu profil"
                title="Menu"
                className="h-9 w-9 rounded-xl bg-white/85 hover:bg-white border border-slate-300/55 text-slate-700 hover:text-slate-900 flex items-center justify-center transition-colors shadow-sm cursor-pointer"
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
                <span className="font-display font-bold text-slate-900 tabular-nums">
                  {formatCompactCount(user.followingIds.length)}
                </span>
                <span className="text-slate-500 text-sm">Mengikuti</span>
              </button>
              <button
                type="button"
                onClick={() => setFollowPage('followers')}
                className="flex items-baseline gap-1.5 hover:underline cursor-pointer"
              >
                <span className="font-display font-bold text-slate-900 tabular-nums">
                  {formatCompactCount(user.followersCount)}
                </span>
                <span className="text-slate-500 text-sm">Pengikut</span>
              </button>
              <div className="flex items-baseline gap-1.5">
                <span className="font-display font-bold text-slate-900 tabular-nums">
                  {formatCompactCount(totalLikes)}
                </span>
                <span className="text-slate-500 text-sm">Suka</span>
              </div>
            </div>

            {/* Desktop Bio */}
            {user.bio ? (
              <p className="mt-3 max-w-xl text-sm text-slate-700 leading-relaxed">{user.bio}</p>
            ) : (
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="mt-3 text-xs text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
              >
                + Tambah bio profil
              </button>
            )}
          </div>
        </div>

        {/* TikTok-Style Content Tabs Bar: Video | Foto | Video Privat */}
        <div
          className="grid grid-cols-3 md:flex md:items-center md:gap-8 border-t border-b border-slate-400/55"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'videos'}
            onClick={() => setActiveTab('videos')}
            className={`relative h-11 md:px-2 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'videos' ? 'text-slate-900' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <Grid3X3 className="w-4 h-4 shrink-0" />
            <span>Video</span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              ({videoPosts.length})
            </span>
            {activeTab === 'videos' && (
              <span className="absolute bottom-0 inset-x-4 md:inset-x-0 h-[2.5px] rounded-full bg-slate-900" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'photos'}
            onClick={() => setActiveTab('photos')}
            className={`relative h-11 md:px-2 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'photos' ? 'text-slate-900' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <ImageIcon className="w-4 h-4 shrink-0" />
            <span>Foto</span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              ({photoPosts.length})
            </span>
            {activeTab === 'photos' && (
              <span className="absolute bottom-0 inset-x-4 md:inset-x-0 h-[2.5px] rounded-full bg-slate-900" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'private'}
            onClick={() => setActiveTab('private')}
            className={`relative h-11 md:px-2 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'private' ? 'text-slate-900' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <Lock className="w-4 h-4 shrink-0" />
            <span>Video Privat</span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              ({privateVideoPosts.length})
            </span>
            {activeTab === 'private' && (
              <span className="absolute bottom-0 inset-x-4 md:inset-x-0 h-[2.5px] rounded-full bg-slate-900" />
            )}
          </button>
        </div>

        {/* Tab Body */}
        <div className="pt-[2px] md:pt-4">
          {loading ? (
            <p className="py-14 text-center text-sm text-slate-500">Memuat konten...</p>
          ) : activeTab === 'videos' ? (
            videoPosts.length === 0 ? (
              <div className="py-16 px-4 text-center space-y-3">
                <div className="mx-auto w-14 h-14 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-400">
                  <Grid3X3 className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-slate-900">
                  Belum ada video yang diposting
                </p>
                <p className="text-xs text-slate-500 max-w-xs mx-auto">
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
                    className="group relative aspect-[3/4] overflow-hidden bg-slate-100"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenPostId(vid.id)}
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
                      className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/70 text-white hover:bg-[#FF3358] flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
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
                <div className="mx-auto w-14 h-14 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-400">
                  <ImageIcon className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-slate-900">
                  Belum ada foto yang diposting
                </p>
                <p className="text-xs text-slate-500 max-w-xs mx-auto">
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
                    className="group relative aspect-[3/4] overflow-hidden bg-slate-100"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenPostId(photo.id)}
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
                      className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/70 text-white hover:bg-[#FF3358] flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )
          ) : privateVideoPosts.length === 0 ? (
            <div className="py-16 px-4 text-center space-y-3">
              <div className="mx-auto w-14 h-14 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-400">
                <Lock className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-slate-900">
                Belum ada video privat
              </p>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                Video privat hanya terlihat di akun Anda sendiri dan tidak tampil bagi orang lain.
              </p>
              <button
                type="button"
                onClick={() => onOpenCreate('video', true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-900 transition-colors cursor-pointer"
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
                  className="group relative aspect-[3/4] overflow-hidden bg-slate-100"
                >
                  <button
                    type="button"
                    onClick={() => setOpenPostId(vid.id)}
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
                    className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/70 text-white hover:bg-[#FF3358] flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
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
        initialPage={menuInitialPage}
        restoreSavedPage={restoreSavedMenuPage}
        user={user}
        authToken={authToken}
        posts={posts}
        totalLikes={totalLikes}
        onClose={() => {
          setMenuOpen(false);
          setMenuInitialPage('menu');
          setRestoreSavedMenuPage(false);
        }}
        onUserUpdated={onUserUpdated}
        onOpenCreate={onOpenCreate}
        onSelectPost={(roomId) => {
          const found = posts.find((p) => p.id === roomId);
          if (found && (found.kind === 'video' || found.kind === 'photo')) {
            setActiveTab(found.isPrivate ? 'private' : found.kind === 'photo' ? 'photos' : 'videos');
            setOpenPostId(found.id);
            return;
          }
          onSelectPost(roomId);
        }}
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

      {openPostId && shownPosts.length > 0 && (
        <ProfilePostViewer
          profile={viewerProfile}
          posts={shownPosts}
          initialPostId={openPostId}
          activeLiveRoom={activeLiveRoom}
          onClose={() => setOpenPostId(null)}
          onWatchLive={(liveRoom) => {
            setOpenPostId(null);
            if (onSelectRoom) onSelectRoom(liveRoom);
            else onSelectPost(liveRoom.id);
          }}
          onLikePost={(roomId) => {
            setPosts((prev) =>
              prev.map((p) => (p.id === roomId ? { ...p, likesCount: p.likesCount + 1 } : p))
            );
            setTotalLikes((prev) => prev + 1);
            onLikePost?.(roomId);
          }}
          onDeletePost={(roomId) => {
            void handleDeleteVideo(roomId);
          }}
          onActivePostChange={(nextId) => setOpenPostId(nextId)}
        />
      )}
    </section>
  );
}
