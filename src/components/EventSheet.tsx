import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDownToLine,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Gift,
  History,
  Landmark,
  Play,
  Radio,
  Share2,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import type { EventMission, EventState, PublicUser, WithdrawalRequest } from '../types.ts';
import danaLogo from '../assets/ewallet/dana.svg';
import gopayLogo from '../assets/ewallet/gopay.svg';
import ovoLogo from '../assets/ewallet/ovo.svg';
import shopeeLogo from '../assets/ewallet/shopee.svg';
import { GoldenPBadge } from './GoldenPBadge.tsx';
import { useBackButton } from '../lib/useBackButton.ts';

interface EventSheetProps {
  isOpen: boolean;
  initialPage?: 'events' | 'withdraw' | 'history';
  onPageChange?: (page: 'events' | 'withdraw' | 'history') => void;
  user: PublicUser;
  authToken: string | null;
  onClose: () => void;
  onUserUpdated: (user: PublicUser) => void;
  onOpenCreate: (tab: 'video' | 'live') => void;
  onGoHome: () => void;
}

function formatRupiah(amount: number): string {
  return `Rp${amount.toLocaleString('id-ID')}`;
}

function formatCompactSaldo(amount: number): string {
  if (amount >= 1000) {
    const val = amount / 1000;
    const text = Number.isInteger(val) ? String(val) : val.toFixed(1).replace('.', ',');
    return `+${text}rb`;
  }
  return `+${amount}`;
}

function formatWatchDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const WITHDRAW_METHODS = ['DANA', 'GoPay', 'OVO', 'ShopeePay', 'Transfer Bank'] as const;
const WITHDRAW_PRESETS = [20000, 50000, 100000, 200000] as const;
const MIN_WITHDRAWAL = 20000;

