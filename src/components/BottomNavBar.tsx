import type { PublicUser } from '../types.ts';

export type BottomNavTab = 'home' | 'live' | 'inbox' | 'profile';

interface BottomNavBarProps {
  activeTab: BottomNavTab;
  currentUser: PublicUser | null;
  unreadChatCount?: number;
  onSelectHome: () => void;
  onSelectLive: () => void;
  onOpenCreate: () => void;
  onOpenInbox: () => void;
  onOpenProfile: () => void;
}

function HomeNavIcon({ active }: { active: boolean }) {
  return active ? (
    <svg viewBox="0 0 24 24" className="w-[22px] h-[22px]" fill="currentColor" aria-hidden="true">
      <path d="M12.66 2.74a1 1 0 0 0-1.32 0l-8.5 7.44A1 1 0 0 0 2.5 10.93V20a1.5 1.5 0 0 0 1.5 1.5h5a1 1 0 0 0 1-1v-4.75a1.25 1.25 0 0 1 1.25-1.25h1.5A1.25 1.25 0 0 1 14 15.75V20.5a1 1 0 0 0 1 1h5a1.5 1.5 0 0 0 1.5-1.5v-9.07a1 1 0 0 0-.34-.75l-8.5-7.44Z" />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      className="w-[22px] h-[22px]"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 10.5 12 3l9 7.5V19.5a1.5 1.5 0 0 1-1.5 1.5h-5v-5.5a1 1 0 0 0-1-1h-3a1 1 0 0 0-1 1V21h-5A1.5 1.5 0 0 1 3 19.5v-9Z" />
    </svg>
  );
}

