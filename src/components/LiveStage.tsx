import { useCallback, useEffect, useRef, useState, type TouchEvent, type WheelEvent } from 'react';
import {
  BadgeCheck,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  Eye,
  Gift,
  Heart,
  Loader2,
  Lock,
  MessageCircle,
  Mic,
  MicOff,
  MoreVertical,
  Music,
  Play,
  Plus,
  Radio,
  Send,
  Share2,
  StopCircle,
  SwitchCamera,
  Trash2,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { GiftItem, LiveComment, LiveRoom, PublicUser } from '../types.ts';
import { GIFT_CATALOG } from '../types.ts';
import { useBackButton } from '../lib/useBackButton.ts';
import { Avatar } from './Avatar.tsx';
import { GiftEmblem, LiveGiftSheet } from './LiveGiftSheet.tsx';

export interface FloatingHeart {
  id: string;
  driftX: number;
  color: string;
}

export type FeedModeTab = 'following' | 'foryou' | 'live';

export interface EndedLiveInfo {
  roomId: string;
  hostDisplayName: string;
  hostUsername: string;
  secondsLeft: number;
  hasOtherLive: boolean;
}

interface LiveStageProps {
  room: LiveRoom | null;
  feedTab: FeedModeTab;
  onSelectFeedTab: (tab: FeedModeTab) => void;
  currentUser: PublicUser | null;
  localStream: MediaStream | null;
  localFacingMode?: 'user' | 'environment';
  remoteStream: MediaStream | null;
  remoteFacingMode?: 'user' | 'environment';
  liveFrameUrl?: string | null;
  floatingHearts: FloatingHeart[];
  activeGiftBanner: LiveComment | null;
  commentsCount: number;
  recentMobileComments: LiveComment[];
  canGoPrev: boolean;
  canGoNext: boolean;
  onPrevRoom: () => void;
  onNextRoom: () => void;
  onSendLike: () => void;
  onSendGift: (giftId: GiftItem['id']) => void;
  onSendComment?: (text: string) => void;
  onToggleFollow: (hostId: string) => void;
  onOpenProfile?: (userId: string) => void;
  hostLiveRoomId?: string | null;
  onWatchHostLive?: (roomId: string) => void;
  onEndStream: (roomId: string) => void;
  onDeleteVideo?: (videoId: string) => Promise<{ ok: boolean; error?: string }>;
  onOpenChat: () => void;
  onOpenUpload?: () => void;
  isBroadcastingLocked?: boolean;
  micMuted?: boolean;
  cameraLoading?: boolean;
  cameraSwitching?: boolean;
  cameraError?: string | null;
  onRetryCamera?: () => void;
  onSwitchCamera?: () => void;
  onToggleMic?: () => void;
  onHostVideoElement?: (el: HTMLVideoElement | null) => void;
  viewerAudioMuted?: boolean;
  viewerAudioBlocked?: boolean;
  onToggleViewerAudio?: () => void;
  onUnlockViewerAudio?: () => void;
  nextVideoUrl?: string | null;
  giftErrorMessage?: string | null;
  endedLiveInfo?: EndedLiveInfo | null;
  onLeaveEndedLive?: () => void;
  isLiveLocked?: boolean;
  lockPriceCoins?: number;
  unlockingLive?: boolean;
  lockError?: string | null;
  onUnlockLive?: () => void;
  onOpenTopUp?: () => void;
  isRefreshingForYou?: boolean;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatDuration(startedAt: number, now: number): string {
  const diffSec = Math.max(0, Math.floor((now - startedAt) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function resolveGiftIdByName(name?: string): GiftItem['id'] {
  const match = GIFT_CATALOG.find((g) => g.name.toLowerCase() === (name ?? '').toLowerCase());
  return match?.id ?? 'rose';
}

export function LiveStage({
  room,
  feedTab,
  onSelectFeedTab,
  currentUser,
  localStream,
  localFacingMode = 'user',
  remoteStream,
  remoteFacingMode = 'user',
  liveFrameUrl = null,
  floatingHearts,
  activeGiftBanner,
  commentsCount,
  recentMobileComments,
  canGoPrev,
  canGoNext,
  onPrevRoom,
  onNextRoom,
  onSendLike,
  onSendGift,
  onSendComment,
  onToggleFollow,
  onOpenProfile,
  hostLiveRoomId = null,
  onWatchHostLive,
  onEndStream,
  onDeleteVideo,
  onOpenChat,
  onOpenUpload,
  isBroadcastingLocked = false,
  micMuted = false,
  cameraLoading = false,
  cameraSwitching = false,
  cameraError = null,
  onRetryCamera,
  onSwitchCamera,
  onToggleMic,
  onHostVideoElement,
  viewerAudioMuted = false,
  viewerAudioBlocked = false,
  onUnlockViewerAudio,
  nextVideoUrl = null,
  giftErrorMessage = null,
  endedLiveInfo = null,
  onLeaveEndedLive,
  isLiveLocked = false,
  lockPriceCoins = 0,
  unlockingLive = false,
  lockError = null,
  onUnlockLive,
  onOpenTopUp,
  isRefreshingForYou = false,
}: LiveStageProps) {
  const [now, setNow] = useState(() => Date.now());
  const [imageError, setImageError] = useState(false);
  const [showGiftMenu, setShowGiftMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingVideo, setDeletingVideo] = useState(false);

  useBackButton(isBroadcastingLocked, () => setConfirmEndOpen(true), 'live-broadcast');
  useBackButton(showGiftMenu, () => setShowGiftMenu(false), 'live-gift');
  useBackButton(showMoreMenu, () => setShowMoreMenu(false), 'live-more');
  useBackButton(confirmEndOpen, () => setConfirmEndOpen(false), 'live-end-confirm');
  useBackButton(
    confirmDeleteOpen,
    () => {
      if (!deletingVideo) setConfirmDeleteOpen(false);
    },
    'live-delete-confirm'
  );
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [videoMuted, setVideoMuted] = useState(false);
  const [videoPaused, setVideoPaused] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [tapHearts, setTapHearts] = useState<Array<{ id: string; x: number; y: number }>>([]);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [localTrackTick, setLocalTrackTick] = useState(0);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [slidePhase, setSlidePhase] = useState<'idle' | 'exit' | 'prep-enter' | 'enter'>('idle');
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const [liveDraft, setLiveDraft] = useState('');
  const [giftCombo, setGiftCombo] = useState<{ key: string; count: number; pulse: number }>({
    key: '',
    count: 1,
    pulse: 0,
  });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ambientVideoRef = useRef<HTMLVideoElement | null>(null);
  const uploadedVideoRef = useRef<HTMLVideoElement | null>(null);
  const liveCommentsScrollRef = useRef<HTMLDivElement | null>(null);
  const wheelLockRef = useRef<number>(0);
  const touchStartYRef = useRef<number | null>(null);
  const touchStartTimeRef = useRef<number>(0);
  const dragMovedRef = useRef<boolean>(false);
  const lastTapTimeRef = useRef<number>(0);
  const singleTapTimerRef = useRef<number | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const enterRafRef = useRef<number | null>(null);
  const isTransitioningRef = useRef<boolean>(false);
  const prevRoomIdRef = useRef<string | null>(room?.id ?? null);
  const lastGiftIdRef = useRef<string | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!localStream) return;
    const bump = () => setLocalTrackTick((t) => t + 1);
    const tracks = localStream.getVideoTracks();
    tracks.forEach((track) => {
      track.addEventListener('ended', bump);
      track.addEventListener('mute', bump);
      track.addEventListener('unmute', bump);
    });
    return () => {
      tracks.forEach((track) => {
        track.removeEventListener('ended', bump);
        track.removeEventListener('mute', bump);
        track.removeEventListener('unmute', bump);
      });
    };
  }, [localStream, localTrackTick]);

  const isHost = Boolean(room && currentUser && room.hostId === currentUser.id);
  const hasLiveLocalTrack = Boolean(
    localStream && localStream.getVideoTracks().some((t) => t.readyState === 'live')
  );
  const hasLiveRemoteTrack = Boolean(
    remoteStream && remoteStream.getVideoTracks().some((t) => t.readyState === 'live')
  );
  const isPhotoPost = Boolean(room?.kind === 'photo' && (room.imageUrl || room.coverImage));
  const isRealVideo = Boolean(room?.kind === 'video' && room.videoUrl);
  const isBotLiveVideo = Boolean(room?.isBotLive && !isLiveLocked && room.videoUrl);
  const showLocalVideo = Boolean(isHost && hasLiveLocalTrack && !isRealVideo && !isPhotoPost && !isBotLiveVideo);
  const showRemoteVideo = Boolean(
    !isHost && !isLiveLocked && hasLiveRemoteTrack && !isRealVideo && !isPhotoPost && !isBotLiveVideo
  );
  const isUploadedVideo = isRealVideo || isPhotoPost;
  const isHostCurrentlyLive = Boolean(isUploadedVideo && hostLiveRoomId);

  const activeMediaStream = showLocalVideo ? localStream : showRemoteVideo ? remoteStream : null;

  useEffect(() => {
    setImageError(false);
    setShowGiftMenu(false);
    setShowMoreMenu(false);
    setConfirmEndOpen(false);
    setConfirmDeleteOpen(false);
    setDeletingVideo(false);
    setDeleteError(null);
    setVideoPaused(false);
    setVideoProgress(0);
    setTapHearts([]);
    setPlaybackBlocked(false);

    const nextId = room?.id ?? null;
    if (prevRoomIdRef.current && nextId && prevRoomIdRef.current !== nextId) {
      if (!isTransitioningRef.current && !isBroadcastingLocked) {
        // Animate external switches (e.g. keyboard arrows or sidebar click)
        setSlidePhase('prep-enter');
        setDragOffsetY(0);
        if (enterRafRef.current) window.cancelAnimationFrame(enterRafRef.current);
        enterRafRef.current = window.requestAnimationFrame(() => {
          enterRafRef.current = window.requestAnimationFrame(() => {
            setSlidePhase('enter');
            if (transitionTimerRef.current) window.clearTimeout(transitionTimerRef.current);
            transitionTimerRef.current = window.setTimeout(() => {
              setSlidePhase('idle');
            }, 340);
          });
        });
      }
    }
    prevRoomIdRef.current = nextId;
  }, [room?.id, isBroadcastingLocked]);

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current) window.clearTimeout(transitionTimerRef.current);
      if (enterRafRef.current) window.cancelAnimationFrame(enterRafRef.current);
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!room) return;
    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [room]);

  useEffect(() => {
    if (!activeGiftBanner) {
      lastGiftIdRef.current = null;
      return;
    }
    if (lastGiftIdRef.current === activeGiftBanner.id) return;
    lastGiftIdRef.current = activeGiftBanner.id;
    const comboKey = `${activeGiftBanner.userId}_${activeGiftBanner.giftName ?? activeGiftBanner.text}`;
    setGiftCombo((prev) => ({
      key: comboKey,
      count: prev.key === comboKey ? prev.count + 1 : 1,
      pulse: prev.pulse + 1,
    }));
  }, [activeGiftBanner]);

  useEffect(() => {
    const el = liveCommentsScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [recentMobileComments, room?.id]);

  const tryPlayActiveVideo = (el: HTMLVideoElement, forceMuted: boolean) => {
    el.defaultMuted = forceMuted;
    el.muted = forceMuted;
    el.playsInline = true;
    el.setAttribute('playsinline', 'true');
    el.setAttribute('webkit-playsinline', 'true');
    el.setAttribute('autoplay', 'true');

    void el
      .play()
      .then(() => {
        setPlaybackBlocked(false);
      })
      .catch(() => {
        if (!forceMuted) {
          el.defaultMuted = true;
          el.muted = true;
          setVideoMuted(true);
          void el
            .play()
            .then(() => setPlaybackBlocked(false))
            .catch(() => setPlaybackBlocked(true));
        } else {
          setPlaybackBlocked(true);
        }
      });
  };

  useEffect(() => {
    const el = videoRef.current;
    const amb = ambientVideoRef.current;
    if (!el) {
      onHostVideoElement?.(null);
      return;
    }
    if (activeMediaStream) {
      if (el.srcObject !== activeMediaStream) {
        el.srcObject = activeMediaStream;
      }
      tryPlayActiveVideo(el, showLocalVideo ? true : videoMuted || viewerAudioMuted);
      if (amb) {
        if (amb.srcObject !== activeMediaStream) {
          amb.srcObject = activeMediaStream;
        }
        amb.defaultMuted = true;
        amb.muted = true;
        amb.playsInline = true;
        void amb.play().catch(() => {});
      }
      onHostVideoElement?.(showLocalVideo ? el : null);
    } else {
      el.srcObject = null;
      if (amb) amb.srcObject = null;
      onHostVideoElement?.(null);
      setPlaybackBlocked(false);
    }
    return () => {
      onHostVideoElement?.(null);
    };
  }, [activeMediaStream, showLocalVideo, videoMuted, viewerAudioMuted, onHostVideoElement]);

  function handleUploadedVideoTap(clientX: number, clientY: number, rect: DOMRect) {
    if (dragMovedRef.current) {
      dragMovedRef.current = false;
      return;
    }

    const nowTs = Date.now();
    const isDoubleTap = nowTs - lastTapTimeRef.current < 260;
    lastTapTimeRef.current = nowTs;

    if (isDoubleTap) {
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      if (!currentUser) {
        onSendLike();
        return;
      }
      const x = Math.max(32, Math.min(rect.width - 32, clientX - rect.left));
      const y = Math.max(48, Math.min(rect.height - 64, clientY - rect.top));
      const id = `tap_${nowTs}_${Math.random().toString(36).slice(2, 7)}`;
      setTapHearts((prev) => [...prev.slice(-6), { id, x, y }]);
      window.setTimeout(() => {
        setTapHearts((prev) => prev.filter((h) => h.id !== id));
      }, 750);
      onSendLike();
      return;
    }

    if (singleTapTimerRef.current) {
      window.clearTimeout(singleTapTimerRef.current);
    }
    singleTapTimerRef.current = window.setTimeout(() => {
      singleTapTimerRef.current = null;
      const el = uploadedVideoRef.current;
      if (!el) return;
      if (el.paused) {
        void el.play().catch(() => {});
        setVideoPaused(false);
      } else {
        el.pause();
        setVideoPaused(true);
      }
    }, 220);
  }

  const triggerRoomSlide = useCallback(
    (dir: 1 | -1) => {
      if (isBroadcastingLocked || isTransitioningRef.current) return;
      if (dir === 1 && !canGoNext) return;
      if (dir === -1 && !canGoPrev) return;

      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced) {
        if (dir === 1) onNextRoom();
        else onPrevRoom();
        return;
      }

      isTransitioningRef.current = true;
      setSlideDir(dir);
      setIsDragging(false);
      setDragOffsetY(0);
      setSlidePhase('exit');

      if (transitionTimerRef.current) window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = window.setTimeout(() => {
        if (dir === 1) onNextRoom();
        else onPrevRoom();

        setSlidePhase('prep-enter');
        if (enterRafRef.current) window.cancelAnimationFrame(enterRafRef.current);
        enterRafRef.current = window.requestAnimationFrame(() => {
          enterRafRef.current = window.requestAnimationFrame(() => {
            setSlidePhase('enter');
            transitionTimerRef.current = window.setTimeout(() => {
              setSlidePhase('idle');
              isTransitioningRef.current = false;
            }, 340);
          });
        });
      }, 175);
    },
    [isBroadcastingLocked, canGoNext, canGoPrev, onNextRoom, onPrevRoom]
  );

  function handleWheel(e: WheelEvent<HTMLElement>) {
    if (isBroadcastingLocked || isTransitioningRef.current) return;
    if (Math.abs(e.deltaY) < 24) return;
    const timestamp = Date.now();
    if (timestamp - wheelLockRef.current < 520) return;
    wheelLockRef.current = timestamp;
    if (e.deltaY > 0 && canGoNext) {
      triggerRoomSlide(1);
    } else if (e.deltaY < 0 && canGoPrev) {
      triggerRoomSlide(-1);
    } else {
      // Subtle edge bounce when trying to scroll past first/last item
      const bounce = e.deltaY > 0 ? -28 : 28;
      setIsDragging(false);
      setDragOffsetY(bounce);
      if (transitionTimerRef.current) window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = window.setTimeout(() => {
        setDragOffsetY(0);
      }, 140);
    }
  }

  function handleTouchStart(e: TouchEvent<HTMLDivElement>) {
    if (isBroadcastingLocked || isTransitioningRef.current) return;
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
    touchStartTimeRef.current = Date.now();
    dragMovedRef.current = false;
    setIsDragging(true);
  }

  function handleTouchMove(e: TouchEvent<HTMLDivElement>) {
    if (isBroadcastingLocked || isTransitioningRef.current) return;
    if (touchStartYRef.current === null) return;
    const currentY = e.touches[0]?.clientY ?? touchStartYRef.current;
    const rawDelta = currentY - touchStartYRef.current;

    if (Math.abs(rawDelta) > 8) {
      dragMovedRef.current = true;
    }

    // Rubber-band resistance when pulling past the start or end of feed
    const pullingPastStart = rawDelta > 0 && !canGoPrev;
    const pullingPastEnd = rawDelta < 0 && !canGoNext;
    const clamped =
      pullingPastStart || pullingPastEnd
        ? Math.max(-96, Math.min(96, rawDelta * 0.28))
        : Math.max(-240, Math.min(240, rawDelta * 0.88));
    setDragOffsetY(clamped);
  }

  function handleTouchEnd(e: TouchEvent<HTMLDivElement>) {
    if (isBroadcastingLocked || isTransitioningRef.current) return;
    if (touchStartYRef.current === null) return;
    const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
    const diff = touchStartYRef.current - endY; // positive = swipe up (next)
    const elapsed = Math.max(1, Date.now() - touchStartTimeRef.current);
    const velocity = Math.abs(diff) / elapsed; // px per ms
    touchStartYRef.current = null;
    setIsDragging(false);

    const committed = Math.abs(diff) > 68 || (Math.abs(diff) > 28 && velocity > 0.35);
    if (committed && diff > 0 && canGoNext) {
      triggerRoomSlide(1);
    } else if (committed && diff < 0 && canGoPrev) {
      triggerRoomSlide(-1);
    } else {
      setDragOffsetY(0);
    }
  }

  function handleTouchCancel() {
    touchStartYRef.current = null;
    setIsDragging(false);
    setDragOffsetY(0);
  }

  async function handleShare() {
    if (!room) return;
    const shareUrl = `${window.location.origin}/?room=${encodeURIComponent(room.id)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      // Ignore clipboard failure
    }
    setShareCopied(true);
    window.setTimeout(() => setShareCopied(false), 2000);
  }

  const renderTopTabs = (onDarkVideo: boolean) => (
    <div className="flex items-center justify-center gap-5 text-sm font-bold">
      {(
        [
          { key: 'live', label: 'LIVE' },
          { key: 'following', label: 'Mengikuti' },
          { key: 'foryou', label: 'Untuk Anda' },
        ] as const
      ).map((t) => {
        const active = feedTab === t.key;
        return (
          <button
            key={t.key}
            type="button"
            onClick={() => onSelectFeedTab(t.key)}
            className={`relative py-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              onDarkVideo
                ? `drop-shadow ${active ? 'text-white' : 'text-white/60 hover:text-white/90'}`
                : active
                  ? 'text-slate-900'
                  : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <span>{t.label}</span>
              {t.key === 'foryou' && isRefreshingForYou && (
                <Loader2 className="w-3 h-3 animate-spin" aria-label="Memuat ulang" />
              )}
            </span>
            {active && (
              <span
                className={`absolute left-1/4 right-1/4 bottom-0 h-[2.5px] rounded-full ${
                  onDarkVideo ? 'bg-white' : 'bg-slate-900'
                }`}
              />
            )}
          </button>
        );
      })}
    </div>
  );

  if (!room) {
    const isForYou = feedTab === 'foryou';
    const isFollowingTab = feedTab === 'following';
    return (
      <section
        id="live-stage"
        className="relative flex-1 flex flex-col items-center justify-center p-6 kl-page-bg"
      >
        <div className="absolute top-3 inset-x-0 z-10">{renderTopTabs(false)}</div>
        <div className="max-w-sm text-center space-y-3">
          <div className="mx-auto w-12 h-12 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 shadow-xs">
            {feedTab === 'live' ? <Radio className="w-6 h-6" /> : <Video className="w-6 h-6" />}
          </div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            {isForYou
              ? 'Belum ada video yang diunggah'
              : isFollowingTab
                ? 'Belum ada video dari akun yang diikuti'
                : 'Belum ada siaran langsung saat ini'}
          </h2>
          <p className="text-sm text-slate-500">
            {isForYou
              ? 'Beranda hanya menampilkan video yang diunggah oleh pengguna.'
              : isFollowingTab
                ? 'Ikuti kreator favorit Anda atau unggah video pertama Anda.'
                : 'Buka tab Untuk Anda untuk menonton video yang diunggah pengguna.'}
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            {isForYou && onOpenUpload ? (
              <button
                type="button"
                onClick={onOpenUpload}
                className="px-5 py-2.5 rounded-md bg-[#FF3358] hover:bg-[#E6274A] text-white text-xs font-bold cursor-pointer transition-colors"
              >
                Unggah Video
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onSelectFeedTab('foryou')}
                className="px-5 py-2.5 rounded-md bg-[#FF3358] hover:bg-[#E6274A] text-white text-xs font-bold cursor-pointer transition-colors"
              >
                Lihat Untuk Anda
              </button>
            )}
            {isForYou && (
              <button
                type="button"
                onClick={() => onSelectFeedTab('live')}
                className="px-5 py-2.5 rounded-md bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-900 text-xs font-bold cursor-pointer transition-colors"
              >
                Lihat LIVE
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  const isFollowing = Boolean(currentUser?.followingIds.includes(room.hostId));

  let cardTransform = 'translate3d(0, 0, 0) scale(1)';
  let cardOpacity = 1;
  let cardTransition = 'transform 340ms cubic-bezier(0.16, 1, 0.3, 1), opacity 260ms ease-out';

  if (!isBroadcastingLocked) {
    if (slidePhase === 'exit') {
      cardTransform = `translate3d(0, ${slideDir === 1 ? '-26%' : '26%'}, 0) scale(0.96)`;
      cardOpacity = 0;
      cardTransition = 'transform 180ms cubic-bezier(0.4, 0, 1, 1), opacity 170ms ease-in';
    } else if (slidePhase === 'prep-enter') {
      cardTransform = `translate3d(0, ${slideDir === 1 ? '32%' : '-32%'}, 0) scale(0.97)`;
      cardOpacity = 0.25;
      cardTransition = 'none';
    } else if (slidePhase === 'enter') {
      cardTransform = 'translate3d(0, 0, 0) scale(1)';
      cardOpacity = 1;
      cardTransition = 'transform 360ms cubic-bezier(0.16, 1, 0.3, 1), opacity 280ms ease-out';
    } else if (dragOffsetY !== 0) {
      const progress = Math.min(1, Math.abs(dragOffsetY) / 240);
      const scale = 1 - progress * 0.035;
      cardTransform = `translate3d(0, ${dragOffsetY}px, 0) scale(${scale.toFixed(3)})`;
      cardOpacity = 1 - progress * 0.16;
      cardTransition = isDragging
        ? 'none'
        : 'transform 300ms cubic-bezier(0.16, 1, 0.3, 1), opacity 240ms ease-out';
    }
  }

  return (
    <section
      id="live-stage"
      ref={stageRef}
      onWheel={handleWheel}
      className={`relative flex-1 flex items-center justify-center kl-page-bg min-h-0 h-full overflow-hidden overscroll-y-contain ${
        isBroadcastingLocked ? 'p-0 w-full' : 'px-0 sm:px-4 py-0 sm:py-3'
      }`}
    >
      {/* Center Video + TikTok Right Action Rail */}
      <div
        className={`relative flex items-end ${
          isBroadcastingLocked
            ? 'w-full h-full gap-0'
            : 'w-full sm:w-auto h-full max-h-none sm:max-h-[820px] gap-0 sm:gap-3.5 max-w-full'
        }`}
      >
        {/* Main Vertical Video Frame */}
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchCancel}
          style={
            isBroadcastingLocked
              ? undefined
              : {
                  transform: cardTransform,
                  opacity: cardOpacity,
                  transition: cardTransition,
                  willChange: 'transform, opacity',
                }
          }
          className={`relative h-full overflow-hidden select-none ${
            isBroadcastingLocked
              ? 'w-full bg-black'
              : 'w-full sm:w-auto max-w-full sm:aspect-[9/16] sm:rounded-2xl bg-black sm:border sm:border-white/[0.08] shadow-xl touch-none'
          }`}
        >
          {/* Video / Live Backdrop Layer */}
          {isPhotoPost ? (
            <div
              className="relative w-full h-full bg-black overflow-hidden"
              onDoubleClick={() => onSendLike()}
            >
              <img
                src={room.imageUrl || room.coverImage}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 w-full h-full object-cover blur-3xl scale-110 opacity-55"
              />
              <img
                src={room.imageUrl || room.coverImage}
                alt={room.title}
                className="relative z-10 w-full h-full object-contain"
              />
              {room.isPrivate && (
                <span className="absolute top-14 left-3 z-20 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 text-[10px] font-bold text-white">
                  <Lock className="w-3 h-3" />
                  Privat
                </span>
              )}
            </div>
          ) : isRealVideo ? (
            <div
              className="relative w-full h-full bg-black"
              onClick={(e) =>
                handleUploadedVideoTap(
                  e.clientX,
                  e.clientY,
                  e.currentTarget.getBoundingClientRect()
                )
              }
            >
              {room.isPrivate && (
                <span className="absolute top-14 left-3 z-20 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 text-[10px] font-bold text-white">
                  <Lock className="w-3 h-3" />
                  Privat
                </span>
              )}
              <video
                ref={uploadedVideoRef}
                src={room.videoUrl}
                poster={
                  room.coverImage && room.coverImage.includes('vcover_')
                    ? room.coverImage
                    : 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
                }
                autoPlay
                loop
                playsInline
                muted={videoMuted}
                onTimeUpdate={(e) => {
                  const el = e.currentTarget;
                  if (Number.isFinite(el.duration) && el.duration > 0) {
                    setVideoProgress(Math.min(100, (el.currentTime / el.duration) * 100));
                  }
                }}
                onError={() => {}}
                className="w-full h-full object-cover cursor-pointer"
              />
              {nextVideoUrl && nextVideoUrl !== room.videoUrl && (
                <video
                  key={`preload_${nextVideoUrl}`}
                  src={nextVideoUrl}
                  muted
                  playsInline
                  preload="auto"
                  aria-hidden="true"
                  className="hidden"
                />
              )}
              {tapHearts.map((h) => (
                <div
                  key={h.id}
                  style={{ left: h.x, top: h.y }}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-30 animate-gift-combo-pop"
                >
                  <Heart className="w-20 h-20 text-[#FF3358] fill-[#FF3358] drop-shadow-[0_6px_18px_rgba(254,44,85,0.65)]" />
                </div>
              ))}
              {videoPaused && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
                  <div className="w-16 h-16 rounded-full bg-black/60 flex items-center justify-center text-white">
                    <Play className="w-8 h-8 fill-white ml-1" />
                  </div>
                </div>
              )}
              {/* Thin TikTok-style playback progress bar */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2.5px] bg-white/20 z-20">
                <div
                  className="h-full bg-white/90 transition-[width] duration-150 ease-linear"
                  style={{ width: `${videoProgress}%` }}
                />
              </div>
            </div>
          ) : showLocalVideo || showRemoteVideo ? (
            <div className="relative w-full h-full bg-black overflow-hidden">
              <video
                key={`amb_${showLocalVideo ? `local_${localStream?.id ?? ''}` : `remote_${remoteStream?.id ?? ''}`}`}
                ref={ambientVideoRef}
                autoPlay
                muted
                playsInline
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 w-full h-full object-cover blur-3xl scale-110 opacity-65 ${
                  (showLocalVideo && localFacingMode === 'user') ||
                  (showRemoteVideo && remoteFacingMode === 'user')
                    ? 'scale-x-[-1]'
                    : ''
                }`}
              />
              <video
                key={showLocalVideo ? `local_${localStream?.id ?? ''}` : `remote_${remoteStream?.id ?? ''}`}
                ref={videoRef}
                autoPlay
                muted={showLocalVideo || videoMuted || viewerAudioMuted}
                playsInline
                onLoadedMetadata={(e) => {
                  tryPlayActiveVideo(
                    e.currentTarget,
                    showLocalVideo ? true : videoMuted || viewerAudioMuted
                  );
                }}
                onCanPlay={(e) => {
                  if (e.currentTarget.paused) {
                    tryPlayActiveVideo(
                      e.currentTarget,
                      showLocalVideo ? true : videoMuted || viewerAudioMuted
                    );
                  }
                }}
                className={`relative z-10 w-full h-full object-contain ${
                  (showLocalVideo && localFacingMode === 'user') ||
                  (showRemoteVideo && remoteFacingMode === 'user')
                    ? 'scale-x-[-1]'
                    : ''
                }`}
              />
              {playbackBlocked && (
                <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/50">
                  <button
                    type="button"
                    onClick={() => {
                      const el = videoRef.current;
                      if (el) tryPlayActiveVideo(el, showLocalVideo ? true : videoMuted);
                    }}
                    className="px-5 py-2.5 rounded-full bg-[#FF3358] text-white text-sm font-bold flex items-center gap-2 shadow-lg cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-white" />
                    <span>Putar Video</span>
                  </button>
                </div>
              )}
            </div>
          ) : isHost && !isUploadedVideo && cameraSwitching ? (
            <div className="relative w-full h-full bg-black flex items-center justify-center">
              <span className="w-8 h-8 rounded-full border-2 border-white/25 border-t-white animate-spin" />
            </div>
          ) : isHost && !isUploadedVideo ? (
            <div className="relative w-full h-full bg-black flex flex-col items-center justify-center p-6 text-center gap-4">
              {!imageError && (
                <img
                  src={room.coverImage}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setImageError(true)}
                  className="absolute inset-0 w-full h-full object-cover opacity-25 blur-sm"
                />
              )}
              <div className="relative z-10 flex flex-col items-center gap-3 max-w-xs">
                <div className="w-14 h-14 rounded-full bg-white/10 flex items-center justify-center text-white">
                  <Camera className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-white">
                  {cameraLoading
                    ? 'Membuka kamera siaran...'
                    : cameraError || 'Kamera siaran belum aktif atau terputus.'}
                </p>
                {onRetryCamera && (
                  <button
                    type="button"
                    onClick={onRetryCamera}
                    disabled={cameraLoading}
                    className="h-10 px-5 rounded-full bg-[#FF3358] hover:bg-[#E6274A] disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
                  >
                    {cameraLoading ? 'Membuka...' : 'Aktifkan Kamera'}
                  </button>
                )}
              </div>
            </div>
          ) : isBotLiveVideo ? (
            <div className="relative w-full h-full bg-black overflow-hidden">
              <video
                ref={uploadedVideoRef}
                src={room.videoUrl}
                poster={room.coverImage || undefined}
                autoPlay
                loop
                playsInline
                muted={videoMuted}
                onError={() => {}}
                className="w-full h-full object-cover"
              />
            </div>
          ) : !isHost && !isUploadedVideo && liveFrameUrl ? (
            <div className="relative w-full h-full bg-black overflow-hidden">
              <img
                src={liveFrameUrl}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 w-full h-full object-cover blur-3xl scale-110 opacity-65"
              />
              <img
                src={liveFrameUrl}
                alt={`${room.hostDisplayName}: ${room.title}`}
                className="relative z-10 w-full h-full object-contain"
              />
            </div>
          ) : !imageError ? (
            <div className="relative w-full h-full bg-black">
              <img
                src={room.coverImage}
                alt={`${room.hostDisplayName}: ${room.title}`}
                referrerPolicy="no-referrer"
                onError={() => setImageError(true)}
                className={`w-full h-full object-cover animate-live-motion ${room.imageFocusClass || ''}`}
              />
              {!isUploadedVideo && !room.isBotLive && (
                <div className="pointer-events-none absolute inset-x-0 top-20 flex justify-center z-10">
                  <span className="px-3 py-1 rounded-full bg-black/60 backdrop-blur-md text-[11px] font-medium text-white/90">
                    Menghubungkan siaran langsung...
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#3D2968] via-black to-[#381B3E] flex flex-col items-center justify-center p-8 text-center">
              <Avatar
                name={room.hostDisplayName}
                color={room.hostAvatarColor}
                src={room.hostAvatarUrl}
                size="lg"
                isLive
              />
              <p className="mt-4 font-display text-base font-bold text-white">
                {room.hostDisplayName}
              </p>
              <p className="mt-1 text-xs text-zinc-400">{room.category}</p>
            </div>
          )}

          {/* Measured Contrast Scrims */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/75 via-black/25 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

          {/* TikTok Top Center Tabs: LIVE · Mengikuti · Untuk Anda */}
          <div className="absolute top-3 inset-x-3 z-20 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {!isUploadedVideo && (
                <div className="flex items-center gap-1.5 p-1 pr-2 rounded-full bg-black/45 backdrop-blur-md text-white min-w-0 max-w-[230px] sm:max-w-[280px]">
                  <button
                    type="button"
                    onClick={() => onOpenProfile?.(room.hostId)}
                    aria-label={`Lihat profil ${room.hostDisplayName}`}
                    className={`flex items-center gap-1.5 min-w-0 text-left ${
                      onOpenProfile ? 'cursor-pointer hover:opacity-90 transition-opacity' : ''
                    }`}
                  >
                    <Avatar
                      name={room.hostDisplayName}
                      color={room.hostAvatarColor}
                      src={room.hostAvatarUrl}
                      size="sm"
                    />
                    <div className="min-w-0 leading-tight">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="text-[11px] font-bold text-white truncate max-w-[96px] sm:max-w-[130px]">
                          {room.hostDisplayName}
                        </span>
                        {room.hostVerified && (
                          <BadgeCheck className="w-3 h-3 text-[#20D5EC] shrink-0" />
                        )}
                      </div>
                      <div className="flex items-center gap-0.5 text-[10px] text-white/80 font-mono tabular-nums">
                        <Heart className="w-2.5 h-2.5 text-[#FF3358] fill-[#FF3358] shrink-0" />
                        <span>{formatCompactCount(room.likesCount)}</span>
                      </div>
                    </div>
                  </button>
                  {!isHost && !isFollowing && (
                    <button
                      type="button"
                      onClick={() => onToggleFollow(room.hostId)}
                      className="ml-0.5 px-2.5 py-1 rounded-full bg-[#FF3358] hover:bg-[#E6274A] active:scale-95 text-[11px] font-bold text-white shrink-0 transition-all cursor-pointer"
                    >
                      Ikuti
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex-1 flex justify-center">
              {!isBroadcastingLocked && isUploadedVideo && renderTopTabs(true)}
            </div>

            {!isUploadedVideo ? (
              <div className="flex items-center gap-1.5">
                {isBotLiveVideo && (
                  <button
                    type="button"
                    onClick={() => setVideoMuted((prev) => !prev)}
                    aria-label={videoMuted ? 'Nyalakan suara' : 'Bisukan suara'}
                    className="w-8 h-8 rounded-full bg-black/45 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/65 transition-colors cursor-pointer"
                  >
                    {videoMuted ? (
                      <VolumeX className="w-4 h-4 text-white/90" />
                    ) : (
                      <Volume2 className="w-4 h-4 text-white" />
                    )}
                  </button>
                )}
                {isHost && (
                  <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-black/45 backdrop-blur-md text-[11px] font-mono tabular-nums text-[#FDE047]">
                    <Gift className="w-3 h-3 text-[#FACC15]" />
                    <span>{formatCompactCount(room.giftsCoins)}</span>
                  </div>
                )}
                <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-black/45 backdrop-blur-md text-[11px] font-mono tabular-nums text-white">
                  <Eye className="w-3 h-3 text-zinc-200" />
                  <span>{room.viewersCount}</span>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setVideoMuted((prev) => !prev)}
                aria-label={videoMuted ? 'Nyalakan suara' : 'Bisukan suara'}
                className="w-8 h-8 rounded-full bg-black/45 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/65 transition-colors cursor-pointer"
              >
                {videoMuted ? (
                  <VolumeX className="w-4 h-4 text-white/90" />
                ) : (
                  <Volume2 className="w-4 h-4 text-white" />
                )}
              </button>
            )}
          </div>

          {/* One-tap Enable Sound prompt for live viewers when mobile browser blocks autoplay audio */}
          {!isHost &&
            !isUploadedVideo &&
            (viewerAudioBlocked || (showRemoteVideo && videoMuted && !viewerAudioMuted)) && (
              <div className="absolute top-14 inset-x-0 z-20 flex justify-center pointer-events-none">
                <button
                  type="button"
                  onClick={() => {
                    setVideoMuted(false);
                    onUnlockViewerAudio?.();
                    const el = videoRef.current;
                    if (el && showRemoteVideo) {
                      tryPlayActiveVideo(el, false);
                    }
                  }}
                  className="pointer-events-auto px-4 py-1.5 rounded-full bg-[#FF3358] hover:bg-[#E6274A] text-white text-xs font-bold flex items-center gap-1.5 shadow-lg cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Aktifkan Suara</span>
                </button>
              </div>
            )}

          {/* Host Controls if Broadcaster */}
          {isHost && !isUploadedVideo && (
            <div className="absolute top-14 left-3 right-3 z-20 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-md bg-black/60 backdrop-blur-md text-[11px] font-mono tabular-nums text-zinc-200 border border-white/10">
                  {formatDuration(room.startedAt, now)}
                </span>
                <button
                  type="button"
                  onClick={() => setConfirmEndOpen(true)}
                  className="min-h-[32px] px-3 py-1 rounded-md bg-black/75 hover:bg-[#FF3358] text-white text-xs font-bold border border-white/15 flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <StopCircle className="w-3.5 h-3.5" />
                  <span>Akhiri Live</span>
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                {onSwitchCamera && (
                  <button
                    type="button"
                    disabled={cameraSwitching || cameraLoading}
                    onClick={onSwitchCamera}
                    aria-label="Balik kamera"
                    className="w-8 h-8 rounded-full bg-black/60 backdrop-blur-md border border-white/10 text-white flex items-center justify-center hover:bg-black/80 disabled:opacity-50 cursor-pointer"
                  >
                    <SwitchCamera className="w-4 h-4" />
                  </button>
                )}
                {onToggleMic && (
                  <button
                    type="button"
                    onClick={onToggleMic}
                    aria-label={micMuted ? 'Nyalakan mikrofon' : 'Bisukan mikrofon'}
                    className="w-8 h-8 rounded-full bg-black/60 backdrop-blur-md border border-white/10 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer"
                  >
                    {micMuted ? (
                      <MicOff className="w-4 h-4 text-[#FF3358]" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* TikTok-Style Flying Gift Combo Banner */}
          {activeGiftBanner && (
            <div
              key={`${activeGiftBanner.userId}_${activeGiftBanner.giftName ?? ''}`}
              className="absolute top-24 left-3 right-16 z-20 pointer-events-none animate-gift-banner-in"
            >
              <div className="inline-flex items-center gap-2.5 pl-1.5 pr-3.5 py-1.5 rounded-full bg-gradient-to-r from-[#36255D]/90 via-[#2A1B2E]/85 to-black/35 backdrop-blur-md border border-[#F59E0B]/40 shadow-[0_6px_24px_rgba(0,0,0,0.45)] max-w-full">
                <Avatar
                  name={activeGiftBanner.displayName}
                  color={activeGiftBanner.avatarColor}
                  size="sm"
                />
                <div className="min-w-0 leading-tight pr-1">
                  <p className="text-[11px] font-bold text-white truncate">
                    @{activeGiftBanner.username}
                  </p>
                  <p className="text-[11px] text-[#FDE68A] truncate">
                    {activeGiftBanner.text}
                  </p>
                </div>
                <GiftEmblem giftId={resolveGiftIdByName(activeGiftBanner.giftName)} size="sm" />
                <span
                  key={giftCombo.pulse}
                  className="font-display italic font-black text-xl tracking-tight text-transparent bg-clip-text bg-gradient-to-b from-[#FEF08A] to-[#F59E0B] drop-shadow-[0_2px_6px_rgba(245,158,11,0.6)] animate-gift-combo-pop shrink-0"
                >
                  x{giftCombo.count}
                </span>
              </div>
            </div>
          )}

          {/* Floating Real-Time Hearts */}
          <div className="pointer-events-none absolute right-4 bottom-32 w-16 h-52 overflow-visible z-20">
            {floatingHearts.map((heart) => (
              <div
                key={heart.id}
                className="animate-float-heart absolute bottom-0 right-2"
                style={{ ['--drift-x' as string]: `${heart.driftX}px` }}
              >
                <Heart
                  className="w-7 h-7 drop-shadow-md"
                  style={{ color: heart.color, fill: heart.color }}
                />
              </div>
            ))}
          </div>

          {/* Mobile Action Rail overlaid on bottom-right (hidden on live streams where TikTok bottom live bar sits) */}
          {isUploadedVideo && (
            <div className="sm:hidden flex absolute right-2.5 bottom-4 z-20 flex-col items-center gap-3.5">
              <div className="relative mb-1">
                {isHostCurrentlyLive && hostLiveRoomId && (
                  <button
                    type="button"
                    onClick={() =>
                      onWatchHostLive
                        ? onWatchHostLive(hostLiveRoomId)
                        : onOpenProfile?.(room.hostId)
                    }
                    aria-label={`Tonton siaran langsung @${room.hostUsername}`}
                    className="absolute -top-2 left-1/2 -translate-x-1/2 z-10 px-1.5 py-[2px] rounded-[4px] bg-[#FF3358] text-white text-[8px] font-extrabold uppercase leading-none tracking-wide border border-white/85 shadow-md whitespace-nowrap cursor-pointer active:scale-95 transition-transform"
                  >
                    LIVE
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenProfile?.(room.hostId)}
                  aria-label={`Lihat profil @${room.hostUsername}`}
                  className={`block rounded-full cursor-pointer active:scale-95 transition-transform ${
                    isHostCurrentlyLive
                      ? 'ring-2 ring-[#FF3358] ring-offset-1 ring-offset-black/70'
                      : ''
                  }`}
                >
                  <Avatar
                    name={room.hostDisplayName}
                    color={room.hostAvatarColor}
                    src={room.hostAvatarUrl}
                    size="md"
                  />
                </button>
                {!isHost && (
                  <button
                    type="button"
                    onClick={() => onToggleFollow(room.hostId)}
                    aria-label={isFollowing ? 'Berhenti mengikuti' : 'Ikuti kreator'}
                    className={`absolute -bottom-2 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full flex items-center justify-center text-white shadow cursor-pointer ${
                      isFollowing ? 'bg-zinc-700' : 'bg-[#FF3358]'
                    }`}
                  >
                    {isFollowing ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={onSendLike}
                aria-label="Suka"
                className="flex flex-col items-center gap-0.5 text-white cursor-pointer active:scale-90 transition-transform"
              >
                <Heart className="w-8 h-8 text-[#FF3358] fill-[#FF3358] drop-shadow" />
                <span className="text-[11px] font-semibold font-mono tabular-nums drop-shadow">
                  {formatCompactCount(room.likesCount)}
                </span>
              </button>

              <button
                type="button"
                onClick={onOpenChat}
                aria-label="Komentar"
                className="flex flex-col items-center gap-0.5 text-white cursor-pointer"
              >
                <MessageCircle className="w-8 h-8 text-white fill-white/15 drop-shadow" />
                <span className="text-[11px] font-semibold font-mono tabular-nums drop-shadow">
                  {formatCompactCount(commentsCount)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowGiftMenu(true)}
                aria-label="Hadiah"
                className="flex flex-col items-center gap-0.5 text-white cursor-pointer"
              >
                <Gift className="w-7 h-7 text-[#F59E0B] drop-shadow" />
                <span className="text-[11px] font-semibold font-mono tabular-nums drop-shadow">
                  {formatCompactCount(room.giftsCoins)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowMoreMenu(true)}
                aria-label="Menu lainnya"
                className="flex flex-col items-center gap-0.5 text-white cursor-pointer active:scale-90 transition-transform"
              >
                <MoreVertical className="w-7 h-7 text-white drop-shadow" />
              </button>

              <div
                aria-hidden="true"
                className="w-9 h-9 rounded-full bg-zinc-900 border-[6px] border-zinc-800 flex items-center justify-center animate-spin-disc"
              >
                <Music className="w-3.5 h-3.5 text-white" />
              </div>
            </div>
          )}

          {/* Share Toast */}
          {shareCopied && (
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 px-4 py-2 rounded-lg bg-white text-slate-900 border border-slate-200 text-xs font-bold shadow-xl">
              Tautan disalin
            </div>
          )}

          {/* Live Ended 5-Second Countdown Overlay */}
          {endedLiveInfo && endedLiveInfo.roomId === room.id && !isUploadedVideo && (
            <div
              role="status"
              aria-live="polite"
              className="absolute inset-0 z-40 bg-black/82 backdrop-blur-md flex flex-col items-center justify-center px-6 text-center text-white animate-fade-in"
            >
              <div className="w-16 h-16 rounded-full bg-white/10 border border-white/20 flex items-center justify-center mb-4">
                <Radio className="w-8 h-8 text-[#FF3358]" />
              </div>
              <h2 className="font-display text-xl font-bold tracking-tight">
                Live ini telah berakhir
              </h2>
              <p className="mt-1.5 text-sm text-zinc-300">
                Siaran dari <span className="font-semibold text-white">@{endedLiveInfo.hostUsername}</span> sudah selesai.
              </p>
              <div className="mt-5 px-4 py-2 rounded-full bg-white/10 border border-white/15 text-xs font-medium text-zinc-200 tabular-nums">
                {endedLiveInfo.hasOtherLive
                  ? `Pindah ke live lain dalam ${endedLiveInfo.secondsLeft} detik...`
                  : `Kembali ke halaman LIVE dalam ${endedLiveInfo.secondsLeft} detik...`}
              </div>
              {onLeaveEndedLive && (
                <button
                  type="button"
                  onClick={onLeaveEndedLive}
                  className="mt-5 h-10 px-6 rounded-full bg-[#FF3358] hover:bg-[#E6274A] text-sm font-bold text-white shadow-lg shadow-[#FF3358]/30 transition-colors cursor-pointer"
                >
                  {endedLiveInfo.hasOtherLive ? 'Pindah ke live lain' : 'Buka halaman LIVE'}
                </button>
              )}
            </div>
          )}

          {/* Live Lock Paywall Overlay (blocks unpaid viewers from watching until they pay) */}
          {isLiveLocked && !isHost && !isUploadedVideo && !endedLiveInfo && (
            <div
              role="dialog"
              aria-label="Live Lock terkunci"
              className="absolute inset-0 z-30 bg-black/85 backdrop-blur-xl flex flex-col items-center justify-center px-6 text-center text-white animate-fade-in"
            >
              <div className="w-16 h-16 rounded-full bg-[#F5B700]/20 border border-[#F5B700]/45 flex items-center justify-center mb-4">
                <Lock className="w-8 h-8 text-[#FACC15]" />
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-[#F5B700] text-[#2A1400] text-[10px] font-extrabold uppercase tracking-wider">
                Live Lock
              </span>
              <h2 className="mt-2.5 font-display text-xl font-bold tracking-tight">
                {room.title}
              </h2>
              <p className="mt-1 text-sm text-zinc-300">
                Siaran terkunci oleh <span className="font-semibold text-white">@{room.hostUsername}</span>
              </p>

              <div className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 border border-white/15">
                <Coins className="w-4 h-4 text-[#FACC15]" />
                <span className="text-sm font-mono font-bold tabular-nums text-[#FDE047]">
                  {lockPriceCoins.toLocaleString('id-ID')} koin
                </span>
                <span className="text-xs text-zinc-300">untuk menonton</span>
              </div>

              {currentUser && (
                <p className="mt-2 text-xs text-zinc-400">
                  Saldo Anda:{' '}
                  <span className="font-mono font-bold tabular-nums text-white">
                    {(currentUser.coinBalance ?? 0).toLocaleString('id-ID')} koin
                  </span>
                </p>
              )}

              {lockError && (
                onOpenTopUp && /koin tidak cukup|top up/i.test(lockError) ? (
                  <button
                    type="button"
                    role="alert"
                    onClick={onOpenTopUp}
                    className="mt-4 max-w-xs w-full px-3.5 py-2.5 rounded-xl bg-rose-500/25 hover:bg-rose-500/35 border border-rose-400/55 text-xs font-semibold text-rose-100 underline underline-offset-2 transition-colors cursor-pointer"
                  >
                    {lockError}
                  </button>
                ) : (
                  <div
                    role="alert"
                    className="mt-4 max-w-xs w-full px-3.5 py-2.5 rounded-xl bg-rose-500/20 border border-rose-400/45 text-xs font-semibold text-rose-200"
                  >
                    {lockError}
                  </div>
                )
              )}

              {(onUnlockLive || onOpenTopUp) && (() => {
                const isInsufficientForLock = Boolean(
                  currentUser &&
                    lockPriceCoins > 0 &&
                    (currentUser.coinBalance ?? 0) < lockPriceCoins
                );
                if (isInsufficientForLock && onOpenTopUp) {
                  return (
                    <button
                      type="button"
                      onClick={onOpenTopUp}
                      className="mt-5 h-11 px-6 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EAB308] hover:from-[#D97706] hover:to-[#CA8A04] text-sm font-extrabold text-[#2A1400] shadow-lg shadow-amber-500/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
                    >
                      <Coins className="w-4 h-4" />
                      <span>Koin tidak cukup — Top Up</span>
                    </button>
                  );
                }
                if (!onUnlockLive) return null;
                return (
                  <button
                    type="button"
                    disabled={unlockingLive}
                    onClick={onUnlockLive}
                    className="mt-5 h-11 px-6 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#EAB308] hover:from-[#D97706] hover:to-[#CA8A04] disabled:opacity-60 text-sm font-extrabold text-[#2A1400] shadow-lg shadow-amber-500/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    {unlockingLive ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Membuka siaran...</span>
                      </>
                    ) : (
                      <>
                        <Lock className="w-4 h-4" />
                        <span>Buka &amp; Tonton ({lockPriceCoins.toLocaleString('id-ID')} koin)</span>
                      </>
                    )}
                  </button>
                );
              })()}
            </div>
          )}

          {/* Bottom Overlay: TikTok LIVE Running Comments & Action Bar vs Clean Video Info */}
          {isUploadedVideo ? (
            <div className="absolute bottom-3.5 left-3.5 right-16 z-10 space-y-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenProfile?.(room.hostId)}
                    className="font-display text-[15px] font-bold text-white drop-shadow hover:underline cursor-pointer"
                  >
                    @{room.hostUsername}
                  </button>
                  {room.hostVerified && (
                    <BadgeCheck className="w-4 h-4 text-[#38BDF8] shrink-0" />
                  )}
                </div>
                <p className="mt-0.5 text-[13px] text-white/95 leading-snug line-clamp-2 drop-shadow">
                  {room.title}{' '}
                  <span className="font-semibold text-white">#{room.category.toLowerCase()}</span>
                </p>
                <div className="mt-1.5 flex items-center gap-1.5 text-xs text-white/90">
                  <Music className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Suara asli - {room.hostDisplayName}</span>
                </div>
              </div>
            </div>
          ) : (
            <div
              className={`absolute inset-x-0 bottom-0 z-20 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2.5 ${
                isBroadcastingLocked ? 'block' : 'lg:left-3 lg:right-3 lg:pb-3'
              }`}
            >
              {/* Running TikTok LIVE Comments Stream */}
              <div
                ref={liveCommentsScrollRef}
                role="log"
                aria-live="polite"
                aria-label="Komentar live berjalan"
                onClick={isBroadcastingLocked || isHost ? undefined : onOpenChat}
                className={`${
                  isBroadcastingLocked || isHost ? 'flex' : 'lg:hidden flex'
                } max-h-44 sm:max-h-48 overflow-y-auto no-scrollbar flex-col gap-1.5 ${
                  isBroadcastingLocked || isHost ? 'pr-2' : 'pr-12 cursor-pointer'
                } tiktok-comment-mask pt-6`}
              >
                {recentMobileComments.slice(-18).map((comment) => {
                  if (comment.kind === 'gift') {
                    return (
                      <div
                        key={comment.id}
                        className="self-start max-w-full inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full bg-gradient-to-r from-[#F59E0B]/30 via-[#FF3358]/25 to-black/45 backdrop-blur-sm border border-[#F5B700]/35 animate-comment-slide-in"
                      >
                        <GiftEmblem
                          giftId={resolveGiftIdByName(comment.giftName)}
                          size="sm"
                        />
                        <div className="text-[12px] leading-snug text-white min-w-0">
                          <span className="font-bold text-[#FDE68A] mr-1">
                            {comment.displayName}
                          </span>
                          <span className="text-white/95">{comment.text}</span>
                        </div>
                      </div>
                    );
                  }
                  if (comment.kind === 'join') {
                    return (
                      <div
                        key={comment.id}
                        className="self-start max-w-full px-2.5 py-1 rounded-full bg-black/35 backdrop-blur-sm text-[11px] text-zinc-200 animate-comment-slide-in"
                      >
                        {comment.text}
                      </div>
                    );
                  }
                  return (
                    <div
                      key={comment.id}
                      className="self-start max-w-full inline-flex items-start gap-1.5 px-2.5 py-1 rounded-2xl bg-black/40 backdrop-blur-sm animate-comment-slide-in"
                    >
                      <Avatar
                        name={comment.displayName}
                        color={comment.avatarColor}
                        size="xs"
                      />
                      <p className="text-[12px] leading-snug text-white break-words min-w-0">
                        <span className="font-bold text-[#E5E7EB] mr-1.5">
                          {comment.displayName}
                        </span>
                        {comment.isHost && (
                          <span className="inline-block mr-1.5 px-1.5 py-[1px] rounded bg-[#FF3358]/90 text-[9px] font-bold uppercase tracking-wide text-white align-middle">
                            Host
                          </span>
                        )}
                        <span className="text-white/95">{comment.text}</span>
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Compact Creator Title Line (Desktop keeps right rail below) */}
              <div className={`${isBroadcastingLocked ? 'block' : 'lg:block'} px-0.5`}>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenProfile?.(room.hostId)}
                    className="font-display text-[13px] font-bold text-white drop-shadow hover:underline cursor-pointer"
                  >
                    @{room.hostUsername}
                  </button>
                  {room.hostVerified && (
                    <BadgeCheck className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                  )}
                  <span className="text-[11px] text-white/75 truncate drop-shadow">
                    · {room.title}
                  </span>
                </div>
              </div>

              {/* TikTok LIVE Bottom Bar (Viewers only — hidden for broadcaster/host) */}
              {!isHost && !isBroadcastingLocked && !isLiveLocked && (
                <div className="lg:hidden flex items-center gap-2">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = liveDraft.trim();
                      if (!clean) {
                        onOpenChat();
                        return;
                      }
                      if (onSendComment) {
                        onSendComment(clean);
                        setLiveDraft('');
                      } else {
                        onOpenChat();
                      }
                    }}
                    className="flex-1 min-w-0 flex items-center h-10 pl-3.5 pr-1.5 rounded-full bg-black/50 backdrop-blur-md border border-white/15 focus-within:border-white/35 transition-colors"
                  >
                    <input
                      type="text"
                      value={liveDraft}
                      maxLength={280}
                      onChange={(e) => setLiveDraft(e.target.value)}
                      placeholder="Katakan sesuatu..."
                      aria-label="Tulis komentar live"
                      className="flex-1 min-w-0 bg-transparent text-[13px] text-white placeholder:text-white/65 focus:outline-none"
                    />
                    {liveDraft.trim() && (
                      <button
                        type="submit"
                        aria-label="Kirim komentar live"
                        className="w-7 h-7 rounded-full bg-[#FF3358] text-white flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </form>

                  <button
                    type="button"
                    onClick={() => setShowGiftMenu(true)}
                    aria-label="Kirim hadiah live"
                    title="Kirim Hadiah"
                    className="relative w-10 h-10 rounded-full bg-gradient-to-br from-[#FF5E7E] via-[#FF3358] to-[#F59E0B] flex items-center justify-center text-white shadow-[0_3px_14px_rgba(254,44,85,0.45)] active:scale-90 transition-transform shrink-0 cursor-pointer"
                  >
                    <Gift className="w-5 h-5" />
                  </button>

                  <button
                    type="button"
                    onClick={handleShare}
                    aria-label="Bagikan siaran live"
                    className="w-10 h-10 rounded-full bg-black/50 backdrop-blur-md border border-white/15 flex items-center justify-center text-white active:scale-90 transition-transform shrink-0 cursor-pointer"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={onSendLike}
                    aria-label="Suka siaran live"
                    className="relative w-10 h-10 rounded-full bg-black/50 backdrop-blur-md border border-white/15 flex items-center justify-center text-white active:scale-90 transition-transform shrink-0 cursor-pointer"
                  >
                    <Heart className="w-5 h-5 text-[#FF3358] fill-[#FF3358]" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Desktop TikTok Right-Side External Action Rail (hidden for live broadcaster/host or locked stream) */}
        {!isBroadcastingLocked && !(isHost && !isUploadedVideo) && !isLiveLocked && (
        <div className="hidden sm:flex flex-col items-center gap-4 pb-2 shrink-0">
          <div className="relative mb-1">
            {isHostCurrentlyLive && hostLiveRoomId && (
              <button
                type="button"
                onClick={() =>
                  onWatchHostLive
                    ? onWatchHostLive(hostLiveRoomId)
                    : onOpenProfile?.(room.hostId)
                }
                aria-label={`Tonton siaran langsung @${room.hostUsername}`}
                className="absolute -top-2 left-1/2 -translate-x-1/2 z-10 px-1.5 py-[2px] rounded-[4px] bg-[#FF3358] hover:bg-[#E6274A] text-white text-[9px] font-extrabold uppercase leading-none tracking-wide border border-white/90 shadow-md whitespace-nowrap cursor-pointer active:scale-95 transition-transform"
              >
                LIVE
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenProfile?.(room.hostId)}
              aria-label={`Lihat profil @${room.hostUsername}`}
              className={`block rounded-full cursor-pointer hover:scale-[1.03] active:scale-95 transition-transform ${
                isHostCurrentlyLive
                  ? 'ring-2 ring-[#FF3358] ring-offset-2 ring-offset-[#E3ECF4]'
                  : ''
              }`}
            >
              <Avatar
                name={room.hostDisplayName}
                color={room.hostAvatarColor}
                src={room.hostAvatarUrl}
                size="lg"
              />
            </button>
            {!isHost && (
              <button
                type="button"
                onClick={() => onToggleFollow(room.hostId)}
                aria-label={isFollowing ? 'Berhenti mengikuti' : 'Ikuti kreator'}
                className={`absolute -bottom-2 left-1/2 -translate-x-1/2 w-6 h-6 rounded-full flex items-center justify-center text-white shadow cursor-pointer transition-colors ${
                  isFollowing ? 'bg-zinc-700 hover:bg-zinc-600' : 'bg-[#FF3358] hover:bg-[#E6274A]'
                }`}
              >
                {isFollowing ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onSendLike}
            aria-label="Kirim suka"
            className="flex flex-col items-center gap-1 group cursor-pointer"
          >
            <span className="w-12 h-12 rounded-full bg-white/85 backdrop-blur-sm group-hover:bg-white border border-slate-300/55 shadow-sm flex items-center justify-center transition-colors group-active:scale-90">
              <Heart className="w-6 h-6 text-[#FF3358] fill-[#FF3358]" />
            </span>
            <span className="text-xs font-semibold font-mono tabular-nums text-slate-700">
              {formatCompactCount(room.likesCount)}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenChat}
            aria-label="Buka komentar"
            className="flex flex-col items-center gap-1 group cursor-pointer"
          >
            <span className="w-12 h-12 rounded-full bg-white/85 backdrop-blur-sm group-hover:bg-white border border-slate-300/55 shadow-sm flex items-center justify-center transition-colors">
              <MessageCircle className="w-6 h-6 text-slate-900 fill-slate-100" />
            </span>
            <span className="text-xs font-semibold font-mono tabular-nums text-slate-700">
              {formatCompactCount(commentsCount)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowGiftMenu((p) => !p)}
            aria-label="Kirim hadiah"
            className="flex flex-col items-center gap-1 group cursor-pointer"
          >
            <span className="w-12 h-12 rounded-full bg-white/85 backdrop-blur-sm group-hover:bg-white border border-slate-300/55 shadow-sm flex items-center justify-center transition-colors">
              <Gift className="w-6 h-6 text-[#F59E0B]" />
            </span>
            <span className="text-xs font-semibold font-mono tabular-nums text-slate-700">
              {formatCompactCount(room.giftsCoins)}
            </span>
          </button>

          {isUploadedVideo ? (
            <button
              type="button"
              onClick={() => setShowMoreMenu(true)}
              aria-label="Menu lainnya"
              className="flex flex-col items-center gap-1 group cursor-pointer"
            >
              <span className="w-12 h-12 rounded-full bg-white/85 backdrop-blur-sm group-hover:bg-white border border-slate-300/55 shadow-sm flex items-center justify-center transition-colors group-active:scale-90">
                <MoreVertical className="w-5 h-5 text-slate-900" />
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleShare}
              aria-label="Bagikan tautan"
              className="flex flex-col items-center gap-1 group cursor-pointer"
            >
              <span className="w-12 h-12 rounded-full bg-white/85 backdrop-blur-sm group-hover:bg-white border border-slate-300/55 shadow-sm flex items-center justify-center transition-colors">
                <Share2 className="w-5 h-5 text-slate-900" />
              </span>
              <span className="text-xs font-semibold text-slate-700">Bagikan</span>
            </button>
          )}

          <div
            aria-hidden="true"
            className="w-11 h-11 rounded-full bg-zinc-900 border-[8px] border-zinc-800 flex items-center justify-center animate-spin-disc mt-1"
          >
            <Music className="w-3.5 h-3.5 text-white" />
          </div>
        </div>
        )}
      </div>

      {/* Desktop TikTok Up/Down Scroll Arrows */}
      {!isBroadcastingLocked && (
        <div className="hidden md:flex flex-col gap-2.5 ml-3 shrink-0">
          <button
            type="button"
            onClick={() => triggerRoomSlide(-1)}
            disabled={!canGoPrev}
            aria-label="Video atau live sebelumnya"
            className="w-10 h-10 rounded-full bg-white hover:bg-slate-100 border border-slate-200 shadow-sm disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center text-slate-900 transition-colors cursor-pointer active:scale-90"
          >
            <ChevronUp className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => triggerRoomSlide(1)}
            disabled={!canGoNext}
            aria-label="Video atau live berikutnya"
            className="w-10 h-10 rounded-full bg-white hover:bg-slate-100 border border-slate-200 shadow-sm disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center text-slate-900 transition-colors cursor-pointer active:scale-90"
          >
            <ChevronDown className="w-5 h-5" />
          </button>
        </div>
      )}
      {/* TikTok-Style Gift Bottom Sheet */}
      <LiveGiftSheet
        isOpen={showGiftMenu}
        coinBalance={currentUser?.coinBalance ?? 0}
        hostDisplayName={room.hostDisplayName}
        errorMessage={giftErrorMessage}
        onClose={() => setShowGiftMenu(false)}
        onSendGift={(giftId) => onSendGift(giftId)}
        onOpenTopUp={onOpenTopUp}
      />

      {/* TikTok-Style End Live Confirmation Modal */}
      {confirmEndOpen && (
        <div
          className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-center justify-center p-5 animate-fade-in"
          onClick={() => setConfirmEndOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-end-live-title"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[300px] rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden text-center"
          >
            <div className="px-5 pt-6 pb-5 space-y-1.5">
              <h3
                id="confirm-end-live-title"
                className="font-display text-[15px] font-bold text-slate-900 leading-snug"
              >
                Apakah Anda akan mengakhiri LIVE ini?
              </h3>
              <p className="text-xs text-slate-500">
                Siaran langsung akan dihentikan untuk semua penonton.
              </p>
            </div>
            <div className="grid grid-cols-2 border-t border-slate-200 divide-x divide-slate-200">
              <button
                type="button"
                onClick={() => setConfirmEndOpen(false)}
                className="h-12 text-sm font-semibold text-slate-700 hover:bg-slate-100 active:bg-slate-200 transition-colors cursor-pointer"
              >
                Tidak
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmEndOpen(false);
                  onEndStream(room.id);
                }}
                className="h-12 text-sm font-bold text-[#FF3358] hover:bg-rose-500/10 active:bg-rose-500/20 transition-colors cursor-pointer"
              >
                Akhiri
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Video Three-Dots Action Sheet */}
      {showMoreMenu && isUploadedVideo && (
        <div
          className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-5 animate-fade-in"
          onClick={() => setShowMoreMenu(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Opsi video"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-[340px] rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-0"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">Opsi video</h3>
              <button
                type="button"
                onClick={() => setShowMoreMenu(false)}
                aria-label="Tutup menu"
                className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-2 space-y-1">
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  void handleShare();
                }}
                className="w-full h-12 px-3 rounded-xl hover:bg-slate-100 flex items-center gap-3 text-left text-sm font-semibold text-slate-900 transition-colors cursor-pointer"
              >
                <span className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center text-slate-700 shrink-0">
                  <Share2 className="w-4 h-4" />
                </span>
                <span>Bagikan tautan video</span>
              </button>

              {isHost && onDeleteVideo && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    setDeleteError(null);
                    setConfirmDeleteOpen(true);
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-rose-500/10 flex items-center gap-3 text-left text-sm font-semibold text-[#FF3358] transition-colors cursor-pointer"
                >
                  <span className="w-9 h-9 rounded-full bg-rose-500/10 flex items-center justify-center text-[#FF3358] shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="leading-tight">Hapus video</div>
                    <div className="text-[11px] font-normal text-rose-600 leading-tight mt-0.5">
                      Terhapus permanen dari akun Anda
                    </div>
                  </div>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Owner-Only Permanent Delete Confirmation Modal */}
      {confirmDeleteOpen && isUploadedVideo && isHost && onDeleteVideo && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-5 animate-fade-in"
          onClick={() => {
            if (!deletingVideo) setConfirmDeleteOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-video-title"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[320px] rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden text-center"
          >
            <div className="px-5 pt-6 pb-5 space-y-1.5">
              <h3
                id="confirm-delete-video-title"
                className="font-display text-[15px] font-bold text-slate-900 leading-snug"
              >
                Hapus video ini secara permanen?
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Video dan seluruh komentarnya akan dihapus permanen dan tidak dapat dipulihkan.
              </p>
              {deleteError && (
                <p role="alert" className="pt-1.5 text-xs font-medium text-rose-600">
                  {deleteError}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 border-t border-slate-200 divide-x divide-slate-200">
              <button
                type="button"
                disabled={deletingVideo}
                onClick={() => setConfirmDeleteOpen(false)}
                className="h-12 text-sm font-semibold text-slate-700 hover:bg-slate-100 active:bg-slate-200 disabled:opacity-50 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingVideo}
                onClick={() => {
                  setDeletingVideo(true);
                  setDeleteError(null);
                  void onDeleteVideo(room.id)
                    .then((res) => {
                      if (res.ok) {
                        setConfirmDeleteOpen(false);
                      } else {
                        setDeleteError(res.error || 'Gagal menghapus video.');
                      }
                    })
                    .finally(() => {
                      setDeletingVideo(false);
                    });
                }}
                className="h-12 text-sm font-bold text-[#FF3358] hover:bg-rose-500/15 active:bg-rose-500/25 disabled:opacity-60 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                {deletingVideo ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Menghapus...</span>
                  </>
                ) : (
                  <span>Hapus permanen</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