function formatWithdrawTime(ts: number): string {
  return new Date(ts).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function maskAccountNumber(num: string): string {
  const clean = num.trim();
  if (clean.length <= 4) return clean;
  return `${'•'.repeat(Math.min(6, clean.length - 4))}${clean.slice(-4)}`;
}

export function EventSheet({
  isOpen,
  initialPage = 'events',
  onPageChange,
  user,
  authToken,
  onClose,
  onUserUpdated,
  onOpenCreate,
  onGoHome,
}: EventSheetProps) {
  const [events, setEvents] = useState<EventState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [referralInput, setReferralInput] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<'events' | 'withdraw' | 'history'>('events');
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [loadingWithdrawals, setLoadingWithdrawals] = useState(false);
  const [withdrawMethod, setWithdrawMethod] = useState<string>('DANA');
  const [withdrawAmount, setWithdrawAmount] = useState<number>(WITHDRAW_PRESETS[0]);
  const [withdrawAccountName, setWithdrawAccountName] = useState<string>('');
  const [withdrawAccountNumber, setWithdrawAccountNumber] = useState<string>('');

  const loadWithdrawals = useCallback(async () => {
    if (!authToken) return;
    try {
      setLoadingWithdrawals(true);
      const res = await fetch('/api/users/me/events/withdrawals', {
        credentials: 'include',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = (await res.json()) as {
        withdrawals?: WithdrawalRequest[];
        error?: string;
      };
      if (res.ok && data.withdrawals) {
        setWithdrawals(data.withdrawals);
      }
    } catch {
      // Ignore transient failure
    } finally {
      setLoadingWithdrawals(false);
    }
  }, [authToken]);

  const loadEvents = useCallback(async () => {
    if (!authToken) return;
    try {
      setLoading(true);
      const res = await fetch('/api/users/me/events', {
        credentials: 'include',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = (await res.json()) as { events?: EventState; error?: string };
      if (!res.ok || !data.events) {
        setError(data.error || 'Gagal memuat data event.');
        return;
      }
      setEvents(data.events);
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  const navigateToPage = useCallback(
    (next: 'events' | 'withdraw' | 'history') => {
      setError(null);
      setFeedback(null);
      setPage(next);
      onPageChange?.(next);
    },
    [onPageChange]
  );

  useBackButton(
    isOpen && page !== 'events',
    () => {
      setError(null);
      setFeedback(null);
      setPage('events');
      onPageChange?.('events');
    },
    'events-sub',
    typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}#events`
      : '#events'
  );

  useEffect(() => {
    if (!isOpen) return;
    setPage(initialPage);
    setError(null);
    setFeedback(null);
    void loadEvents();
  }, [isOpen, initialPage, loadEvents]);

  useEffect(() => {
    if (!isOpen || (page !== 'withdraw' && page !== 'history')) return;
    void loadWithdrawals();
  }, [isOpen, page, loadWithdrawals]);

  useEffect(() => {
    if (!isOpen) return;
    const prevHtmlOverscroll = document.documentElement.style.overscrollBehaviorY;
    const prevBodyOverscroll = document.body.style.overscrollBehaviorY;
    document.documentElement.style.overscrollBehaviorY = 'none';
    document.body.style.overscrollBehaviorY = 'none';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.documentElement.style.overscrollBehaviorY = prevHtmlOverscroll;
      document.body.style.overscrollBehaviorY = prevBodyOverscroll;
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  async function handleCheckIn() {
    if (!authToken) return;
    setBusyKey('checkin');
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/users/me/events/checkin', {
        method: 'POST',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      const data = (await res.json()) as {
        rewardSaldo?: number;
        user?: PublicUser;
        events?: EventState;
        error?: string;
      };
      if (!res.ok || !data.events) {
        setError(data.error || 'Gagal melakukan check-in.');
        return;
      }
      setEvents(data.events);
      if (data.user) onUserUpdated(data.user);
      setFeedback(`Check-in berhasil! Anda mendapat +${formatRupiah(data.rewardSaldo ?? 0)}.`);
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleClaimMission(mission: EventMission) {
    if (!authToken) return;
    setBusyKey(`claim_${mission.id}`);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/users/me/events/missions/${encodeURIComponent(mission.id)}/claim`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            Authorization: `Bearer ${authToken}`,
            'X-Requested-With': 'XMLHttpRequest',
          },
        }
      );
      const data = (await res.json()) as {
        rewardSaldo?: number;
        user?: PublicUser;
        events?: EventState;
        error?: string;
      };
      if (!res.ok || !data.events) {
        setError(data.error || 'Gagal mengklaim hadiah misi.');
        return;
      }
      setEvents(data.events);
      if (data.user) onUserUpdated(data.user);
      setFeedback(`+${formatRupiah(data.rewardSaldo ?? mission.rewardSaldo)} saldo berhasil diklaim!`);
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleMissionAction(mission: EventMission) {
    if (mission.id === 'invite_15') {
      await handleShareReferral();
      setFeedback(
        `Kode undangan ${events?.referralCode ?? ''} siap dibagikan! Ajak ${mission.target ?? 30} teman untuk bonus ${formatRupiah(mission.rewardSaldo)}.`
      );
      return;
    }
    if (mission.id === 'watch_video') {
      onClose();
      onGoHome();
      return;
    }
    if (mission.id === 'upload_video') {
      onClose();
      onOpenCreate('video');
      return;
    }
    if (mission.id === 'go_live') {
      onClose();
      onOpenCreate('live');
    }
  }

  async function handleRedeemReferral(e: FormEvent) {
    e.preventDefault();
    if (!authToken) return;
    setBusyKey('referral');
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/users/me/events/referral', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ code: referralInput }),
      });
      const data = (await res.json()) as {
        rewardSaldo?: number;
        inviterUsername?: string;
        user?: PublicUser;
        events?: EventState;
        error?: string;
      };
      if (!res.ok || !data.events) {
        setError(data.error || 'Kode undangan tidak valid.');
        return;
      }
      setReferralInput('');
      setEvents(data.events);
      if (data.user) onUserUpdated(data.user);
      setFeedback(
        `Berhasil! Anda & @${data.inviterUsername} masing-masing mendapat +${formatRupiah(data.rewardSaldo ?? 3000)} saldo.`
      );
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCopyReferral() {
    if (!events?.referralCode) return;
    try {
      await navigator.clipboard.writeText(events.referralCode);
    } catch {
      // Ignore clipboard failure
    }
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 2000);
  }

  async function handleShareReferral() {
    if (!events?.referralCode) return;
    const shareText = `Gabung di KlipLive pakai kode undangan saya: ${events.referralCode} untuk bonus saldo ${formatRupiah(events.referralRewardSaldo)}!`;
    const shareUrl = `${window.location.origin}/?ref=${encodeURIComponent(events.referralCode)}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Event Saldo KlipLive', text: shareText, url: shareUrl });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    await handleCopyReferral();
  }

  async function handleSubmitWithdraw(e: FormEvent) {
    e.preventDefault();
    if (!authToken) return;
    const numericAmount = withdrawAmount;
    const available = events?.saldoBalance ?? user.eventSaldo ?? 0;

    if (!WITHDRAW_PRESETS.includes(numericAmount as (typeof WITHDRAW_PRESETS)[number])) {
      setError('Pilih nominal penarikan yang tersedia.');
      return;
    }
    if (numericAmount > available) {
      setError('Saldo Anda tidak mencukupi untuk nominal tersebut.');
      return;
    }

    setBusyKey('withdraw');
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/users/me/events/withdrawals', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          amount: numericAmount,
          method: withdrawMethod,
          accountName: withdrawAccountName.trim(),
          accountNumber: withdrawAccountNumber.trim(),
        }),
      });
      const data = (await res.json()) as {
        withdrawal?: WithdrawalRequest;
        withdrawals?: WithdrawalRequest[];
        user?: PublicUser;
        events?: EventState;
        error?: string;
      };
      if (!res.ok || !data.withdrawal) {
        setError(data.error || 'Gagal mengajukan penarikan.');
        return;
      }
      if (data.events) setEvents(data.events);
      if (data.user) onUserUpdated(data.user);
      if (data.withdrawals) setWithdrawals(data.withdrawals);
      setFeedback(
        `Pengajuan penarikan ${formatRupiah(data.withdrawal.amount)} ke ${data.withdrawal.method} berhasil dikirim.`
      );
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setBusyKey(null);
    }
  }

  function renderMissionIcon(id: EventMission['id']) {
    if (id === 'watch_video') return <Play className="w-4 h-4 text-amber-400" />;
    if (id === 'invite_15') return <Users className="w-4 h-4 text-[#FF3358]" />;
    if (id === 'upload_video') return <Video className="w-4 h-4 text-[#FF3358]" />;
    return <Radio className="w-4 h-4 text-[#FF3358]" />;
  }

  const activeDayNumber = events
    ? events.checkedInToday
      ? ((events.checkInStreak - 1) % events.checkInRewards.length) + 1
      : (events.checkInStreak % events.checkInRewards.length) + 1
    : 1;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B0C10] flex flex-col animate-slide-in-right overscroll-none"
      role="dialog"
      aria-modal="true"
      aria-label={
        page === 'withdraw'
          ? 'Penarikan Saldo'
          : page === 'history'
            ? 'Riwayat Penarikan'
            : 'Event Saldo'
      }
    >
      {/* Top App Bar */}
      <header className="shrink-0 h-12 px-2 pt-[env(safe-area-inset-top)] bg-[#13151C] border-b border-white/[0.08] flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            setError(null);
            setFeedback(null);
            if (page === 'withdraw' || page === 'history') {
              setPage('events');
              onPageChange?.('events');
            } else {
              onClose();
            }
          }}
          aria-label="Kembali"
          className="w-10 h-10 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-white cursor-pointer"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>
        <div className="flex items-center gap-2">
          <GoldenPBadge size="xs" />
          <h2 className="font-display text-[15px] font-bold text-white">
            {page === 'withdraw'
              ? 'Penarikan Saldo'
              : page === 'history'
                ? 'Riwayat Penarikan'
                : 'Event & Saldo'}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup"
          className="w-10 h-10 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-none">
        <div className="max-w-xl mx-auto px-4 py-4 space-y-4 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
          {page === 'history' ? (
            <>
              <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/12 via-amber-500/[0.06] to-[#13151C] border border-amber-400/35 shadow-sm flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-amber-200">Saldo Tersedia</p>
                  <div className="mt-0.5 flex items-center gap-2">
                    <GoldenPBadge size="sm" />
                    <span className="font-display text-xl sm:text-2xl font-extrabold text-white tabular-nums leading-tight truncate">
                      {formatRupiah(events?.saldoBalance ?? user.eventSaldo ?? 0)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setFeedback(null);
                    navigateToPage('withdraw');
                  }}
                  className="shrink-0 h-9 px-4 rounded-full bg-[#FF3358] hover:bg-[#E6274A] active:scale-95 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
                >
                  Tarik
                </button>
              </div>

              <section className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-amber-400" />
                    <h3 className="font-display text-sm font-bold text-white">
                      Riwayat Transaksi Penarikan
                    </h3>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                    {withdrawals.length} transaksi
                  </span>
                </div>
                {loadingWithdrawals ? (
                  <p className="py-10 text-center text-xs text-zinc-400">Memuat riwayat...</p>
                ) : withdrawals.length === 0 ? (
                  <div className="py-10 text-center space-y-3">
                    <div className="mx-auto w-11 h-11 rounded-full bg-[#1A1D26] flex items-center justify-center text-zinc-500">
                      <History className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-zinc-100">
                        Belum ada riwayat penarikan
                      </p>
                      <p className="text-xs text-zinc-400">
                        Pengajuan penarikan saldo Anda akan tampil di sini.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigateToPage('withdraw')}
                      className="inline-flex h-9 px-4 items-center justify-center rounded-full bg-[#FF3358] hover:bg-[#E6274A] text-white text-xs font-bold cursor-pointer"
                    >
                      Tarik Saldo
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.06]">
                    {withdrawals.map((w) => (
                      <div
                        key={w.id}
                        className="py-3 first:pt-1 last:pb-1 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-white tabular-nums">
                              {formatRupiah(w.amount)}
                            </p>
                            <p className="text-[11px] text-zinc-400 truncate">
                              {w.method} · {w.accountName} ({maskAccountNumber(w.accountNumber)})
                            </p>
                            <p className="text-[10px] text-zinc-500 mt-0.5 flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              <span>{formatWithdrawTime(w.createdAt)}</span>
                            </p>
                          </div>
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold shrink-0 border ${
                              w.status === 'approved'
                                ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-300'
                                : w.status === 'rejected'
                                  ? 'bg-rose-500/15 border-rose-400/30 text-rose-300'
                                  : 'bg-amber-500/10 border-amber-400/25 text-amber-300'
                            }`}
                          >
                            {w.status === 'approved'
                              ? 'Sukses'
                              : w.status === 'rejected'
                                ? 'Ditolak'
                                : 'Menunggu'}
                          </span>
                        </div>
                        {(w.adminNote || w.status === 'rejected') && (
                          <div
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] border ${
                              w.status === 'rejected'
                                ? 'bg-rose-500/10 border-rose-400/20 text-rose-300'
                                : 'bg-[#161922] border-white/[0.06] text-zinc-400'
                            }`}
                          >
                            {w.adminNote && <p>{w.adminNote}</p>}
                            {w.status === 'rejected' &&
                              !(w.adminNote || '').toLowerCase().includes('dikembalikan') && (
                                <p className="font-medium">Saldo dikembalikan ke akun Anda.</p>
                              )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : page === 'withdraw' ? (
            <>
              <div className="relative overflow-hidden p-4 rounded-2xl bg-gradient-to-br from-amber-500/12 via-amber-500/[0.06] to-[#13151C] border border-amber-400/35 shadow-sm">
                <p className="text-[11px] font-semibold text-amber-200">Saldo Tersedia</p>
                <div className="mt-0.5 flex items-center gap-2">
                  <GoldenPBadge size="sm" />
                  <span className="font-display text-xl sm:text-2xl font-extrabold text-white tabular-nums leading-tight">
                    {formatRupiah(events?.saldoBalance ?? user.eventSaldo ?? 0)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setFeedback(null);
                    navigateToPage('history');
                  }}
                  className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#13151C]/85 hover:bg-[#1E222D] border border-amber-400/25 text-[11px] font-bold text-zinc-300 hover:text-white transition-colors cursor-pointer"
                >
                  <History className="w-3.5 h-3.5 text-amber-400" />
                  <span>Transaksi</span>
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-500" />
                </button>
              </div>

              {error && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-300"
                >
                  {error}
                </div>
              )}
              {feedback && (
                <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/25 text-xs text-emerald-300 flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{feedback}</span>
                </div>
              )}

              <form
                onSubmit={handleSubmitWithdraw}
                className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm space-y-4"
              >
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-zinc-100">
                    Metode Penarikan
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {WITHDRAW_METHODS.map((m) => {
                      const active = withdrawMethod === m;
                      const isBank = m === 'Transfer Bank';
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setWithdrawMethod(m)}
                          aria-label={m}
                          title={m}
                          className={`relative h-12 px-2.5 rounded-xl bg-[#13151C] border flex items-center justify-center transition-all cursor-pointer ${
                            isBank ? 'col-span-2' : ''
                          } ${
                            active
                              ? 'border-[#FF3358] ring-2 ring-[#FF3358]/25 shadow-sm'
                              : 'border-white/[0.08] hover:border-white/[0.18] hover:bg-white/[0.05]'
                          }`}
                        >
                          {m === 'DANA' && (
                            <img
                              src={danaLogo}
                              alt="DANA"
                              className="h-5 w-auto max-w-full object-contain"
                            />
                          )}
                          {m === 'GoPay' && (
                            <img
                              src={gopayLogo}
                              alt="GoPay"
                              className="h-5 w-auto max-w-full object-contain"
                            />
                          )}
                          {m === 'OVO' && (
                            <img
                              src={ovoLogo}
                              alt="OVO"
                              className="h-4.5 w-auto max-w-full object-contain"
                            />
                          )}
                          {m === 'ShopeePay' && (
                            <span className="inline-flex items-center gap-0.5 max-w-full">
                              <img
                                src={shopeeLogo}
                                alt="ShopeePay"
                                className="h-[18px] w-auto object-contain"
                              />
                              <span className="text-[11px] font-extrabold tracking-tight text-[#EE4D2D] leading-none pt-1">
                                Pay
                              </span>
                            </span>
                          )}
                          {isBank && (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-100 whitespace-nowrap">
                              <Landmark className="w-4 h-4 text-zinc-400 shrink-0" />
                              <span>Transfer Bank</span>
                            </span>
                          )}
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#FF3358] text-white flex items-center justify-center shadow-sm"
                            >
                              <Check className="w-2.5 h-2.5" strokeWidth={3} />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="block text-xs font-bold text-zinc-100">
                    Pilih Nominal Penarikan
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    {WITHDRAW_PRESETS.map((preset) => {
                      const active = withdrawAmount === preset;
                      const available = events?.saldoBalance ?? user.eventSaldo ?? 0;
                      const enough = available >= preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setError(null);
                            setWithdrawAmount(preset);
                          }}
                          className={`relative h-12 px-3 rounded-xl border flex items-center justify-center font-display text-sm font-bold tabular-nums transition-all cursor-pointer ${
                            active
                              ? 'bg-amber-500/10 border-amber-500 text-amber-200 ring-2 ring-amber-400/40 shadow-sm'
                              : enough
                                ? 'bg-[#13151C] border-white/[0.08] text-white hover:border-white/[0.18] hover:bg-white/[0.05]'
                                : 'bg-[#161922] border-white/[0.08] text-zinc-500 hover:bg-white/[0.08]'
                          }`}
                        >
                          <span>{formatRupiah(preset)}</span>
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#FF3358] text-white flex items-center justify-center shadow-sm"
                            >
                              <Check className="w-2.5 h-2.5" strokeWidth={3} />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="withdraw-account-name"
                    className="block text-xs font-bold text-zinc-100"
                  >
                    Nama Penerima
                  </label>
                  <input
                    id="withdraw-account-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={60}
                    value={withdrawAccountName}
                    onChange={(e) => setWithdrawAccountName(e.target.value)}
                    placeholder="Nama sesuai akun e-wallet / rekening"
                    className="w-full h-10 px-3.5 rounded-xl bg-[#1A1D26] border border-white/[0.08] focus:bg-[#1E222D] focus:border-amber-500 focus:outline-none text-sm text-white placeholder:text-zinc-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="withdraw-account-number"
                    className="block text-xs font-bold text-zinc-100"
                  >
                    Nomor {withdrawMethod === 'Transfer Bank' ? 'Rekening' : withdrawMethod}
                  </label>
                  <input
                    id="withdraw-account-number"
                    type="text"
                    inputMode="numeric"
                    required
                    minLength={6}
                    maxLength={25}
                    value={withdrawAccountNumber}
                    onChange={(e) =>
                      setWithdrawAccountNumber(e.target.value.replace(/[^0-9A-Za-z\s-]/g, ''))
                    }
                    placeholder={
                      withdrawMethod === 'Transfer Bank'
                        ? 'Contoh: 1234567890'
                        : 'Contoh: 081234567890'
                    }
                    className="w-full h-10 px-3.5 rounded-xl bg-[#1A1D26] border border-white/[0.08] focus:bg-[#1E222D] focus:border-amber-500 focus:outline-none text-sm font-mono text-white placeholder:text-zinc-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busyKey === 'withdraw'}
                  className="w-full h-11 rounded-xl bg-[#FF3358] hover:bg-[#E6274A] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer"
                >
                  <ArrowDownToLine className="w-4 h-4" />
                  <span>{busyKey === 'withdraw' ? 'Memproses...' : 'Ajukan Penarikan'}</span>
                </button>
              </form>

              <section className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm space-y-3">
                <h3 className="font-display text-sm font-bold text-white">
                  Riwayat Penarikan
                </h3>
                {loadingWithdrawals ? (
                  <p className="py-6 text-center text-xs text-zinc-400">Memuat riwayat...</p>
                ) : withdrawals.length === 0 ? (
                  <p className="py-6 text-center text-xs text-zinc-400">
                    Belum ada pengajuan penarikan saldo.
                  </p>
                ) : (
                  <div className="divide-y divide-white/[0.06]">
                    {withdrawals.map((w) => (
                      <div
                        key={w.id}
                        className="py-2.5 first:pt-0 last:pb-0 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-white tabular-nums">
                              {formatRupiah(w.amount)}
                            </p>
                            <p className="text-[11px] text-zinc-400 truncate">
                              {w.method} · {w.accountName} ({maskAccountNumber(w.accountNumber)})
                            </p>
                            <p className="text-[10px] text-zinc-500 mt-0.5 flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              <span>{formatWithdrawTime(w.createdAt)}</span>
                            </p>
                          </div>
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold shrink-0 border ${
                              w.status === 'approved'
                                ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-300'
                                : w.status === 'rejected'
                                  ? 'bg-rose-500/15 border-rose-400/30 text-rose-300'
                                  : 'bg-amber-500/10 border-amber-400/25 text-amber-300'
                            }`}
                          >
                            {w.status === 'approved'
                              ? 'Sukses'
                              : w.status === 'rejected'
                                ? 'Ditolak'
                                : 'Menunggu'}
                          </span>
                        </div>
                        {(w.adminNote || w.status === 'rejected') && (
                          <div
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] border ${
                              w.status === 'rejected'
                                ? 'bg-rose-500/10 border-rose-400/20 text-rose-300'
                                : 'bg-[#161922] border-white/[0.06] text-zinc-400'
                            }`}
                          >
                            {w.adminNote && <p>{w.adminNote}</p>}
                            {w.status === 'rejected' &&
                              !(w.adminNote || '').toLowerCase().includes('dikembalikan') && (
                                <p className="font-medium">Saldo dikembalikan ke akun Anda.</p>
                              )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : (
            <>
          {/* Hero Golden Points Card */}
          <div className="relative overflow-hidden p-4 rounded-2xl bg-gradient-to-br from-amber-500/12 via-amber-500/[0.06] to-[#13151C] border border-amber-400/35 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-amber-200">Total Saldo Anda</p>
                <div className="mt-0.5 flex items-center gap-2">
                  <GoldenPBadge size="sm" />
                  <span className="font-display text-xl sm:text-2xl font-extrabold text-white tabular-nums leading-tight truncate">
                    {formatRupiah(events?.saldoBalance ?? user.eventSaldo ?? 0)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setFeedback(null);
                  navigateToPage('withdraw');
                }}
                className="shrink-0 h-9 px-4 rounded-full bg-[#FF3358] hover:bg-[#E6274A] active:scale-95 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
              >
                Tarik
              </button>
            </div>
            <div className="mt-3 pt-2.5 border-t border-amber-400/20 flex items-center justify-between gap-2">
              <p className="text-[11px] text-zinc-400">
                Streak check-in:{' '}
                <span className="font-semibold text-amber-300">
                  {events?.checkInStreak ?? 0} hari
                </span>
              </p>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setFeedback(null);
                  navigateToPage('history');
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-200 hover:text-amber-200 transition-colors cursor-pointer"
              >
                <History className="w-3.5 h-3.5" />
                <span>Riwayat penarikan</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-300"
            >
              {error}
            </div>
          )}
          {feedback && (
            <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/25 text-xs text-emerald-300 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {loading || !events ? (
            <p className="py-12 text-center text-sm text-zinc-400">Memuat halaman event...</p>
          ) : (
            <>
              {/* Daily Check-in Streak */}
              <section className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Gift className="w-4 h-4 text-amber-400" />
                    <h3 className="font-display text-sm font-bold text-white">
                      Check-in Harian (7 Hari)
                    </h3>
                  </div>
                  <span className="text-[11px] font-mono font-semibold tabular-nums text-amber-300">
                    Hari {activeDayNumber}/7
                  </span>
                </div>

                <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                  {events.checkInRewards.map((amount, idx) => {
                    const dayNum = idx + 1;
                    const completedCount = events.checkedInToday
                      ? ((events.checkInStreak - 1) % events.checkInRewards.length) + 1
                      : events.checkInStreak % events.checkInRewards.length;
                    const isDone = dayNum <= completedCount;
                    const isToday = !events.checkedInToday && dayNum === completedCount + 1;
                    return (
                      <div
                        key={dayNum}
                        className={`rounded-lg py-1.5 px-0.5 sm:px-1 flex flex-col items-center justify-center gap-0.5 border text-center ${
                          isDone
                            ? 'bg-amber-500/20 border-amber-400/35'
                            : isToday
                              ? 'bg-amber-500/10 border-amber-400 ring-1 ring-amber-400/50'
                              : 'bg-[#161922] border-white/[0.08]'
                        }`}
                      >
                        <span className="text-[8.5px] sm:text-[10px] font-medium tracking-tight leading-tight text-zinc-400 whitespace-nowrap">
                          Hari {dayNum}
                        </span>
                        {isDone ? (
                          <span className="w-4 h-4 rounded-full bg-amber-500 text-white flex items-center justify-center">
                            <Check className="w-2.5 h-2.5" strokeWidth={3} />
                          </span>
                        ) : (
                          <Wallet
                            className={`w-3.5 h-3.5 ${isToday ? 'text-amber-400' : 'text-zinc-500'}`}
                          />
                        )}
                        <span
                          className={`text-[9px] sm:text-[10px] font-mono font-bold tracking-tight leading-tight tabular-nums whitespace-nowrap ${
                            isDone || isToday ? 'text-amber-200' : 'text-zinc-400'
                          }`}
                        >
                          {formatCompactSaldo(amount)}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={events.checkedInToday || busyKey === 'checkin'}
                  onClick={() => void handleCheckIn()}
                  className={`w-full h-11 rounded-xl text-sm font-bold transition-colors cursor-pointer disabled:cursor-default ${
                    events.checkedInToday
                      ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-400/25'
                      : 'bg-gradient-to-r from-[#F59E0B] to-[#EAB308] hover:from-[#D97706] hover:to-[#CA8A04] text-[#2A1400] shadow-md shadow-amber-500/20'
                  }`}
                >
                  {events.checkedInToday
                    ? 'Sudah Check-in Hari Ini'
                    : busyKey === 'checkin'
                      ? 'Memproses...'
                      : `Check-in Sekarang (+${formatRupiah(events.nextCheckInReward)})`}
                </button>
              </section>

              {/* Daily Missions */}
              <section className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-white">Misi Harian</h3>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGoHome();
                    }}
                    className="text-[11px] font-semibold text-cyan-300 hover:underline cursor-pointer"
                  >
                    Ke Beranda
                  </button>
                </div>

                <div className="divide-y divide-white/[0.06]">
                  {events.missions.map((mission) => {
                    const isInviteEvent = mission.id === 'invite_15';
                    const isWatchEvent = mission.id === 'watch_video';
                    const target = mission.target ?? (isWatchEvent ? 1200 : 30);
                    const progress = Math.min(
                      mission.progress ?? (isInviteEvent ? (events.referralsCount ?? 0) : 0),
                      target
                    );
                    const pct = Math.min(100, Math.round((progress / target) * 100));
                    return (
                      <div
                        key={mission.id}
                        className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <span className="w-9 h-9 rounded-xl bg-[#1A1D26] border border-white/[0.08] flex items-center justify-center shrink-0">
                            {renderMissionIcon(mission.id)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-white truncate">
                              {mission.title}
                            </p>
                            <p className="text-[11px] text-zinc-400 leading-snug">
                              {mission.description}
                            </p>
                            {isWatchEvent && (
                              <div className="mt-2 max-w-[220px] space-y-1">
                                <div className="relative h-1.5 w-full rounded-full bg-[#1A1D26] border border-white/[0.08] overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-gradient-to-r from-amber-400 to-[#FF3358] transition-all duration-300"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <p className="text-[10px] font-mono tabular-nums text-zinc-400">
                                  {formatWatchDuration(progress)} / {formatWatchDuration(target)}
                                </p>
                              </div>
                            )}
                            {isInviteEvent && (
                              <div className="mt-2 max-w-[220px] pr-2">
                                <div className="relative pt-1 pb-4">
                                  <div className="relative h-1.5 w-full rounded-full bg-[#1A1D26] border border-white/[0.08]">
                                    <div
                                      className="h-full rounded-full bg-gradient-to-r from-[#FF3358] to-[#F59E0B] transition-all duration-300"
                                      style={{ width: `${pct}%` }}
                                    />
                                    {[10, 20, 30].map((step) => {
                                      const reached = progress >= step;
                                      const leftPct = (step / target) * 100;
                                      return (
                                        <span
                                          key={step}
                                          style={{ left: `${leftPct}%` }}
                                          className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 transition-colors ${
                                            reached
                                              ? 'bg-[#FF3358] border-white shadow-sm'
                                              : 'bg-[#13151C] border-white/[0.14]'
                                          }`}
                                          aria-hidden="true"
                                        />
                                      );
                                    })}
                                  </div>
                                  <div className="relative w-full">
                                    {[10, 20, 30].map((step) => {
                                      const reached = progress >= step;
                                      const leftPct = (step / target) * 100;
                                      return (
                                        <span
                                          key={step}
                                          style={{ left: `${leftPct}%` }}
                                          className={`absolute top-1 -translate-x-1/2 text-[10px] font-mono tabular-nums leading-none ${
                                            reached
                                              ? 'font-extrabold text-[#FF3358]'
                                              : 'font-semibold text-zinc-400'
                                          }`}
                                        >
                                          {step}
                                        </span>
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>
                            )}
                            <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-mono font-bold text-amber-300">
                              <Wallet className="w-3 h-3 text-amber-500" />
                              <span>+{formatRupiah(mission.rewardSaldo)}</span>
                            </span>
                          </div>
                        </div>

                        {mission.claimed ? (
                          <span className="px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-400/25 text-xs font-semibold text-emerald-300 shrink-0 flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" />
                            <span>Selesai</span>
                          </span>
                        ) : mission.completed ? (
                          <button
                            type="button"
                            disabled={busyKey === `claim_${mission.id}`}
                            onClick={() => void handleClaimMission(mission)}
                            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#EAB308] text-[#2A1400] text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                          >
                            {busyKey === `claim_${mission.id}` ? '...' : `Klaim`}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyKey === `prog_${mission.id}`}
                            onClick={() => void handleMissionAction(mission)}
                            className="px-3.5 py-2 rounded-xl bg-[#FF3358] hover:bg-[#E6274A] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                          >
                            {isInviteEvent ? 'Undang' : isWatchEvent ? 'Tonton' : 'Kerjakan'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Invite Friends / Referral */}
              <section className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-amber-400" />
                    <h3 className="font-display text-sm font-bold text-white">Undang Teman</h3>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                    {events.referralsCount} teman bergabung
                  </span>
                </div>

                <p className="text-xs text-zinc-400 leading-relaxed">
                  Bagikan kode undangan Anda. Saat teman memasukkan kode Anda, kalian berdua langsung
                  mendapat{' '}
                  <span className="font-bold text-amber-300">
                    +{formatRupiah(events.referralRewardSaldo)} saldo
                  </span>
                  !
                </p>

                <div className="flex items-center gap-2">
                  <div className="flex-1 h-11 px-3.5 rounded-xl bg-[#1A1D26] border border-white/[0.08] flex items-center justify-between">
                    <span className="text-[11px] text-zinc-400">Kode Anda</span>
                    <span className="font-mono text-sm font-bold tracking-wider text-amber-200">
                      {events.referralCode}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyReferral()}
                    className="h-11 px-3.5 rounded-xl bg-[#1A1D26] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    {copiedCode ? (
                      <Check className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                    <span>{copiedCode ? 'Disalin' : 'Salin'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleShareReferral()}
                    aria-label="Bagikan kode undangan"
                    className="h-11 w-11 rounded-xl bg-[#FF3358] hover:bg-[#E6274A] text-white flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                </div>

                {events.referredBy ? (
                  <p className="text-xs text-emerald-300 flex items-center gap-1.5">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>Kode undangan dari @{events.referredBy} sudah digunakan.</span>
                  </p>
                ) : (
                  <form onSubmit={handleRedeemReferral} className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={referralInput}
                      onChange={(e) =>
                        setReferralInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                      }
                      maxLength={16}
                      placeholder="Masukkan kode teman"
                      aria-label="Masukkan kode undangan teman"
                      className="flex-1 h-10 px-3.5 rounded-xl bg-[#1A1D26] border border-white/[0.08] text-sm text-white placeholder:text-zinc-500 font-mono uppercase focus:bg-[#1E222D] focus:outline-none focus:border-amber-500"
                    />
                    <button
                      type="submit"
                      disabled={busyKey === 'referral' || referralInput.trim().length < 4}
                      className="h-10 px-4 rounded-xl bg-[#F5B700] hover:bg-[#EAB308] disabled:opacity-50 text-xs font-extrabold text-[#2A1400] whitespace-nowrap cursor-pointer shrink-0"
                    >
                      {busyKey === 'referral' ? '...' : 'Tukarkan'}
                    </button>
                  </form>
                )}
              </section>
            </>
          )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
