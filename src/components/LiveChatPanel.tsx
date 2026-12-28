import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowDown, Gift, Lock, Send, X } from 'lucide-react';
import type { GiftItem, LiveComment, LiveRoom, PublicUser } from '../types.ts';
import { GIFT_CATALOG } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface LiveChatPanelProps {
  room: LiveRoom | null;
  comments: LiveComment[];
  currentUser: PublicUser | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSendComment: (text: string) => void;
  onSendGift: (giftId: GiftItem['id']) => void;
  onRequireAuth: (message: string) => void;
  onLogout: () => void;
  hideLogout?: boolean;
}

function formatClock(ts: number): string {
  const date = new Date(ts);
  return date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function LiveChatPanel({
  room,
  comments,
  currentUser,
  mobileOpen,
  onCloseMobile,
  onSendComment,
  onSendGift,
  onRequireAuth,
  onLogout,
  hideLogout = false,
}: LiveChatPanelProps) {
  const [draft, setDraft] = useState('');
  const [isAtBottom, setIsAtBottom] = useState(true);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !isAtBottom) return;
    el.scrollTop = el.scrollHeight;
  }, [comments, isAtBottom, room?.id]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsAtBottom(distanceFromBottom < 48);
  }

  function scrollToBottom() {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setIsAtBottom(true);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth('Masuk atau daftar akun dulu untuk mengirim komentar.');
      return;
    }
    const clean = draft.trim();
    if (!clean) return;
    onSendComment(clean);
    setDraft('');
    setIsAtBottom(true);
  }

  const panelBody = (
    <div className="flex flex-col h-full kl-chrome-bg lg:border-l border-slate-300/55">
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
        <div>
          <h2 className="font-display text-sm font-bold text-slate-900">
            Komentar ({comments.length})
          </h2>
          {room && (
            <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
              {room.viewersCount} menonton · {room.giftsCoins.toLocaleString('id-ID')} koin
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {currentUser && !hideLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="xl:hidden text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
            >
              @{currentUser.username} · Keluar
            </button>
          )}
          {mobileOpen && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Tutup panel komentar"
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-200"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Live Comments List */}
      {currentUser ? (
        <>
          <div className="relative flex-1 min-h-0">
            <div
              ref={scrollRef}
              onScroll={handleScroll}
              className="h-full overflow-y-auto live-scroll px-4 py-3 space-y-3"
            >
              {comments.length === 0 ? (
                <div className="h-full flex items-center justify-center text-center px-6">
                  <p className="text-xs text-slate-400">
                    Belum ada komentar di siaran ini. Jadilah yang pertama menyapa kreator!
                  </p>
                </div>
              ) : (
                comments.map((item) => {
                  if (item.kind === 'gift') {
                    return (
                      <div
                        key={item.id}
                        className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-400/25 flex items-center gap-2.5"
                      >
                        <Gift className="w-4 h-4 text-amber-600 shrink-0" />
                        <div className="min-w-0 flex-1 text-xs">
                          <span className="font-semibold text-slate-900">@{item.username}</span>{' '}
                          <span className="text-slate-700">{item.text}</span>
                          {item.giftCoins && (
                            <span className="ml-1.5 font-mono tabular-nums text-amber-600 font-bold">
                              +{item.giftCoins}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  }

                  if (item.kind === 'join') {
                    return (
                      <div key={item.id} className="text-xs text-slate-400 py-0.5">
                        {item.text}
                      </div>
                    );
                  }

                  return (
                    <div key={item.id} className="flex items-start gap-2.5">
                      <Avatar name={item.displayName} color={item.avatarColor} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-1.5 flex-wrap">
                          <span className="text-xs font-semibold text-slate-700">
                            @{item.username}
                          </span>
                          {item.isHost && (
                            <span className="text-[11px] font-semibold text-[#FF3358]">
                              Kreator
                            </span>
                          )}
                          <span className="text-[11px] font-mono tabular-nums text-slate-400">
                            {formatClock(item.createdAt)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-sm text-slate-900 leading-snug break-words">
                          {item.text}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {!isAtBottom && (
              <button
                type="button"
                onClick={scrollToBottom}
                className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-slate-100 border border-slate-200 text-xs font-medium text-slate-900 shadow-lg flex items-center gap-1.5 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowDown className="w-3.5 h-3.5" />
                <span>Komentar terbaru</span>
              </button>
            )}
          </div>

          {/* Quick Gift Bar */}
          <div className="px-4 py-2 border-t border-slate-300/55 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0 bg-white/55">
            {GIFT_CATALOG.map((gift) => (
              <button
                key={gift.id}
                type="button"
                disabled={!room}
                onClick={() => onSendGift(gift.id)}
                className="min-h-[34px] px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs text-slate-800 whitespace-nowrap shrink-0 transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: gift.accent }}
                  aria-hidden="true"
                />
                <span>{gift.name}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-6 text-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#FF3358]/15 text-[#FF3358] flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-900">
              Masuk untuk melihat komentar
            </p>
            <p className="text-xs text-slate-500">
              Komentar dan interaksi hanya tersedia untuk pengguna yang sudah login.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onRequireAuth('Masuk atau daftar akun dulu untuk melihat dan mengirim komentar.')
            }
            className="px-5 py-2 rounded-full bg-[#FF3358] hover:bg-[#E6274A] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Masuk / Daftar
          </button>
        </div>
      )}

      {/* Comment Input Composer */}
      <div className="p-3 border-t border-slate-300/55 bg-white/70 shrink-0">
        {currentUser ? (
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={draft}
              maxLength={280}
              disabled={!room}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Tulis komentar real-time..."
              aria-label="Tulis komentar"
              className="flex-1 h-11 px-4 rounded-full bg-slate-100 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#FF3358]/60 transition-colors"
            />
            <button
              type="submit"
              disabled={!room || !draft.trim()}
              aria-label="Kirim komentar"
              className="min-h-[44px] min-w-[44px] rounded-full bg-[#FF3358] hover:bg-[#E6274A] disabled:opacity-40 disabled:cursor-not-allowed text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => onRequireAuth('Masuk atau daftar akun untuk mulai berkomentar.')}
            className="w-full h-11 px-4 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200 text-sm text-slate-700 flex items-center justify-between transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#FF3358]" />
              <span>Masuk untuk mengirim komentar...</span>
            </span>
            <span className="text-xs font-semibold text-[#FF3358]">Masuk</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Right Column */}
      <aside className="hidden lg:block w-[360px] xl:w-[390px] shrink-0 h-full">
        {panelBody}
      </aside>

      {/* Mobile Bottom Sheet Overlay */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end"
          onClick={onCloseMobile}
        >
          <div
            className="w-full h-[76vh] rounded-t-3xl overflow-hidden border-t border-slate-300/55 kl-page-bg"
            onClick={(e) => e.stopPropagation()}
          >
            {panelBody}
          </div>
        </div>
      )}
    </>
  );
}
