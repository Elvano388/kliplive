import {
  BadgeCheck,
  Compass,
  Home,
  LogOut,
  PlusSquare,
  Radio,
  User,
  Users,
} from 'lucide-react';
import type { LiveRoom, PublicUser } from '../types.ts';
import { Avatar } from './Avatar.tsx';

export type SidebarNavKey = 'foryou' | 'following' | 'explore' | 'live' | 'profile';

interface ChannelSidebarProps {
  activeNav: SidebarNavKey;
  rooms: LiveRoom[];
  activeRoomId: string | null;
  currentUser: PublicUser | null;
  onSelectNav: (nav: SidebarNavKey) => void;
  onOpenCreate: () => void;
  onSelectRoom: (roomId: string) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onLogout: () => void;
}

export function ChannelSidebar({
  activeNav,
  rooms,
  activeRoomId,
  currentUser,
  onSelectNav,
  onOpenCreate,
  onSelectRoom,
  onOpenAuth,
  onLogout,
}: ChannelSidebarProps) {
  const navItems: { key: SidebarNavKey; label: string; icon: typeof Home }[] = [
    { key: 'foryou', label: 'Untuk Anda', icon: Home },
    { key: 'following', label: 'Mengikuti', icon: Users },
    { key: 'live', label: 'LIVE', icon: Radio },
    { key: 'explore', label: 'Jelajahi', icon: Compass },
    { key: 'profile', label: 'Profil', icon: User },
  ];

  return (
    <aside className="hidden lg:flex flex-col w-[240px] xl:w-[256px] shrink-0 h-full bg-[#111319] border-r border-white/[0.08] px-3 py-4 justify-between overflow-y-auto live-scroll">
      <div className="space-y-5">
        {/* Primary Navigation Links */}
        <nav aria-label="Menu KlipLive" className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onSelectNav(item.key)}
                className={`w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-[14px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'text-white bg-[#FF3358]/15 ring-1 ring-[#FF3358]/30'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
                }`}
              >
                <Icon
                  className={`w-[18px] h-[18px] shrink-0 ${isActive ? 'text-[#FF3358]' : ''}`}
                  strokeWidth={isActive ? 2.4 : 2}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={onOpenCreate}
            className="w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-[14px] font-semibold text-zinc-400 hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer whitespace-nowrap"
          >
            <PlusSquare className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />
            <span className="truncate">Unggah / Live</span>
          </button>
        </nav>

        <div className="border-t border-white/[0.08] pt-4">
          {!currentUser && (
            <div className="p-3.5 rounded-2xl bg-[#171A23] border border-white/[0.07] mb-4 space-y-3">
              <p className="text-xs text-zinc-400 leading-relaxed">
                Masuk untuk mengikuti kreator, mengirim hadiah, dan bergabung di obrolan live.
              </p>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="w-full h-9 rounded-xl bg-[#FF3358] hover:bg-[#E6274A] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Masuk Sekarang
              </button>
            </div>
          )}

          <p className="px-2.5 pb-2.5 text-[12px] font-semibold text-zinc-500">
            Kreator disarankan
          </p>

          <div className="space-y-1">
            {rooms.slice(0, 8).map((room) => {
              const selected = room.id === activeRoomId;
              const isLiveRoom = room.isLive && room.kind !== 'video' && room.kind !== 'photo';
              return (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => onSelectRoom(room.id)}
                  className={`w-full text-left px-2.5 py-2 rounded-xl flex items-center gap-2.5 transition-colors cursor-pointer ${
                    selected
                      ? 'bg-white/[0.08] text-white'
                      : 'hover:bg-white/[0.04] text-zinc-300'
                  }`}
                >
                  <Avatar
                    name={room.hostDisplayName}
                    color={room.hostAvatarColor}
                    src={room.hostAvatarUrl}
                    size="sm"
                    isLive={isLiveRoom}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <span className="text-[13px] font-semibold text-zinc-100 truncate">
                        {room.hostUsername}
                      </span>
                      {room.hostVerified && (
                        <BadgeCheck className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-500 truncate">
                      {isLiveRoom ? 'Sedang siaran' : room.hostDisplayName}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Current User Strip */}
      {currentUser && (
        <div className="pt-3 mt-4 border-t border-white/[0.08] flex items-center gap-2.5 px-1">
          <Avatar
            name={currentUser.displayName}
            color={currentUser.avatarColor}
            src={currentUser.avatarUrl}
            size="sm"
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white truncate">{currentUser.displayName}</p>
            <p className="text-[11px] text-zinc-500 truncate">@{currentUser.username}</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            aria-label="Keluar"
            title="Keluar"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.08] cursor-pointer transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      )}
    </aside>
  );
}
