import { useEffect, useMemo, useState } from 'react';
import { BadgeCheck, Eye, Heart, Lock, Radio } from 'lucide-react';
import type { LiveRoom } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface LiveListViewProps {
  rooms: LiveRoom[];
  searchQuery: string;
  loading: boolean;
  onWatchLive: (roomId: string) => void;
  onStartLive: () => void;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function LiveRoomCard({
  room,
  onWatchLive,
}: {
  room: LiveRoom;
  onWatchLive: (roomId: string) => void;
}) {
  const cardImage = room.coverImage || room.hostAvatarUrl || '';
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [cardImage]);

  return (
    <button
      type="button"
      onClick={() => onWatchLive(room.id)}
      className="group relative aspect-[3/4] w-full overflow-hidden rounded-2xl bg-slate-100 border border-slate-200 hover:border-[#FF3358]/50 text-left cursor-pointer transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3358]"
    >
      {!imageError && cardImage ? (
        <img
          src={cardImage}
          alt={room.hostDisplayName}
          referrerPolicy="no-referrer"
          onError={() => setImageError(true)}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      ) : (
        <div className="w-full h-full bg-gradient-to-br from-slate-100 via-slate-200 to-slate-100 flex flex-col items-center justify-center p-4 text-center">
          <Avatar
            name={room.hostDisplayName}
            color={room.hostAvatarColor}
            src={room.hostAvatarUrl}
            size="lg"
            isLive
          />
          <p className="mt-3 text-xs font-semibold text-slate-900 truncate max-w-full">
            {room.hostDisplayName}
          </p>
        </div>
      )}

      {/* Contrast Scrims */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/75 via-black/25 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black/95 via-black/60 to-transparent" />

      {/* Top Overlay: LIVE Label, Live Lock Price & Viewer Count */}
      <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="px-2 py-0.5 rounded-md bg-[#FF3358] text-[10px] font-bold tracking-wide text-white shrink-0">
            LIVE
          </span>
          {(room.lockPriceCoins ?? 0) > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F5B700] text-[10px] font-bold text-[#241300] shrink-0">
              <Lock className="w-2.5 h-2.5" />
              <span className="font-mono tabular-nums">{room.lockPriceCoins}</span>
            </span>
          )}
        </div>
        <span className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/55 backdrop-blur-md text-[11px] font-mono tabular-nums text-white shrink-0">
          <Eye className="w-3 h-3 text-white/90" />
          <span>{formatCompactCount(room.viewersCount)}</span>
        </span>
      </div>

      {/* Bottom Overlay: Host Info, Stream Title & Clean Metadata */}
      <div className="absolute bottom-3 left-3 right-3 space-y-2">
        <p className="text-xs sm:text-[13px] font-semibold text-white leading-snug line-clamp-2 drop-shadow">
          {room.title}
        </p>

        <div className="flex items-center gap-2">
          <Avatar
            name={room.hostDisplayName}
            color={room.hostAvatarColor}
            src={room.hostAvatarUrl}
            size="sm"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1">
              <span className="text-[11px] font-semibold text-white truncate">
                @{room.hostUsername}
              </span>
              {room.hostVerified && (
                <BadgeCheck className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-white/80 font-mono tabular-nums">
              <span className="font-sans">
                {room.category === 'VIP' ? 'Live Lock' : room.category}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-0.5">
                <Heart className="w-2.5 h-2.5 text-[#FF3358] fill-[#FF3358]" />
                {formatCompactCount(room.likesCount)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </button>
  );
}

const LIVE_SHUFFLE_INTERVAL_MS = 3 * 60 * 1000;

function hashRoomSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function shuffleRoomsBySeed(list: LiveRoom[], seed: number): LiveRoom[] {
  if (list.length <= 1) return list;
  const sorted = [...list].sort((a, b) => {
    const ha = hashRoomSeed(`${a.id}:${seed}`);
    const hb = hashRoomSeed(`${b.id}:${seed}`);
    if (ha !== hb) return ha - hb;
    return a.id.localeCompare(b.id);
  });
  return sorted;
}

export function LiveListView({
  rooms,
  searchQuery,
  loading,
  onWatchLive,
  onStartLive,
}: LiveListViewProps) {
  const [shuffleSeed, setShuffleSeed] = useState<number>(() =>
    Math.floor(Date.now() / LIVE_SHUFFLE_INTERVAL_MS)
  );

  useEffect(() => {
    let timeoutId: number | undefined;
    let intervalId: number | undefined;

    const scheduleNext = () => {
      const now = Date.now();
      const currentSeed = Math.floor(now / LIVE_SHUFFLE_INTERVAL_MS);
      setShuffleSeed((prev) => (prev === currentSeed ? prev : currentSeed));
      const msUntilNext = LIVE_SHUFFLE_INTERVAL_MS - (now % LIVE_SHUFFLE_INTERVAL_MS) + 50;
      timeoutId = window.setTimeout(() => {
        setShuffleSeed(Math.floor(Date.now() / LIVE_SHUFFLE_INTERVAL_MS));
        intervalId = window.setInterval(() => {
          setShuffleSeed(Math.floor(Date.now() / LIVE_SHUFFLE_INTERVAL_MS));
        }, LIVE_SHUFFLE_INTERVAL_MS);
      }, msUntilNext);
    };

    scheduleNext();
    return () => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      if (intervalId !== undefined) window.clearInterval(intervalId);
    };
  }, []);

  const liveRooms = useMemo(
    () => rooms.filter((r) => r.isLive && r.kind !== 'video' && r.kind !== 'photo'),
    [rooms]
  );

  const visibleRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = liveRooms.filter((room) => {
      if (!q) return true;
      return (
        room.title.toLowerCase().includes(q) ||
        room.hostDisplayName.toLowerCase().includes(q) ||
        room.hostUsername.toLowerCase().includes(q) ||
        room.category.toLowerCase().includes(q)
      );
    });
    return shuffleRoomsBySeed(filtered, shuffleSeed);
  }, [liveRooms, searchQuery, shuffleSeed]);

  return (
    <section className="flex-1 min-h-0 overflow-y-auto kl-page-bg live-scroll">
      <div className="max-w-5xl mx-auto px-3 sm:px-6 py-5 sm:py-7">
        {/* Header */}
        <div className="pb-5 border-b border-slate-200 flex items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Siaran LIVE
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              Tonton siaran langsung kreator secara real-time atau buka ruang eksklusif.
            </p>
          </div>

          {visibleRooms.length > 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FF3358]/10 border border-[#FF3358]/20 text-xs font-semibold text-[#FF3358] shrink-0 font-mono tabular-nums">
              <Radio className="w-3.5 h-3.5" />
              <span>{visibleRooms.length}</span>
            </span>
          )}
        </div>

        {/* Unified Live Streams Grid */}
        <div className="pt-5">
          {loading ? (
            <div className="py-20 text-center text-sm text-slate-500">
              Memuat siaran langsung...
            </div>
          ) : visibleRooms.length === 0 ? (
            <div className="py-20 px-4 text-center space-y-3.5 rounded-2xl bg-white/80 border border-slate-300/55">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500">
                <Radio className="w-6 h-6 text-[#FF3358]" />
              </div>
              <p className="text-sm font-semibold text-slate-900">
                Belum ada siaran LIVE aktif
              </p>
              <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                Mulai siaran LIVE Anda sendiri agar penonton bisa langsung bergabung.
              </p>
              <div className="flex items-center justify-center pt-1">
                <button
                  type="button"
                  onClick={onStartLive}
                  className="px-5 py-2.5 rounded-full bg-[#FF3358] hover:bg-[#E6274A] text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  Mulai Live
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 pb-8">
              {visibleRooms.map((room) => (
                <LiveRoomCard key={room.id} room={room} onWatchLive={onWatchLive} />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
