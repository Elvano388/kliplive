import { Plus, Search, X } from 'lucide-react';
import type { PublicUser } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface TopBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  currentUser: PublicUser | null;
  onGoHome: () => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onOpenUpload: () => void;
  onOpenProfile: () => void;
}

export function TopBar({
  searchQuery,
  onSearchChange,
  currentUser,
  onGoHome,
  onOpenAuth,
  onOpenUpload,
  onOpenProfile,
}: TopBarProps) {
  return (
    <header className="shrink-0 z-30 h-14 kl-chrome-bg border-b border-slate-300/55">
      <div className="max-w-[1440px] mx-auto h-full px-3 sm:px-5 flex items-center justify-between gap-3 sm:gap-6">
        {/* Zone 1: Original KlipLive Broadcast Brand Mark */}
        <a
          href="#feed"
          onClick={(e) => {
            e.preventDefault();
            onGoHome();
          }}
          className="flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3358] rounded-lg"
        >
          <span
            className="relative flex items-center justify-center w-8 h-8 rounded-xl bg-gradient-to-br from-[#FF3358] to-[#D91B42] shadow-[0_4px_14px_rgba(255,51,88,0.28)]"
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" className="w-[17px] h-[17px] text-white" fill="currentColor">
              <path d="M8 6.5a1.2 1.2 0 0 1 1.82-1.03l8.5 5.5a1.2 1.2 0 0 1 0 2.06l-8.5 5.5A1.2 1.2 0 0 1 8 17.5v-11Z" />
            </svg>
          </span>
          <span className="font-display text-lg font-extrabold tracking-tight text-slate-900">
            Klip<span className="text-[#FF3358]">Live</span>
          </span>
        </a>

        {/* Zone 2: Centered Search Input */}
        <div className="flex-1 min-w-0 max-w-[440px]">
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3.5 w-4 h-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Cari kreator, judul, atau live..."
              aria-label="Cari kreator atau siaran"
              className="w-full h-9 pl-10 pr-9 rounded-full bg-white/75 border border-slate-300/55 focus:border-[#FF3358]/60 focus:bg-white text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition-colors shadow-2xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Bersihkan pencarian"
                className="absolute right-1.5 w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-900 hover:bg-slate-200/70 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Zone 3: Primary Action */}
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenUpload}
            className="hidden sm:flex h-9 px-4 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-900 text-xs sm:text-sm font-semibold items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[#FF3358]" />
            <span>Unggah</span>
          </button>

          {currentUser ? (
            <button
              type="button"
              onClick={onOpenProfile}
              aria-label={`Profil ${currentUser.displayName}`}
              className="rounded-full p-0.5 ring-1 ring-slate-200 hover:ring-[#FF3358]/70 transition-all cursor-pointer shrink-0"
            >
              <Avatar
                name={currentUser.displayName}
                color={currentUser.avatarColor}
                src={currentUser.avatarUrl}
                size="sm"
              />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="h-9 px-4 sm:px-5 rounded-full bg-[#FF3358] hover:bg-[#E6274A] text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer shadow-[0_4px_14px_rgba(255,51,88,0.28)]"
            >
              Masuk
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