function LiveNavIcon({ active }: { active: boolean }) {
  return active ? (
    <svg viewBox="0 0 24 24" className="w-[22px] h-[22px]" fill="none" aria-hidden="true">
      <rect x="2.75" y="5.5" width="18.5" height="13" rx="3.5" fill="currentColor" />
      <path d="M10.2 9.4 15 12l-4.8 2.6V9.4Z" fill="#F6F2FE" />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      className="w-[22px] h-[22px]"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2.75" y="5.5" width="18.5" height="13" rx="3.5" />
      <path d="M10.2 9.4 15 12l-4.8 2.6V9.4Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

function InboxNavIcon({ active }: { active: boolean }) {
  return active ? (
    <svg viewBox="0 0 24 24" className="w-[22px] h-[22px]" fill="currentColor" aria-hidden="true">
      <path d="M5.25 3.5h13.5A2.75 2.75 0 0 1 21.5 6.25v9.5a2.75 2.75 0 0 1-2.75 2.75h-4.9l-3.6 2.88A1 1 0 0 1 8.63 20.6V18.5H5.25A2.75 2.75 0 0 1 2.5 15.75v-9.5A2.75 2.75 0 0 1 5.25 3.5Zm2.5 6a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Zm4.25 0a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Zm4.25 0a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z" />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      className="w-[22px] h-[22px]"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5.5 4.5h13A2.5 2.5 0 0 1 21 7v8.5a2.5 2.5 0 0 1-2.5 2.5h-4.7l-3.8 3v-3H5.5A2.5 2.5 0 0 1 3 15.5V7a2.5 2.5 0 0 1 2.5-2.5Z" />
      <path d="M8.5 11.25h.01M12 11.25h.01M15.5 11.25h.01" strokeWidth={2.4} />
    </svg>
  );
}

function ProfileNavIcon({ active }: { active: boolean }) {
  return active ? (
    <svg viewBox="0 0 24 24" className="w-[22px] h-[22px]" fill="currentColor" aria-hidden="true">
      <path d="M12 3.25a4.25 4.25 0 1 1 0 8.5 4.25 4.25 0 0 1 0-8.5Zm0 10.5c4.42 0 7.75 2.34 7.75 5.6 0 .77-.63 1.4-1.4 1.4H5.65c-.77 0-1.4-.63-1.4-1.4 0-3.26 3.33-5.6 7.75-5.6Z" />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      className="w-[22px] h-[22px]"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="7.75" r="3.75" />
      <path d="M5 19.75c0-3.2 3.1-5.5 7-5.5s7 2.3 7 5.5" />
    </svg>
  );
}

export function BottomNavBar({
  activeTab,
  currentUser: _currentUser,
  unreadChatCount = 0,
  onSelectHome,
  onSelectLive,
  onOpenCreate,
  onOpenInbox,
  onOpenProfile,
}: BottomNavBarProps) {
  return (
    <nav
      aria-label="Navigasi utama"
      className="shrink-0 z-30 h-[50px] sm:h-14 kl-chrome-bg border-t border-slate-300/55 select-none"
    >
      <div className="max-w-[560px] mx-auto h-full px-1.5 sm:px-4 grid grid-cols-5 items-center">
        {/* 1. Beranda */}
        <button
          type="button"
          onClick={onSelectHome}
          aria-current={activeTab === 'home' ? 'page' : undefined}
          className={`relative h-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 pt-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FF3358] ${
            activeTab === 'home' ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <span className="h-[22px] flex items-center justify-center">
            <HomeNavIcon active={activeTab === 'home'} />
          </span>
          <span className="text-[10px] leading-none font-medium tracking-[0.01em] whitespace-nowrap">
            Beranda
          </span>
          {activeTab === 'home' && (
            <span className="absolute bottom-0.5 w-4 h-0.5 rounded-full bg-[#FF3358]" aria-hidden="true" />
          )}
        </button>

        {/* 2. LIVE */}
        <button
          type="button"
          onClick={onSelectLive}
          aria-current={activeTab === 'live' ? 'page' : undefined}
          className={`relative h-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 pt-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FF3358] ${
            activeTab === 'live' ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <span className="h-[22px] flex items-center justify-center">
            <LiveNavIcon active={activeTab === 'live'} />
          </span>
          <span className="text-[10px] leading-none font-medium tracking-[0.01em] whitespace-nowrap">
            LIVE
          </span>
          {activeTab === 'live' && (
            <span className="absolute bottom-0.5 w-4 h-0.5 rounded-full bg-[#FF3358]" aria-hidden="true" />
          )}
        </button>

        {/* 3. Original KlipLive Create Button */}
        <div className="h-full flex items-center justify-center">
          <button
            type="button"
            onClick={onOpenCreate}
            aria-label="Upload video atau mulai live"
            className="min-h-[44px] min-w-[52px] flex items-center justify-center group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3358] rounded-2xl"
          >
            <span className="w-[44px] h-[32px] rounded-xl bg-gradient-to-br from-[#FF3358] to-[#D91B42] text-white flex items-center justify-center shadow-[0_4px_14px_rgba(255,51,88,0.35)] group-hover:brightness-110 group-active:scale-95 transition-all">
              <svg
                viewBox="0 0 24 24"
                className="w-[18px] h-[18px]"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.6}
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
            </span>
          </button>
        </div>

        {/* 4. Chat */}
        <button
          type="button"
          onClick={onOpenInbox}
          aria-current={activeTab === 'inbox' ? 'page' : undefined}
          className={`relative h-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 pt-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FF3358] ${
            activeTab === 'inbox' ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <span className="relative h-[22px] flex items-center justify-center">
            <InboxNavIcon active={activeTab === 'inbox'} />
            {unreadChatCount > 0 && (
              <span
                className="absolute -top-1 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#FF3358] border border-white text-[9px] font-bold leading-none text-white flex items-center justify-center tabular-nums"
                aria-label={`${unreadChatCount} pesan belum dibaca`}
              >
                {unreadChatCount > 99 ? '99+' : unreadChatCount}
              </span>
            )}
          </span>
          <span className="text-[10px] leading-none font-medium tracking-[0.01em] whitespace-nowrap">
            Chat
          </span>
          {activeTab === 'inbox' && (
            <span className="absolute bottom-0.5 w-4 h-0.5 rounded-full bg-[#FF3358]" aria-hidden="true" />
          )}
        </button>

        {/* 5. Profil */}
        <button
          type="button"
          onClick={onOpenProfile}
          aria-current={activeTab === 'profile' ? 'page' : undefined}
          className={`relative h-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 pt-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FF3358] ${
            activeTab === 'profile' ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <span className="h-[22px] flex items-center justify-center">
            <ProfileNavIcon active={activeTab === 'profile'} />
          </span>
          <span className="text-[10px] leading-none font-medium tracking-[0.01em] whitespace-nowrap">
            Profil
          </span>
          {activeTab === 'profile' && (
            <span className="absolute bottom-0.5 w-4 h-0.5 rounded-full bg-[#FF3358]" aria-hidden="true" />
          )}
        </button>
      </div>
    </nav>
  );
}
