import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  CameraOff,
  ChevronLeft,
  Coins,
  Globe,
  Image as ImageIcon,
  ImagePlus,
  Lock,
  Mic,
  MicOff,
  Radio,
  SwitchCamera,
  Video,
  X,
} from 'lucide-react';
import {
  MIN_APPROVED_TOPUP_COINS,
  MIN_FOLLOWERS_FOR_LIVE,
  type LiveRoom,
  type StreamCategory,
} from '../types.ts';
import { useBackButton } from '../lib/useBackButton.ts';

async function captureVideoThumbnail(file: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    let settled = false;

    const finish = (dataUrl: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objectUrl);
      resolve(dataUrl);
    };

    const timer = window.setTimeout(() => finish(null), 2500);

    const draw = () => {
      if (video.videoWidth <= 0 || video.videoHeight <= 0) {
        finish(null);
        return;
      }
      try {
        const maxW = 480;
        const scale = Math.min(1, maxW / video.videoWidth);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const url = canvas.toDataURL('image/jpeg', 0.78);
        finish(url.startsWith('data:image/jpeg;base64,') && url.length <= 240_000 ? url : null);
      } catch {
        finish(null);
      }
    };

    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.onloadedmetadata = () => {
      const targetTime = Number.isFinite(video.duration) && video.duration > 0.3 ? 0.15 : 0;
      if (targetTime > 0) {
        try {
          video.currentTime = targetTime;
        } catch {
          draw();
        }
      } else {
        draw();
      }
    };
    video.onseeked = draw;
    video.onloadeddata = () => {
      if (video.currentTime === 0) draw();
    };
    video.onerror = () => finish(null);
    video.src = objectUrl;
  });
}

interface CreateStudioViewProps {
  authToken: string | null;
  followersCount?: number;
  canGoLive?: boolean;
  approvedTopUpCoins?: number;
  initialTab?: 'video' | 'photo' | 'live';
  initialPrivate?: boolean;
  onTabChange?: (tab: 'video' | 'photo' | 'live') => void;
  onOpenTopUp?: () => void;
  onClose: () => void;
  onVideoPosted: (room: LiveRoom) => void;
  onStreamStarted: (
    room: LiveRoom,
    mediaStream: MediaStream | null,
    facingMode: 'user' | 'environment'
  ) => void;
}

const CATEGORIES: Exclude<StreamCategory, 'Semua'>[] = [
  'Obrolan',
  'Musik',
  'Kuliner',
  'Gaming',
  'Seni',
];
const VALID_POST_CATEGORIES = new Set<string>(CATEGORIES);

const LIVE_CATEGORIES: Exclude<StreamCategory, 'Semua'>[] = [
  'Live Video',
  'VIP',
];

function getLiveCategoryLabel(cat: Exclude<StreamCategory, 'Semua'>): string {
  if (cat === 'VIP') return 'Live Lock';
  return cat;
}

function pickSupportedRecorderMime(): { mimeType: string; baseMime: string } | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    { mimeType: 'video/webm;codecs=vp8,opus', baseMime: 'video/webm' },
    { mimeType: 'video/webm;codecs=vp8', baseMime: 'video/webm' },
    { mimeType: 'video/webm', baseMime: 'video/webm' },
    { mimeType: 'video/mp4', baseMime: 'video/mp4' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: '', baseMime: 'video/webm' };
}

