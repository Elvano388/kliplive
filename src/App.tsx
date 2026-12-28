import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { AuthModal } from './components/AuthModal.tsx';
import { BottomNavBar, type BottomNavTab } from './components/BottomNavBar.tsx';
import { ChannelSidebar, type SidebarNavKey } from './components/ChannelSidebar.tsx';
import { CreateStudioView } from './components/CreateStudioView.tsx';
import { useBackButton } from './lib/useBackButton.ts';
import {
  DirectCallModal,
  type ActiveCallState,
  type CallMode,
  type CallRealtimeEvent,
} from './components/DirectCallModal.tsx';
import { InboxView, type ChatRealtimeEvent } from './components/InboxView.tsx';
import { LiveChatPanel } from './components/LiveChatPanel.tsx';
import { LiveListView } from './components/LiveListView.tsx';
import { LiveStage, type EndedLiveInfo, type FeedModeTab, type FloatingHeart } from './components/LiveStage.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { PublicProfileView } from './components/PublicProfileView.tsx';
import { RoomEvent, Track, type Room as LiveKitRoom } from 'livekit-client';
import {
  createLiveKitRoom,
  requestLiveKitToken,
  syncHostTracksToLiveKit,
} from './lib/livekit.ts';
import { GIFT_CATALOG } from './types.ts';
import type {
  ChatPeer,
  DirectMessage,
  GiftItem,
  LiveComment,
  LiveRoom,
  PublicUser,
  StreamCategory,
} from './types.ts';

const UI_NAV_STORAGE_KEY = 'kliplive_ui_nav';

