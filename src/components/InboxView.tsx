import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  BadgeCheck,
  Check,
  CheckCheck,
  ChevronLeft,
  Crown,
  Loader2,
  MessageSquarePlus,
  Phone,
  Search,
  Send,
  Video,
  X,
} from 'lucide-react';
import {
  MIN_APPROVED_TOPUP_COINS,
  type ChatPeer,
  type DirectMessage,
  type DirectThreadSummary,
  type PublicUser,
} from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { useBackButton } from '../lib/useBackButton.ts';

export type ChatRealtimeEvent =
  | {
      nonce: number;
      type: 'chat:message';
      message: DirectMessage;
      sender?: ChatPeer;
      recipient?: ChatPeer;
    }
  | {
      nonce: number;
      type: 'chat:read';
      threadId: string;
      readerId: string;
      peerId: string;
    };

interface InboxViewProps {
  currentUser: PublicUser;
  authToken: string | null;
  latestChatEvent: ChatRealtimeEvent | null;
  onUnreadCountChange: (count: number) => void;
  onOpenProfile?: (userId: string) => void;
  onStartCall?: (peer: ChatPeer, mode: 'audio' | 'video') => void;
  onOpenTopUp?: () => void;
}

const MAX_MESSAGE_LEN = 1000;

function formatShortTime(ts: number): string {
  const date = new Date(ts);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  }
  const diffDays = Math.floor((now.getTime() - date.getTime()) / 86_400_000);
  if (diffDays < 7) {
    return date.toLocaleDateString('id-ID', { weekday: 'short' });
  }
  return date.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit' });
}

function formatBubbleTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDayLabel(ts: number): string {
  const date = new Date(ts);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((today - target) / 86_400_000);
  if (diffDays === 0) return 'Hari ini';
  if (diffDays === 1) return 'Kemarin';
  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

export function InboxView({
  currentUser,
  authToken,
  latestChatEvent,
  onUnreadCountChange,
  onOpenProfile,
  onStartCall,
  onOpenTopUp,
}: InboxViewProps) {
  const [vipCallNoticeOpen, setVipCallNoticeOpen] = useState(false);
  const isVipMember = Boolean(
    currentUser.isVip || (currentUser.approvedTopUpCoins ?? 0) >= MIN_APPROVED_TOPUP_COINS
  );
  const [threads, setThreads] = useState<DirectThreadSummary[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(true);
  const [threadsError, setThreadsError] = useState<string | null>(null);

  const [showDirectory, setShowDirectory] = useState(() => {
    try {
      const raw = window.localStorage.getItem('kliplive_inbox_state');
      if (raw) {
        const parsed = JSON.parse(raw) as { showDirectory?: boolean };
        return Boolean(parsed.showDirectory);
      }
    } catch {
      // Ignore storage errors
    }
    return false;
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [directoryUsers, setDirectoryUsers] = useState<ChatPeer[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);

  const [activePeer, setActivePeer] = useState<ChatPeer | null>(null);
  const restoredInboxPeerRef = useRef(false);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const activePeerIdRef = useRef<string | null>(null);
  const lastHandledEventNonceRef = useRef(0);

  activePeerIdRef.current = activePeer?.id ?? null;

  useBackButton(
    Boolean(activePeer),
    () => {
      setActivePeer(null);
      setActiveThreadId(null);
      setMessages([]);
      setSendError(null);
    },
    'direct-chat-thread'
  );

  const syncUnreadCount = useCallback(
    (nextThreads: DirectThreadSummary[]) => {
      const total = nextThreads.reduce((sum, t) => sum + Math.max(0, t.unreadCount), 0);
      onUnreadCountChange(total);
    },
    [onUnreadCountChange]
  );

  const loadThreads = useCallback(async () => {
    if (!authToken) {
      setThreadsLoading(false);
      return;
    }
    setThreadsError(null);
    try {
      const res = await fetch('/api/chat/threads', {
        credentials: 'include',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = (await res.json()) as {
        threads?: DirectThreadSummary[];
        error?: string;
      };
      if (!res.ok) {
        setThreadsError(data.error || 'Gagal memuat daftar chat.');
        return;
      }
      const list = Array.isArray(data.threads) ? data.threads : [];
      setThreads(list);
      syncUnreadCount(list);
    } catch {
      setThreadsError('Gagal terhubung ke server.');
    } finally {
      setThreadsLoading(false);
    }
  }, [authToken, syncUnreadCount]);

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  const loadDirectoryUsers = useCallback(
    async (query: string) => {
      if (!authToken) return;
      setDirectoryLoading(true);
      try {
        const res = await fetch(
          `/api/chat/users?q=${encodeURIComponent(query.trim())}`,
          {
            credentials: 'include',
            headers: { Authorization: `Bearer ${authToken}` },
          }
        );
        const data = (await res.json()) as { users?: ChatPeer[] };
        if (res.ok && Array.isArray(data.users)) {
          setDirectoryUsers(data.users);
        }
      } catch {
        // Ignore transient search failures
      } finally {
        setDirectoryLoading(false);
      }
    },
    [authToken]
  );

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!showDirectory && !trimmed) return;
    const timer = window.setTimeout(() => {
      void loadDirectoryUsers(trimmed);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [showDirectory, searchQuery, loadDirectoryUsers]);

  const openConversation = useCallback(
    async (peer: ChatPeer) => {
      if (!authToken) return;
      setActivePeer(peer);
      setShowDirectory(false);
      setMessagesError(null);
      setSendError(null);
      setMessagesLoading(true);

      try {
        const res = await fetch(`/api/chat/messages/${encodeURIComponent(peer.id)}`, {
          credentials: 'include',
          headers: { Authorization: `Bearer ${authToken}` },
        });
        const data = (await res.json()) as {
          threadId?: string;
          peer?: ChatPeer;
          messages?: DirectMessage[];
          error?: string;
        };
        if (!res.ok) {
          setMessagesError(data.error || 'Gagal memuat pesan.');
          return;
        }
        if (activePeerIdRef.current !== peer.id) return;
        if (data.peer) setActivePeer(data.peer);
        if (data.threadId) setActiveThreadId(data.threadId);
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        setThreads((prev) => {
          const updated = prev.map((t) =>
            t.peer.id === peer.id ? { ...t, unreadCount: 0 } : t
          );
          syncUnreadCount(updated);
          return updated;
        });
      } catch {
        setMessagesError('Gagal terhubung ke server.');
      } finally {
        if (activePeerIdRef.current === peer.id) {
          setMessagesLoading(false);
          window.setTimeout(() => inputRef.current?.focus(), 60);
        }
      }
    },
    [authToken, syncUnreadCount]
  );

  const skipNextInboxSaveRef = useRef(false);

  // Restore last opened chat conversation across refresh
  useEffect(() => {
    if (!authToken || restoredInboxPeerRef.current) return;
    restoredInboxPeerRef.current = true;
    try {
      const raw = window.localStorage.getItem('kliplive_inbox_state');
      if (!raw) return;
      const parsed = JSON.parse(raw) as { peer?: ChatPeer | null };
      if (parsed.peer && typeof parsed.peer.id === 'string' && typeof parsed.peer.username === 'string') {
        skipNextInboxSaveRef.current = true;
        void openConversation(parsed.peer);
      }
    } catch {
      // Ignore storage read errors
    }
  }, [authToken, openConversation]);

  // Persist current chat view state for refresh resilience
  useEffect(() => {
    if (!restoredInboxPeerRef.current && !activePeer) return;
    if (skipNextInboxSaveRef.current) {
      skipNextInboxSaveRef.current = false;
      return;
    }
    try {
      window.localStorage.setItem(
        'kliplive_inbox_state',
        JSON.stringify({
          showDirectory,
          peer: activePeer,
        })
      );
    } catch {
      // Ignore storage write errors
    }
  }, [showDirectory, activePeer]);

  // Scroll to bottom when messages change
  useEffect(() => {
    if (!activePeer) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, activePeer]);

  // Apply real-time WebSocket chat events idempotently
  useEffect(() => {
    if (!latestChatEvent || latestChatEvent.nonce === lastHandledEventNonceRef.current) {
      return;
    }
    lastHandledEventNonceRef.current = latestChatEvent.nonce;

    if (latestChatEvent.type === 'chat:read') {
      const { threadId, readerId } = latestChatEvent;
      if (readerId === currentUser.id) {
        setThreads((prev) => {
          const updated = prev.map((t) =>
            t.threadId === threadId ? { ...t, unreadCount: 0 } : t
          );
          syncUnreadCount(updated);
          return updated;
        });
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.threadId === threadId && m.senderId === currentUser.id && !m.readByRecipient
              ? { ...m, readByRecipient: true }
              : m
          )
        );
        setThreads((prev) =>
          prev.map((t) =>
            t.threadId === threadId && t.lastMessage.senderId === currentUser.id
              ? { ...t, lastMessage: { ...t.lastMessage, readByRecipient: true } }
              : t
          )
        );
      }
      return;
    }

    const { message, sender, recipient } = latestChatEvent;
    const isMine = message.senderId === currentUser.id;
    const peerObj = isMine ? recipient : sender;
    if (!peerObj) return;

    const isViewingThread = activePeerIdRef.current === peerObj.id;

    if (isViewingThread) {
      setActiveThreadId(message.threadId);
      setActivePeer((prev) => (prev ? { ...prev, ...peerObj } : peerObj));
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [...prev, message];
      });
      if (!isMine && authToken) {
        void fetch(`/api/chat/threads/${encodeURIComponent(peerObj.id)}/read`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            Authorization: `Bearer ${authToken}`,
            'X-Requested-With': 'XMLHttpRequest',
          },
        }).catch(() => {});
      }
    }

    setThreads((prev) => {
      const idx = prev.findIndex((t) => t.threadId === message.threadId);
      let next: DirectThreadSummary[];
      if (idx === -1) {
        const created: DirectThreadSummary = {
          threadId: message.threadId,
          peer: peerObj,
          lastMessage:
            isViewingThread && !isMine ? { ...message, readByRecipient: true } : message,
          unreadCount: !isMine && !isViewingThread ? 1 : 0,
        };
        next = [created, ...prev];
      } else {
        const existing = prev[idx];
        const alreadyLatest = existing.lastMessage.id === message.id;
        const nextUnread =
          isMine || isViewingThread
            ? 0
            : alreadyLatest
              ? existing.unreadCount
              : existing.unreadCount + 1;
        const updatedItem: DirectThreadSummary = {
          ...existing,
          peer: peerObj,
          lastMessage:
            message.createdAt >= existing.lastMessage.createdAt ? message : existing.lastMessage,
          unreadCount: nextUnread,
        };
        next = [updatedItem, ...prev.filter((_, i) => i !== idx)];
      }
      next.sort((a, b) => b.lastMessage.createdAt - a.lastMessage.createdAt);
      syncUnreadCount(next);
      return next;
    });
  }, [latestChatEvent, currentUser.id, authToken, syncUnreadCount]);

  async function handleSend(e?: FormEvent) {
    if (e) e.preventDefault();
    if (!authToken || !activePeer || sending) return;
    const text = draft.trim();
    if (!text) return;
    if (text.length > MAX_MESSAGE_LEN) {
      setSendError(`Pesan maksimal ${MAX_MESSAGE_LEN} karakter.`);
      return;
    }

    setSending(true);
    setSendError(null);
    const peerId = activePeer.id;

    try {
      const res = await fetch(`/api/chat/messages/${encodeURIComponent(peerId)}`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ text }),
      });
      const data = (await res.json()) as {
        threadId?: string;
        peer?: ChatPeer;
        message?: DirectMessage;
        error?: string;
      };
      if (!res.ok || !data.message) {
        setSendError(data.error || 'Gagal mengirim pesan.');
        return;
      }

      const sent = data.message;
      const peerPayload = data.peer ?? activePeer;
      setDraft('');
      setActiveThreadId(data.threadId ?? sent.threadId);
      if (data.peer) setActivePeer(data.peer);
      setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      setThreads((prev) => {
        const idx = prev.findIndex((t) => t.threadId === sent.threadId);
        const item: DirectThreadSummary = {
          threadId: sent.threadId,
          peer: peerPayload,
          lastMessage: sent,
          unreadCount: 0,
        };
        const next =
          idx === -1 ? [item, ...prev] : [item, ...prev.filter((_, i) => i !== idx)];
        syncUnreadCount(next);
        return next;
      });
    } catch {
      setSendError('Gagal terhubung ke server.');
    } finally {
      setSending(false);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/^@+/, '');
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.peer.username.toLowerCase().includes(q) ||
        t.peer.displayName.toLowerCase().includes(q) ||
        t.lastMessage.text.toLowerCase().includes(q)
    );
  }, [threads, searchQuery]);

  const groupedMessages = useMemo(() => {
    const groups: { label: string; items: DirectMessage[] }[] = [];
    for (const msg of messages) {
      const label = formatDayLabel(msg.createdAt);
      const last = groups[groups.length - 1];
      if (!last || last.label !== label) {
        groups.push({ label, items: [msg] });
      } else {
        last.items.push(msg);
      }
    }
    return groups;
  }, [messages]);

  const showingDirectory = showDirectory || searchQuery.trim().length > 0;

  return (
    <section className="flex-1 min-h-0 flex kl-page-bg text-slate-900 overflow-hidden">
      {/* Left Pane: Thread List & User Directory */}
      <aside
        className={`${
          activePeer ? 'hidden md:flex' : 'flex'
        } w-full md:w-[320px] lg:w-[350px] shrink-0 flex-col border-r border-slate-300/55 bg-white/55 backdrop-blur-sm min-h-0`}
      >
        {/* Header */}
        <div className="shrink-0 px-4 pt-2 pb-3 border-b border-slate-300/55 space-y-2.5 kl-chrome-bg">
          <div className="h-11 grid grid-cols-[2.25rem_1fr_2.25rem] items-center">
            <div className="w-9 h-9" aria-hidden="true" />
            <h1 className="font-display text-[17px] font-bold text-slate-900 tracking-tight text-center truncate">
              Chat
            </h1>
            <button
              type="button"
              onClick={() => {
                setShowDirectory((prev) => !prev);
                setSendError(null);
              }}
              aria-label={showDirectory ? 'Tutup daftar pengguna' : 'Mulai chat baru'}
              className="w-9 h-9 rounded-full hover:bg-slate-100 active:bg-slate-200 text-slate-900 flex items-center justify-center transition-colors cursor-pointer"
            >
              {showDirectory ? (
                <X className="w-5 h-5" />
              ) : (
                <MessageSquarePlus className="w-5 h-5" />
              )}
            </button>
          </div>

          {/* Search input */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari"
              className="w-full h-9 pl-9 pr-8 rounded-lg bg-slate-100 text-[13px] text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-200 transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Hapus pencarian"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* List content */}
        <div className="flex-1 min-h-0 overflow-y-auto live-scroll">
          {showingDirectory ? (
            <div className="p-2 space-y-1">
              <div className="px-2 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {searchQuery.trim() ? 'Hasil Pencarian Pengguna' : 'Pilih Pengguna'}
              </div>
              {directoryLoading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#FF3358]" />
                  <span>Mencari pengguna...</span>
                </div>
              ) : directoryUsers.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-slate-400">
                  Pengguna tidak ditemukan.
                </div>
              ) : (
                directoryUsers.map((person) => (
                  <button
                    key={person.id}
                    type="button"
                    onClick={() => void openConversation(person)}
                    className="w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-left hover:bg-slate-100 active:bg-slate-100 transition-colors cursor-pointer"
                  >
                    <div className="relative shrink-0">
                      <Avatar
                        name={person.displayName}
                        color={person.avatarColor}
                        src={person.avatarUrl}
                        size="md"
                      />
                      {person.isOnline && (
                        <span
                          className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-white"
                          aria-label="Online"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {person.displayName}
                        </span>
                        {person.isVerified && (
                          <BadgeCheck className="w-3.5 h-3.5 text-[#FF3358] shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-slate-500 truncate">@{person.username}</p>
                    </div>
                  </button>
                ))
              )}

              {searchQuery.trim() && filteredThreads.length > 0 && (
                <>
                  <div className="px-2 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Percakapan Tersimpan
                  </div>
                  {filteredThreads.map((thread) => (
                    <ThreadRow
                      key={thread.threadId}
                      thread={thread}
                      currentUserId={currentUser.id}
                      selected={activeThreadId === thread.threadId}
                      onSelect={() => void openConversation(thread.peer)}
                    />
                  ))}
                </>
              )}
            </div>
          ) : threadsLoading ? (
            <div className="py-16 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#FF3358]" />
              <span>Memuat percakapan...</span>
            </div>
          ) : threadsError ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-xs text-rose-700">{threadsError}</p>
              <button
                type="button"
                onClick={() => void loadThreads()}
                className="px-3.5 py-2 rounded-xl bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-900 cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          ) : threads.length === 0 ? (
            <div className="p-6 pt-14 text-center space-y-3">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-white border border-slate-200 flex items-center justify-center">
                <MessageSquarePlus className="w-5 h-5 text-slate-500" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900">Belum ada percakapan</p>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Mulai kirim pesan langsung ke pengguna lain di KlipLive.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDirectory(true)}
                className="px-4 py-2 rounded-xl bg-[#FF3358] hover:bg-[#ff4769] text-xs font-bold text-white transition-colors cursor-pointer"
              >
                Mulai Chat Baru
              </button>
            </div>
          ) : (
            <div className="p-2 space-y-0.5">
              {threads.map((thread) => (
                <ThreadRow
                  key={thread.threadId}
                  thread={thread}
                  currentUserId={currentUser.id}
                  selected={activeThreadId === thread.threadId}
                  onSelect={() => void openConversation(thread.peer)}
                />
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Right Pane: Active Conversation */}
      <div
        className={`${
          activePeer ? 'flex' : 'hidden md:flex'
        } flex-1 min-w-0 min-h-0 flex-col kl-page-bg`}
      >
        {!activePeer ? (
          <div className="flex-1 flex items-center justify-center p-6 text-center">
            <div className="max-w-xs space-y-3">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-white border border-slate-200 flex items-center justify-center">
                <MessageSquarePlus className="w-6 h-6 text-[#FF3358]" />
              </div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Pilih percakapan
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Pilih salah satu obrolan di samping atau tekan ikon pesan baru di pojok kanan atas untuk mengirim pesan ke pengguna lain.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <header className="shrink-0 h-14 px-2 sm:px-4 border-b border-slate-300/55 kl-chrome-bg flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActivePeer(null);
                  setActiveThreadId(null);
                  setMessages([]);
                  setSendError(null);
                }}
                aria-label="Kembali ke daftar chat"
                className="md:hidden w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-900 shrink-0 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => onOpenProfile?.(activePeer.id)}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer hover:opacity-90 transition-opacity"
              >
                <div className="relative shrink-0">
                  <Avatar
                    name={activePeer.displayName}
                    color={activePeer.avatarColor}
                    src={activePeer.avatarUrl}
                    size="md"
                  />
                  {activePeer.isOnline && (
                    <span
                      className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-white"
                      aria-label="Online"
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span className="text-sm font-bold text-slate-900 truncate">
                      {activePeer.displayName}
                    </span>
                    {activePeer.isVerified && (
                      <BadgeCheck className="w-3.5 h-3.5 text-[#FF3358] shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">
                    @{activePeer.username}
                    {activePeer.isOnline ? ' · Online' : ''}
                  </p>
                </div>
              </button>

              {onStartCall && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (!isVipMember) {
                        setVipCallNoticeOpen(true);
                        return;
                      }
                      onStartCall(activePeer, 'audio');
                    }}
                    aria-label="Panggilan suara"
                    title="Panggilan suara"
                    className="w-9 h-9 rounded-full bg-white/85 hover:bg-sky-50 border border-slate-300/55 text-slate-800 hover:text-[#FF3358] flex items-center justify-center shadow-sm active:scale-95 transition-all cursor-pointer"
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isVipMember) {
                        setVipCallNoticeOpen(true);
                        return;
                      }
                      onStartCall(activePeer, 'video');
                    }}
                    aria-label="Video call"
                    title="Video call"
                    className="w-9 h-9 rounded-full bg-white/85 hover:bg-sky-50 border border-slate-300/55 text-slate-800 hover:text-[#FF3358] flex items-center justify-center shadow-sm active:scale-95 transition-all cursor-pointer"
                  >
                    <Video className="w-4 h-4" />
                  </button>
                </div>
              )}
            </header>

            {/* Messages Area */}
            <div className="flex-1 min-h-0 overflow-y-auto live-scroll px-3 sm:px-5 py-4 space-y-4">
              {messagesLoading ? (
                <div className="h-full flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#FF3358]" />
                  <span>Memuat pesan...</span>
                </div>
              ) : messagesError ? (
                <div className="h-full flex flex-col items-center justify-center gap-3 text-center">
                  <p className="text-xs text-rose-700">{messagesError}</p>
                  <button
                    type="button"
                    onClick={() => void openConversation(activePeer)}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-900 cursor-pointer"
                  >
                    Coba Lagi
                  </button>
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-6 space-y-2">
                  <p className="text-sm font-semibold text-slate-900">
                    Sapa {activePeer.displayName}
                  </p>
                  <p className="text-xs text-slate-500">
                    Kirim pesan pertamamu untuk memulai obrolan.
                  </p>
                </div>
              ) : (
                groupedMessages.map((group) => (
                  <div key={group.label} className="space-y-2">
                    <div className="flex justify-center">
                      <span className="px-3 py-1 rounded-full bg-white border border-slate-200 text-[10px] font-medium text-slate-500">
                        {group.label}
                      </span>
                    </div>
                    {group.items.map((msg) => {
                      const isMine = msg.senderId === currentUser.id;
                      return (
                        <div
                          key={msg.id}
                          className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[82%] sm:max-w-[68%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap ${
                              isMine
                                ? 'bg-gradient-to-br from-[#7C3AED] to-[#4F46E5] text-white border border-violet-300/25 shadow-[0_4px_14px_rgba(99,102,241,0.3)] rounded-br-md'
                                : 'bg-slate-100 text-slate-900 border border-slate-200 rounded-bl-md'
                            }`}
                          >
                            <p>{msg.text}</p>
                            <div
                              className={`mt-1 flex items-center gap-1 text-[10px] tabular-nums ${
                                isMine ? 'justify-end text-violet-100/80' : 'justify-end text-slate-500'
                              }`}
                            >
                              <span>{formatBubbleTime(msg.createdAt)}</span>
                              {isMine &&
                                (msg.readByRecipient ? (
                                  <CheckCheck
                                    className="w-4 h-4 text-[#38BDF8] drop-shadow-[0_0_4px_rgba(56,189,248,0.45)]"
                                    strokeWidth={2.4}
                                    aria-label="Dibaca"
                                  />
                                ) : (
                                  <Check
                                    className="w-3.5 h-3.5 text-white/75"
                                    strokeWidth={2.2}
                                    aria-label="Terkirim"
                                  />
                                ))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => void handleSend(e)}
              className="shrink-0 px-3 sm:px-4 py-2.5 border-t border-slate-300/55 kl-chrome-bg space-y-1.5"
            >
              {sendError && (
                <p role="alert" className="text-[11px] text-rose-700 px-1">
                  {sendError}
                </p>
              )}
              <div className="flex items-end gap-2">
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={draft}
                  maxLength={MAX_MESSAGE_LEN}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    if (sendError) setSendError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder={`Tulis pesan ke @${activePeer.username}...`}
                  className="flex-1 min-h-[40px] max-h-28 px-3.5 py-2.5 rounded-2xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 resize-none focus:outline-none focus:border-violet-400/70 leading-snug"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || sending}
                  aria-label="Kirim pesan"
                  className="w-10 h-10 shrink-0 rounded-full bg-gradient-to-br from-[#7C3AED] to-[#4F46E5] hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed text-white flex items-center justify-center transition-all shadow-[0_4px_14px_rgba(99,102,241,0.35)] cursor-pointer"
                >
                  {sending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
      {/* VIP Call Gate Notice */}
      {vipCallNoticeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Panggilan khusus VIP"
          onClick={() => setVipCallNoticeOpen(false)}
          className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-sm flex items-center justify-center p-5 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-2xl bg-white border border-amber-200 shadow-2xl p-5 text-center space-y-3"
          >
            <div className="mx-auto w-12 h-12 rounded-full bg-gradient-to-br from-[#F59E0B] via-[#FBBF24] to-[#EAB308] flex items-center justify-center shadow-md shadow-amber-500/25">
              <Crown className="w-6 h-6 text-[#2A1400]" strokeWidth={2.25} />
            </div>
            <p className="font-display text-base font-bold text-slate-900">
              Hanya member VIP yang bisa melakukan panggilan
            </p>
            <p className="text-xs text-slate-500 leading-relaxed">
              Tingkatkan akun Anda menjadi VIP dengan top up minimal{' '}
              {MIN_APPROVED_TOPUP_COINS} koin yang disetujui untuk menggunakan panggilan suara dan
              video call.
            </p>
            <div className="pt-1 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setVipCallNoticeOpen(false)}
                className="flex-1 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
              >
                Tutup
              </button>
              {onOpenTopUp && (
                <button
                  type="button"
                  onClick={() => {
                    setVipCallNoticeOpen(false);
                    onOpenTopUp();
                  }}
                  className="flex-1 h-10 rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#EAB308] hover:from-[#D97706] hover:to-[#CA8A04] text-xs font-extrabold text-[#2A1400] shadow-sm cursor-pointer transition-colors"
                >
                  Top Up Koin
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function ThreadRow({
  thread,
  currentUserId,
  selected,
  onSelect,
}: {
  thread: DirectThreadSummary;
  currentUserId: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const isMine = thread.lastMessage.senderId === currentUserId;
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-left transition-colors cursor-pointer ${
        selected ? 'bg-slate-100' : 'hover:bg-slate-100 active:bg-slate-100'
      }`}
    >
      <div className="relative shrink-0">
        <Avatar
          name={thread.peer.displayName}
          color={thread.peer.avatarColor}
          src={thread.peer.avatarUrl}
          size="md"
        />
        {thread.peer.isOnline && (
          <span
            className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-white"
            aria-label="Online"
          />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 min-w-0">
            <span className="text-sm font-semibold text-slate-900 truncate">
              {thread.peer.displayName}
            </span>
            {thread.peer.isVerified && (
              <BadgeCheck className="w-3.5 h-3.5 text-[#FF3358] shrink-0" />
            )}
          </div>
          <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
            {formatShortTime(thread.lastMessage.createdAt)}
          </span>
        </div>

        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p
            className={`text-xs truncate flex items-center gap-1 ${
              thread.unreadCount > 0 ? 'text-slate-900 font-semibold' : 'text-slate-500'
            }`}
          >
            {isMine &&
              (thread.lastMessage.readByRecipient ? (
                <CheckCheck
                  className="w-4 h-4 text-[#0284C7] shrink-0"
                  strokeWidth={2.4}
                  aria-label="Dibaca"
                />
              ) : (
                <Check
                  className="w-3.5 h-3.5 text-slate-500 shrink-0"
                  strokeWidth={2.2}
                  aria-label="Terkirim"
                />
              ))}
            <span className="truncate">
              {isMine ? `Anda: ${thread.lastMessage.text}` : thread.lastMessage.text}
            </span>
          </p>
          {thread.unreadCount > 0 && (
            <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF3358] text-[10px] font-bold text-white flex items-center justify-center tabular-nums shrink-0">
              {thread.unreadCount > 99 ? '99+' : thread.unreadCount}
            </span>
          )}
        </div>
      </div>
    </button>
  );
}
