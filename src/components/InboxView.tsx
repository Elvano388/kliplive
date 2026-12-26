import { Gift, MessageCircle, Radio } from 'lucide-react';
import type { LiveComment, LiveRoom } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface InboxViewProps {
  rooms: LiveRoom[];
  commentsByRoom: Record<string, LiveComment[]>;
  onOpenRoomComments: (roomId: string) => void;
}

function formatTimeAgo(ts: number): string {
  const diffSec = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec} dtk`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} mnt`;
  const hrs = Math.floor(mins / 60);
  return `${hrs} jam`;
}

export function InboxView({ rooms, commentsByRoom, onOpenRoomComments }: InboxViewProps) {
  const roomMap = new Map(rooms.map((r) => [r.id, r]));

  const recentActivity = Object.values(commentsByRoom)
    .flat()
    .filter((c) => roomMap.has(c.roomId))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 40);

  return (
    <section className="flex-1 min-h-0 overflow-y-auto bg-[#0B0C10] live-scroll">
      <div className="max-w-2xl mx-auto px-4 py-6 sm:px-6">
        <div className="pb-4 border-b border-white/[0.08]">
          <h1 className="font-display text-xl font-bold text-white tracking-tight">Kotak Masuk</h1>
          <p className="mt-1 text-xs sm:text-sm text-zinc-400">
            Aktivitas komentar dan hadiah real-time terbaru di siaran Anda & kreator lain.
          </p>
        </div>

        <div className="divide-y divide-white/[0.06]">
          {recentActivity.length === 0 ? (
            <div className="mt-6 py-16 px-4 text-center space-y-2 rounded-2xl bg-[#13151C] border border-white/[0.06]">
              <p className="text-sm font-semibold text-white">Belum ada aktivitas masuk</p>
              <p className="text-xs text-zinc-400">
                Komentar dan hadiah real-time akan muncul di sini.
              </p>
            </div>
          ) : (
            recentActivity.map((item) => {
              const room = roomMap.get(item.roomId);
              if (!room) return null;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenRoomComments(room.id)}
                  className="w-full py-3.5 text-left flex items-start gap-3 hover:bg-[#151821] px-3 -mx-3 rounded-xl transition-colors cursor-pointer"
                >
                  <Avatar name={item.displayName} color={item.avatarColor} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="font-semibold text-white truncate">
                        @{item.username}
                      </span>
                      <span className="text-zinc-500 font-mono tabular-nums shrink-0">
                        · {formatTimeAgo(item.createdAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-sm text-zinc-300 line-clamp-2">
                      {item.kind === 'gift' ? (
                        <span className="inline-flex items-center gap-1.5 text-amber-400 font-medium">
                          <Gift className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.text}</span>
                        </span>
                      ) : (
                        item.text
                      )}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500 truncate flex items-center gap-1.5">
                      {room.kind === 'video' || room.kind === 'photo' ? (
                        <MessageCircle className="w-3 h-3 shrink-0" />
                      ) : (
                        <Radio className="w-3 h-3 text-[#FF3358] shrink-0" />
                      )}
                      <span className="truncate">{room.title}</span>
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