function isStaticPostRoom(r: LiveRoom | null | undefined): boolean {
  return Boolean(r && (r.kind === 'video' || r.kind === 'photo'));
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function float32ToPcm16Base64(input: Float32Array, inputRate: number, targetRate: number): string {
  const ratio = inputRate / targetRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const pcm = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const idx = Math.min(input.length - 1, Math.floor(i * ratio));
    const sample = Math.max(-1, Math.min(1, input[idx]));
    pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

function pcm16Base64ToFloat32(base64: string): Float32Array | null {
  try {
    const binary = window.atob(base64);
    const len = binary.length;
    if (len < 2 || len % 2 !== 0) return null;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const pcm = new Int16Array(bytes.buffer);
    const out = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) {
      out[i] = pcm[i] / 0x8000;
    }
    return out;
  } catch {
    return null;
  }
}

interface SavedUiNav {
  bottomTab: BottomNavTab;
  feedTab: FeedModeTab;
  createOpen: boolean;
  createInitialTab: 'video' | 'photo' | 'live';
  createInitialPrivate: boolean;
  exploreOpen: boolean;
  activeCategory: StreamCategory;
  activeRoomId: string | null;
  viewedProfileUserId: string | null;
}

const VALID_CATEGORIES = new Set<StreamCategory>([
  'Semua',
  'Musik',
  'Kuliner',
  'Gaming',
  'Seni',
  'Obrolan',
]);

function readInitialUiNav(): SavedUiNav {
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get('room');
  const urlTab = params.get('tab');
  const urlCreate = params.get('create');
  const urlPrivate = params.get('private');
  const urlExplore = params.get('explore');
  const urlCat = params.get('cat');
  const urlFeed = params.get('feed');
  const urlUser = params.get('user');

  let saved: Partial<SavedUiNav> = {};
  try {
    const raw = window.localStorage.getItem(UI_NAV_STORAGE_KEY);
    if (raw) {
      saved = JSON.parse(raw) as Partial<SavedUiNav>;
    }
  } catch {
    saved = {};
  }

  const normalizeTab = (v: unknown): BottomNavTab | null => {
    if (v === 'shop') return 'live';
    if (v === 'home' || v === 'live' || v === 'inbox' || v === 'profile') return v;
    return null;
  };
  const validFeed = (v: unknown): v is FeedModeTab =>
    v === 'foryou' || v === 'following' || v === 'live';
  const normalizeCat = (v: unknown): StreamCategory =>
    typeof v === 'string' && VALID_CATEGORIES.has(v as StreamCategory)
      ? (v as StreamCategory)
      : 'Semua';

  if (urlRoom || urlTab || urlCreate || urlFeed || urlUser || urlExplore) {
    return {
      bottomTab: normalizeTab(urlTab) ?? 'home',
      feedTab: validFeed(urlFeed) ? urlFeed : 'foryou',
      createOpen: urlCreate === 'video' || urlCreate === 'photo' || urlCreate === 'live',
      createInitialTab:
        urlCreate === 'live' ? 'live' : urlCreate === 'photo' ? 'photo' : 'video',
      createInitialPrivate: urlPrivate === '1',
      exploreOpen: urlExplore === '1',
      activeCategory: normalizeCat(urlCat ?? saved.activeCategory),
      activeRoomId: urlRoom ?? (typeof saved.activeRoomId === 'string' ? saved.activeRoomId : null),
      viewedProfileUserId: urlUser ?? null,
    };
  }

  return {
    bottomTab: normalizeTab(saved.bottomTab) ?? 'home',
    feedTab: validFeed(saved.feedTab) ? saved.feedTab : 'foryou',
    createOpen: Boolean(saved.createOpen),
    createInitialTab:
      saved.createInitialTab === 'live'
        ? 'live'
        : saved.createInitialTab === 'photo'
          ? 'photo'
          : 'video',
    createInitialPrivate: Boolean(saved.createInitialPrivate),
    exploreOpen: Boolean(saved.exploreOpen),
    activeCategory: normalizeCat(saved.activeCategory),
    activeRoomId: typeof saved.activeRoomId === 'string' ? saved.activeRoomId : null,
    viewedProfileUserId:
      typeof saved.viewedProfileUserId === 'string' ? saved.viewedProfileUserId : null,
  };
}

export default function App() {
  const [initialNav] = useState<SavedUiNav>(() => readInitialUiNav());

  // Auth token kept strictly in JS memory (never persisted to localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<PublicUser | null>(null);
  const [restoringSession, setRestoringSession] = useState(true);

  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [fypOrderIds, setFypOrderIds] = useState<string[]>([]);
  const [isRefreshingForYou, setIsRefreshingForYou] = useState(false);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [roomsError, setRoomsError] = useState<string | null>(null);

  const [activeCategory, setActiveCategory] = useState<StreamCategory>(initialNav.activeCategory);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(initialNav.activeRoomId);

  const [commentsByRoom, setCommentsByRoom] = useState<Record<string, LiveComment[]>>({});

  const [floatingHearts, setFloatingHearts] = useState<FloatingHeart[]>([]);
  const [activeGiftBanner, setActiveGiftBanner] = useState<LiveComment | null>(null);
  const [giftNotice, setGiftNotice] = useState<string | null>(null);
  const [endedLiveState, setEndedLiveState] = useState<{
    roomId: string;
    hostDisplayName: string;
    hostUsername: string;
    secondsLeft: number;
  } | null>(null);
  const [unlockedRoomIds, setUnlockedRoomIds] = useState<string[]>([]);
  const [unlockingRoomId, setUnlockingRoomId] = useState<string | null>(null);
  const [lockError, setLockError] = useState<string | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');
  const [dismissingWarning, setDismissingWarning] = useState(false);
  const [authContextMessage, setAuthContextMessage] = useState<string | null>(null);

  const [feedTab, setFeedTab] = useState<FeedModeTab>(initialNav.feedTab);
  const [createOpen, setCreateOpen] = useState(initialNav.createOpen);
  const [createInitialTab, setCreateInitialTab] = useState<'video' | 'photo' | 'live'>(
    initialNav.createInitialTab
  );
  const [createInitialPrivate, setCreateInitialPrivate] = useState(
    initialNav.createInitialPrivate
  );
  const [profileMenuRequest, setProfileMenuRequest] = useState<{
    page: 'menu' | 'topup';
    nonce: number;
  } | null>(null);
  const [viewedProfileUserId, setViewedProfileUserId] = useState<string | null>(
    initialNav.viewedProfileUserId
  );
  const [privatePreviewRoom, setPrivatePreviewRoom] = useState<LiveRoom | null>(null);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [exploreOpen, setExploreOpen] = useState(initialNav.exploreOpen);
  const [bottomTab, setBottomTab] = useState<BottomNavTab>(initialNav.bottomTab);
  const [followingOnly, setFollowingOnly] = useState(initialNav.feedTab === 'following');
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [latestChatEvent, setLatestChatEvent] = useState<ChatRealtimeEvent | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);
  const [latestCallEvent, setLatestCallEvent] = useState<CallRealtimeEvent | null>(null);
  const [localMediaStream, setLocalMediaStream] = useState<MediaStream | null>(null);
  const [localFacingMode, setLocalFacingMode] = useState<'user' | 'environment'>('user');
  const [localMicMuted, setLocalMicMuted] = useState(false);
  const [hostCameraLoading, setHostCameraLoading] = useState(false);
  const [hostCameraSwitching, setHostCameraSwitching] = useState(false);
  const [hostCameraError, setHostCameraError] = useState<string | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [remoteFacingMode, setRemoteFacingMode] = useState<'user' | 'environment'>('user');
  const [liveFrameUrl, setLiveFrameUrl] = useState<string | null>(null);
  const [viewerAudioMuted, setViewerAudioMuted] = useState(false);
  const [viewerAudioBlocked, setViewerAudioBlocked] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const activeCallRef = useRef<ActiveCallState | null>(null);
  const callEventNonceRef = useRef(0);
  const activeRoomIdRef = useRef<string | null>(activeRoomId);
  const authTokenRef = useRef<string | null>(authToken);
  const chatEventNonceRef = useRef(0);
  const localMediaStreamRef = useRef<MediaStream | null>(null);
  const localMicMutedRef = useRef(false);
  const hostCameraReqIdRef = useRef(0);
  const hostedRoomIdRef = useRef<string | null>(null);
  const autoResumedRoomIdRef = useRef<string | null>(null);
  const hostPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const hostPendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const viewerPeerRef = useRef<RTCPeerConnection | null>(null);
  const viewerPendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const viewerRemoteStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const hostVideoElRef = useRef<HTMLVideoElement | null>(null);
  const frameCaptureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const localFacingModeRef = useRef<'user' | 'environment'>('user');
  const viewerAudioMutedRef = useRef(false);
  const viewerAudioCtxRef = useRef<AudioContext | null>(null);
  const viewerNextAudioTimeRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const giftBannerTimerRef = useRef<number | null>(null);
  const giftNoticeTimerRef = useRef<number | null>(null);
  const roomsRef = useRef<LiveRoom[]>(rooms);
  const currentUserIdRef = useRef<string | null>(currentUser?.id ?? null);
  const bottomTabRef = useRef<BottomNavTab>(bottomTab);
  const hostLkRoomRef = useRef<LiveKitRoom | null>(null);
  const hostLkActiveRef = useRef(false);
  const viewerLkRoomRef = useRef<LiveKitRoom | null>(null);
  const viewerLkActiveRef = useRef(false);
  const viewerLkStreamRef = useRef<MediaStream | null>(null);
  const viewedVideoIdsRef = useRef<Set<string>>(new Set());
  const liveReturnTargetRef = useRef<'live' | 'inbox' | 'profile' | 'foryou'>('live');

  localMicMutedRef.current = localMicMuted;
  localFacingModeRef.current = localFacingMode;
  viewerAudioMutedRef.current = viewerAudioMuted;
  remoteStreamRef.current = remoteStream;
  roomsRef.current = rooms;
  currentUserIdRef.current = currentUser?.id ?? null;
  bottomTabRef.current = bottomTab;

  activeRoomIdRef.current = activeRoomId;
  authTokenRef.current = authToken;
  localMediaStreamRef.current = localMediaStream;

  useEffect(() => {
    if (!authToken || !currentUser?.id) {
      setUnreadChatCount(0);
      setLatestChatEvent(null);
      return;
    }
    let cancelled = false;
    void fetch('/api/chat/threads', {
      credentials: 'include',
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { totalUnread?: number } | null) => {
        if (!cancelled && d && typeof d.totalUnread === 'number') {
          setUnreadChatCount(d.totalUnread);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authToken, currentUser?.id]);

  const showGiftNotice = useCallback((message: string) => {
    setGiftNotice(message);
    if (giftNoticeTimerRef.current) {
      window.clearTimeout(giftNoticeTimerRef.current);
    }
    giftNoticeTimerRef.current = window.setTimeout(() => {
      setGiftNotice(null);
      giftNoticeTimerRef.current = null;
    }, 3000);
  }, []);

  const finalizeEndedLive = useCallback((roomId: string, shouldRedirect: boolean) => {
    setEndedLiveState((prev) => (prev?.roomId === roomId ? null : prev));
    setRooms((prev) => prev.filter((r) => r.id !== roomId));
    setFypOrderIds((prev) => prev.filter((id) => id !== roomId));
    setCommentsByRoom((prev) => {
      if (!(roomId in prev)) return prev;
      const next = { ...prev };
      delete next[roomId];
      return next;
    });
    if (!shouldRedirect) return;
    const otherLive = roomsRef.current.filter(
      (r) => !isStaticPostRoom(r) && r.isLive && r.id !== roomId
    );
    setCreateOpen(false);
    setExploreOpen(false);
    setMobileChatOpen(false);
    setFollowingOnly(false);
    setActiveCategory('Semua');
    if (otherLive.length > 0) {
      setFeedTab('live');
      setActiveRoomId(otherLive[0].id);
      setBottomTab('home');
    } else {
      setFeedTab('live');
      setActiveRoomId(null);
      setBottomTab('live');
    }
  }, []);

  useEffect(() => {
    if (!endedLiveState) return;
    // If viewer navigated away before countdown completed, clean up immediately
    if (bottomTab !== 'home' || activeRoomId !== endedLiveState.roomId) {
      finalizeEndedLive(endedLiveState.roomId, false);
      return;
    }
    if (endedLiveState.secondsLeft <= 0) {
      finalizeEndedLive(endedLiveState.roomId, true);
      return;
    }
    const timer = window.setTimeout(() => {
      setEndedLiveState((prev) =>
        prev && prev.roomId === endedLiveState.roomId
          ? { ...prev, secondsLeft: prev.secondsLeft - 1 }
          : prev
      );
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [endedLiveState, bottomTab, activeRoomId, finalizeEndedLive]);

  const filteredRooms = useMemo(() => {
    let list = rooms;
    if (feedTab === 'live') {
      list = list.filter((r) => !isStaticPostRoom(r));
    } else {
      // Beranda (Untuk Anda & Mengikuti) hanya menampilkan video & foto publik yang diunggah oleh pengguna
      list = list.filter(
        (r) =>
          isStaticPostRoom(r) &&
          !r.isPrivate &&
          Boolean(r.kind === 'photo' ? r.imageUrl || r.coverImage : r.videoUrl)
      );
      if ((feedTab === 'following' || followingOnly) && currentUser) {
        list = list.filter((r) => currentUser.followingIds.includes(r.hostId));
      }
    }
    if (activeCategory !== 'Semua') {
      list = list.filter((r) => r.category === activeCategory);
    }
    if (feedTab === 'foryou') {
      const rankMap = new Map<string, number>();
      fypOrderIds.forEach((id, idx) => rankMap.set(id, idx));
      list = [...list].sort((a, b) => {
        const ra = rankMap.get(a.id);
        const rb = rankMap.get(b.id);
        if (ra !== undefined && rb !== undefined) return ra - rb;
        if (ra !== undefined) return -1;
        if (rb !== undefined) return 1;
        const sa = a.fypScore ?? 0;
        const sb = b.fypScore ?? 0;
        if (sb !== sa) return sb - sa;
        return b.startedAt - a.startedAt;
      });
    }
    return list;
  }, [rooms, activeCategory, followingOnly, feedTab, currentUser, fypOrderIds]);

  const activeRoom = useMemo(() => {
    if (privatePreviewRoom) return privatePreviewRoom;
    if (filteredRooms.length === 0) return null;
    const match = filteredRooms.find((r) => r.id === activeRoomId);
    return match ?? filteredRooms[0];
  }, [privatePreviewRoom, filteredRooms, activeRoomId]);

  const hostedLiveRoom = useMemo(() => {
    if (!currentUser) return null;
    return (
      rooms.find((r) => r.hostId === currentUser.id && !isStaticPostRoom(r) && r.isLive) ?? null
    );
  }, [rooms, currentUser]);
  const isBroadcastingLive = Boolean(hostedLiveRoom);

  const resolvedRoomId = hostedLiveRoom?.id ?? activeRoom?.id ?? null;

  const activeRoomLockPrice =
    activeRoom && !isStaticPostRoom(activeRoom)
      ? Math.max(0, Math.floor(activeRoom.lockPriceCoins ?? 0))
      : 0;
  const isActiveRoomLocked = Boolean(
    activeRoom &&
      !isStaticPostRoom(activeRoom) &&
      activeRoomLockPrice > 0 &&
      activeRoom.hostId !== currentUser?.id &&
      !activeRoom.isUnlocked &&
      !unlockedRoomIds.includes(activeRoom.id)
  );

  useEffect(() => {
    if (resolvedRoomId && resolvedRoomId !== activeRoomId) {
      setActiveRoomId(resolvedRoomId);
    }
  }, [resolvedRoomId, activeRoomId]);

  useEffect(() => {
    if (!hostedLiveRoom) {
      autoResumedRoomIdRef.current = null;
      return;
    }
    setCreateOpen(false);
    setExploreOpen(false);
    setFollowingOnly(false);
    setBottomTab('home');
    setActiveRoomId(hostedLiveRoom.id);
    hostedRoomIdRef.current = hostedLiveRoom.id;
  }, [hostedLiveRoom]);

  const startHostCamera = useCallback(
    async (roomId: string, mode: 'user' | 'environment', isSwitch = false) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setHostCameraError('Browser ini tidak mendukung akses kamera langsung.');
        return;
      }

      const reqId = ++hostCameraReqIdRef.current;
      if (isSwitch) {
        setHostCameraSwitching(true);
      } else {
        setHostCameraLoading(true);
      }
      setHostCameraError(null);

      // Keep existing live audio track so flipping cameras doesn't drop audio or re-lock mic
      const prevStream = localMediaStreamRef.current;
      const keptAudioTracks = prevStream
        ? prevStream.getAudioTracks().filter((t) => t.readyState === 'live')
        : [];

      // Release video hardware BEFORE opening the next lens (prevents lock/blur/hang on mobile)
      if (prevStream) {
        prevStream.getVideoTracks().forEach((t) => t.stop());
        if (keptAudioTracks.length === 0) {
          prevStream.getAudioTracks().forEach((t) => t.stop());
        }
      }

      // Brief yield so mobile camera HAL finishes releasing the previous lens
      if (isSwitch) {
        await new Promise((resolve) => window.setTimeout(resolve, 120));
      }

      if (reqId !== hostCameraReqIdRef.current) return;

      const needAudio = keptAudioTracks.length === 0;
      const attemptConstraints: MediaStreamConstraints[] = needAudio
        ? [
            { video: { facingMode: { exact: mode } }, audio: true },
            { video: { facingMode: mode }, audio: true },
            { video: { facingMode: { exact: mode } }, audio: false },
            { video: { facingMode: mode }, audio: false },
            { video: true, audio: false },
          ]
        : [
            { video: { facingMode: { exact: mode } }, audio: false },
            { video: { facingMode: mode }, audio: false },
            { video: true, audio: false },
          ];

      let acquired: MediaStream | null = null;
      let lastErr: unknown = null;
      for (const constraints of attemptConstraints) {
        try {
          acquired = await navigator.mediaDevices.getUserMedia(constraints);
          break;
        } catch (err) {
          lastErr = err;
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            break;
          }
        }
      }

      if (reqId !== hostCameraReqIdRef.current) {
        acquired?.getTracks().forEach((t) => t.stop());
        return;
      }

      setHostCameraLoading(false);
      setHostCameraSwitching(false);

      if (!acquired) {
        keptAudioTracks.forEach((t) => t.stop());
        localMediaStreamRef.current = null;
        setLocalMediaStream(null);
        const denied =
          lastErr instanceof DOMException &&
          (lastErr.name === 'NotAllowedError' || lastErr.name === 'PermissionDeniedError');
        setHostCameraError(
          denied
            ? 'Izin kamera belum diaktifkan. Izinkan kamera lalu ketuk tombol di bawah.'
            : 'Kamera perangkat tidak dapat dibuka. Ketuk untuk mencoba lagi.'
        );
        return;
      }

      const combined = new MediaStream([
        ...acquired.getVideoTracks(),
        ...(needAudio ? acquired.getAudioTracks() : keptAudioTracks),
      ]);

      combined.getAudioTracks().forEach((track) => {
        track.enabled = !localMicMutedRef.current;
      });
      combined.getVideoTracks().forEach((track) => {
        track.enabled = true;
      });

      localMediaStreamRef.current = combined;
      setLocalFacingMode(mode);
      setLocalMediaStream(combined);

      // Replace tracks on any already-connected viewer peer connections
      const newVideoTrack = combined.getVideoTracks()[0] ?? null;
      const newAudioTrack = combined.getAudioTracks()[0] ?? null;
      for (const pc of hostPeersRef.current.values()) {
        for (const sender of pc.getSenders()) {
          if (sender.track?.kind === 'video' && newVideoTrack) {
            void sender.replaceTrack(newVideoTrack).catch(() => {});
          } else if (sender.track?.kind === 'audio' && newAudioTrack) {
            void sender.replaceTrack(newAudioTrack).catch(() => {});
          }
        }
      }

      // Update LiveKit SFU published tracks if active
      if (hostLkRoomRef.current && hostLkActiveRef.current) {
        void syncHostTracksToLiveKit(
          hostLkRoomRef.current,
          combined,
          localMicMutedRef.current
        ).catch(() => {});
      }

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'rtc:host-facing', roomId, facingMode: mode }));
        if (!hostLkActiveRef.current) {
          ws.send(JSON.stringify({ type: 'rtc:host-ready', roomId }));
        }
      }
    },
    []
  );

  // Auto-resume host camera once if a user reloads into an active live room without a local stream
  useEffect(() => {
    if (!hostedLiveRoom) return;
    const hasLiveTrack = Boolean(
      localMediaStream?.getVideoTracks().some((t) => t.readyState === 'live')
    );
    if (hasLiveTrack) return;
    if (autoResumedRoomIdRef.current === hostedLiveRoom.id) return;
    autoResumedRoomIdRef.current = hostedLiveRoom.id;
    void startHostCamera(hostedLiveRoom.id, localFacingMode);
  }, [hostedLiveRoom, localMediaStream, localFacingMode, startHostCamera]);

  const spawnHearts = useCallback((count: number) => {
    const palette = ['#FF3358', '#FF6B86', '#FB7185', '#F43F5E'];
    const batch: FloatingHeart[] = Array.from({ length: count }).map((_, idx) => ({
      id: `heart_${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${idx}`,
      driftX: Math.round((Math.random() - 0.5) * 44),
      color: palette[idx % palette.length],
    }));

    setFloatingHearts((prev) => [...prev.slice(-24), ...batch]);

    window.setTimeout(() => {
      const batchIds = new Set(batch.map((b) => b.id));
      setFloatingHearts((prev) => prev.filter((h) => !batchIds.has(h.id)));
    }, 1950);
  }, []);

  // Sync non-sensitive UI view state to URL query params and localStorage so refresh stays on the current page
  useEffect(() => {
    const nextRoomId = resolvedRoomId ?? activeRoomId;
    const stateToSave: SavedUiNav = {
      bottomTab,
      feedTab,
      createOpen,
      createInitialTab,
      createInitialPrivate,
      exploreOpen,
      activeCategory,
      activeRoomId: nextRoomId,
      viewedProfileUserId,
    };
    try {
      window.localStorage.setItem(UI_NAV_STORAGE_KEY, JSON.stringify(stateToSave));
    } catch {
      // Ignore storage failures in restricted contexts
    }

    const params = new URLSearchParams();
    if (createOpen) {
      params.set('create', createInitialTab);
      if (createInitialPrivate) {
        params.set('private', '1');
      }
    } else if (viewedProfileUserId) {
      params.set('user', viewedProfileUserId);
    } else if (bottomTab !== 'home') {
      params.set('tab', bottomTab);
      if (bottomTab === 'live') {
        try {
          const curLive = new URLSearchParams(window.location.search).get('live');
          if (curLive === 'vip' || window.localStorage.getItem('kliplive_live_tab') === 'vip') {
            params.set('live', 'vip');
          }
        } catch {
          // Ignore storage failures
        }
      }
    } else {
      if (exploreOpen) {
        params.set('explore', '1');
      }
      if (activeCategory !== 'Semua') {
        params.set('cat', activeCategory);
      }
      if (feedTab !== 'foryou') {
        params.set('feed', feedTab);
      }
      if (nextRoomId) {
        params.set('room', nextRoomId);
      }
    }

    const query = params.toString();
    const nextUrl = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
    window.history.replaceState(window.history.state, '', nextUrl);
  }, [
    bottomTab,
    feedTab,
    createOpen,
    createInitialTab,
    createInitialPrivate,
    exploreOpen,
    activeCategory,
    resolvedRoomId,
    activeRoomId,
    viewedProfileUserId,
  ]);

  const closeHostPeers = useCallback(() => {
    for (const pc of hostPeersRef.current.values()) {
      pc.close();
    }
    hostPeersRef.current.clear();
    hostPendingIceRef.current.clear();
    if (hostLkRoomRef.current) {
      void hostLkRoomRef.current.disconnect().catch(() => {});
      hostLkRoomRef.current = null;
    }
    hostLkActiveRef.current = false;
    hostedRoomIdRef.current = null;
  }, []);

  const closeViewerPeer = useCallback(() => {
    if (viewerPeerRef.current) {
      viewerPeerRef.current.close();
      viewerPeerRef.current = null;
    }
    viewerPendingIceRef.current = [];
    viewerRemoteStreamRef.current = null;
    if (viewerLkRoomRef.current) {
      void viewerLkRoomRef.current.disconnect().catch(() => {});
      viewerLkRoomRef.current = null;
    }
    viewerLkActiveRef.current = false;
    viewerLkStreamRef.current = null;
    setRemoteStream(null);
  }, []);

  const handleHostVideoElement = useCallback((el: HTMLVideoElement | null) => {
    hostVideoElRef.current = el;
  }, []);

  const captureAndSendLiveFrame = useCallback(() => {
    if (hostLkActiveRef.current) return;
    const roomId = hostedRoomIdRef.current;
    const stream = localMediaStreamRef.current;
    const ws = wsRef.current;
    const videoEl = hostVideoElRef.current;
    if (!roomId || !stream || !videoEl || !ws || ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > 512_000) return;

    const videoTrack = stream.getVideoTracks().find((t) => t.readyState === 'live');
    if (!videoTrack) return;

    if (videoEl.readyState < 2 || videoEl.videoWidth <= 0 || videoEl.videoHeight <= 0) {
      return;
    }

    let canvas = frameCaptureCanvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      frameCaptureCanvasRef.current = canvas;
    }
    const maxW = 360;
    const scale = Math.min(1, maxW / videoEl.videoWidth);
    const w = Math.max(1, Math.round(videoEl.videoWidth * scale));
    const h = Math.max(1, Math.round(videoEl.videoHeight * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Mirror horizontally for front camera so viewers see the exact same left/right motion as the broadcaster
    ctx.save();
    if (localFacingModeRef.current === 'user') {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoEl, 0, 0, w, h);
    ctx.restore();
    const frame = canvas.toDataURL('image/jpeg', 0.55);
    if (frame.length <= 200_000) {
      ws.send(JSON.stringify({ type: 'live:frame', roomId, frame }));
    }
  }, []);

  const unlockViewerAudio = useCallback(() => {
    if (viewerLkRoomRef.current) {
      void viewerLkRoomRef.current
        .startAudio()
        .then(() => setViewerAudioBlocked(false))
        .catch(() => setViewerAudioBlocked(true));
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!viewerAudioCtxRef.current || viewerAudioCtxRef.current.state === 'closed') {
      viewerAudioCtxRef.current = new AudioCtx();
      viewerNextAudioTimeRef.current = 0;
    }
    const ctx = viewerAudioCtxRef.current;
    setViewerAudioMuted(false);
    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => setViewerAudioBlocked(false))
        .catch(() => setViewerAudioBlocked(true));
    } else {
      setViewerAudioBlocked(false);
    }
  }, []);

  const playRelayedAudioChunk = useCallback((base64Audio: string, sampleRate: number) => {
    if (viewerAudioMutedRef.current) return;
    // Skip relay playback if WebRTC already delivers a live audio track to avoid echo
    const rtcHasAudio = Boolean(
      remoteStreamRef.current?.getAudioTracks().some((t) => t.readyState === 'live' && t.enabled)
    );
    if (rtcHasAudio) return;

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!viewerAudioCtxRef.current || viewerAudioCtxRef.current.state === 'closed') {
      viewerAudioCtxRef.current = new AudioCtx();
      viewerNextAudioTimeRef.current = 0;
    }
    const ctx = viewerAudioCtxRef.current;
    if (ctx.state === 'suspended') {
      setViewerAudioBlocked(true);
      void ctx
        .resume()
        .then(() => setViewerAudioBlocked(false))
        .catch(() => setViewerAudioBlocked(true));
      return;
    }
    setViewerAudioBlocked(false);

    const floatData = pcm16Base64ToFloat32(base64Audio);
    if (!floatData || floatData.length === 0) return;

    const buffer = ctx.createBuffer(1, floatData.length, sampleRate);
    buffer.getChannelData(0).set(floatData);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt =
      viewerNextAudioTimeRef.current < now || viewerNextAudioTimeRef.current > now + 1.2
        ? now + 0.04
        : viewerNextAudioTimeRef.current;
    source.start(startAt);
    viewerNextAudioTimeRef.current = startAt + buffer.duration;
  }, []);

  // Stream real-time relay frames directly from the active mounted live video element
  useEffect(() => {
    if (!hostedLiveRoom || !localMediaStream) {
      return;
    }
    const warmup = window.setTimeout(captureAndSendLiveFrame, 150);
    const timer = window.setInterval(captureAndSendLiveFrame, 220);
    return () => {
      window.clearTimeout(warmup);
      window.clearInterval(timer);
    };
  }, [hostedLiveRoom, localMediaStream, captureAndSendLiveFrame]);

  // Stream real-time PCM microphone audio over WebSocket so viewers always hear the broadcaster
  useEffect(() => {
    if (!hostedLiveRoom || !localMediaStream) return;
    const audioTrack = localMediaStream.getAudioTracks().find((t) => t.readyState === 'live');
    if (!audioTrack) return;

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const roomId = hostedLiveRoom.id;
    const targetRate = 16000;
    let ctx: AudioContext | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let processor: ScriptProcessorNode | null = null;
    let silentGain: GainNode | null = null;

    try {
      ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const audioOnlyStream = new MediaStream([audioTrack]);
      source = ctx.createMediaStreamSource(audioOnlyStream);
      processor = ctx.createScriptProcessor(4096, 1, 1);
      silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      processor.onaudioprocess = (ev) => {
        if (hostLkActiveRef.current) return;
        if (localMicMutedRef.current) return;
        const ws = wsRef.current;
        if (!ws || ws.readyState !== WebSocket.OPEN) return;
        if (ws.bufferedAmount > 256_000) return;
        if (hostedRoomIdRef.current !== roomId) return;

        const input = ev.inputBuffer.getChannelData(0);
        const audio = float32ToPcm16Base64(input, ev.inputBuffer.sampleRate, targetRate);
        if (audio && audio.length <= 32_000) {
          ws.send(JSON.stringify({ type: 'live:audio', roomId, audio, sampleRate: targetRate }));
        }
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);
    } catch {
      // Ignore if AudioContext cannot start
    }

    return () => {
      try {
        processor?.disconnect();
        source?.disconnect();
        silentGain?.disconnect();
        void ctx?.close().catch(() => {});
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [hostedLiveRoom, localMediaStream]);

  // Connect broadcaster to LiveKit SFU when LIVEKIT_* env vars are configured on the server
  useEffect(() => {
    if (!hostedLiveRoom || !localMediaStream || !authToken) return;
    const roomId = hostedLiveRoom.id;
    let cancelled = false;
    const abort = new AbortController();

    async function ensureHostLiveKit() {
      if (hostLkRoomRef.current && hostLkActiveRef.current) {
        await syncHostTracksToLiveKit(
          hostLkRoomRef.current,
          localMediaStream!,
          localMicMutedRef.current
        ).catch(() => {});
        return;
      }

      try {
        const res = await requestLiveKitToken(roomId, authToken, abort.signal);
        if (cancelled || !res.enabled || !res.url || !res.token) return;

        const lkRoom = createLiveKitRoom();
        lkRoom.on(RoomEvent.Disconnected, () => {
          if (hostLkRoomRef.current === lkRoom) {
            hostLkRoomRef.current = null;
            hostLkActiveRef.current = false;
          }
        });

        await lkRoom.connect(res.url, res.token);
        if (cancelled || hostedRoomIdRef.current !== roomId) {
          void lkRoom.disconnect().catch(() => {});
          return;
        }

        hostLkRoomRef.current = lkRoom;
        hostLkActiveRef.current = true;
        await syncHostTracksToLiveKit(lkRoom, localMediaStream!, localMicMutedRef.current);

        // Close any P2P fallback peer connections now that SFU carries media
        for (const pc of hostPeersRef.current.values()) {
          pc.close();
        }
        hostPeersRef.current.clear();
        hostPendingIceRef.current.clear();
      } catch {
        if (!cancelled) {
          hostLkActiveRef.current = false;
        }
      }
    }

    void ensureHostLiveKit();
    return () => {
      cancelled = true;
      abort.abort();
    };
  }, [hostedLiveRoom, localMediaStream, authToken]);

  // Disconnect host LiveKit room when broadcast ends
  useEffect(() => {
    if (hostedLiveRoom) return;
    if (hostLkRoomRef.current) {
      void hostLkRoomRef.current.disconnect().catch(() => {});
      hostLkRoomRef.current = null;
    }
    hostLkActiveRef.current = false;
  }, [hostedLiveRoom]);

  const refreshFyp = useCallback(async () => {
    try {
      const res = await fetch('/api/fyp', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { videos?: LiveRoom[] };
      const ranked = data.videos ?? [];
      setFypOrderIds(ranked.map((v) => v.id));
    } catch {
      // Fallback gracefully to rooms ordering
    }
  }, []);

  const refreshRooms = useCallback(async (showSpinner = false) => {
    try {
      if (showSpinner) setLoadingRooms(true);
      const headers: Record<string, string> = {};
      if (authTokenRef.current) {
        headers.Authorization = `Bearer ${authTokenRef.current}`;
      }
      const res = await fetch('/api/rooms', {
        cache: 'no-store',
        credentials: 'include',
        headers,
      });
      const data = (await res.json()) as { rooms?: LiveRoom[] };
      const list = data.rooms ?? [];
      setRooms(list);
      if (list.length > 0 && !activeRoomIdRef.current) {
        setActiveRoomId(list[0].id);
      }
      setRoomsError(null);
    } catch {
      if (showSpinner) {
        setRoomsError('Gagal memuat daftar siaran langsung.');
      }
    } finally {
      if (showSpinner) setLoadingRooms(false);
    }
  }, []);

  // Restore active cookie session on mount & load initial rooms
  useEffect(() => {
    let active = true;
    async function restoreSession() {
      try {
        const res = await fetch('/api/auth/me', { credentials: 'include' });
        if (!res.ok) {
          if (active && res.status === 403) {
            try {
              const errData = (await res.json()) as { error?: string; code?: string };
              if (errData.code === 'account_blocked') {
                setAuthModalMode('login');
                setAuthContextMessage(
                  errData.error || 'Akun Anda telah diblokir oleh admin.'
                );
                setAuthModalOpen(true);
              }
            } catch {
              // Ignore JSON parse error
            }
          }
          return;
        }
        if (!active) return;
        const data = (await res.json()) as { token?: string; user?: PublicUser };
        if (active && data.token && data.user) {
          setAuthToken(data.token);
          setCurrentUser(data.user);
        }
      } catch {
        // Not signed in yet
      } finally {
        if (active) setRestoringSession(false);
      }
    }

    void restoreSession();
    void refreshRooms(true);
    void refreshFyp();
    return () => {
      active = false;
    };
  }, [refreshRooms, refreshFyp]);

  // Refetch live rooms whenever opening the LIVE tab or returning to the browser tab
  useEffect(() => {
    if (bottomTab === 'live') {
      void refreshRooms(false);
    }
  }, [bottomTab, refreshRooms]);

  useEffect(() => {
    function onVisibilityChange() {
      if (document.visibilityState === 'visible') {
        void refreshRooms(false);
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [refreshRooms]);

  // WebSocket Connection with Reconnect + Idempotent Handlers + WebRTC Signaling
  useEffect(() => {
    let unmounted = false;

    function connect() {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmounted) return;
        if (authTokenRef.current) {
          ws.send(JSON.stringify({ type: 'auth', token: authTokenRef.current }));
        }
        if (activeRoomIdRef.current) {
          ws.send(JSON.stringify({ type: 'room:join', roomId: activeRoomIdRef.current }));
        }
        if (hostedRoomIdRef.current && localMediaStreamRef.current && authTokenRef.current) {
          ws.send(JSON.stringify({ type: 'rtc:host-ready', roomId: hostedRoomIdRef.current }));
        }
        void refreshRooms(false);
      };

      ws.onmessage = (event) => {
        if (unmounted) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = typeof msg.type === 'string' ? msg.type : '';

        if (type === 'room:init') {
          const room = msg.room as LiveRoom | undefined;
          const comments = msg.comments as LiveComment[] | undefined;
          if (room) {
            setRooms((prev) =>
              prev.some((r) => r.id === room.id)
                ? prev.map((r) => (r.id === room.id ? room : r))
                : [room, ...prev]
            );
            if (Array.isArray(comments)) {
              setCommentsByRoom((prev) => ({
                ...prev,
                [room.id]: comments,
              }));
            }
          }
          return;
        }

        if (type === 'chat:message') {
          const message = msg.message as DirectMessage | undefined;
          if (!message) return;
          chatEventNonceRef.current += 1;
          setLatestChatEvent({
            nonce: chatEventNonceRef.current,
            type: 'chat:message',
            message,
            sender: msg.sender as ChatPeer | undefined,
            recipient: msg.recipient as ChatPeer | undefined,
          });
          if (
            bottomTabRef.current !== 'inbox' &&
            currentUserIdRef.current &&
            message.recipientId === currentUserIdRef.current
          ) {
            setUnreadChatCount((prev) => prev + 1);
          }
          return;
        }

        if (
          type === 'call:invite' ||
          type === 'call:accept' ||
          type === 'call:reject' ||
          type === 'call:end' ||
          type === 'call:unavailable' ||
          type === 'call:offer' ||
          type === 'call:answer' ||
          type === 'call:ice'
        ) {
          const callId = typeof msg.callId === 'string' ? msg.callId : '';
          if (!callId) return;
          if (type === 'call:invite') {
            const fromUser = msg.fromUser as ChatPeer | undefined;
            const fromUserId = typeof msg.fromUserId === 'string' ? msg.fromUserId : '';
            const mode: CallMode = msg.mode === 'video' ? 'video' : 'audio';
            if (!fromUser || !fromUserId) return;
            if (activeCallRef.current) {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'call:reject',
                    callId,
                    targetUserId: fromUserId,
                    reason: 'Pengguna sedang dalam panggilan lain.',
                  })
                );
              }
              return;
            }
            const incoming: ActiveCallState = {
              callId,
              peer: fromUser,
              mode,
              direction: 'incoming',
            };
            activeCallRef.current = incoming;
            setActiveCall(incoming);
            return;
          }
          callEventNonceRef.current += 1;
          setLatestCallEvent({
            nonce: callEventNonceRef.current,
            type,
            callId,
            fromUserId: typeof msg.fromUserId === 'string' ? msg.fromUserId : undefined,
            fromUser: msg.fromUser as ChatPeer | undefined,
            mode: msg.mode === 'video' ? 'video' : msg.mode === 'audio' ? 'audio' : undefined,
            reason: typeof msg.reason === 'string' ? msg.reason : undefined,
            sdp: msg.sdp as RTCSessionDescriptionInit | undefined,
            candidate: msg.candidate as RTCIceCandidateInit | undefined,
          });
          return;
        }

        if (type === 'chat:read') {
          const threadId = typeof msg.threadId === 'string' ? msg.threadId : '';
          const readerId = typeof msg.readerId === 'string' ? msg.readerId : '';
          const peerId = typeof msg.peerId === 'string' ? msg.peerId : '';
          if (!threadId) return;
          chatEventNonceRef.current += 1;
          setLatestChatEvent({
            nonce: chatEventNonceRef.current,
            type: 'chat:read',
            threadId,
            readerId,
            peerId,
          });
          if (
            bottomTabRef.current !== 'inbox' &&
            currentUserIdRef.current &&
            readerId === currentUserIdRef.current &&
            authTokenRef.current
          ) {
            void fetch('/api/chat/threads', {
              credentials: 'include',
              headers: { Authorization: `Bearer ${authTokenRef.current}` },
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((d: { totalUnread?: number } | null) => {
                if (d && typeof d.totalUnread === 'number') {
                  setUnreadChatCount(d.totalUnread);
                }
              })
              .catch(() => {});
          }
          return;
        }

        if (type === 'auth:ack') {
          if (msg.authenticated) {
            void refreshRooms(false);
            if (authTokenRef.current) {
              void fetch('/api/chat/threads', {
                credentials: 'include',
                headers: { Authorization: `Bearer ${authTokenRef.current}` },
              })
                .then((r) => (r.ok ? r.json() : null))
                .then((d: { totalUnread?: number } | null) => {
                  if (d && typeof d.totalUnread === 'number') {
                    setUnreadChatCount(d.totalUnread);
                  }
                })
                .catch(() => {});
            }
            if (activeRoomIdRef.current) {
              ws.send(JSON.stringify({ type: 'room:join', roomId: activeRoomIdRef.current }));
            }
            if (hostedRoomIdRef.current && localMediaStreamRef.current) {
              ws.send(JSON.stringify({ type: 'rtc:host-ready', roomId: hostedRoomIdRef.current }));
              captureAndSendLiveFrame();
            }
          }
          return;
        }

        if (type === 'room:viewers') {
          const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
          const viewersCount = typeof msg.viewersCount === 'number' ? msg.viewersCount : 0;
          if (!roomId) return;
          setRooms((prev) =>
            prev.map((r) =>
              r.id === roomId && !isStaticPostRoom(r) ? { ...r, viewersCount } : r
            )
          );
          if (roomId === hostedRoomIdRef.current && localMediaStreamRef.current) {
            captureAndSendLiveFrame();
          }
          return;
        }

        if (type === 'comment:created') {
          if (!authTokenRef.current) return;
          const comment = msg.comment as LiveComment | undefined;
          if (!comment) return;
          // Idempotent insert by comment.id
          setCommentsByRoom((prev) => {
            const existing = prev[comment.roomId] ?? [];
            if (existing.some((c) => c.id === comment.id)) return prev;
            return {
              ...prev,
              [comment.roomId]: [...existing.slice(-119), comment],
            };
          });
          return;
        }

        if (type === 'like:burst') {
          const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
          const likesCount = typeof msg.likesCount === 'number' ? msg.likesCount : 0;
          const burstCount = typeof msg.burstCount === 'number' ? msg.burstCount : 1;
          if (!roomId) return;
          setRooms((prev) =>
            prev.map((r) => (r.id === roomId ? { ...r, likesCount } : r))
          );
          if (roomId === activeRoomIdRef.current) {
            spawnHearts(burstCount);
          }
          return;
        }

        if (type === 'gift:received') {
          const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
          const giftsCoins = typeof msg.giftsCoins === 'number' ? msg.giftsCoins : 0;
          const comment = msg.comment as LiveComment | undefined;
          if (!roomId) return;
          setRooms((prev) =>
            prev.map((r) => (r.id === roomId ? { ...r, giftsCoins } : r))
          );
          if (comment) {
            setCommentsByRoom((prev) => {
              const existing = prev[roomId] ?? [];
              if (existing.some((c) => c.id === comment.id)) return prev;
              return {
                ...prev,
                [roomId]: [...existing.slice(-119), comment],
              };
            });
            if (roomId === activeRoomIdRef.current) {
              setActiveGiftBanner(comment);
              if (giftBannerTimerRef.current) {
                window.clearTimeout(giftBannerTimerRef.current);
              }
              giftBannerTimerRef.current = window.setTimeout(() => {
                setActiveGiftBanner(null);
              }, 3500);
            }
          }
          return;
        }

        if (type === 'room:created') {
          const room = msg.room as LiveRoom | undefined;
          if (!room) return;
          if (!authTokenRef.current && !isStaticPostRoom(room)) return;
          setRooms((prev) =>
            prev.some((r) => r.id === room.id) ? prev : [room, ...prev]
          );
          return;
        }

        if (type === 'room:updated') {
          const room = msg.room as LiveRoom | undefined;
          if (!room) return;
          setRooms((prev) =>
            prev.some((r) => r.id === room.id)
              ? prev.map((r) => (r.id === room.id ? room : r))
              : prev
          );
          return;
        }

        if (type === 'wallet:updated') {
          const nextBalance = typeof msg.coinBalance === 'number' ? msg.coinBalance : null;
          if (nextBalance !== null) {
            setCurrentUser((prev) => (prev ? { ...prev, coinBalance: nextBalance } : prev));
          }
          return;
        }

        if (type === 'gift:error') {
          const message =
            typeof msg.message === 'string' && msg.message.trim()
              ? msg.message
              : 'Koin tidak cukup';
          if (typeof msg.coinBalance === 'number') {
            const synced = msg.coinBalance;
            setCurrentUser((prev) => (prev ? { ...prev, coinBalance: synced } : prev));
          }
          showGiftNotice(message);
          return;
        }

        if (type === 'account:warning') {
          const warningMessage =
            typeof msg.warningMessage === 'string' && msg.warningMessage.trim()
              ? msg.warningMessage.trim()
              : null;
          const warningCount = typeof msg.warningCount === 'number' ? msg.warningCount : undefined;
          const warnedAt = typeof msg.warnedAt === 'number' ? msg.warnedAt : null;
          setCurrentUser((prev) =>
            prev
              ? {
                  ...prev,
                  warningMessage,
                  ...(warningCount !== undefined ? { warningCount } : {}),
                  warnedAt,
                }
              : prev
          );
          return;
        }

        if (type === 'account:live-access') {
          const liveApproved = Boolean(msg.liveApproved);
          const canGoLive = Boolean(msg.canGoLive);
          setCurrentUser((prev) =>
            prev
              ? {
                  ...prev,
                  liveApproved,
                  canGoLive,
                }
              : prev
          );
          return;
        }

        if (type === 'account:monetization') {
          const raw = msg.monetization as Record<string, unknown> | undefined;
          if (raw && typeof raw === 'object') {
            setCurrentUser((prev) =>
              prev
                ? {
                    ...prev,
                    monetization: {
                      video: Boolean(raw.video),
                      ads: Boolean(raw.ads),
                      subscription: Boolean(raw.subscription),
                      live: Boolean(raw.live),
                      allContent: Boolean(raw.allContent),
                    },
                  }
                : prev
            );
          }
          return;
        }

        if (type === 'account:blocked') {
          const reason =
            typeof msg.reason === 'string' && msg.reason.trim()
              ? `Akun Anda diblokir oleh admin. Alasan: ${msg.reason.trim()}`
              : 'Akun Anda telah diblokir oleh admin.';
          try {
            window.localStorage.removeItem('kliplive_events_open');
            if (window.location.hash === '#events') {
              window.history.replaceState(
                null,
                '',
                `${window.location.pathname}${window.location.search}`
              );
            }
          } catch {
            // Ignore storage/history failures
          }
          closeHostPeers();
          closeViewerPeer();
          setUnlockedRoomIds([]);
          setLockError(null);
          if (localMediaStreamRef.current) {
            localMediaStreamRef.current.getTracks().forEach((t) => t.stop());
            setLocalMediaStream(null);
          }
          void fetch('/api/auth/logout', {
            method: 'POST',
            credentials: 'include',
            headers: { 'X-Requested-With': 'XMLHttpRequest' },
          });
          authTokenRef.current = null;
          setAuthToken(null);
          setCurrentUser(null);
          setCommentsByRoom({});
          setRooms((prev) => prev.filter((r) => isStaticPostRoom(r) && !r.isPrivate));
          setMobileChatOpen(false);
          setCreateOpen(false);
          setViewedProfileUserId(null);
          setPrivatePreviewRoom(null);
          setFollowingOnly(false);
          setFeedTab('foryou');
          setBottomTab('home');
          setAuthModalMode('login');
          setAuthContextMessage(reason);
          setAuthModalOpen(true);
          return;
        }

        if (type === 'room:ended') {
          const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
          if (!roomId) return;
          const endedRoom = roomsRef.current.find((r) => r.id === roomId);
          const isViewerWatchingEndedLive = Boolean(
            endedRoom &&
              !isStaticPostRoom(endedRoom) &&
              activeRoomIdRef.current === roomId &&
              hostedRoomIdRef.current !== roomId &&
              endedRoom.hostId !== currentUserIdRef.current &&
              bottomTabRef.current === 'home'
          );

          if (hostedRoomIdRef.current === roomId) {
            closeHostPeers();
          }
          if (activeRoomIdRef.current === roomId) {
            closeViewerPeer();
            setLiveFrameUrl(null);
            viewerNextAudioTimeRef.current = 0;
          }

          if (isViewerWatchingEndedLive && endedRoom) {
            setEndedLiveState({
              roomId,
              hostDisplayName: endedRoom.hostDisplayName,
              hostUsername: endedRoom.hostUsername,
              secondsLeft: 5,
            });
            return;
          }

          setRooms((prev) => prev.filter((r) => r.id !== roomId));
          setFypOrderIds((prev) => prev.filter((id) => id !== roomId));
          setCommentsByRoom((prev) => {
            if (!(roomId in prev)) return prev;
            const next = { ...prev };
            delete next[roomId];
            return next;
          });
          return;
        }

        if (type === 'rtc:viewer-joined') {
          if (hostLkActiveRef.current) return;
          const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
          const viewerId = typeof msg.viewerId === 'string' ? msg.viewerId : '';
          const stream = localMediaStreamRef.current;
          if (!roomId || !viewerId || !stream || hostedRoomIdRef.current !== roomId) return;

          // Push an immediate live frame so the joining viewer sees real-time video instantly
          captureAndSendLiveFrame();

          if (typeof RTCPeerConnection === 'undefined') return;

          const existing = hostPeersRef.current.get(viewerId);
          if (existing) existing.close();
          hostPendingIceRef.current.set(viewerId, []);

          const pc = new RTCPeerConnection(RTC_CONFIG);
          hostPeersRef.current.set(viewerId, pc);
          stream.getTracks().forEach((track) => {
            pc.addTrack(track, stream);
          });
          pc.onicecandidate = (ev) => {
            if (ev.candidate && ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'rtc:ice',
                  roomId,
                  viewerId,
                  candidate: ev.candidate,
                })
              );
            }
          };
          pc.onconnectionstatechange = () => {
            if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
              hostPeersRef.current.delete(viewerId);
              hostPendingIceRef.current.delete(viewerId);
            }
          };
          void pc
            .createOffer()
            .then((offer) => pc.setLocalDescription(offer).then(() => offer))
            .then((offer) => {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'rtc:offer',
                    roomId,
                    viewerId,
                    sdp: offer,
                    facingMode: localFacingModeRef.current,
                  })
                );
              }
            })
            .catch(() => {
              pc.close();
              hostPeersRef.current.delete(viewerId);
              hostPendingIceRef.current.delete(viewerId);
            });
          return;
        }

        if (type === 'rtc:viewer-left') {
          const viewerId = typeof msg.viewerId === 'string' ? msg.viewerId : '';
          const pc = hostPeersRef.current.get(viewerId);
          if (pc) {
            pc.close();
            hostPeersRef.current.delete(viewerId);
          }
          hostPendingIceRef.current.delete(viewerId);
          return;
        }

        if (type === 'rtc:offer') {
          const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
          const sdp = msg.sdp as RTCSessionDescriptionInit | undefined;
          if (!roomId || !sdp || roomId !== activeRoomIdRef.current) return;
          if (typeof RTCPeerConnection === 'undefined') return;
          setRemoteFacingMode(msg.facingMode === 'environment' ? 'environment' : 'user');

          closeViewerPeer();
          const pc = new RTCPeerConnection(RTC_CONFIG);
          viewerPeerRef.current = pc;
          const assembled = new MediaStream();
          viewerRemoteStreamRef.current = assembled;

          pc.ontrack = (ev) => {
            const incomingStream = ev.streams[0];
            if (incomingStream) {
              incomingStream.getTracks().forEach((track) => {
                if (!assembled.getTracks().some((t) => t.id === track.id)) {
                  assembled.addTrack(track);
                }
              });
            } else if (!assembled.getTracks().some((t) => t.id === ev.track.id)) {
              assembled.addTrack(ev.track);
            }
            if (assembled.getVideoTracks().length > 0) {
              setRemoteStream(new MediaStream(assembled.getTracks()));
            }
          };
          pc.onicecandidate = (ev) => {
            if (ev.candidate && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'rtc:ice', roomId, candidate: ev.candidate }));
            }
          };
          pc.onconnectionstatechange = () => {
            if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
              if (viewerPeerRef.current === pc) {
                viewerPeerRef.current = null;
                viewerRemoteStreamRef.current = null;
                setRemoteStream(null);
              }
            }
          };

          void pc
            .setRemoteDescription(new RTCSessionDescription(sdp))
            .then(async () => {
              const queued = viewerPendingIceRef.current.splice(0);
              for (const c of queued) {
                await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
              }
              return pc.createAnswer();
            })
            .then((answer) => pc.setLocalDescription(answer).then(() => answer))
            .then((answer) => {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'rtc:answer', roomId, sdp: answer }));
              }
            })
            .catch(() => {
              pc.close();
              if (viewerPeerRef.current === pc) {
                viewerPeerRef.current = null;
                viewerRemoteStreamRef.current = null;
                setRemoteStream(null);
              }
            });
          return;
        }

        if (type === 'rtc:answer') {
          const viewerId = typeof msg.viewerId === 'string' ? msg.viewerId : '';
          const sdp = msg.sdp as RTCSessionDescriptionInit | undefined;
          const pc = hostPeersRef.current.get(viewerId);
          if (pc && sdp) {
            void pc
              .setRemoteDescription(new RTCSessionDescription(sdp))
              .then(async () => {
                const queued = hostPendingIceRef.current.get(viewerId) ?? [];
                hostPendingIceRef.current.set(viewerId, []);
                for (const c of queued) {
                  await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
                }
              })
              .catch(() => {});
          }
          return;
        }

        if (type === 'rtc:ice') {
          const candidate = msg.candidate as RTCIceCandidateInit | undefined;
          const viewerId = typeof msg.viewerId === 'string' ? msg.viewerId : '';
          if (!candidate) return;
          if (viewerId) {
            const hostPc = hostPeersRef.current.get(viewerId);
            if (hostPc && hostPc.remoteDescription) {
              void hostPc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
            } else if (hostPc) {
              const queue = hostPendingIceRef.current.get(viewerId) ?? [];
              queue.push(candidate);
              hostPendingIceRef.current.set(viewerId, queue);
            }
          } else {
            const viewerPc = viewerPeerRef.current;
            if (viewerPc && viewerPc.remoteDescription) {
              void viewerPc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
            } else {
              viewerPendingIceRef.current.push(candidate);
            }
          }
          return;
        }

        if (type === 'rtc:host-facing') {
          const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
          if (roomId && roomId === activeRoomIdRef.current) {
            setRemoteFacingMode(msg.facingMode === 'environment' ? 'environment' : 'user');
          }
          return;
        }

        if (type === 'live:frame') {
          if (viewerLkActiveRef.current) return;
          const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
          const frame = typeof msg.frame === 'string' ? msg.frame : '';
          if (
            roomId &&
            roomId === activeRoomIdRef.current &&
            frame.startsWith('data:image/jpeg;base64,')
          ) {
            setLiveFrameUrl(frame);
          }
          return;
        }

        if (type === 'live:audio') {
          if (viewerLkActiveRef.current) return;
          const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
          const audio = typeof msg.audio === 'string' ? msg.audio : '';
          const sampleRate = typeof msg.sampleRate === 'number' ? msg.sampleRate : 16000;
          if (
            roomId &&
            roomId === activeRoomIdRef.current &&
            hostedRoomIdRef.current !== roomId &&
            audio
          ) {
            playRelayedAudioChunk(audio, sampleRate);
          }
          return;
        }

        if (type === 'rtc:host-left') {
          const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
          if (roomId === activeRoomIdRef.current) {
            closeViewerPeer();
            setLiveFrameUrl(null);
            viewerNextAudioTimeRef.current = 0;
          }
          return;
        }

        if (type === 'auth:required') {
          const reason = typeof msg.reason === 'string' ? msg.reason : null;
          setAuthContextMessage(reason);
          setAuthModalMode('login');
          setAuthModalOpen(true);
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        reconnectTimerRef.current = window.setTimeout(connect, 1800);
      };
    }

    connect();

    return () => {
      unmounted = true;
      closeHostPeers();
      closeViewerPeer();
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (giftBannerTimerRef.current) window.clearTimeout(giftBannerTimerRef.current);
      if (giftNoticeTimerRef.current) window.clearTimeout(giftNoticeTimerRef.current);
      wsRef.current?.close();
    };
  }, [
    spawnHearts,
    refreshRooms,
    closeHostPeers,
    closeViewerPeer,
    captureAndSendLiveFrame,
    playRelayedAudioChunk,
    showGiftNotice,
  ]);

  // Join room over WebSocket whenever resolvedRoomId changes & connect viewer to LiveKit SFU (with P2P fallback)
  const activeRoomKind = activeRoom?.kind;
  const activeRoomIsLive = Boolean(activeRoom?.isLive);

  // Track real watch time for the daily 20-minute watch_video event mission
  const shouldTrackWatchTime =
    Boolean(authToken) &&
    Boolean(currentUser?.id) &&
    bottomTab === 'home' &&
    Boolean(activeRoom) &&
    activeRoomKind !== 'photo' &&
    !isActiveRoomLocked &&
    !createOpen &&
    !authModalOpen &&
    !viewedProfileUserId;

  useEffect(() => {
    if (!shouldTrackWatchTime || !authToken) return;

    let pendingSeconds = 0;
    let flushing = false;
    let disposed = false;

    const flushWatchTime = (secondsToSend: number, useKeepalive = false) => {
      const clamped = Math.min(40, Math.max(0, Math.floor(secondsToSend)));
      if (clamped <= 0) return;
      if (flushing && !useKeepalive) return;
      flushing = true;
      fetch('/api/users/me/events/progress', {
        method: 'POST',
        credentials: 'include',
        keepalive: useKeepalive,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          missionId: 'watch_video',
          elapsedSeconds: clamped,
        }),
      })
        .catch(() => {
          // Ignore transient network errors
        })
        .finally(() => {
          if (!disposed) flushing = false;
        });
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      pendingSeconds += 1;
      if (pendingSeconds >= 15) {
        const toSend = pendingSeconds;
        pendingSeconds = 0;
        flushWatchTime(toSend);
      }
    }, 1000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && pendingSeconds >= 1) {
        const toSend = pendingSeconds;
        pendingSeconds = 0;
        flushWatchTime(toSend, true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      disposed = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (pendingSeconds >= 1) {
        const toSend = pendingSeconds;
        pendingSeconds = 0;
        flushWatchTime(toSend, true);
      }
    };
  }, [shouldTrackWatchTime, authToken]);

  useEffect(() => {
    setLockError(null);
  }, [resolvedRoomId]);

  useEffect(() => {
    if (!resolvedRoomId) return;
    setActiveGiftBanner(null);
    setLiveFrameUrl(null);
    viewerNextAudioTimeRef.current = 0;
    closeViewerPeer();

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'room:join', roomId: resolvedRoomId }));
      if (hostedRoomIdRef.current === resolvedRoomId && localMediaStreamRef.current && !hostLkActiveRef.current) {
        ws.send(JSON.stringify({ type: 'rtc:host-ready', roomId: resolvedRoomId }));
      }
    }

    const isWatchingLiveAsViewer =
      Boolean(authTokenRef.current) &&
      hostedRoomIdRef.current !== resolvedRoomId &&
      activeRoomKind !== 'video' &&
      activeRoomKind !== 'photo' &&
      !activeRoom?.isBotLive &&
      activeRoomIsLive &&
      !isActiveRoomLocked;

    let cancelled = false;
    const abort = new AbortController();
    let retryTimer: number | null = null;

    const scheduleP2pFallback = () => {
      if (retryTimer !== null || cancelled) return;
      retryTimer = window.setTimeout(() => {
        if (cancelled || hostedRoomIdRef.current === resolvedRoomId) return;
        if (viewerLkActiveRef.current || viewerPeerRef.current) return;
        const curWs = wsRef.current;
        if (
          curWs &&
          curWs.readyState === WebSocket.OPEN &&
          activeRoomIdRef.current === resolvedRoomId
        ) {
          curWs.send(JSON.stringify({ type: 'rtc:request-offer', roomId: resolvedRoomId }));
        }
      }, 2200);
    };

    if (isWatchingLiveAsViewer) {
      void (async () => {
        try {
          const res = await requestLiveKitToken(resolvedRoomId, authTokenRef.current, abort.signal);
          if (cancelled || !res.enabled || !res.url || !res.token) {
            scheduleP2pFallback();
            return;
          }

          const lkRoom = createLiveKitRoom();
          const assembled = new MediaStream();
          viewerLkStreamRef.current = assembled;

          const syncStreamState = () => {
            if (cancelled || viewerLkRoomRef.current !== lkRoom) return;
            if (assembled.getVideoTracks().length > 0) {
              setRemoteStream(new MediaStream(assembled.getTracks()));
            }
          };

          lkRoom.on(RoomEvent.TrackSubscribed, (track) => {
            if (cancelled) return;
            const mst = track.mediaStreamTrack;
            if (mst && !assembled.getTracks().some((t) => t.id === mst.id)) {
              assembled.addTrack(mst);
            }
            if (track.kind === Track.Kind.Video || track.kind === Track.Kind.Audio) {
              setLiveFrameUrl(null);
              syncStreamState();
            }
          });

          lkRoom.on(RoomEvent.TrackUnsubscribed, (track) => {
            const mst = track.mediaStreamTrack;
            if (mst) {
              assembled.getTracks().forEach((t) => {
                if (t.id === mst.id) assembled.removeTrack(t);
              });
            }
            if (assembled.getVideoTracks().length === 0) {
              setRemoteStream(null);
            } else {
              syncStreamState();
            }
          });

          lkRoom.on(RoomEvent.AudioPlaybackStatusChanged, () => {
            if (!cancelled && viewerLkRoomRef.current === lkRoom) {
              setViewerAudioBlocked(!lkRoom.canPlaybackAudio);
            }
          });

          lkRoom.on(RoomEvent.Disconnected, () => {
            if (viewerLkRoomRef.current === lkRoom) {
              viewerLkRoomRef.current = null;
              viewerLkActiveRef.current = false;
              viewerLkStreamRef.current = null;
            }
          });

          await lkRoom.connect(res.url, res.token);
          if (cancelled || activeRoomIdRef.current !== resolvedRoomId) {
            void lkRoom.disconnect().catch(() => {});
            return;
          }

          viewerLkRoomRef.current = lkRoom;
          viewerLkActiveRef.current = true;
          setViewerAudioBlocked(!lkRoom.canPlaybackAudio);

          // Collect any tracks already published before our listener fired
          for (const participant of lkRoom.remoteParticipants.values()) {
            for (const pub of participant.trackPublications.values()) {
              const mst = pub.track?.mediaStreamTrack;
              if (mst && !assembled.getTracks().some((t) => t.id === mst.id)) {
                assembled.addTrack(mst);
              }
            }
          }
          syncStreamState();
        } catch {
          if (!cancelled) {
            viewerLkActiveRef.current = false;
            scheduleP2pFallback();
          }
        }
      })();
    }

    return () => {
      cancelled = true;
      abort.abort();
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [resolvedRoomId, activeRoomKind, activeRoomIsLive, isActiveRoomLocked, closeViewerPeer]);

  // Sync WebSocket authentication whenever authToken changes
  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'auth', token: authToken ?? '' }));
    }
  }, [authToken]);

  const activeIndex = filteredRooms.findIndex((r) => r.id === resolvedRoomId);
  const canGoPrev = activeIndex > 0;
  const canGoNext =
    feedTab === 'foryou'
      ? filteredRooms.length > 1
      : activeIndex >= 0 && activeIndex < filteredRooms.length - 1;
  const nextVideoUrl =
    activeIndex >= 0 && filteredRooms.length > 1
      ? filteredRooms[(activeIndex + 1) % filteredRooms.length]?.videoUrl ?? null
      : null;

  // Count a real persistent view after watching an uploaded FYP video for 2.5 seconds
  const viewedTargetId =
    activeRoom && isStaticPostRoom(activeRoom) && !activeRoom.isPrivate ? activeRoom.id : null;
  useEffect(() => {
    if (!viewedTargetId || viewedVideoIdsRef.current.has(viewedTargetId)) return;
    const timer = window.setTimeout(() => {
      viewedVideoIdsRef.current.add(viewedTargetId);
      void fetch(`/api/videos/${encodeURIComponent(viewedTargetId)}/view`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json()) as { viewsCount?: number };
          if (typeof data.viewsCount === 'number') {
            setRooms((prev) =>
              prev.map((r) =>
                r.id === viewedTargetId
                  ? { ...r, viewsCount: data.viewsCount, viewersCount: data.viewsCount! }
                  : r
              )
            );
          }
        })
        .catch(() => {
          viewedVideoIdsRef.current.delete(viewedTargetId);
        });
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [viewedTargetId]);

  const handlePrevRoom = useCallback(() => {
    if (isBroadcastingLive) return;
    setPrivatePreviewRoom(null);
    if (activeIndex > 0) {
      setActiveRoomId(filteredRooms[activeIndex - 1].id);
    }
  }, [activeIndex, filteredRooms, isBroadcastingLive]);

  const handleNextRoom = useCallback(() => {
    if (isBroadcastingLive) return;
    setPrivatePreviewRoom(null);
    if (activeIndex >= 0 && activeIndex < filteredRooms.length - 1) {
      setActiveRoomId(filteredRooms[activeIndex + 1].id);
    } else if (feedTab === 'foryou' && filteredRooms.length > 1) {
      void refreshFyp();
      setActiveRoomId(filteredRooms[0].id);
    }
  }, [activeIndex, filteredRooms, isBroadcastingLive, feedTab, refreshFyp]);

  // Keyboard ArrowUp / ArrowDown navigation between live rooms (when not typing)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (authModalOpen || createOpen || isBroadcastingLive) return;
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        handlePrevRoom();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleNextRoom();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authModalOpen, createOpen, isBroadcastingLive, handlePrevRoom, handleNextRoom]);

  const isWatchingLive =
    !isBroadcastingLive &&
    !createOpen &&
    !viewedProfileUserId &&
    !privatePreviewRoom &&
    bottomTab === 'home' &&
    Boolean(activeRoom) &&
    !isStaticPostRoom(activeRoom);

  const handleExitWatchingLive = useCallback(() => {
    setMobileChatOpen(false);
    setExploreOpen(false);
    const target = liveReturnTargetRef.current;
    if (target === 'foryou') {
      setFollowingOnly(false);
      setFeedTab('foryou');
      setActiveRoomId(null);
      setBottomTab('home');
      return;
    }
    if (target === 'inbox' || target === 'profile') {
      setBottomTab(target);
      return;
    }
    setBottomTab('live');
  }, []);

  useBackButton(isWatchingLive, handleExitWatchingLive, 'live-watch');
  useBackButton(
    Boolean(privatePreviewRoom),
    () => {
      setPrivatePreviewRoom(null);
      setBottomTab('profile');
    },
    'private-preview'
  );
  useBackButton(
    Boolean(viewedProfileUserId),
    () => setViewedProfileUserId(null),
    'public-profile'
  );
  useBackButton(createOpen, () => setCreateOpen(false), 'create-studio');
  useBackButton(exploreOpen, () => setExploreOpen(false), 'explore-sheet');
  useBackButton(mobileChatOpen, () => setMobileChatOpen(false), 'mobile-chat');
  useBackButton(authModalOpen, () => setAuthModalOpen(false), 'auth-modal');

  function openAuth(mode: 'login' | 'register', message?: string) {
    setAuthModalMode(mode);
    setAuthContextMessage(message ?? null);
    setAuthModalOpen(true);
  }

  function handleLogout() {
    if (isBroadcastingLive) return;
    try {
      window.localStorage.removeItem('kliplive_events_open');
      window.localStorage.removeItem('kliplive_events_page');
      window.localStorage.removeItem('kliplive_profile_tab');
      window.localStorage.removeItem('kliplive_profile_open_post');
      window.localStorage.removeItem('kliplive_profile_follow');
      window.localStorage.removeItem('kliplive_profile_edit');
      window.localStorage.removeItem('kliplive_profile_menu');
      window.localStorage.removeItem('kliplive_profile_menu_page');
      window.localStorage.removeItem('kliplive_profile_menu_history');
      window.localStorage.removeItem('kliplive_profile_topup_pkg');
      window.localStorage.removeItem('kliplive_public_profile_state');
      window.localStorage.removeItem('kliplive_live_tab');
      window.localStorage.removeItem('kliplive_inbox_state');
      if (window.location.hash === '#events') {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      }
    } catch {
      // Ignore storage/history failures
    }
    setViewedProfileUserId(null);
    closeHostPeers();
    closeViewerPeer();
    setUnlockedRoomIds([]);
    setLockError(null);
    if (localMediaStream) {
      localMediaStream.getTracks().forEach((t) => t.stop());
      setLocalMediaStream(null);
    }
    void fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    });
    setAuthToken(null);
    setCurrentUser(null);
    setCommentsByRoom({});
    setRooms((prev) => prev.filter((r) => isStaticPostRoom(r) && !r.isPrivate));
    setMobileChatOpen(false);
    setCreateOpen(false);
    setViewedProfileUserId(null);
    setPrivatePreviewRoom(null);
    setFollowingOnly(false);
    if (feedTab === 'following' || feedTab === 'live') setFeedTab('foryou');
    setBottomTab('home');
  }

  function handleSendComment(text: string) {
    if (!resolvedRoomId) return;
    if (!authToken) {
      openAuth('login', 'Masuk atau daftar untuk mengirim komentar.');
      return;
    }
    wsRef.current?.send(
      JSON.stringify({
        type: 'comment:send',
        roomId: resolvedRoomId,
        text,
      })
    );
  }

  function handleSendLike() {
    if (!resolvedRoomId) return;
    if (!authToken) {
      openAuth('login', 'Masuk untuk memberi suka pada siaran ini.');
      return;
    }
    wsRef.current?.send(
      JSON.stringify({
        type: 'like:send',
        roomId: resolvedRoomId,
        count: 1,
      })
    );
  }

  function handleOpenTopUp() {
    if (!currentUser) {
      openAuth('login', 'Masuk terlebih dahulu untuk top up koin.');
      return;
    }
    setCreateOpen(false);
    setViewedProfileUserId(null);
    setBottomTab('profile');
    setProfileMenuRequest({ page: 'topup', nonce: Date.now() });
  }

  async function handleUnlockLive(roomId: string) {
    if (!authToken || !currentUser) {
      openAuth('login', 'Masuk terlebih dahulu untuk membuka siaran Live Lock.');
      return;
    }
    const targetRoom = rooms.find((r) => r.id === roomId);
    const requiredCoins = targetRoom ? Math.max(0, Math.floor(targetRoom.lockPriceCoins ?? 0)) : 0;
    const balance = typeof currentUser.coinBalance === 'number' ? currentUser.coinBalance : 0;
    if (requiredCoins > 0 && balance < requiredCoins) {
      setLockError('Koin tidak cukup silakan top up');
      handleOpenTopUp();
      return;
    }

    setUnlockingRoomId(roomId);
    setLockError(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/unlock`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      const data = (await res.json().catch(() => ({}))) as {
        unlocked?: boolean;
        coinBalance?: number;
        room?: LiveRoom;
        error?: string;
      };
      if (typeof data.coinBalance === 'number') {
        const synced = data.coinBalance;
        setCurrentUser((prev) => (prev ? { ...prev, coinBalance: synced } : prev));
      }
      if (!res.ok || !data.unlocked) {
        const msg = data.error || 'Koin tidak cukup silakan top up';
        setLockError(msg);
        if (res.status === 402 || /koin tidak cukup|top up/i.test(msg)) {
          handleOpenTopUp();
        } else {
          showGiftNotice(msg);
        }
        return;
      }
      setUnlockedRoomIds((prev) => (prev.includes(roomId) ? prev : [...prev, roomId]));
      setRooms((prev) =>
        prev.map((r) =>
          r.id === roomId
            ? data.room
              ? { ...r, ...data.room, isUnlocked: true }
              : { ...r, isUnlocked: true }
            : r
        )
      );
      setLockError(null);
    } catch {
      setLockError('Gagal terhubung ke server. Coba lagi.');
    } finally {
      setUnlockingRoomId(null);
    }
  }

  function handleSendGift(giftId: GiftItem['id']) {
    if (!resolvedRoomId) return;
    if (!authToken || !currentUser) {
      openAuth('login', 'Masuk untuk mengirim hadiah virtual ke kreator.');
      return;
    }
    const gift = GIFT_CATALOG.find((g) => g.id === giftId);
    const balance = typeof currentUser.coinBalance === 'number' ? currentUser.coinBalance : 0;
    if (!gift || balance < gift.coins) {
      showGiftNotice('Koin tidak cukup');
      return;
    }
    wsRef.current?.send(
      JSON.stringify({
        type: 'gift:send',
        roomId: resolvedRoomId,
        giftId,
      })
    );
  }

  async function handleToggleFollow(hostId: string) {
    if (!authToken) {
      openAuth('login', 'Masuk untuk mengikuti kreator favorit Anda.');
      return;
    }
    try {
      const res = await fetch(`/api/creators/${encodeURIComponent(hostId)}/follow`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      const data = (await res.json()) as { followingIds?: string[] };
      if (res.ok && Array.isArray(data.followingIds)) {
        setCurrentUser((prev) =>
          prev ? { ...prev, followingIds: data.followingIds! } : prev
        );
      }
    } catch {
      // Ignore transient network errors
    }
  }

  function openCreateStudio(tab: 'video' | 'photo' | 'live', isPrivate = false) {
    if (isBroadcastingLive) return;
    if (!currentUser) {
      openAuth('login', 'Masuk atau daftar akun untuk mengunggah video, foto, atau siaran live.');
      return;
    }
    setCreateInitialTab(tab);
    setCreateInitialPrivate(isPrivate);
    setCreateOpen(true);
    setViewedProfileUserId(null);
    setExploreOpen(false);
    setMobileChatOpen(false);
  }

  function handleOpenProfile(userId: string) {
    if (!userId || isBroadcastingLive) return;
    if (!currentUser) {
      openAuth('login', 'Masuk atau daftar untuk membuka halaman profil.');
      return;
    }
    setCreateOpen(false);
    setExploreOpen(false);
    setMobileChatOpen(false);
    setPrivatePreviewRoom(null);
    if (userId === currentUser.id) {
      setViewedProfileUserId(null);
      setBottomTab('profile');
      return;
    }
    setViewedProfileUserId(userId);
  }

  function handleVideoPosted(room: LiveRoom) {
    setCreateOpen(false);
    setCreateInitialPrivate(false);
    setViewedProfileUserId(null);
    if (room.isPrivate) {
      setPrivatePreviewRoom(null);
      setBottomTab('profile');
      return;
    }
    setPrivatePreviewRoom(null);
    setRooms((prev) => [room, ...prev.filter((r) => r.id !== room.id)]);
    setFypOrderIds((prev) => [room.id, ...prev.filter((id) => id !== room.id)]);
    setFollowingOnly(false);
    setFeedTab('foryou');
    setActiveCategory('Semua');
    setActiveRoomId(room.id);
    setBottomTab('home');
  }

  function handleStreamStarted(
    room: LiveRoom,
    mediaStream: MediaStream | null,
    facingMode: 'user' | 'environment' = 'user'
  ) {
    closeHostPeers();
    closeViewerPeer();
    if (localMediaStream) {
      localMediaStream.getTracks().forEach((t) => t.stop());
    }
    hostedRoomIdRef.current = room.id;
    autoResumedRoomIdRef.current = room.id;
    localMediaStreamRef.current = mediaStream;
    setLocalFacingMode(facingMode);
    setLocalMicMuted(false);
    setHostCameraError(null);
    setCreateOpen(false);
    setLocalMediaStream(mediaStream);
    setRooms((prev) => [room, ...prev.filter((r) => r.id !== room.id)]);
    setFollowingOnly(false);
    setActiveCategory('Semua');
    setActiveRoomId(room.id);
    setBottomTab('home');
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'room:join', roomId: room.id }));
      if (mediaStream) {
        ws.send(JSON.stringify({ type: 'rtc:host-ready', roomId: room.id }));
      }
    }
  }

  async function handleEndStream(roomId: string) {
    if (!authToken) return;
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/end`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      if (res.ok || res.status === 404) {
        if (hostedRoomIdRef.current === roomId) {
          closeHostPeers();
        }
        if (localMediaStream) {
          localMediaStream.getTracks().forEach((t) => t.stop());
          setLocalMediaStream(null);
        }
        setLocalMicMuted(false);
        setHostCameraError(null);
        autoResumedRoomIdRef.current = null;
        setRooms((prev) => prev.filter((r) => r.id !== roomId));
      }
    } catch {
      // Ignore transient failure
    }
  }

  async function handleDeleteVideo(videoId: string): Promise<{ ok: boolean; error?: string }> {
    if (!authToken) {
      return { ok: false, error: 'Silakan masuk terlebih dahulu.' };
    }
    try {
      const res = await fetch(`/api/videos/${encodeURIComponent(videoId)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        return { ok: false, error: data.error || 'Gagal menghapus video.' };
      }
      setRooms((prev) => prev.filter((r) => r.id !== videoId));
      setFypOrderIds((prev) => prev.filter((id) => id !== videoId));
      setPrivatePreviewRoom((prev) => (prev?.id === videoId ? null : prev));
      setCommentsByRoom((prev) => {
        if (!(videoId in prev)) return prev;
        const next = { ...prev };
        delete next[videoId];
        return next;
      });
      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal terhubung ke server. Coba lagi.' };
    }
  }

  const currentComments = resolvedRoomId ? commentsByRoom[resolvedRoomId] ?? [] : [];

  const sidebarActiveNav: SidebarNavKey =
    bottomTab === 'profile'
      ? 'profile'
      : bottomTab === 'live'
        ? 'live'
        : exploreOpen
          ? 'explore'
          : feedTab === 'live'
            ? 'live'
            : feedTab === 'following' || followingOnly
              ? 'following'
              : 'foryou';

  const handleRefreshForYou = useCallback(async () => {
    if (isRefreshingForYou) return;
    setIsRefreshingForYou(true);
    try {
      const [, fypRes] = await Promise.all([
        refreshRooms(false),
        fetch('/api/fyp', { cache: 'no-store' }),
      ]);
      if (fypRes.ok) {
        const data = (await fypRes.json()) as { videos?: LiveRoom[] };
        const ranked = data.videos ?? [];
        setFypOrderIds(ranked.map((v) => v.id));
        const firstMatch =
          activeCategory === 'Semua'
            ? ranked[0]
            : ranked.find((v) => v.category === activeCategory) ?? ranked[0];
        if (firstMatch) {
          setActiveRoomId(firstMatch.id);
        }
      }
    } catch {
      // Keep current feed if refresh fails
    } finally {
      setIsRefreshingForYou(false);
    }
  }, [activeCategory, isRefreshingForYou, refreshRooms]);

  function handleSelectFeedTab(tab: FeedModeTab) {
    if (isBroadcastingLive) return;
    if (tab === 'following' && !currentUser) {
      openAuth('login', 'Masuk untuk melihat video dan live dari kreator yang Anda ikuti.');
      return;
    }
    if (tab === 'live' && !currentUser) {
      openAuth('login', 'Masuk atau daftar untuk mengakses halaman Live.');
      return;
    }
    if (tab === 'live' && !isWatchingLive) {
      liveReturnTargetRef.current = bottomTab === 'home' ? 'foryou' : bottomTab;
    }
    setCreateOpen(false);
    setExploreOpen(false);
    setViewedProfileUserId(null);
    setPrivatePreviewRoom(null);
    setFeedTab(tab);
    setFollowingOnly(tab === 'following');
    setBottomTab('home');
    if (tab === 'foryou') {
      void handleRefreshForYou();
    }
  }

  function handleSelectSidebarNav(nav: SidebarNavKey) {
    if (isBroadcastingLive) return;
    if (nav === 'following') {
      handleSelectFeedTab('following');
      return;
    }
    if (nav === 'live' && !currentUser) {
      openAuth('login', 'Masuk atau daftar untuk mengakses halaman Live.');
      return;
    }
    if (nav === 'profile' && !currentUser) {
      openAuth('login', 'Masuk atau daftar untuk membuka halaman profil Anda.');
      return;
    }
    setCreateOpen(false);
    setMobileChatOpen(false);
    setViewedProfileUserId(null);
    setPrivatePreviewRoom(null);
    if (nav === 'foryou') {
      setExploreOpen(false);
      setActiveCategory('Semua');
      setFollowingOnly(false);
      setFeedTab('foryou');
      setBottomTab('home');
    } else if (nav === 'live') {
      setExploreOpen(false);
      setBottomTab('live');
    } else if (nav === 'explore') {
      setExploreOpen((prev) => !prev);
      setBottomTab('home');
    } else if (nav === 'profile') {
      setExploreOpen(false);
      setBottomTab('profile');
    }
  }

  return (
    <div className="h-dvh flex flex-col overflow-hidden kl-page-bg text-slate-900">
      {isBroadcastingLive && hostedLiveRoom ? (
        <main className="fixed inset-0 z-40 flex w-full h-dvh overflow-hidden kl-page-bg">
          <LiveStage
            room={hostedLiveRoom}
            feedTab="live"
            onSelectFeedTab={handleSelectFeedTab}
            currentUser={currentUser}
            localStream={localMediaStream}
            localFacingMode={localFacingMode}
            remoteStream={null}
            floatingHearts={floatingHearts}
            activeGiftBanner={activeGiftBanner}
            commentsCount={currentComments.length}
            recentMobileComments={currentComments}
            canGoPrev={false}
            canGoNext={false}
            onPrevRoom={handlePrevRoom}
            onNextRoom={handleNextRoom}
            onSendLike={handleSendLike}
            onSendGift={handleSendGift}
            onSendComment={handleSendComment}
            onToggleFollow={handleToggleFollow}
            onEndStream={handleEndStream}
            isBroadcastingLocked
            micMuted={localMicMuted}
            cameraLoading={hostCameraLoading}
            cameraSwitching={hostCameraSwitching}
            cameraError={hostCameraError}
            onHostVideoElement={handleHostVideoElement}
            onRetryCamera={() => void startHostCamera(hostedLiveRoom.id, localFacingMode, false)}
            onSwitchCamera={() => {
              if (hostCameraSwitching || hostCameraLoading) return;
              const nextMode = localFacingMode === 'user' ? 'environment' : 'user';
              void startHostCamera(hostedLiveRoom.id, nextMode, true);
            }}
            onToggleMic={() => {
              setLocalMicMuted((prev) => {
                const next = !prev;
                localMediaStreamRef.current?.getAudioTracks().forEach((t) => {
                  t.enabled = !next;
                });
                const audioPub = hostLkRoomRef.current?.localParticipant.getTrackPublication(
                  Track.Source.Microphone
                );
                if (audioPub) {
                  void (next ? audioPub.mute() : audioPub.unmute()).catch(() => {});
                }
                return next;
              });
            }}
            onOpenChat={() => {
              if (window.innerWidth < 1024) {
                setMobileChatOpen(true);
              } else {
                const input = document.querySelector<HTMLInputElement>(
                  'input[aria-label="Tulis komentar"]'
                );
                input?.focus();
              }
            }}
          />

          <LiveChatPanel
            room={hostedLiveRoom}
            comments={currentComments}
            currentUser={currentUser}
            mobileOpen={mobileChatOpen}
            onCloseMobile={() => setMobileChatOpen(false)}
            onSendComment={handleSendComment}
            onSendGift={handleSendGift}
            onRequireAuth={(msg) => openAuth('login', msg)}
            onLogout={handleLogout}
            hideLogout
          />
        </main>
      ) : createOpen ? (
        restoringSession ? (
          <main className="fixed inset-0 z-50 flex items-center justify-center kl-page-bg">
            <p className="text-sm text-slate-500">Memuat studio...</p>
          </main>
        ) : currentUser ? (
          <main className="fixed inset-0 z-50 flex w-full h-dvh overflow-hidden kl-page-bg">
            <CreateStudioView
              authToken={authToken}
              followersCount={currentUser.followersCount}
              canGoLive={currentUser.canGoLive}
              approvedTopUpCoins={currentUser.approvedTopUpCoins ?? 0}
              initialTab={createInitialTab}
              initialPrivate={createInitialPrivate}
              onTabChange={(nextTab) => setCreateInitialTab(nextTab)}
              onOpenTopUp={() => {
                setCreateOpen(false);
                setViewedProfileUserId(null);
                setBottomTab('profile');
                setProfileMenuRequest({ page: 'topup', nonce: Date.now() });
              }}
              onClose={() => setCreateOpen(false)}
              onVideoPosted={handleVideoPosted}
              onStreamStarted={handleStreamStarted}
            />
          </main>
        ) : (
          <main className="fixed inset-0 z-50 flex items-center justify-center p-6 kl-page-bg">
            <div className="text-center space-y-3 max-w-xs">
              <p className="text-sm font-semibold text-slate-900">
                Masuk untuk mengakses halaman Unggah / Live
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => openAuth('login')}
                  className="px-4 py-2 rounded-lg bg-[#FF3358] text-xs font-semibold text-white cursor-pointer"
                >
                  Masuk
                </button>
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Kembali
                </button>
              </div>
            </div>
          </main>
        )
      ) : viewedProfileUserId ? (
        restoringSession ? (
          <main className="flex-1 min-h-0 flex items-center justify-center kl-page-bg">
            <p className="text-sm text-slate-500">Memuat profil...</p>
          </main>
        ) : currentUser ? (
          <main className="flex-1 flex max-w-[1440px] w-full mx-auto min-h-0 overflow-hidden">
            <ChannelSidebar
              activeNav={sidebarActiveNav}
              rooms={rooms}
              activeRoomId={resolvedRoomId}
              currentUser={currentUser}
              onSelectNav={handleSelectSidebarNav}
              onOpenCreate={() => openCreateStudio('video')}
              onSelectRoom={(id) => {
                const target = rooms.find((r) => r.id === id);
                setViewedProfileUserId(null);
                setPrivatePreviewRoom(null);
                setFollowingOnly(false);
                setFeedTab(target && isStaticPostRoom(target) ? 'foryou' : 'live');
                setActiveRoomId(id);
                setBottomTab('home');
              }}
              onOpenAuth={(mode) => openAuth(mode)}
              onLogout={handleLogout}
            />
            <PublicProfileView
              targetUserId={viewedProfileUserId}
              currentUser={currentUser}
              authToken={authToken}
              rooms={rooms}
              onBack={() => setViewedProfileUserId(null)}
              onSelectPost={(room) => {
                setViewedProfileUserId(null);
                setFollowingOnly(false);
                setActiveCategory('Semua');
                if (room.isPrivate) {
                  setPrivatePreviewRoom(room);
                  setFeedTab('foryou');
                } else {
                  setPrivatePreviewRoom(null);
                  setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [room, ...prev]));
                  setFeedTab(isStaticPostRoom(room) ? 'foryou' : 'live');
                  setActiveRoomId(room.id);
                }
                setBottomTab('home');
              }}
              onLikePost={(roomId) => {
                if (wsRef.current?.readyState === WebSocket.OPEN) {
                  wsRef.current.send(
                    JSON.stringify({
                      type: 'like:send',
                      roomId,
                      count: 1,
                    })
                  );
                }
              }}
              onOpenProfile={handleOpenProfile}
              onUserUpdated={(updated) => setCurrentUser(updated)}
              onRequireAuth={(msg) => openAuth('login', msg)}
            />
          </main>
        ) : (
          <main className="flex-1 min-h-0 flex items-center justify-center p-6 kl-page-bg">
            <div className="text-center space-y-3 max-w-xs">
              <p className="text-sm font-semibold text-slate-900">
                Masuk untuk melihat halaman Profil
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => openAuth('login')}
                  className="px-4 py-2 rounded-lg bg-[#FF3358] text-xs font-semibold text-white cursor-pointer"
                >
                  Masuk
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewedProfileUserId(null);
                    setBottomTab('home');
                  }}
                  className="px-4 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Ke Beranda
                </button>
              </div>
            </div>
          </main>
        )
      ) : bottomTab === 'profile' ? (
        restoringSession ? (
          <main className="flex-1 min-h-0 flex items-center justify-center kl-page-bg">
            <p className="text-sm text-slate-500">Memuat profil...</p>
          </main>
        ) : currentUser ? (
          <main className="flex-1 flex max-w-[1440px] w-full mx-auto min-h-0 overflow-hidden">
            <ChannelSidebar
              activeNav={sidebarActiveNav}
              rooms={rooms}
              activeRoomId={resolvedRoomId}
              currentUser={currentUser}
              onSelectNav={handleSelectSidebarNav}
              onOpenCreate={() => openCreateStudio('video')}
              onSelectRoom={(id) => {
                const target = rooms.find((r) => r.id === id);
                setPrivatePreviewRoom(null);
                setFollowingOnly(false);
                setFeedTab(target && isStaticPostRoom(target) ? 'foryou' : 'live');
                setActiveRoomId(id);
                setBottomTab('home');
              }}
              onOpenAuth={(mode) => openAuth(mode)}
              onLogout={handleLogout}
            />
            <ProfileView
              user={currentUser}
              authToken={authToken}
              rooms={rooms}
              openMenuRequest={profileMenuRequest}
              onOpenMenuRequestHandled={() => setProfileMenuRequest(null)}
              onUserUpdated={(updated) => setCurrentUser(updated)}
              onSelectPost={(roomId) => {
                const target = rooms.find((r) => r.id === roomId);
                if (target && !isStaticPostRoom(target)) {
                  liveReturnTargetRef.current = 'profile';
                }
                setPrivatePreviewRoom(null);
                setFollowingOnly(false);
                setFeedTab(target && isStaticPostRoom(target) ? 'foryou' : 'live');
                setActiveCategory('Semua');
                setActiveRoomId(roomId);
                setBottomTab('home');
              }}
              onSelectRoom={(room) => {
                setFollowingOnly(false);
                setActiveCategory('Semua');
                if (room.isPrivate) {
                  setPrivatePreviewRoom(room);
                  setFeedTab('foryou');
                } else {
                  if (!isStaticPostRoom(room)) {
                    liveReturnTargetRef.current = 'profile';
                  }
                  setPrivatePreviewRoom(null);
                  setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [room, ...prev]));
                  setFeedTab(isStaticPostRoom(room) ? 'foryou' : 'live');
                  setActiveRoomId(room.id);
                }
                setBottomTab('home');
              }}
              onLikePost={(roomId) => {
                if (wsRef.current?.readyState === WebSocket.OPEN) {
                  wsRef.current.send(
                    JSON.stringify({
                      type: 'like:send',
                      roomId,
                      count: 1,
                    })
                  );
                }
              }}
              onOpenProfile={handleOpenProfile}
              onOpenCreate={(tab, isPrivate) => openCreateStudio(tab, Boolean(isPrivate))}
              onGoHome={() => {
                setPrivatePreviewRoom(null);
                setFollowingOnly(false);
                setFeedTab('foryou');
                setBottomTab('home');
              }}
              onLogout={() => {
                handleLogout();
                setBottomTab('home');
              }}
            />
          </main>
        ) : (
          <main className="flex-1 min-h-0 flex items-center justify-center p-6 kl-page-bg">
            <div className="text-center space-y-3 max-w-xs">
              <p className="text-sm font-semibold text-slate-900">
                Masuk untuk melihat halaman Profil Anda
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => openAuth('login')}
                  className="px-4 py-2 rounded-lg bg-[#FF3358] text-xs font-semibold text-white cursor-pointer"
                >
                  Masuk
                </button>
                <button
                  type="button"
                  onClick={() => setBottomTab('home')}
                  className="px-4 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Ke Beranda
                </button>
              </div>
            </div>
          </main>
        )
      ) : bottomTab === 'live' ? (
        restoringSession ? (
          <main className="flex-1 min-h-0 flex items-center justify-center kl-page-bg">
            <p className="text-sm text-slate-500">Memuat halaman Live...</p>
          </main>
        ) : currentUser ? (
          <main className="flex-1 flex max-w-[1440px] w-full mx-auto min-h-0 overflow-hidden">
            <ChannelSidebar
              activeNav={sidebarActiveNav}
              rooms={rooms}
              activeRoomId={resolvedRoomId}
              currentUser={currentUser}
              onSelectNav={handleSelectSidebarNav}
              onOpenCreate={() => openCreateStudio('video')}
              onSelectRoom={(id) => {
                liveReturnTargetRef.current = 'live';
                setFollowingOnly(false);
                setFeedTab('live');
                setActiveRoomId(id);
                setBottomTab('home');
              }}
              onOpenAuth={(mode) => openAuth(mode)}
              onLogout={handleLogout}
            />
            <LiveListView
              rooms={rooms}
              searchQuery=""
              loading={loadingRooms}
              onWatchLive={(roomId) => {
                liveReturnTargetRef.current = 'live';
                setFollowingOnly(false);
                setFeedTab('live');
                setActiveCategory('Semua');
                setActiveRoomId(roomId);
                setBottomTab('home');
              }}
              onStartLive={() => openCreateStudio('live')}
            />
          </main>
        ) : (
          <main className="flex-1 min-h-0 flex items-center justify-center p-6 kl-page-bg">
            <div className="text-center space-y-3 max-w-xs">
              <p className="text-sm font-semibold text-slate-900">
                Masuk untuk mengakses halaman Live
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => openAuth('login')}
                  className="px-4 py-2 rounded-lg bg-[#FF3358] text-xs font-semibold text-white cursor-pointer"
                >
                  Masuk
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFeedTab('foryou');
                    setBottomTab('home');
                  }}
                  className="px-4 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Ke Beranda
                </button>
              </div>
            </div>
          </main>
        )
      ) : bottomTab === 'inbox' ? (
        restoringSession ? (
          <main className="flex-1 min-h-0 flex items-center justify-center kl-page-bg">
            <p className="text-sm text-slate-500">Memuat kotak masuk...</p>
          </main>
        ) : currentUser ? (
          <main className="flex-1 flex max-w-[1440px] w-full mx-auto min-h-0 overflow-hidden">
            <ChannelSidebar
              activeNav={sidebarActiveNav}
              rooms={rooms}
              activeRoomId={resolvedRoomId}
              currentUser={currentUser}
              onSelectNav={handleSelectSidebarNav}
              onOpenCreate={() => openCreateStudio('video')}
              onSelectRoom={(id) => {
                const target = rooms.find((r) => r.id === id);
                if (target && !isStaticPostRoom(target)) {
                  liveReturnTargetRef.current = 'inbox';
                }
                setPrivatePreviewRoom(null);
                setFollowingOnly(false);
                setFeedTab(target && isStaticPostRoom(target) ? 'foryou' : 'live');
                setActiveRoomId(id);
                setBottomTab('home');
              }}
              onOpenAuth={(mode) => openAuth(mode)}
              onLogout={handleLogout}
            />
            <InboxView
              currentUser={currentUser}
              authToken={authToken}
              latestChatEvent={latestChatEvent}
              onUnreadCountChange={setUnreadChatCount}
              onOpenProfile={handleOpenProfile}
              onOpenTopUp={handleOpenTopUp}
              onStartCall={(peer, mode) => {
                if (activeCallRef.current) return;
                const callId = `call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
                const outgoing: ActiveCallState = {
                  callId,
                  peer,
                  mode,
                  direction: 'outgoing',
                };
                activeCallRef.current = outgoing;
                setActiveCall(outgoing);
                if (wsRef.current?.readyState === WebSocket.OPEN) {
                  wsRef.current.send(
                    JSON.stringify({
                      type: 'call:invite',
                      callId,
                      targetUserId: peer.id,
                      mode,
                    })
                  );
                } else {
                  callEventNonceRef.current += 1;
                  setLatestCallEvent({
                    nonce: callEventNonceRef.current,
                    type: 'call:unavailable',
                    callId,
                    reason: 'Koneksi sedang terputus. Coba lagi.',
                  });
                }
              }}
            />
          </main>
        ) : (
          <main className="flex-1 min-h-0 flex items-center justify-center p-6 kl-page-bg">
            <div className="text-center space-y-3 max-w-xs">
              <p className="text-sm font-semibold text-slate-900">
                Masuk untuk mengirim dan membaca pesan chat
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => openAuth('login')}
                  className="px-4 py-2 rounded-lg bg-[#FF3358] text-xs font-semibold text-white cursor-pointer"
                >
                  Masuk
                </button>
                <button
                  type="button"
                  onClick={() => setBottomTab('home')}
                  className="px-4 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Ke Beranda
                </button>
              </div>
            </div>
          </main>
        )
      ) : loadingRooms ? (
        <main className="flex-1 min-h-0 flex items-center justify-center">
          <p className="text-sm text-slate-500">Memuat siaran langsung...</p>
        </main>
      ) : roomsError ? (
        <main className="flex-1 min-h-0 flex items-center justify-center p-6">
          <div className="text-center space-y-3">
            <p className="text-sm text-rose-600">{roomsError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-900 cursor-pointer"
            >
              Muat ulang
            </button>
          </div>
        </main>
      ) : feedTab === 'live' && restoringSession ? (
        <main className="flex-1 min-h-0 flex items-center justify-center kl-page-bg">
          <p className="text-sm text-slate-500">Memuat siaran langsung...</p>
        </main>
      ) : feedTab === 'live' && !currentUser ? (
        <main className="flex-1 min-h-0 flex items-center justify-center p-6 kl-page-bg">
          <div className="text-center space-y-3 max-w-xs">
            <p className="text-sm font-semibold text-slate-900">
              Masuk untuk mengakses halaman Live
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => openAuth('login')}
                className="px-4 py-2 rounded-lg bg-[#FF3358] text-xs font-semibold text-white cursor-pointer"
              >
                Masuk
              </button>
              <button
                type="button"
                onClick={() => {
                  setFeedTab('foryou');
                  setBottomTab('home');
                }}
                className="px-4 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Ke Beranda
              </button>
            </div>
          </div>
        </main>
      ) : (
        <main className="flex-1 flex max-w-[1440px] w-full mx-auto min-h-0 overflow-hidden">
          <ChannelSidebar
            activeNav={sidebarActiveNav}
            rooms={rooms}
            activeRoomId={resolvedRoomId}
            currentUser={currentUser}
            onSelectNav={handleSelectSidebarNav}
            onOpenCreate={() => openCreateStudio('video')}
            onSelectRoom={(id) => {
              const target = rooms.find((r) => r.id === id);
              if (target && !isStaticPostRoom(target) && !currentUser) {
                openAuth('login', 'Masuk atau daftar untuk menonton siaran Live.');
                return;
              }
              setPrivatePreviewRoom(null);
              setFollowingOnly(false);
              setFeedTab(target && isStaticPostRoom(target) ? 'foryou' : 'live');
              setActiveRoomId(id);
              setBottomTab('home');
            }}
            onOpenAuth={(mode) => openAuth(mode)}
            onLogout={handleLogout}
          />

          <LiveStage
            room={activeRoom}
            feedTab={feedTab}
            onSelectFeedTab={handleSelectFeedTab}
            isRefreshingForYou={isRefreshingForYou}
            onOpenProfile={handleOpenProfile}
            hostLiveRoomId={
              activeRoom && isStaticPostRoom(activeRoom)
                ? rooms.find(
                    (r) =>
                      r.isLive &&
                      !isStaticPostRoom(r) &&
                      r.hostId === activeRoom.hostId
                  )?.id ?? null
                : null
            }
            onWatchHostLive={(liveRoomId) => {
              if (!currentUser) {
                openAuth('login', 'Masuk atau daftar untuk menonton siaran Live.');
                return;
              }
              setPrivatePreviewRoom(null);
              setFollowingOnly(false);
              setFeedTab('live');
              setActiveRoomId(liveRoomId);
              setBottomTab('home');
            }}
            currentUser={currentUser}
            localStream={localMediaStream}
            localFacingMode={localFacingMode}
            remoteStream={remoteStream}
            remoteFacingMode={remoteFacingMode}
            liveFrameUrl={liveFrameUrl}
            nextVideoUrl={nextVideoUrl}
            viewerAudioMuted={viewerAudioMuted}
            viewerAudioBlocked={viewerAudioBlocked}
            onToggleViewerAudio={() => {
              setViewerAudioMuted((prev) => {
                const next = !prev;
                if (!next) unlockViewerAudio();
                return next;
              });
            }}
            onUnlockViewerAudio={unlockViewerAudio}
            floatingHearts={floatingHearts}
            activeGiftBanner={activeGiftBanner}
            commentsCount={currentComments.length}
            recentMobileComments={currentUser ? currentComments : []}
            canGoPrev={canGoPrev}
            canGoNext={canGoNext}
            onPrevRoom={handlePrevRoom}
            onNextRoom={handleNextRoom}
            onSendLike={handleSendLike}
            onSendGift={handleSendGift}
            onSendComment={handleSendComment}
            onToggleFollow={handleToggleFollow}
            onEndStream={handleEndStream}
            onDeleteVideo={handleDeleteVideo}
            giftErrorMessage={giftNotice}
            endedLiveInfo={
              endedLiveState
                ? ({
                    ...endedLiveState,
                    hasOtherLive: rooms.some(
                      (r) =>
                        !isStaticPostRoom(r) &&
                        r.isLive &&
                        r.id !== endedLiveState.roomId
                    ),
                  } satisfies EndedLiveInfo)
                : null
            }
            onLeaveEndedLive={() => {
              if (endedLiveState) {
                finalizeEndedLive(endedLiveState.roomId, true);
              }
            }}
            isLiveLocked={isActiveRoomLocked}
            lockPriceCoins={activeRoomLockPrice}
            unlockingLive={Boolean(activeRoom && unlockingRoomId === activeRoom.id)}
            lockError={lockError}
            onUnlockLive={() => {
              if (activeRoom) {
                void handleUnlockLive(activeRoom.id);
              }
            }}
            onOpenTopUp={handleOpenTopUp}
            onOpenUpload={() => openCreateStudio('video')}
            onOpenChat={() => {
              if (!currentUser) {
                openAuth('login', 'Masuk atau daftar untuk membuka dan mengirim komentar.');
                return;
              }
              if (window.innerWidth < 1024) {
                setMobileChatOpen(true);
              } else {
                const input = document.querySelector<HTMLInputElement>(
                  'input[aria-label="Tulis komentar"]'
                );
                input?.focus();
              }
            }}
          />

          <LiveChatPanel
            room={activeRoom}
            comments={currentComments}
            currentUser={currentUser}
            mobileOpen={mobileChatOpen}
            onCloseMobile={() => {
              setMobileChatOpen(false);
              setBottomTab('home');
            }}
            onSendComment={handleSendComment}
            onSendGift={handleSendGift}
            onRequireAuth={(msg) => openAuth('login', msg)}
            onLogout={handleLogout}
          />
        </main>
      )}

      {/* Insufficient Coins / Gift Error Toast */}
      {giftNotice && (
        <div
          role="alert"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-[80] px-4 py-2 rounded-full bg-rose-600 text-white text-xs font-bold shadow-xl pointer-events-none animate-fade-in"
        >
          {giftNotice}
        </div>
      )}

      {/* TikTok-Style Bottom Navigation Bar (hidden on create studio, while broadcasting live, and while watching live) */}
      {!createOpen && !isBroadcastingLive && !isWatchingLive && (
        <BottomNavBar
          activeTab={bottomTab}
          currentUser={currentUser}
          unreadChatCount={currentUser ? unreadChatCount : 0}
          onSelectHome={() => {
            setCreateOpen(false);
            setViewedProfileUserId(null);
            setPrivatePreviewRoom(null);
            setFollowingOnly(false);
            setFeedTab('foryou');
            setActiveCategory('Semua');
            setMobileChatOpen(false);
            setExploreOpen(false);
            setBottomTab('home');
          }}
          onSelectLive={() => {
            if (!currentUser) {
              openAuth('login', 'Masuk atau daftar untuk mengakses halaman Live.');
              return;
            }
            setCreateOpen(false);
            setViewedProfileUserId(null);
            setPrivatePreviewRoom(null);
            setExploreOpen(false);
            setMobileChatOpen(false);
            setBottomTab('live');
          }}
          onOpenCreate={() => openCreateStudio('video')}
          onOpenInbox={() => {
            if (!currentUser) {
              openAuth('login', 'Masuk atau daftar untuk membuka chat antar pengguna.');
              return;
            }
            setCreateOpen(false);
            setViewedProfileUserId(null);
            setPrivatePreviewRoom(null);
            setExploreOpen(false);
            setMobileChatOpen(false);
            setBottomTab('inbox');
          }}
          onOpenProfile={() => {
            setCreateOpen(false);
            setViewedProfileUserId(null);
            setPrivatePreviewRoom(null);
            setExploreOpen(false);
            setMobileChatOpen(false);
            if (!currentUser) {
              openAuth('login', 'Masuk atau daftar untuk membuka halaman profil Anda.');
              return;
            }
            setBottomTab('profile');
          }}
        />
      )}

      {/* Explore Categories & Channels Sheet */}
      {exploreOpen && !isBroadcastingLive && (
        <div
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setExploreOpen(false)}
        >
          <div
            className="w-full max-w-[440px] bg-white border border-slate-200 shadow-2xl rounded-t-3xl sm:rounded-2xl p-5 space-y-4 max-h-[75vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-slate-900">
                Jelajahi Siaran Live
              </h2>
              <button
                type="button"
                onClick={() => setExploreOpen(false)}
                className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Tutup
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {(['Semua', 'Musik', 'Kuliner', 'Gaming', 'Seni', 'Obrolan'] as StreamCategory[]).map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setFollowingOnly(false);
                      setActiveCategory(cat);
                      setExploreOpen(false);
                      setBottomTab('home');
                    }}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      activeCategory === cat
                        ? 'bg-[#FF3358] text-white'
                        : 'bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {cat}
                  </button>
                )
              )}
            </div>
            <div className="space-y-2 pt-1">
              {rooms.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    if (!isStaticPostRoom(r) && !currentUser) {
                      setExploreOpen(false);
                      openAuth('login', 'Masuk atau daftar untuk menonton siaran Live.');
                      return;
                    }
                    setPrivatePreviewRoom(null);
                    setFollowingOnly(false);
                    setActiveCategory('Semua');
                    setFeedTab(isStaticPostRoom(r) ? 'foryou' : 'live');
                    setActiveRoomId(r.id);
                    setExploreOpen(false);
                    setBottomTab('home');
                  }}
                  className="w-full text-left p-3 rounded-xl bg-slate-100 border border-slate-200 hover:border-slate-200 flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {r.hostDisplayName}
                    </p>
                    <p className="text-xs text-slate-500 truncate">{r.title}</p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                    {r.viewersCount} menonton
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {currentUser?.warningMessage && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="account-warning-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-amber-400/25">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2
                  id="account-warning-title"
                  className="text-base font-bold text-slate-900"
                >
                  Peringatan Akun
                </h2>
                {typeof currentUser.warningCount === 'number' &&
                  currentUser.warningCount > 0 && (
                    <p className="mt-0.5 text-xs font-semibold text-amber-700">
                      Peringatan ke-{currentUser.warningCount}
                    </p>
                  )}
              </div>
            </div>
            <p className="mt-3 rounded-xl bg-amber-500/10 border border-amber-400/25 px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 whitespace-pre-wrap">
              {currentUser.warningMessage}
            </p>
            <p className="mt-2.5 text-xs text-slate-500 leading-relaxed">
              Mohon patuhi panduan komunitas KlipLive agar akun Anda tidak dibatasi atau diblokir.
            </p>
            <button
              type="button"
              disabled={dismissingWarning}
              onClick={async () => {
                if (dismissingWarning) return;
                setDismissingWarning(true);
                try {
                  const res = await fetch('/api/users/me/warning/dismiss', {
                    method: 'POST',
                    credentials: 'include',
                    headers: {
                      'X-Requested-With': 'XMLHttpRequest',
                      ...(authTokenRef.current
                        ? { Authorization: `Bearer ${authTokenRef.current}` }
                        : {}),
                    },
                  });
                  if (res.ok) {
                    const data = (await res.json()) as { user?: PublicUser };
                    setCurrentUser((prev) =>
                      data.user
                        ? data.user
                        : prev
                          ? { ...prev, warningMessage: null }
                          : prev
                    );
                  } else {
                    setCurrentUser((prev) =>
                      prev ? { ...prev, warningMessage: null } : prev
                    );
                  }
                } catch {
                  setCurrentUser((prev) =>
                    prev ? { ...prev, warningMessage: null } : prev
                  );
                } finally {
                  setDismissingWarning(false);
                }
              }}
              className="mt-4 w-full rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-600 transition-colors disabled:opacity-60"
            >
              {dismissingWarning ? 'Menyimpan...' : 'Saya Mengerti'}
            </button>
          </div>
        </div>
      )}

      <DirectCallModal
        call={activeCall}
        latestEvent={latestCallEvent}
        rtcConfig={RTC_CONFIG}
        onSendSignal={(payload) => {
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify(payload));
          }
        }}
        onClose={() => {
          activeCallRef.current = null;
          setActiveCall(null);
        }}
      />

      <AuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        contextMessage={authContextMessage}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(token, user) => {
          authTokenRef.current = token;
          setAuthToken(token);
          setCurrentUser(user);
          setAuthContextMessage(null);
          void refreshRooms(false);
        }}
      />
    </div>
  );
}
