import { useEffect, useMemo, useState } from 'react';
import { BadgeCheck, Eye, Heart, Lock, Radio } from 'lucide-react';
import type { LiveRoom } from '../types.ts';
import { Avatar } from './Avatar.tsx';

type LiveSectionTab = 'video' | 'vip';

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
      className="group relative aspect-[3/4] w-full overflow-hidden rounded-2xl bg-[#151821] border border-white/[0.08] hover:border-[#FF3358]/50 text-left cursor-pointer transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3358]"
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
        <div className="w-full h-full bg-gradient-to-br from-[#1C1624] via-[#12141B] to-[#17212E] flex flex-col items-center justify-center p-4 text-center">
          <Avatar
            name={room.hostDisplayName}
            color={room.hostAvatarColor}
            src={room.hostAvatarUrl}
            size="lg"
            isLive
          />
          <p className="mt-3 text-xs font-semibold text-white truncate max-w-full">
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
          <Eye className="w-3 h-3 text-zinc-200" />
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
            <div className="flex items-center gap-1.5 text-[10px] text-zinc-300 font-mono tabular-nums">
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

const LIVE_TAB_STORAGE_KEY = 'kliplive_live_tab';

function readInitialLiveTab(): LiveSectionTab {
  try {
    const params = new URLSearchParams(window.location.search);
    const urlLive = params.get('live');
    if (urlLive === 'vip' || urlLive === 'video') return urlLive;
    const saved = window.localStorage.getItem(LIVE_TAB_STORAGE_KEY);
    if (saved === 'vip' || saved === 'video') return saved;
  } catch {
    // Ignore storage/URL failures
  }
  return 'video';
}

export function LiveListView({
  rooms,
  searchQuery,
  loading,
  onWatchLive,
  onStartLive,
}: LiveListViewProps) {
  const [liveTab, setLiveTab] = useState<LiveSectionTab>(() => readInitialLiveTab());

  useEffect(() => {
    try {
      window.localStorage.setItem(LIVE_TAB_STORAGE_KEY, liveTab);
      const params = new URLSearchParams(window.location.search);
      if (liveTab === 'vip') {
        params.set('live', 'vip');
      } else {
        params.delete('live');
      }
      const query = params.toString();
      const nextUrl = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
      window.history.replaceState(window.history.state, '', nextUrl);
    } catch {
      // Ignore storage/history failures
    }
  }, [liveTab]);

  const liveRooms = useMemo(
    () => rooms.filter((r) => r.isLive && r.kind !== 'video' && r.kind !== 'photo'),
    [rooms]
  );

  const tabCounts = useMemo(() => {
    let video = 0;
    let vip = 0;
    for (const room of liveRooms) {
      if (room.category === 'VIP') vip += 1;
      else video += 1;
    }
    return { video, vip };
  }, [liveRooms]);

  const visibleRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return liveRooms.filter((room) => {
      if (liveTab === 'vip' && room.category !== 'VIP') return false;
      if (liveTab === 'video' && room.category === 'VIP') return false;
      if (!q) return true;
      return (
        room.title.toLowerCase().includes(q) ||
        room.hostDisplayName.toLowerCase().includes(q) ||
        room.hostUsername.toLowerCase().includes(q) ||
        room.category.toLowerCase().includes(q)
      );
    });
  }, [liveRooms, liveTab, searchQuery]);

  const activeTabLabel = liveTab === 'video' ? 'Live Video' : 'Live Lock';

  return (
    <section className="flex-1 min-h-0 overflow-y-auto bg-[#0B0C10] live-scroll">
      <div className="max-w-5xl mx-auto px-3 sm:px-6 py-5 sm:py-7">
        {/* Header + Segmented Tabs */}
        <div className="pb-5 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              Siaran LIVE
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400">
              Tonton siaran langsung kreator secara real-time atau buka ruang eksklusif.
            </p>
          </div>

          <div
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#151821] border border-white/[0.08] self-start sm:self-auto"
            role="tablist"
            aria-label="Kategori siaran live"
          >
            <button
              type="button"
              role="tab"
              aria-selected={liveTab === 'video'}
              onClick={() => setLiveTab('video')}
              className={`min-h-[36px] px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors cursor-pointer ${
                liveTab === 'video'
                  ? 'bg-[#FF3358] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <span>Live Video</span>
              {tabCounts.video > 0 && (
                <span className="font-mono tabular-nums opacity-80">({tabCounts.video})</span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={liveTab === 'vip'}
              onClick={() => setLiveTab('vip')}
              className={`min-h-[36px] px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors cursor-pointer ${
                liveTab === 'vip'
                  ? 'bg-gradient-to-r from-[#F59E0B] to-[#F5B700] text-[#241300]'
                  : 'text-amber-400/90 hover:text-amber-300'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Live Lock</span>
              {tabCounts.vip > 0 && (
                <span className="font-mono tabular-nums opacity-80">({tabCounts.vip})</span>
              )}
            </button>
          </div>
        </div>

        {/* Live Streams Grid */}
        <div className="pt-5">
          {loading ? (
            <div className="py-20 text-center text-sm text-zinc-400">
              Memuat siaran langsung...
            </div>
          ) : visibleRooms.length === 0 ? (
            <div className="py-20 px-4 text-center space-y-3.5 rounded-2xl bg-[#13151C] border border-white/[0.06]">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-white/[0.05] border border-white/[0.08] flex items-center justify-center text-zinc-400">
                <Radio className="w-6 h-6 text-[#FF3358]" />
              </div>
              <p className="text-sm font-semibold text-white">
                Belum ada {activeTabLabel} aktif
              </p>
              <p className="text-xs text-zinc-400 max-w-xs mx-auto leading-relaxed">
                Mulai siaran {activeTabLabel} Anda sendiri agar penonton bisa langsung bergabung.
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
