import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  ChevronDown,
  ChevronUp,
  Crown,
  Heart,
  Lock,
  Music,
  Play,
  Share2,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { LiveRoom, PublicUser } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { useBackButton } from '../lib/useBackButton.ts';

interface ProfilePostViewerProps {
  profile: PublicUser;
  posts: LiveRoom[];
  initialPostId: string;
  activeLiveRoom: LiveRoom | null;
  onClose: () => void;
  onWatchLive?: (room: LiveRoom) => void;
  onLikePost?: (roomId: string) => void;
  onDeletePost?: (roomId: string) => void;
  onActivePostChange?: (postId: string) => void;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

interface PostSlideProps {
  post: LiveRoom;
  profile: PublicUser;
  isActive: boolean;
  muted: boolean;
  activeLiveRoom: LiveRoom | null;
  onToggleMute: () => void;
  onLike: (roomId: string) => void;
  onDelete?: (roomId: string) => void;
  onWatchLive?: (room: LiveRoom) => void;
}

function PostSlide({
  post,
  profile,
  isActive,
  muted,
  activeLiveRoom,
  onToggleMute,
  onLike,
  onDelete,
  onWatchLive,
}: PostSlideProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [copied, setCopied] = useState(false);
  const [likedFlash, setLikedFlash] = useState(false);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || post.kind !== 'video') return;
    if (isActive && !paused) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [isActive, paused, post.kind]);

  useEffect(() => {
    if (!isActive) {
      setPaused(false);
    }
  }, [isActive]);

  function handleVideoTap() {
    if (post.kind !== 'video') return;
    setPaused((prev) => !prev);
  }

  function handleLikeClick() {
    onLike(post.id);
    setLikedFlash(true);
    window.setTimeout(() => setLikedFlash(false), 320);
  }

  async function handleShare() {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/?user=${encodeURIComponent(profile.username)}&room=${encodeURIComponent(post.id)}`
      );
    } catch {
      // Ignore clipboard failures
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="relative w-full h-full flex items-center justify-center bg-black snap-start snap-always shrink-0 overflow-hidden">
      <div className="relative w-full h-full sm:w-auto sm:h-[calc(100%-24px)] sm:max-h-[820px] sm:aspect-[9/16] sm:rounded-2xl overflow-hidden bg-black shadow-2xl">
        {post.kind === 'photo' ? (
          <img
            src={post.imageUrl || post.coverImage}
            alt={post.title}
            className="w-full h-full object-contain bg-black select-none"
            draggable={false}
          />
        ) : (
          <video
            ref={videoRef}
            src={post.videoUrl ?? undefined}
            poster={post.coverImage && post.coverImage.includes('vcover_') ? post.coverImage : undefined}
            loop
            playsInline
            muted={muted}
            onClick={handleVideoTap}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (v.duration > 0) {
                setProgress((v.currentTime / v.duration) * 100);
              }
            }}
            className="w-full h-full object-cover cursor-pointer"
          />
        )}

        {/* Center pause indicator */}
        {post.kind === 'video' && paused && (
          <button
            type="button"
            onClick={handleVideoTap}
            aria-label="Lanjutkan video"
            className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center text-white cursor-pointer"
          >
            <Play className="w-8 h-8 fill-white ml-1" />
          </button>
        )}

        {/* Subtle bottom readability scrim */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />

        {/* Right-side TikTok action rail */}
        <div className="absolute right-3 bottom-6 z-20 flex flex-col items-center gap-4">
          <div className="relative mb-1">
            {activeLiveRoom && onWatchLive && (
              <button
                type="button"
                onClick={() => onWatchLive(activeLiveRoom)}
                aria-label={`Tonton siaran langsung @${profile.username}`}
                className="absolute -top-2 left-1/2 -translate-x-1/2 z-10 px-1.5 py-[2px] rounded-[4px] bg-[#FF3358] text-white text-[8px] font-extrabold uppercase leading-none tracking-wide border border-white/85 shadow-md whitespace-nowrap cursor-pointer active:scale-95 transition-transform"
              >
                LIVE
              </button>
            )}
            <div
              className={`rounded-full ${
                activeLiveRoom ? 'ring-2 ring-[#FF3358] ring-offset-1 ring-offset-black/70' : ''
              }`}
            >
              <Avatar
                name={profile.displayName}
                color={profile.avatarColor}
                src={profile.avatarUrl}
                size="md"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={handleLikeClick}
            aria-label="Suka"
            className="flex flex-col items-center gap-0.5 text-white cursor-pointer active:scale-90 transition-transform"
          >
            <Heart
              className={`w-8 h-8 text-[#FF3358] fill-[#FF3358] drop-shadow transition-transform ${
                likedFlash ? 'scale-125' : ''
              }`}
            />
            <span className="text-[11px] font-semibold font-mono tabular-nums drop-shadow">
              {formatCompactCount(post.likesCount)}
            </span>
          </button>

          {post.kind === 'video' && (
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Nyalakan suara' : 'Bisukan suara'}
              className="flex flex-col items-center gap-0.5 text-white cursor-pointer active:scale-90 transition-transform"
            >
              <span className="w-10 h-10 rounded-full bg-black/45 backdrop-blur-sm border border-white/20 flex items-center justify-center">
                {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleShare()}
            aria-label="Bagikan"
            className="flex flex-col items-center gap-0.5 text-white cursor-pointer active:scale-90 transition-transform"
          >
            <span className="w-10 h-10 rounded-full bg-black/45 backdrop-blur-sm border border-white/20 flex items-center justify-center">
              <Share2 className="w-5 h-5" />
            </span>
            <span className="text-[10px] font-semibold drop-shadow">
              {copied ? 'Disalin' : 'Bagikan'}
            </span>
          </button>

          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(post.id)}
              aria-label="Hapus postingan"
              className="flex flex-col items-center gap-0.5 text-white cursor-pointer active:scale-90 transition-transform"
            >
              <span className="w-10 h-10 rounded-full bg-black/45 hover:bg-[#FF3358]/90 backdrop-blur-sm border border-white/20 flex items-center justify-center transition-colors">
                <Trash2 className="w-4 h-4" />
              </span>
              <span className="text-[10px] font-semibold drop-shadow">Hapus</span>
            </button>
          )}
        </div>

        {/* Bottom creator & caption info */}
        <div className="absolute bottom-5 left-3.5 right-16 z-10 space-y-1.5 text-white">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-display text-[15px] font-bold drop-shadow">
              @{profile.username}
            </span>
            {profile.isVerified && <BadgeCheck className="w-4 h-4 text-[#38BDF8] shrink-0" />}
            {profile.isVip && (
              <span className="inline-flex items-center gap-1 px-1.5 py-[2px] rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EAB308] text-[#2A1400] text-[9px] font-extrabold uppercase tracking-wider shadow">
                <Crown className="w-2.5 h-2.5" strokeWidth={2.5} />
                <span>VIP</span>
              </span>
            )}
            {post.isPrivate && (
              <span className="inline-flex items-center gap-1 px-1.5 py-[2px] rounded bg-black/65 border border-white/25 text-white text-[9px] font-bold uppercase tracking-wider">
                <Lock className="w-2.5 h-2.5" />
                <span>Privat</span>
              </span>
            )}
          </div>
          {post.title && (
            <p className="text-[13px] text-white/95 leading-snug line-clamp-2 drop-shadow">
              {post.title}{' '}
              {post.category && (
                <span className="font-semibold text-white">#{post.category.toLowerCase()}</span>
              )}
            </p>
          )}
          <div className="flex items-center gap-1.5 text-xs text-white/90">
            <Music className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Suara asli - {profile.displayName}</span>
          </div>
        </div>

        {/* Bottom playback progress bar */}
        {post.kind === 'video' && (
          <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20 z-20">
            <div
              className="h-full bg-[#FF3358] transition-[width] duration-150"
              style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export function ProfilePostViewer({
  profile,
  posts,
  initialPostId,
  activeLiveRoom,
  onClose,
  onWatchLive,
  onLikePost,
  onDeletePost,
  onActivePostChange,
}: ProfilePostViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [muted, setMuted] = useState(false);
  const [localPosts, setLocalPosts] = useState<LiveRoom[]>(posts);
  const initialIndex = Math.max(
    0,
    posts.findIndex((p) => p.id === initialPostId)
  );
  const [activeIndex, setActiveIndex] = useState(initialIndex);

  useBackButton(true, onClose, 'profile-post-viewer');

  useEffect(() => {
    setLocalPosts(posts);
  }, [posts]);

  const hasJumpedInitialRef = useRef(false);

  // Jump cleanly to the tapped post on open (once)
  useEffect(() => {
    if (hasJumpedInitialRef.current) return;
    const el = containerRef.current;
    if (!el || posts.length === 0) return;
    hasJumpedInitialRef.current = true;
    const idx = Math.max(
      0,
      posts.findIndex((p) => p.id === initialPostId)
    );
    setActiveIndex(idx);
    el.scrollTop = idx * el.clientHeight;
  }, [initialPostId, posts]);

  // Track active slide on scroll
  function handleScroll() {
    const el = containerRef.current;
    if (!el || el.clientHeight <= 0) return;
    const idx = Math.round(el.scrollTop / el.clientHeight);
    const clamped = Math.max(0, Math.min(localPosts.length - 1, idx));
    if (clamped !== activeIndex) {
      setActiveIndex(clamped);
      const target = localPosts[clamped];
      if (target) onActivePostChange?.(target.id);
    }
  }

  function scrollToIndex(idx: number) {
    const el = containerRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(localPosts.length - 1, idx));
    el.scrollTo({ top: clamped * el.clientHeight, behavior: 'smooth' });
    setActiveIndex(clamped);
    const target = localPosts[clamped];
    if (target) onActivePostChange?.(target.id);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowDown') scrollToIndex(activeIndex + 1);
      if (e.key === 'ArrowUp') scrollToIndex(activeIndex - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function handleLike(roomId: string) {
    setLocalPosts((prev) =>
      prev.map((p) => (p.id === roomId ? { ...p, likesCount: p.likesCount + 1 } : p))
    );
    onLikePost?.(roomId);
  }

  if (localPosts.length === 0) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Postingan @${profile.username}`}
      className="fixed inset-0 z-50 bg-black flex flex-col overflow-hidden animate-fade-in"
    >
      {/* Top translucent back header */}
      <header className="absolute top-0 inset-x-0 z-30 h-14 px-3 sm:px-5 pt-[env(safe-area-inset-top)] flex items-center justify-between bg-gradient-to-b from-black/75 via-black/35 to-transparent pointer-events-none">
        <button
          type="button"
          onClick={onClose}
          aria-label="Kembali ke profil"
          className="pointer-events-auto h-9 pl-2 pr-3 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-sm border border-white/20 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>@{profile.username}</span>
        </button>

        <span className="px-2.5 py-1 rounded-full bg-black/45 backdrop-blur-sm border border-white/20 text-[11px] font-mono font-bold tabular-nums text-white">
          {activeIndex + 1} / {localPosts.length}
        </span>
      </header>

      {/* Desktop up/down step buttons */}
      {localPosts.length > 1 && (
        <div className="hidden sm:flex fixed right-6 top-1/2 -translate-y-1/2 z-30 flex-col gap-2.5">
          <button
            type="button"
            disabled={activeIndex <= 0}
            onClick={() => scrollToIndex(activeIndex - 1)}
            aria-label="Video sebelumnya"
            className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-30 border border-white/20 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer transition-colors"
          >
            <ChevronUp className="w-5 h-5" />
          </button>
          <button
            type="button"
            disabled={activeIndex >= localPosts.length - 1}
            onClick={() => scrollToIndex(activeIndex + 1)}
            aria-label="Video berikutnya"
            className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-30 border border-white/20 text-white flex items-center justify-center backdrop-blur-sm cursor-pointer transition-colors"
          >
            <ChevronDown className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Scoped vertical snap scroll — ONLY posts from this friend's profile */}
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="w-full h-full overflow-y-scroll snap-y snap-mandatory overscroll-y-contain"
        style={{ scrollbarWidth: 'none' }}
      >
        {localPosts.map((post, idx) => (
          <PostSlide
            key={post.id}
            post={post}
            profile={profile}
            isActive={idx === activeIndex}
            muted={muted}
            activeLiveRoom={activeLiveRoom}
            onToggleMute={() => setMuted((prev) => !prev)}
            onLike={handleLike}
            onDelete={
              onDeletePost
                ? (roomId) => {
                    const remaining = localPosts.filter((p) => p.id !== roomId);
                    onDeletePost(roomId);
                    if (remaining.length === 0) {
                      onClose();
                      return;
                    }
                    const nextIdx = Math.min(activeIndex, remaining.length - 1);
                    setActiveIndex(nextIdx);
                    const nextPost = remaining[nextIdx];
                    if (nextPost) onActivePostChange?.(nextPost.id);
                  }
                : undefined
            }
            onWatchLive={
              onWatchLive
                ? (liveRoom) => {
                    onClose();
                    onWatchLive(liveRoom);
                  }
                : undefined
            }
          />
        ))}
      </div>
    </div>
  );
}