export function CreateStudioView({
  authToken,
  followersCount = 0,
  canGoLive = false,
  approvedTopUpCoins = 0,
  initialTab = 'video',
  initialPrivate = false,
  onTabChange,
  onOpenTopUp,
  onClose,
  onVideoPosted,
  onStreamStarted,
}: CreateStudioViewProps) {
  const safeApprovedTopUp = Math.max(0, Number(approvedTopUpCoins) || 0);
  const topUpUnlocked = safeApprovedTopUp >= MIN_APPROVED_TOPUP_COINS;
  const safeFollowers = Math.max(0, Number(followersCount) || 0);
  const liveEligible = Boolean(canGoLive) || safeFollowers >= MIN_FOLLOWERS_FOR_LIVE;
  const followerProgressPct = Math.min(100, Math.round((safeFollowers / MIN_FOLLOWERS_FOR_LIVE) * 100));
  const [studioTab, setStudioTab] = useState<'video' | 'live'>(
    initialTab === 'live' ? 'live' : 'video'
  );
  const [uploadKind, setUploadKind] = useState<'video' | 'photo' | 'private'>(
    initialTab === 'photo' ? 'photo' : initialPrivate ? 'private' : 'video'
  );
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<Exclude<StreamCategory, 'Semua'>>('Live Video');
  const [lockPriceInput, setLockPriceInput] = useState('10');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Media upload / recording state
  const [selectedFile, setSelectedFile] = useState<File | Blob | null>(null);
  const [selectedMime, setSelectedMime] = useState<string>('video/mp4');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  // Camera stream state
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [micMuted, setMicMuted] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const ambientVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const startedLiveRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraRequestIdRef = useRef(0);
  const micMutedRef = useRef(false);

  micMutedRef.current = micMuted;

  const isPostStep = studioTab === 'video' && Boolean(previewUrl) && !isRecording;
  const shouldShowCamera = !isPostStep && topUpUnlocked;

  useBackButton(
    isPostStep,
    () => {
      setPreviewUrl(null);
      setSelectedFile(null);
      setError(null);
    },
    'studio-post'
  );

  useEffect(() => {
    setStudioTab(initialTab === 'live' ? 'live' : 'video');
    if (initialTab === 'photo') {
      setUploadKind('photo');
    } else if (initialPrivate) {
      setUploadKind('private');
    } else if (initialTab === 'video') {
      setUploadKind('video');
    }
  }, [initialTab, initialPrivate]);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current && !startedLiveRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
    if (ambientVideoRef.current) {
      ambientVideoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const attachStreamToPreview = useCallback((media: MediaStream) => {
    const el = liveVideoRef.current;
    if (el) {
      if (el.srcObject !== media) el.srcObject = media;
      void el.play().catch(() => {});
    }
    const amb = ambientVideoRef.current;
    if (amb) {
      if (amb.srcObject !== media) amb.srcObject = media;
      void amb.play().catch(() => {});
    }
  }, []);

  const openCamera = useCallback(
    async (mode: 'user' | 'environment', forceRestart = false) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Browser ini tidak mendukung akses kamera langsung.');
        setCameraReady(false);
        return null;
      }

      if (streamRef.current && !forceRestart) {
        attachStreamToPreview(streamRef.current);
        setCameraReady(true);
        setCameraError(null);
        return streamRef.current;
      }

      const reqId = ++cameraRequestIdRef.current;
      setCameraLoading(true);
      setCameraError(null);

      // Keep any live audio track so flipping cameras doesn't drop or re-lock the mic
      const keptAudioTracks = streamRef.current
        ? streamRef.current.getAudioTracks().filter((t) => t.readyState === 'live')
        : [];

      // Release video hardware BEFORE opening the next lens (required on many mobile devices)
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = null;
      }
      if (ambientVideoRef.current) {
        ambientVideoRef.current.srcObject = null;
      }
      if (streamRef.current) {
        streamRef.current.getVideoTracks().forEach((t) => t.stop());
        if (keptAudioTracks.length === 0) {
          streamRef.current.getAudioTracks().forEach((t) => t.stop());
        }
        streamRef.current = null;
      }

      if (forceRestart) {
        await new Promise((resolve) => window.setTimeout(resolve, 120));
      }
      if (reqId !== cameraRequestIdRef.current) {
        keptAudioTracks.forEach((t) => t.stop());
        return null;
      }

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

      if (reqId !== cameraRequestIdRef.current) {
        acquired?.getTracks().forEach((t) => t.stop());
        return null;
      }

      setCameraLoading(false);

      if (!acquired) {
        keptAudioTracks.forEach((t) => t.stop());
        setCameraReady(false);
        const denied =
          lastErr instanceof DOMException &&
          (lastErr.name === 'NotAllowedError' || lastErr.name === 'PermissionDeniedError');
        setCameraError(
          denied
            ? 'Izin kamera belum diaktifkan. Izinkan akses kamera lalu ketuk tombol di bawah.'
            : 'Kamera perangkat tidak dapat dibuka. Ketuk untuk mencoba lagi.'
        );
        return null;
      }

      const combined = new MediaStream([
        ...acquired.getVideoTracks(),
        ...(needAudio ? acquired.getAudioTracks() : keptAudioTracks),
      ]);

      combined.getAudioTracks().forEach((track) => {
        track.enabled = !micMutedRef.current;
      });
      combined.getVideoTracks().forEach((track) => {
        track.enabled = true;
      });

      streamRef.current = combined;
      setFacingMode(mode);
      setCameraReady(true);
      setCameraError(null);
      attachStreamToPreview(combined);
      return combined;
    },
    [attachStreamToPreview]
  );

  useEffect(() => {
    if (!shouldShowCamera) {
      stopCameraStream();
      return;
    }
    void openCamera(facingMode, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldShowCamera, openCamera, stopCameraStream]);

  useEffect(() => {
    if (!streamRef.current) return;
    streamRef.current.getAudioTracks().forEach((track) => {
      track.enabled = !micMuted;
    });
  }, [micMuted]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      if (!startedLiveRef.current && streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  function handleSwitchCamera() {
    if (isRecording || cameraLoading) return;
    const nextMode: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    void openCamera(nextMode, true);
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const lowerName = file.name.toLowerCase();

    if (uploadKind === 'photo') {
      const isImgMime =
        ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
        /\.(jpg|jpeg|png|webp)$/i.test(lowerName);
      if (!isImgMime) {
        setError('Pilih file foto berformat JPG, PNG, atau WebP.');
        e.target.value = '';
        return;
      }
      if (file.size > 12 * 1024 * 1024) {
        setError('Ukuran foto maksimal 12 MB.');
        e.target.value = '';
        return;
      }
      let normalizedMime = 'image/jpeg';
      if (file.type === 'image/png' || lowerName.endsWith('.png')) {
        normalizedMime = 'image/png';
      } else if (file.type === 'image/webp' || lowerName.endsWith('.webp')) {
        normalizedMime = 'image/webp';
      }
      setSelectedFile(file);
      setSelectedMime(normalizedMime);
      setPreviewUrl(URL.createObjectURL(file));
      e.target.value = '';
      return;
    }

    const isVideoMime =
      file.type.startsWith('video/') ||
      /\.(mp4|mov|webm|m4v|3gp|mkv)$/i.test(lowerName);
    if (!isVideoMime) {
      setError('Pilih file video dari galeri HP Anda.');
      e.target.value = '';
      return;
    }
    if (file.size > 35 * 1024 * 1024) {
      setError('Ukuran video maksimal 35 MB.');
      e.target.value = '';
      return;
    }
    let normalizedMime = 'video/mp4';
    if (file.type === 'video/webm' || lowerName.endsWith('.webm')) {
      normalizedMime = 'video/webm';
    } else if (file.type === 'video/quicktime' || lowerName.endsWith('.mov')) {
      normalizedMime = 'video/quicktime';
    }
    setSelectedFile(file);
    setSelectedMime(normalizedMime);
    setPreviewUrl(URL.createObjectURL(file));
    e.target.value = '';
  }

  function handleCapturePhoto() {
    setError(null);
    const el = liveVideoRef.current;
    if (!el || el.videoWidth <= 0 || el.videoHeight <= 0) {
      setError('Kamera belum siap. Aktifkan kamera atau pilih foto dari Galeri.');
      return;
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.width = el.videoWidth;
      canvas.height = el.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      if (facingMode === 'user') {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            setError('Gagal mengambil foto dari kamera.');
            return;
          }
          setSelectedFile(blob);
          setSelectedMime('image/jpeg');
          setPreviewUrl(URL.createObjectURL(blob));
        },
        'image/jpeg',
        0.9
      );
    } catch {
      setError('Gagal mengambil foto dari kamera.');
    }
  }

  async function handleStartQuickRecord() {
    setError(null);
    const picked = pickSupportedRecorderMime();
    if (!picked) {
      setError('Perekam kamera browser tidak didukung di perangkat ini.');
      return;
    }

    const media = streamRef.current ?? (await openCamera(facingMode, false));
    if (!media) {
      setError('Aktifkan izin kamera terlebih dahulu untuk merekam.');
      return;
    }

    try {
      chunksRef.current = [];
      const recorder = picked.mimeType
        ? new MediaRecorder(media, { mimeType: picked.mimeType })
        : new MediaRecorder(media);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const finalMime = recorder.mimeType.split(';')[0] || picked.baseMime;
        const normalizedMime = ['video/mp4', 'video/webm', 'video/quicktime'].includes(finalMime)
          ? finalMime
          : 'video/webm';
        const blob = new Blob(chunksRef.current, { type: normalizedMime });
        setSelectedFile(blob);
        setSelectedMime(normalizedMime);
        setPreviewUrl(URL.createObjectURL(blob));
        setIsRecording(false);
        setRecordSeconds(0);
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          if (prev >= 59) {
            recorder.stop();
            return 60;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      setError('Gagal memulai perekaman video.');
    }
  }

  function handleStopQuickRecord() {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!authToken) return;
    setError(null);

    if (!topUpUnlocked) {
      setError(
        `Lakukan top up minimal ${MIN_APPROVED_TOPUP_COINS} koin yang disetujui admin untuk mengunggah video, foto, atau memulai siaran LIVE.`
      );
      return;
    }

    if (studioTab === 'live' && !liveEligible) {
      setError(
        `Minimal ${MIN_FOLLOWERS_FOR_LIVE} pengikut untuk melakukan siaran LIVE, atau tunggu persetujuan admin.`
      );
      return;
    }

    const cleanTitle = title.trim();
    if (cleanTitle.length < 3 || cleanTitle.length > 80) {
      setError(
        studioTab === 'video'
          ? 'Tulis caption minimal 3 karakter.'
          : 'Tulis judul live minimal 3 karakter.'
      );
      return;
    }

    setSubmitting(true);
    try {
      if (studioTab === 'video') {
        if (!selectedFile) {
          setError(
            uploadKind === 'photo'
              ? 'Ambil atau pilih foto terlebih dahulu.'
              : 'Rekam atau pilih video terlebih dahulu.'
          );
          setSubmitting(false);
          return;
        }

        if (uploadKind === 'photo') {
          const res = await fetch('/api/photos', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': selectedMime,
              Authorization: `Bearer ${authToken}`,
              'X-Requested-With': 'XMLHttpRequest',
              'X-Photo-Title': encodeURIComponent(cleanTitle),
              'X-Photo-Category': VALID_POST_CATEGORIES.has(category) ? category : 'Obrolan',
            },
            body: selectedFile,
          });
          const data = (await res.json()) as { room?: LiveRoom; error?: string };
          if (!res.ok || !data.room) {
            setError(data.error || 'Gagal mengunggah foto.');
            setSubmitting(false);
            return;
          }
          onVideoPosted(data.room);
          return;
        }

        const isPrivate = uploadKind === 'private';
        const res = await fetch('/api/videos', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': selectedMime,
            Authorization: `Bearer ${authToken}`,
            'X-Requested-With': 'XMLHttpRequest',
            'X-Video-Title': encodeURIComponent(cleanTitle),
            'X-Video-Category': VALID_POST_CATEGORIES.has(category) ? category : 'Obrolan',
            'X-Video-Private': isPrivate ? '1' : '0',
          },
          body: selectedFile,
        });

        const data = (await res.json()) as { room?: LiveRoom; error?: string };
        if (!res.ok || !data.room) {
          setError(data.error || 'Gagal mengunggah video.');
          setSubmitting(false);
          return;
        }

        let postedRoom = data.room;
        try {
          const coverSnapshot = await captureVideoThumbnail(selectedFile);
          if (coverSnapshot) {
            const coverRes = await fetch(
              `/api/videos/${encodeURIComponent(postedRoom.id)}/cover`,
              {
                method: 'POST',
                credentials: 'include',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${authToken}`,
                  'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify({ coverSnapshot }),
              }
            );
            if (coverRes.ok) {
              const coverData = (await coverRes.json()) as { room?: LiveRoom };
              if (coverData.room) {
                postedRoom = coverData.room;
              }
            }
          }
        } catch {
          // Keep uploaded video even if thumbnail capture fails
        }

        onVideoPosted(postedRoom);
      } else {
        let activeMedia = streamRef.current;
        const hasLiveTrack = Boolean(
          activeMedia?.getVideoTracks().some((t) => t.readyState === 'live')
        );
        if (!hasLiveTrack) {
          activeMedia = await openCamera(facingMode, true);
        }
        if (!activeMedia || !activeMedia.getVideoTracks().some((t) => t.readyState === 'live')) {
          setError('Aktifkan izin kamera terlebih dahulu sebelum memulai siaran live.');
          setSubmitting(false);
          return;
        }

        activeMedia.getVideoTracks().forEach((t) => {
          t.enabled = true;
        });

        let coverSnapshot: string | undefined;
        const videoEl = liveVideoRef.current;
        if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
          try {
            const maxW = 480;
            const scale = Math.min(1, maxW / videoEl.videoWidth);
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(videoEl.videoWidth * scale);
            canvas.height = Math.round(videoEl.videoHeight * scale);
            const ctx = canvas.getContext('2d');
            if (ctx) {
              if (facingMode === 'user') {
                ctx.translate(canvas.width, 0);
                ctx.scale(-1, 1);
              }
              ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
              const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
              if (dataUrl.length < 300_000) {
                coverSnapshot = dataUrl;
              }
            }
          } catch {
            // Fallback to default cover on canvas errors
          }
        }

        const isLockRoom = category === 'VIP';
        const parsedLockPrice = Math.floor(Number(lockPriceInput));
        if (isLockRoom && (!Number.isFinite(parsedLockPrice) || parsedLockPrice < 1 || parsedLockPrice > 100_000)) {
          setError('Masukkan harga Live Lock antara 1 sampai 100.000 koin.');
          setSubmitting(false);
          return;
        }

        const res = await fetch('/api/rooms', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({
            title: cleanTitle,
            category,
            coverSnapshot,
            lockPriceCoins: isLockRoom ? parsedLockPrice : 0,
          }),
        });

        const data = (await res.json()) as { room?: LiveRoom; error?: string };
        if (!res.ok || !data.room) {
          setError(data.error || 'Gagal memulai siaran live.');
          setSubmitting(false);
          return;
        }

        // Release hardware preview decoders before transferring MediaStream to LiveStage
        if (liveVideoRef.current) {
          liveVideoRef.current.pause();
          liveVideoRef.current.srcObject = null;
        }
        if (ambientVideoRef.current) {
          ambientVideoRef.current.pause();
          ambientVideoRef.current.srcObject = null;
        }
        startedLiveRef.current = true;
        streamRef.current = null;
        onStreamStarted(data.room, activeMedia, facingMode);
      }
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setSubmitting(false);
    }
  }

  if (!topUpUnlocked) {
    return (
      <section className="fixed inset-0 z-50 w-full h-dvh flex flex-col kl-page-bg text-slate-900 overflow-hidden">
        <div className="shrink-0 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 min-h-12 flex items-center justify-between kl-chrome-bg border-b border-slate-300/55">
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup studio"
            className="w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-900 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <span className="font-display text-sm font-bold text-slate-900">Studio Kreator</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 flex items-center justify-center p-6 relative overflow-hidden">
          <div className="relative w-full max-w-sm rounded-3xl bg-white border border-slate-200 p-6 text-center shadow-lg space-y-5">
            <div className="mx-auto w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center relative">
              <Coins className="w-8 h-8 text-amber-500" />
              <span className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-[#FF3358] border-2 border-white flex items-center justify-center">
                <Lock className="w-3 h-3 text-white" />
              </span>
            </div>

            <div className="space-y-2">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Top Up Diperlukan
              </h2>
              <p className="text-xs leading-relaxed text-slate-500">
                Untuk mengunggah video, foto, atau memulai siaran LIVE, akun Anda harus mencapai VIP.
              </p>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={onOpenTopUp ?? onClose}
                className="w-full py-3 rounded-xl bg-[#FF3358] hover:bg-[#ff4769] active:scale-[0.99] text-sm font-bold text-white transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                <Coins className="w-4 h-4" />
                <span>Top Up Koin</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 rounded-xl bg-slate-100 border border-slate-200 hover:bg-slate-200 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
              >
                Kembali
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // STEP 2 (Video Mode): TikTok-style Posting Screen after recording or picking from gallery
  if (isPostStep && previewUrl) {
    return (
      <section className="fixed inset-0 z-50 w-full h-dvh flex flex-col kl-page-bg text-slate-900 overflow-hidden">
        {/* Top bar */}
        <div className="shrink-0 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 min-h-12 flex items-center justify-between kl-chrome-bg border-b border-slate-300/55">
          <button
            type="button"
            onClick={() => {
              setPreviewUrl(null);
              setSelectedFile(null);
              setError(null);
            }}
            aria-label="Kembali ke kamera"
            className="w-10 h-10 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-900 cursor-pointer"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
          <h1 className="font-display text-[15px] font-bold text-slate-900">Posting</h1>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="w-10 h-10 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col justify-between overflow-y-auto">
          <div className="max-w-xl w-full mx-auto px-4 py-5 space-y-5">
            {/* Caption + Vertical Video Thumbnail (TikTok Post Screen signature layout) */}
            <div className="flex items-start gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200 shadow-sm">
              <div className="flex-1 min-w-0">
                <textarea
                  rows={5}
                  required
                  minLength={3}
                  maxLength={80}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Tulis deskripsi video Anda..."
                  aria-label="Caption video"
                  className="w-full bg-transparent text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none resize-none leading-relaxed"
                />
                <p className="text-[11px] font-mono tabular-nums text-slate-500">
                  {title.length}/80
                </p>
              </div>

              <div className="w-[100px] aspect-[9/16] rounded-lg overflow-hidden bg-slate-200 shrink-0 relative">
                {uploadKind === 'photo' ? (
                  <img
                    src={previewUrl}
                    alt="Pratinjau foto"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <video
                    src={previewUrl}
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="w-full h-full object-cover"
                  />
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="absolute inset-x-0 bottom-0 py-1.5 bg-black/65 text-[10px] font-semibold text-white text-center cursor-pointer"
                >
                  Ganti
                </button>
              </div>
            </div>

            {/* 3 Upload Visibility / Type Selector (Video / Foto / Video Privat) */}
            {uploadKind !== 'photo' && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-500">Pilih jenis postingan</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setUploadKind('video')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                      uploadKind === 'video'
                        ? 'bg-[#FF3358]/10 border-[#FF3358] text-slate-900 shadow-sm'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Globe className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-tight">Video</p>
                      <p
                        className={`text-[10px] leading-tight mt-0.5 ${
                          uploadKind === 'video' ? 'text-slate-600' : 'text-slate-500'
                        }`}
                      >
                        Publik, terlihat semua orang
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setUploadKind('private')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                      uploadKind === 'private'
                        ? 'bg-[#FF3358]/10 border-[#FF3358] text-slate-900 shadow-sm'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Lock className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-tight">Video Privat</p>
                      <p
                        className={`text-[10px] leading-tight mt-0.5 ${
                          uploadKind === 'private' ? 'text-slate-600' : 'text-slate-500'
                        }`}
                      >
                        Hanya terlihat oleh Anda
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* Category selector */}
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-slate-500">Kategori</p>
              <div className="flex flex-wrap gap-2">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`min-h-[36px] px-3.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      category === cat
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 border border-slate-200 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="px-3 py-2 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700"
              >
                {error}
              </p>
            )}
          </div>

          {/* Sticky TikTok Bottom Post Bar */}
          <div className="shrink-0 p-4 border-t border-slate-300/55 kl-chrome-bg">
            <div className="max-w-xl mx-auto grid grid-cols-[1fr_1.4fr] gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setPreviewUrl(null);
                  setSelectedFile(null);
                }}
                className="h-11 rounded-md bg-slate-100 hover:bg-slate-200 border border-slate-200 text-sm font-semibold text-slate-900 transition-colors cursor-pointer"
              >
                {uploadKind === 'photo' ? 'Foto Ulang' : 'Rekam Ulang'}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-11 rounded-md bg-[#FF3358] hover:bg-[#E6274A] disabled:opacity-50 text-sm font-bold text-white transition-colors cursor-pointer"
              >
                {submitting
                  ? 'Mengunggah...'
                  : uploadKind === 'private'
                  ? 'Simpan Video Privat'
                  : uploadKind === 'photo'
                  ? 'Posting Foto'
                  : 'Posting Video'}
              </button>
            </div>
          </div>
        </form>

        <input
          ref={fileInputRef}
          type="file"
          accept={uploadKind === 'photo' ? 'image/jpeg,image/png,image/webp' : 'video/*'}
          onChange={handleFileChange}
          className="sr-only"
        />
      </section>
    );
  }

  // STEP 1: Full-Screen TikTok Camera & LIVE Viewfinder
  return (
    <section className="fixed inset-0 z-50 w-full h-dvh bg-black overflow-hidden">
      <div className="relative w-full h-full overflow-hidden bg-black select-none">
        {/* Ambient Blurred Live Backdrop (eliminates black bars without cropping or zooming) */}
        <video
          ref={ambientVideoRef}
          autoPlay
          muted
          playsInline
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 w-full h-full object-cover blur-3xl scale-110 opacity-65 ${
            cameraReady ? 'block' : 'hidden'
          } ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
        />

        {/* Crisp Uncropped Native Camera Feed Layer */}
        <video
          ref={liveVideoRef}
          autoPlay
          muted
          playsInline
          className={`relative z-10 w-full h-full object-contain ${
            cameraReady ? 'block' : 'hidden'
          } ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
        />

        {/* Camera Fallback / Loading State */}
        {!cameraReady && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center gap-4 bg-gradient-to-b from-[#35235c] via-[#22153D] to-black">
            <div className="w-16 h-16 rounded-full bg-white/[0.08] flex items-center justify-center text-white/80">
              {cameraError ? (
                <CameraOff className="w-7 h-7" />
              ) : (
                <Camera className="w-7 h-7" />
              )}
            </div>
            <p className="max-w-xs text-sm text-zinc-300 leading-relaxed">
              {cameraError ||
                (cameraLoading ? 'Membuka kamera...' : 'Menyiapkan kamera perangkat...')}
            </p>
            <button
              type="button"
              onClick={() => void openCamera(facingMode, true)}
              className="h-10 px-6 rounded-full bg-[#FF3358] hover:bg-[#E6274A] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Aktifkan Kamera
            </button>
          </div>
        )}

        {/* Top & Bottom Contrast Scrims */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/70 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

        {/* Recording Progress Bar (TikTok cyan/pink top strip while recording) */}
        {isRecording && (
          <div className="absolute top-0 inset-x-0 h-1 bg-white/25 z-30">
            <div
              className="h-full bg-[#FF3358] transition-all duration-1000 ease-linear"
              style={{ width: `${Math.min(100, (recordSeconds / 60) * 100)}%` }}
            />
          </div>
        )}

        {/* Top Floating Controls */}
        <div className="absolute top-0 inset-x-0 z-20 px-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup kamera"
            className="w-10 h-10 rounded-full bg-black/35 backdrop-blur-sm hover:bg-black/60 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-6 h-6" strokeWidth={2.2} />
          </button>

          {isRecording ? (
            <span className="px-3 py-1 rounded-full bg-[#FF3358] text-white text-xs font-mono tabular-nums font-bold">
              00:{String(recordSeconds).padStart(2, '0')}
            </span>
          ) : studioTab === 'live' ? (
            <span className="px-3 py-1 rounded-full bg-black/45 backdrop-blur-sm text-white text-xs font-bold tracking-wide">
              LIVE
            </span>
          ) : (
            <span className="text-xs font-semibold text-white/85 drop-shadow">
              {facingMode === 'user' ? 'Kamera depan' : 'Kamera belakang'}
            </span>
          )}

          <div className="w-10" aria-hidden="true" />
        </div>

        {/* Right-Side TikTok Camera Tool Rail */}
        {!isRecording && (
          <div className="absolute right-3.5 top-[calc(max(0.875rem,env(safe-area-inset-top))+3.5rem)] z-20 flex flex-col items-center gap-4">
            <button
              type="button"
              onClick={handleSwitchCamera}
              className="flex flex-col items-center gap-1 text-white cursor-pointer group"
            >
              <span className="w-10 h-10 rounded-full bg-black/35 backdrop-blur-sm group-hover:bg-black/60 flex items-center justify-center transition-colors">
                <SwitchCamera className="w-5 h-5" />
              </span>
              <span className="text-[10px] font-semibold drop-shadow">Balik</span>
            </button>

            <button
              type="button"
              onClick={() => setMicMuted((m) => !m)}
              className="flex flex-col items-center gap-1 text-white cursor-pointer group"
            >
              <span className="w-10 h-10 rounded-full bg-black/35 backdrop-blur-sm group-hover:bg-black/60 flex items-center justify-center transition-colors">
                {micMuted ? <MicOff className="w-5 h-5 text-[#FF3358]" /> : <Mic className="w-5 h-5" />}
              </span>
              <span className="text-[10px] font-semibold drop-shadow">
                {micMuted ? 'Bisu' : 'Mikrofon'}
              </span>
            </button>
          </div>
        )}

        {/* Inline Error Toast */}
        {error && (
          <div
            role="alert"
            className="absolute top-16 left-4 right-16 z-30 px-3 py-2 rounded-lg bg-[#FF3358] text-white text-xs font-semibold shadow-lg"
          >
            {error}
          </div>
        )}

        {/* Bottom Area: Shutter / Live Setup + VIDEO | LIVE Switcher */}
        <div className="absolute inset-x-0 bottom-0 z-20 pb-[max(1.25rem,env(safe-area-inset-bottom))] px-4 space-y-4">
          {studioTab === 'video' ? (
            <div className="space-y-3">
              {!isRecording && (
                <div className="flex items-center justify-center gap-1.5">
                  {(
                    [
                      { id: 'video', label: 'Video', Icon: Video },
                      { id: 'photo', label: 'Foto', Icon: ImageIcon },
                      { id: 'private', label: 'Video Privat', Icon: Lock },
                    ] as const
                  ).map(({ id, label, Icon }) => {
                    const active = uploadKind === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setUploadKind(id);
                          onTabChange?.(id === 'photo' ? 'photo' : 'video');
                          setError(null);
                        }}
                        className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-white text-slate-900 shadow'
                            : 'bg-black/45 backdrop-blur-sm text-white/85 border border-white/15 hover:bg-black/65'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center justify-between max-w-[300px] mx-auto px-2">
                {/* Left Gallery Spacer / Placeholder for symmetry */}
                <div className="w-14" aria-hidden="true" />

                {/* Iconic TikTok White-Ring Shutter Button */}
                {uploadKind === 'photo' ? (
                  <button
                    type="button"
                    onClick={handleCapturePhoto}
                    aria-label="Ambil foto"
                    className="w-[78px] h-[78px] rounded-full p-1.5 border-[4.5px] border-white transition-all cursor-pointer flex items-center justify-center"
                  >
                    <span className="block w-full h-full rounded-full bg-white hover:scale-95 transition-transform" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={
                      isRecording ? handleStopQuickRecord : () => void handleStartQuickRecord()
                    }
                    aria-label={isRecording ? 'Berhenti merekam' : 'Mulai merekam video'}
                    className={`w-[78px] h-[78px] rounded-full p-1.5 transition-all cursor-pointer flex items-center justify-center ${
                      isRecording
                        ? 'border-[5px] border-white/60 scale-105'
                        : 'border-[4.5px] border-white'
                    }`}
                  >
                    <span
                      className={`block bg-[#FF3358] transition-all duration-150 ${
                        isRecording
                          ? 'w-7 h-7 rounded-[6px]'
                          : 'w-full h-full rounded-full hover:scale-95'
                      }`}
                    />
                  </button>
                )}

                {/* Right Gallery / Upload Button */}
                {!isRecording ? (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    aria-label={
                      uploadKind === 'photo' ? 'Buka galeri foto HP' : 'Buka galeri video HP'
                    }
                    className="w-14 flex flex-col items-center gap-1 text-white cursor-pointer group"
                  >
                    <span className="w-11 h-11 rounded-xl bg-white/15 backdrop-blur-md border border-white/30 group-hover:bg-white/25 flex items-center justify-center transition-colors">
                      <ImagePlus className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] font-semibold drop-shadow">Galeri</span>
                  </button>
                ) : (
                  <div className="w-14" aria-hidden="true" />
                )}
              </div>
            </div>
          ) : !liveEligible ? (
            <div className="max-w-sm mx-auto p-4 rounded-2xl bg-black/70 backdrop-blur-md border border-white/15 text-center space-y-3">
              <div className="w-11 h-11 mx-auto rounded-full bg-[#FF3358]/20 border border-[#FF3358]/40 flex items-center justify-center text-[#FF6B8A]">
                <Lock className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-white">Fitur LIVE Terkunci</h3>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Untuk melakukan siaran LIVE, akun Anda membutuhkan minimal{' '}
                  <span className="font-bold text-white">{MIN_FOLLOWERS_FOR_LIVE} pengikut</span>{' '}
                  atau disetujui langsung oleh admin.
                </p>
              </div>
              <div className="space-y-1.5 text-left">
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <span className="text-zinc-300">Progres pengikut</span>
                  <span className="font-mono tabular-nums text-white">
                    {safeFollowers.toLocaleString('id-ID')} / {MIN_FOLLOWERS_FOR_LIVE}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#FF3358] transition-all duration-300"
                    style={{ width: `${followerProgressPct}%` }}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStudioTab('video');
                  onTabChange?.(uploadKind === 'photo' ? 'photo' : 'video');
                  setError(null);
                }}
                className="w-full h-10 rounded-full bg-white text-slate-900 hover:bg-slate-100 text-xs font-bold transition-colors cursor-pointer"
              >
                Kembali ke Video
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3 max-w-sm mx-auto">
              {/* Translucent TikTok LIVE Title Card */}
              <div className="p-3 rounded-xl bg-black/55 backdrop-blur-md space-y-2.5">
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={80}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Tambahkan judul LIVE..."
                  aria-label="Judul siaran live"
                  className="w-full bg-transparent text-sm font-semibold text-white placeholder:text-white/60 focus:outline-none"
                />
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {LIVE_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`h-7 px-2.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        category === cat
                          ? cat === 'VIP'
                            ? 'bg-[#F5B700] text-[#2A1400]'
                            : 'bg-white text-slate-900'
                          : 'bg-white/15 text-white/85 hover:bg-white/25'
                      }`}
                    >
                      {getLiveCategoryLabel(cat)}
                    </button>
                  ))}
                </div>

                {category === 'VIP' && (
                  <div className="pt-2 border-t border-white/15 space-y-1.5">
                    <label
                      htmlFor="live-lock-price"
                      className="flex items-center gap-1.5 text-[11px] font-semibold text-[#FDE047]"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Kunci dengan koin masuk</span>
                    </label>
                    <div className="flex items-center gap-2 h-9 px-3 rounded-lg bg-black/50 border border-[#F5B700]/40 focus-within:border-[#F5B700]">
                      <Coins className="w-3.5 h-3.5 text-[#FACC15] shrink-0" />
                      <input
                        id="live-lock-price"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={100000}
                        step={1}
                        required
                        value={lockPriceInput}
                        onChange={(e) => setLockPriceInput(e.target.value)}
                        placeholder=""
                        className="flex-1 min-w-0 bg-transparent text-sm font-mono font-bold text-white placeholder:text-white/45 focus:outline-none"
                      />
                      <span className="text-[11px] font-semibold text-zinc-300 shrink-0">koin</span>
                    </div>
                    <p className="text-[10px] text-zinc-300 leading-snug">
                      Penonton wajib membayar koin ini sebelum dapat menonton siaran Anda.
                    </p>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-12 rounded-full bg-[#FF3358] hover:bg-[#E6274A] disabled:opacity-50 text-white text-[15px] font-bold flex items-center justify-center gap-2 shadow-lg transition-colors cursor-pointer"
              >
                <Radio className="w-4 h-4" />
                <span>{submitting ? 'Memulai...' : 'Siarkan LIVE'}</span>
              </button>
            </form>
          )}

          {/* TikTok Bottom Mode Switcher: VIDEO | LIVE */}
          {!isRecording && (
            <div className="flex items-center justify-center gap-7 pt-1" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={studioTab === 'video'}
                onClick={() => {
                  setStudioTab('video');
                  onTabChange?.(uploadKind === 'photo' ? 'photo' : 'video');
                  setError(null);
                }}
                className={`relative pb-1.5 text-[13px] font-bold tracking-wide transition-colors cursor-pointer ${
                  studioTab === 'video' ? 'text-white' : 'text-white/55 hover:text-white/85'
                }`}
              >
                VIDEO
                {studioTab === 'video' && (
                  <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-white" />
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={studioTab === 'live'}
                onClick={() => {
                  setStudioTab('live');
                  onTabChange?.('live');
                  if (!LIVE_CATEGORIES.includes(category)) {
                    setCategory('Live Video');
                  }
                  setError(null);
                }}
                className={`relative pb-1.5 text-[13px] font-bold tracking-wide transition-colors cursor-pointer ${
                  studioTab === 'live' ? 'text-white' : 'text-white/55 hover:text-white/85'
                }`}
              >
                LIVE
                {studioTab === 'live' && (
                  <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-white" />
                )}
              </button>
            </div>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept={uploadKind === 'photo' ? 'image/jpeg,image/png,image/webp' : 'video/*'}
          onChange={handleFileChange}
          className="sr-only"
        />
      </div>
    </section>
  );
}
