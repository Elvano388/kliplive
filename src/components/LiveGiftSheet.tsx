import { useEffect, useState } from 'react';
import { Coins, X } from 'lucide-react';
import giftCoffeeImg from '../assets/images/tk_gift_coffee_1798190828154.jpg';
import giftCrownImg from '../assets/images/tk_gift_crown_1798190829059.jpg';
import giftFireworksImg from '../assets/images/tk_gift_fireworks_1798190828102.jpg';
import giftRoseImg from '../assets/images/tk_gift_rose_1798190827504.jpg';
import type { GiftItem } from '../types.ts';
import { GIFT_CATALOG } from '../types.ts';

interface LiveGiftSheetProps {
  isOpen: boolean;
  coinBalance: number;
  hostDisplayName: string;
  errorMessage?: string | null;
  onClose: () => void;
  onSendGift: (giftId: GiftItem['id']) => void;
  onOpenTopUp?: () => void;
}

const GIFT_STICKER_MAP: Record<string, { src: string; alt: string }> = {
  rose: { src: giftRoseImg, alt: 'Mawar' },
  coffee: { src: giftCoffeeImg, alt: 'Kopi Susu' },
  crown: { src: giftCrownImg, alt: 'Mahkota' },
  fireworks: { src: giftFireworksImg, alt: 'Kembang Api' },
};

export function GiftEmblem({
  giftId,
  size = 'md',
}: {
  giftId?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const sticker = GIFT_STICKER_MAP[giftId ?? 'rose'] ?? GIFT_STICKER_MAP.rose;
  const box = size === 'sm' ? 'w-9 h-9' : size === 'lg' ? 'w-[72px] h-[72px]' : 'w-16 h-16';

  return (
    <span className={`${box} inline-flex items-center justify-center shrink-0 select-none`}>
      <img
        src={sticker.src}
        alt={sticker.alt}
        referrerPolicy="no-referrer"
        draggable={false}
        className="w-full h-full object-contain mix-blend-screen"
      />
    </span>
  );
}

export function LiveGiftSheet({
  isOpen,
  coinBalance,
  hostDisplayName,
  errorMessage = null,
  onClose,
  onSendGift,
  onOpenTopUp,
}: LiveGiftSheetProps) {
  const [selectedId, setSelectedId] = useState<GiftItem['id']>(GIFT_CATALOG[0].id);
  const [comboCount, setComboCount] = useState(0);
  const [comboKey, setComboKey] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setComboCount(0);
      setLocalError(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const selectedGift = GIFT_CATALOG.find((g) => g.id === selectedId) ?? GIFT_CATALOG[0];
  const canAfford = coinBalance >= selectedGift.coins;
  const displayError = errorMessage || localError || (!canAfford ? 'Koin tidak cukup' : null);

  function handleSelect(id: GiftItem['id']) {
    if (id !== selectedId) {
      setSelectedId(id);
      setComboCount(0);
      setLocalError(null);
    }
  }

  function handleSend() {
    if (coinBalance < selectedGift.coins) {
      if (onOpenTopUp) {
        onClose();
        onOpenTopUp();
        return;
      }
      setLocalError('Koin tidak cukup');
      onSendGift(selectedGift.id);
      return;
    }
    setLocalError(null);
    onSendGift(selectedGift.id);
    setComboCount((c) => c + 1);
    setComboKey((k) => k + 1);
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center sm:p-3 animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Kirim Hadiah LIVE"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[420px] rounded-t-3xl sm:rounded-3xl kl-page-bg border border-slate-300/65 shadow-2xl overflow-hidden animate-slide-up-sheet pb-[max(0.9rem,env(safe-area-inset-bottom))]"
      >
        {/* Top Grab Bar (mobile) */}
        <div className="sm:hidden flex justify-center pt-2">
          <span className="w-9 h-1 rounded-full bg-slate-100" aria-hidden="true" />
        </div>

        {/* Header: Gift Tab & Coin Balance */}
        <div className="px-4 py-3 flex items-center justify-between border-b border-slate-200">
          <div className="min-w-0">
            <h3 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
              <span>Hadiah</span>
              <span className="text-[11px] font-normal text-slate-500 truncate">
                untuk {hostDisplayName}
              </span>
            </h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 flex items-center gap-1.5">
              <Coins className="w-3.5 h-3.5 text-[#FACC15]" />
              <span className="text-xs font-mono font-bold tabular-nums text-[#FDE047]">
                {coinBalance.toLocaleString('id-ID')}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup hadiah"
              className="w-7 h-7 rounded-full hover:bg-slate-200/10 flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 4-Column TikTok Dark Gift Grid (crisp floating 3D icons) */}
        <div className="px-3 pt-4 pb-3 grid grid-cols-4 gap-2">
          {GIFT_CATALOG.map((gift) => {
            const active = gift.id === selectedId;
            return (
              <button
                key={gift.id}
                type="button"
                onClick={() => handleSelect(gift.id)}
                className={`relative px-1.5 py-2.5 rounded-2xl flex flex-col items-center gap-1.5 transition-all cursor-pointer ${
                  active
                    ? 'bg-slate-200 ring-1 ring-white/25 scale-[1.03]'
                    : 'bg-transparent hover:bg-slate-200/5'
                }`}
              >
                <GiftEmblem giftId={gift.id} size="md" />
                <span className="text-[11px] font-semibold text-slate-900 truncate max-w-full leading-tight">
                  {gift.name}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-[#FDE047] font-semibold">
                  <Coins className="w-3 h-3 text-[#FACC15]" />
                  <span>{gift.coins}</span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Insufficient Coins Alert */}
        {displayError && (
          onOpenTopUp && /koin tidak cukup|top up/i.test(displayError) ? (
            <button
              type="button"
              role="alert"
              onClick={() => {
                onClose();
                onOpenTopUp();
              }}
              className="mx-3 mb-2 w-[calc(100%-1.5rem)] px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-center text-xs font-semibold text-rose-800 underline underline-offset-2 transition-colors cursor-pointer"
            >
              {displayError} — Top Up sekarang
            </button>
          ) : (
            <div
              role="alert"
              className="mx-3 mb-2 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-center text-xs font-semibold text-rose-800"
            >
              {displayError}
            </div>
          )
        )}

        {/* Bottom Send / Combo Action Bar */}
        <div className="px-4 pt-2 pb-1 flex items-center justify-between gap-3 border-t border-slate-200">
          <div className="flex items-center gap-2.5 min-w-0">
            <GiftEmblem giftId={selectedGift.id} size="sm" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 truncate">{selectedGift.name}</p>
              <p className="text-[11px] font-mono tabular-nums text-slate-500">
                {selectedGift.coins} koin / kirim
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSend}
            className={`h-10 px-5 rounded-full text-sm font-bold active:scale-95 transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
              canAfford
                ? 'bg-gradient-to-r from-[#FF3358] to-[#FF5E7E] hover:from-[#E62349] hover:to-[#FF3358] text-white shadow-lg shadow-[#FF3358]/30'
                : 'bg-slate-100 hover:bg-slate-200/15 border border-rose-400/40 text-rose-800'
            }`}
          >
            <span>{canAfford ? 'Kirim' : 'Koin tidak cukup'}</span>
            {canAfford && comboCount > 0 && (
              <span
                key={comboKey}
                className="font-mono italic text-xs font-black text-[#FEF08A] animate-gift-combo-pop"
              >
                x{comboCount}
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
