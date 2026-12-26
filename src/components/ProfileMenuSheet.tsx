import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BadgeDollarSign,
  BarChart3,
  Bell,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Coins,
  Copy,
  Crown,
  DollarSign,
  Download,
  FileText,
  Globe,
  HelpCircle,
  History,
  KeyRound,
  Lock,
  LogOut,
  Megaphone,
  MessageSquareWarning,
  Plus,
  QrCode,
  Radio,
  Settings,
  Share2,
  Shield,
  Smartphone,
  Sparkles,
  Trash2,
  UserCheck,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import {
  MIN_FOLLOWERS_FOR_VIDEO_MONETIZATION,
  type CoinTransaction,
  type LiveRoom,
  type PublicUser,
  type QrisSettings,
  type TopUpRequest,
  type UserSettings,
  type WithdrawalRequest,
} from '../types.ts';
import { BackButtonLayer } from '../lib/useBackButton.ts';
import { Avatar } from './Avatar.tsx';
import { GoldenPBadge } from './GoldenPBadge.tsx';

type MenuPage =
  | 'menu'
  | 'creator'
  | 'content-earnings'
  | 'topup'
  | 'wallet'
  | 'wallet-withdraw'
  | 'wallet-qris'
  | 'qr'
  | 'settings'
  | 'account'
  | 'password'
  | 'delete'
  | 'privacy'
  | 'notifications'
  | 'preferences'
  | 'report'
  | 'help'
  | 'terms';

interface CoinPackage {
  id: string;
  coins: number;
  priceLabel: string;
}

interface ProfileMenuSheetProps {
  isOpen: boolean;
  user: PublicUser;
  authToken: string | null;
  posts: LiveRoom[];
  totalLikes: number;
  onClose: () => void;
  onUserUpdated: (user: PublicUser) => void;
  onOpenCreate: (tab: 'video' | 'live') => void;
  onSelectPost: (roomId: string) => void;
  onOpenEvents?: () => void;
  onOpenWithdrawalHistory?: () => void;
  onLogout: () => void;
}

const DEFAULT_SETTINGS: UserSettings = {
  privateAccount: false,
  allowComments: 'everyone',
  showOnlineStatus: true,
  allowLiveGifts: true,
  notifications: {
    likes: true,
    comments: true,
    newFollowers: true,
    gifts: true,
    liveAlerts: true,
  },
  language: 'id',
  videoQuality: 'auto',
};

const FAQ_ITEMS = [
  {
    q: 'Bagaimana cara mengunggah video ke Beranda?',
    a: 'Tekan tombol + di navigasi bawah, lalu rekam langsung atau tekan tombol Galeri untuk memilih video dari perangkat Anda, tulis caption, pilih kategori, dan tekan Posting.',
  },
  {
    q: 'Bagaimana cara memulai siaran LIVE?',
    a: 'Tekan tombol +, geser ke tab LIVE, tuliskan judul siaran, pilih kategori (Live Video atau Live Lock), lalu tekan Siarkan LIVE. Penonton dapat menonton dan mendengar suara Anda secara real-time.',
  },
  {
    q: 'Mengapa siaran LIVE saya menghilang dari daftar LIVE?',
    a: 'Menu LIVE hanya menampilkan pengguna yang sedang aktif siaran langsung. Begitu Anda menekan Akhiri Live atau koneksi terputus beberapa detik, siaran otomatis dilepas dari daftar.',
  },
  {
    q: 'Bagaimana cara kerja Koin dan Hadiah koin?',
    a: 'Koin dapat diisi ulang melalui menu Top Up dan digunakan untuk mendukung kreator selama siaran LIVE atau membuka Live Lock. Semua hadiah yang Anda terima tercatat otomatis di riwayat transaksi.',
  },
];

function formatDateId(ts: number): string {
  return new Date(ts).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatDateTimeId(ts: number): string {
  return new Date(ts).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function DeterministicQr({ value }: { value: string }) {
  const size = 21;
  const cells = useMemo(() => {
    const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
    const drawFinder = (r0: number, c0: number) => {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          const isOuter = r === 0 || r === 6 || c === 0 || c === 6;
          const isInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          grid[r0 + r][c0 + c] = isOuter || isInner;
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const inTopLeft = r < 8 && c < 8;
        const inTopRight = r < 8 && c >= size - 8;
        const inBottomLeft = r >= size - 8 && c < 8;
        if (inTopLeft || inTopRight || inBottomLeft) continue;
        hash ^= (r * 31 + c * 17) & 0xff;
        hash = Math.imul(hash, 16777619) >>> 0;
        grid[r][c] = (hash & 1) === 1;
      }
    }
    return grid;
  }, [value]);

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="w-44 h-44 bg-[#13151C] p-2 rounded-xl border border-white/[0.08]"
      aria-label="Kode QR profil"
      role="img"
    >
      {cells.map((row, r) =>
        row.map((on, c) =>
          on ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0F172A" /> : null
        )
      )}
    </svg>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="w-full py-3.5 flex items-center justify-between gap-4 text-left disabled:opacity-50 cursor-pointer"
    >
      <div className="min-w-0">
        <p className="text-sm font-medium text-white">{label}</p>
        {description && <p className="mt-0.5 text-xs text-zinc-400 leading-snug">{description}</p>}
      </div>
      <span
        className={`relative w-11 h-6 rounded-full shrink-0 transition-colors ${
          checked ? 'bg-[#FF3358]' : 'bg-zinc-600'
        }`}
      >
        <span
          className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-[22px]' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  );
}

export function ProfileMenuSheet({
  isOpen,
  user,
  authToken,
  posts,
  totalLikes,
  onClose,
  onUserUpdated,
  onOpenCreate,
  onSelectPost,
  onLogout,
}: ProfileMenuSheetProps) {
  const [page, setPage] = useState<MenuPage>('menu');
  const [history, setHistory] = useState<MenuPage[]>([]);

  // Account & Profile edit state
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState(user.displayName);
  const [username, setUsername] = useState(user.username);
  const [bio, setBio] = useState(user.bio);

  // Settings state
  const [settings, setSettings] = useState<UserSettings>(user.settings ?? DEFAULT_SETTINGS);
  const [savingSettings, setSavingSettings] = useState(false);

  // Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Delete account state
  const [deletePassword, setDeletePassword] = useState('');

  // Wallet state
  const [coinBalance, setCoinBalance] = useState(user.coinBalance ?? 0);
  const [approvedTopUpCoins, setApprovedTopUpCoins] = useState(user.approvedTopUpCoins ?? 0);
  const [giftEarningsCoins, setGiftEarningsCoins] = useState(user.giftEarningsCoins ?? 0);
  const [transactions, setTransactions] = useState<CoinTransaction[]>([]);
  const [packages, setPackages] = useState<CoinPackage[]>([]);
  const [topUpRequests, setTopUpRequests] = useState<TopUpRequest[]>([]);
  const [qrisSettings, setQrisSettings] = useState<QrisSettings>({
    imageUrl: null,
    merchantName: 'KlipLive Official',
    instructions:
      'Scan kode QRIS di atas dengan e-wallet atau m-banking Anda, bayar sesuai nominal paket, lalu tekan tombol "Saya Sudah Bayar" di bawah.',
    updatedAt: 0,
  });
  const [selectedPackage, setSelectedPackage] = useState<CoinPackage | null>(null);
  const [paymentNote, setPaymentNote] = useState('');
  const [walletLoading, setWalletLoading] = useState(false);
  const [qrisLoading, setQrisLoading] = useState(false);
  const [toppingUpId, setToppingUpId] = useState<string | null>(null);
  const [coinToIdrRate, setCoinToIdrRate] = useState(200);
  const [minWithdrawalCoins, setMinWithdrawalCoins] = useState(2000);
  const [coinWithdrawals, setCoinWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [selectedWithdrawMethod, setSelectedWithdrawMethod] = useState<
    'PayPal' | 'DANA' | 'Bank' | null
  >(null);
  const [withdrawBankName, setWithdrawBankName] = useState('');
  const [withdrawAccountName, setWithdrawAccountName] = useState('');
  const [withdrawAccountNumber, setWithdrawAccountNumber] = useState('');
  const [savingPayout, setSavingPayout] = useState(false);
  const [withdrawingCoins, setWithdrawingCoins] = useState(false);

  // Report state
  const [reportCategory, setReportCategory] = useState('Masalah teknis / bug');
  const [reportMessage, setReportMessage] = useState('');

  // Shared UI feedback
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [cacheInfo, setCacheInfo] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setPage('menu');
    setHistory([]);
    setDisplayName(user.displayName);
    setUsername(user.username);
    setBio(user.bio);
    setSettings(user.settings ?? DEFAULT_SETTINGS);
    setCoinBalance(user.coinBalance ?? 0);
    setApprovedTopUpCoins(user.approvedTopUpCoins ?? 0);
    setGiftEarningsCoins(user.giftEarningsCoins ?? 0);
    setError(null);
    setFeedback(null);
    setCacheInfo(null);
  }, [isOpen, user]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !authToken) return;
    if (page === 'account') {
      void fetch('/api/users/me/account', {
        credentials: 'include',
        headers: { Authorization: `Bearer ${authToken}` },
      })
        .then((r) => r.json())
        .then((data: { email?: string; user?: PublicUser }) => {
          if (data.email) setEmail(data.email);
          if (data.user) {
            setDisplayName(data.user.displayName);
            setUsername(data.user.username);
            setBio(data.user.bio);
          }
        })
        .catch(() => {});
    }
    if (
      page === 'menu' ||
      page === 'creator' ||
      page === 'wallet' ||
      page === 'topup' ||
      page === 'content-earnings' ||
      page === 'wallet-withdraw'
    ) {
      if (page !== 'menu') {
        setWalletLoading(true);
      }
      void fetch('/api/users/me/wallet', {
        credentials: 'include',
        headers: { Authorization: `Bearer ${authToken}` },
      })
        .then((r) => r.json())
        .then(
          (data: {
            coinBalance?: number;
            approvedTopUpCoins?: number;
            giftEarningsCoins?: number;
            coinToIdrRate?: number;
            minWithdrawalCoins?: number;
            transactions?: CoinTransaction[];
            packages?: CoinPackage[];
            topUpRequests?: TopUpRequest[];
            coinWithdrawals?: WithdrawalRequest[];
            qrisSettings?: QrisSettings;
          }) => {
            setCoinBalance(data.coinBalance ?? 0);
            if (typeof data.approvedTopUpCoins === 'number') {
              setApprovedTopUpCoins(data.approvedTopUpCoins);
            }
            setGiftEarningsCoins(data.giftEarningsCoins ?? 0);
            if (typeof data.coinToIdrRate === 'number' && data.coinToIdrRate > 0) {
              setCoinToIdrRate(data.coinToIdrRate);
            }
            if (typeof data.minWithdrawalCoins === 'number' && data.minWithdrawalCoins > 0) {
              setMinWithdrawalCoins(data.minWithdrawalCoins);
            }
            setTransactions(data.transactions ?? []);
            setPackages(data.packages ?? []);
            setTopUpRequests(data.topUpRequests ?? []);
            setCoinWithdrawals(data.coinWithdrawals ?? []);
            if (data.qrisSettings) {
              setQrisSettings(data.qrisSettings);
            }
          }
        )
        .catch(() => {})
        .finally(() => setWalletLoading(false));
    }
    if (page === 'wallet-qris') {
      setQrisLoading(true);
      void fetch('/api/wallet/qris', {
        credentials: 'include',
        headers: { Authorization: `Bearer ${authToken}` },
      })
        .then((r) => r.json())
        .then((data: { qrisSettings?: QrisSettings }) => {
          if (data.qrisSettings) {
            setQrisSettings(data.qrisSettings);
          }
        })
        .catch(() => {})
        .finally(() => setQrisLoading(false));
    }
  }, [isOpen, page, authToken]);

  if (!isOpen) return null;

  const profileUrl = `${window.location.origin}/?creator=${encodeURIComponent(user.username)}`;
  const videoPosts = posts.filter((p) => p.kind === 'video');
  const livePosts = posts.filter((p) => p.kind !== 'video');
  const totalViews = posts.reduce((sum, p) => sum + p.viewersCount, 0);
  const totalGifts = posts.reduce((sum, p) => sum + p.giftsCoins, 0);

  function goTo(next: MenuPage) {
    setError(null);
    setFeedback(null);
    setHistory((prev) => [...prev, page]);
    setPage(next);
  }

  function goBack() {
    setError(null);
    setFeedback(null);
    setHistory((prev) => {
      if (prev.length === 0) {
        onClose();
        return prev;
      }
      const next = prev[prev.length - 1];
      setPage(next);
      return prev.slice(0, -1);
    });
  }

  async function patchSettings(partial: Partial<UserSettings>) {
    if (!authToken) return;
    const optimistic: UserSettings = {
      ...settings,
      ...partial,
      notifications: {
        ...settings.notifications,
        ...(partial.notifications ?? {}),
      },
    };
    setSettings(optimistic);
    setSavingSettings(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/users/me/settings', {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(optimistic),
      });
      const data = (await res.json()) as { user?: PublicUser; settings?: UserSettings; error?: string };
      if (!res.ok || !data.user) {
        setError(data.error || 'Gagal menyimpan pengaturan.');
        return;
      }
      if (data.settings) setSettings(data.settings);
      onUserUpdated(data.user);
      setFeedback('Pengaturan tersimpan.');
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveAccount(e: FormEvent) {
    e.preventDefault();
    if (!authToken) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ displayName, username, bio }),
      });
      const data = (await res.json()) as { user?: PublicUser; error?: string };
      if (!res.ok || !data.user) {
        setError(data.error || 'Gagal memperbarui informasi akun.');
        return;
      }
      onUserUpdated(data.user);
      setFeedback('Informasi akun berhasil diperbarui.');
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (!authToken) return;
    if (newPassword !== confirmPassword) {
      setError('Konfirmasi kata sandi baru tidak sama.');
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/users/me/password', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setError(data.error || 'Gagal mengubah kata sandi.');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback('Kata sandi berhasil diperbarui.');
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAccount(e: FormEvent) {
    e.preventDefault();
    if (!authToken) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/users/me', {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ password: deletePassword }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setError(data.error || 'Gagal menghapus akun.');
        return;
      }
      onClose();
      onLogout();
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTopUp(packageId: string) {
    if (!authToken) return;
    setToppingUpId(packageId);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/users/me/wallet/topup', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          packageId,
          paymentMethod: 'QRIS',
          paymentNote: paymentNote.trim(),
        }),
      });
      const data = (await res.json()) as {
        user?: PublicUser;
        coinBalance?: number;
        request?: TopUpRequest;
        topUpRequests?: TopUpRequest[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Gagal mengirim pengajuan isi ulang koin.');
        return;
      }
      if (typeof data.coinBalance === 'number') {
        setCoinBalance(data.coinBalance);
      }
      if (data.topUpRequests) {
        setTopUpRequests(data.topUpRequests);
      } else if (data.request) {
        setTopUpRequests((prev) => [data.request!, ...prev]);
      }
      if (data.user) {
        onUserUpdated(data.user);
      }
      setSelectedPackage(null);
      setPaymentNote('');
      setHistory([]);
      setPage('wallet');
      setFeedback('Pengajuan pembayaran QRIS terkirim. Menunggu verifikasi admin.');
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setToppingUpId(null);
    }
  }

  async function handleSavePayoutAccount(e: FormEvent) {
    e.preventDefault();
    if (!authToken) return;
    setError(null);
    setFeedback(null);

    if (!selectedWithdrawMethod) {
      setError('Pilih metode pembayaran PayPal, DANA, atau Bank terlebih dahulu.');
      return;
    }
    if (selectedWithdrawMethod === 'Bank' && withdrawBankName.trim().length < 2) {
      setError('Masukkan nama bank (contoh: BCA, BRI, BNI, Mandiri).');
      return;
    }
    if (withdrawAccountName.trim().length < 2) {
      setError(
        selectedWithdrawMethod === 'Bank'
          ? 'Masukkan nama pemilik rekening.'
          : 'Masukkan nama penerima.'
      );
      return;
    }
    if (selectedWithdrawMethod === 'PayPal') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(withdrawAccountNumber.trim())) {
        setError('Masukkan alamat email PayPal yang valid.');
        return;
      }
    } else if (withdrawAccountNumber.trim().length < 6) {
      setError(
        selectedWithdrawMethod === 'DANA'
          ? 'Masukkan nomor DANA yang valid.'
          : 'Masukkan nomor rekening bank yang valid.'
      );
      return;
    }

    setSavingPayout(true);
    try {
      const res = await fetch('/api/users/me/payout-account', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          method: selectedWithdrawMethod,
          ...(selectedWithdrawMethod === 'Bank' ? { bankName: withdrawBankName.trim() } : {}),
          accountName: withdrawAccountName.trim(),
          accountNumber: withdrawAccountNumber.trim(),
        }),
      });
      const data = (await res.json()) as {
        user?: PublicUser;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Gagal menyimpan metode pembayaran.');
        return;
      }
      if (data.user) {
        onUserUpdated(data.user);
      }
      const savedLabel =
        selectedWithdrawMethod === 'Bank'
          ? withdrawBankName.trim()
          : selectedWithdrawMethod;
      setSelectedWithdrawMethod(null);
      setWithdrawBankName('');
      setWithdrawAccountName('');
      setWithdrawAccountNumber('');
      setFeedback(
        `Metode pembayaran ${savedLabel} berhasil disimpan secara permanen dan tidak dapat diubah lagi.`
      );
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setSavingPayout(false);
    }
  }

  async function handleQuickWithdrawAll() {
    if (!authToken || withdrawingCoins) return;
    setError(null);
    setFeedback(null);

    const usdToIdrRate = 16000;
    const rateIdr = coinToIdrRate > 0 ? coinToIdrRate : 200;
    const minUsd = (minWithdrawalCoins * rateIdr) / usdToIdrRate;
    const minUsdLabel = minUsd.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

    if (coinBalance < minWithdrawalCoins) {
      setError(
        `Minimal penarikan $${minUsdLabel} (Rp${(minWithdrawalCoins * rateIdr).toLocaleString('id-ID')}).`
      );
      return;
    }

    const savedPayout =
      user.payoutAccount && user.payoutAccount.method && user.payoutAccount.accountNumber
        ? user.payoutAccount
        : null;
    if (!savedPayout) {
      setError('Pilih dan simpan metode pembayaran (PayPal, DANA, atau Bank) terlebih dahulu.');
      return;
    }

    const requestedCoins = Math.floor(coinBalance);
    const savedMethodLabel =
      savedPayout.method === 'Bank' || savedPayout.method === 'Transfer Bank'
        ? savedPayout.bankName?.trim() || 'Bank'
        : savedPayout.method;

    setWithdrawingCoins(true);
    try {
      const res = await fetch('/api/users/me/wallet/withdraw', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          coins: requestedCoins,
        }),
      });
      const data = (await res.json()) as {
        user?: PublicUser;
        coinBalance?: number;
        coinWithdrawals?: WithdrawalRequest[];
        transactions?: CoinTransaction[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Gagal mengajukan penarikan saldo.');
        return;
      }
      if (typeof data.coinBalance === 'number') {
        setCoinBalance(data.coinBalance);
      }
      if (data.coinWithdrawals) {
        setCoinWithdrawals(data.coinWithdrawals);
      }
      if (data.transactions) {
        setTransactions(data.transactions);
      }
      if (data.user) {
        onUserUpdated(data.user);
      }
      const submittedUsd = ((requestedCoins * rateIdr) / usdToIdrRate).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      setFeedback(
        `Pengajuan penarikan $${submittedUsd} (Rp${(requestedCoins * rateIdr).toLocaleString('id-ID')}) ke ${savedMethodLabel} berhasil dikirim. Menunggu konfirmasi admin.`
      );
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setWithdrawingCoins(false);
    }
  }

  async function handleSubmitReport(e: FormEvent) {
    e.preventDefault();
    if (!authToken) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/support/reports', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ category: reportCategory, message: reportMessage }),
      });
      const data = (await res.json()) as { ok?: boolean; reportId?: string; error?: string };
      if (!res.ok) {
        setError(data.error || 'Gagal mengirim laporan.');
        return;
      }
      setReportMessage('');
      setFeedback(`Laporan terkirim (#${data.reportId ?? 'ok'}). Terima kasih atas masukan Anda.`);
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyProfileLink() {
    try {
      await navigator.clipboard.writeText(profileUrl);
    } catch {
      // Ignore clipboard failure
    }
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2000);
  }

  async function handleNativeShare() {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${user.displayName} (@${user.username}) di KlipLive`,
          url: profileUrl,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopyProfileLink();
  }

  function handleClearCache() {
    try {
      window.localStorage.removeItem('kliplive_ui_nav');
      setCacheInfo('Cache tampilan lokal berhasil dibersihkan.');
    } catch {
      setCacheInfo('Tidak ada cache yang perlu dibersihkan.');
    }
  }

  const pageTitles: Record<MenuPage, string> = {
    menu: 'Menu Profil',
    creator: 'Monetisasi',
    'content-earnings': 'Pendapatan konten',
    topup: 'Top Up',
    wallet: 'Koin',
    'wallet-withdraw': 'Tarik Koin',
    'wallet-qris': 'Pembayaran QRIS',
    qr: 'Kode QR saya',
    settings: 'Pengaturan dan privasi',
    account: 'Informasi akun',
    password: 'Kata sandi',
    delete: 'Hapus akun',
    privacy: 'Privasi',
    notifications: 'Notifikasi',
    preferences: 'Bahasa & Preferensi',
    report: 'Laporkan masalah',
    help: 'Pusat bantuan',
    terms: 'Ketentuan & Kebijakan',
  };

  // TikTok-style Right-Side Slide-Over Drawer for initial 3-dots menu
  if (page === 'menu') {
    return (
      <div
        className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex justify-end animate-fade-in"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label="Menu profil"
      >
        <aside
          className="h-full w-[min(82vw,340px)] bg-[#13151C] border-l border-white/[0.08] shadow-2xl flex flex-col animate-slide-in-right pt-[env(safe-area-inset-top)] pb-[max(1rem,env(safe-area-inset-bottom))]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="shrink-0 h-14 px-4 flex items-center justify-between gap-3 border-b border-white/[0.08]">
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar
                name={user.displayName}
                color={user.avatarColor}
                src={user.avatarUrl}
                size="sm"
              />
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-white truncate">
                  {user.displayName}
                </p>
                <p className="text-[11px] text-zinc-400 truncate">@{user.username}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup menu"
              className="w-8 h-8 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-zinc-400 hover:text-white shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="flex-1 min-h-0 overflow-y-auto live-scroll py-2">
            <div className="px-4 pt-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Menu Utama
            </div>
            <div className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left select-none">
              <Coins className="w-5 h-5 text-amber-500 shrink-0" />
              <span className="flex-1 text-[15px] font-medium text-white">Koin</span>
              <span className="text-xs font-mono font-bold tabular-nums text-amber-400">
                {approvedTopUpCoins.toLocaleString('id-ID')}
              </span>
            </div>

            <button
              type="button"
              onClick={() => goTo('creator')}
              className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
            >
              <BadgeDollarSign className="w-5 h-5 text-emerald-400 shrink-0" />
              <span className="flex-1 text-[15px] font-medium text-white">Monetisasi</span>
              <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => goTo('content-earnings')}
              className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
            >
              <Video className="w-5 h-5 text-zinc-100 shrink-0" />
              <span className="flex-1 text-[15px] font-medium text-white">
                Pendapatan konten
              </span>
              <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => goTo('topup')}
              className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-amber-500/15 active:bg-amber-500/25 transition-colors cursor-pointer"
            >
              <Wallet className="w-5 h-5 text-amber-400 shrink-0" />
              <span className="flex-1 text-[15px] font-semibold text-amber-200">Top Up</span>
              <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
            </button>

            <div className="my-2 mx-4 border-t border-white/[0.08]" />

            <button
              type="button"
              onClick={() => goTo('settings')}
              className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
            >
              <Settings className="w-5 h-5 text-zinc-100 shrink-0" />
              <span className="flex-1 text-[15px] font-medium text-white">
                Pengaturan dan privasi
              </span>
              <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
            </button>

            <div className="my-2 mx-4 border-t border-white/[0.08]" />

            <button
              type="button"
              onClick={() => goTo('help')}
              className="w-full px-4 py-3 flex items-center gap-3.5 text-left hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer"
            >
              <HelpCircle className="w-5 h-5 text-zinc-400 shrink-0" />
              <span className="flex-1 text-[14px] font-medium text-zinc-100">Pusat bantuan</span>
              <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
            </button>
          </nav>

          <div className="shrink-0 pt-2 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={() => {
                onClose();
                onLogout();
              }}
              className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-rose-500/15 active:bg-rose-500/25 transition-colors cursor-pointer"
            >
              <LogOut className="w-5 h-5 text-[#FF3358] shrink-0" />
              <span className="flex-1 text-[15px] font-semibold text-[#FF3358]">Keluar</span>
            </button>
          </div>
        </aside>
      </div>
    );
  }

  // Full TikTok-style Sub-Page View
  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B0C10] flex flex-col animate-slide-in-right"
      role="dialog"
      aria-modal="true"
      aria-label={pageTitles[page]}
    >
      {isOpen &&
        history.map((_, idx) => (
          <BackButtonLayer
            key={idx}
            layerKey={`menu-sub-${idx}`}
            onBack={goBack}
          />
        ))}
      {/* Top App Bar */}
      <header className="shrink-0 h-12 px-2 pt-[env(safe-area-inset-top)] border-b border-white/[0.08] bg-[#13151C] flex items-center justify-between">
        <button
          type="button"
          onClick={goBack}
          aria-label="Kembali"
          className="w-10 h-10 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-white cursor-pointer"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>
        <h2 className="font-display text-[15px] font-bold text-white truncate">
          {pageTitles[page]}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup"
          className="w-10 h-10 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto live-scroll">
        <div className="max-w-xl mx-auto px-4 py-5 space-y-5 pb-[max(2rem,env(safe-area-inset-bottom))]">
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

          {/* PAGE: Monetisasi */}
          {page === 'creator' && (() => {
            const totalEarnedCoins = Math.max(giftEarningsCoins, totalGifts);
            const estimatedIdr = totalEarnedCoins * coinToIdrRate;
            const estimatedUsd = estimatedIdr / 16000;
            const formattedUsd = estimatedUsd.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            });
            const nowDate = new Date();
            const curYear = nowDate.getFullYear();
            const curMonth = nowDate.getMonth();
            const monthlyEarnedCoins = transactions.reduce((sum, tx) => {
              if (tx.type !== 'gift_received') return sum;
              const d = new Date(tx.createdAt);
              if (d.getFullYear() === curYear && d.getMonth() === curMonth) {
                return sum + Math.max(0, Number(tx.coins) || 0);
              }
              return sum;
            }, 0);
            const monthlyEarnedUsd = (monthlyEarnedCoins * coinToIdrRate) / 16000;
            const formattedMonthlyUsd = monthlyEarnedUsd.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            });
            const followers = Number(user.followersCount) || 0;
            const m = user.monetization ?? {
              video: false,
              ads: false,
              subscription: false,
              live: false,
              allContent: false,
            };

            const videoEligible = followers >= MIN_FOLLOWERS_FOR_VIDEO_MONETIZATION || Boolean(m.video);
            const videoProgressPct = Math.min(
              100,
              Math.round((followers / MIN_FOLLOWERS_FOR_VIDEO_MONETIZATION) * 100)
            );
            const adsEligible = Boolean(m.ads);
            const subscriptionEligible = Boolean(m.subscription);
            const liveEligible = Boolean(m.live);
            const allContentEligible = Boolean(m.allContent);

            const activeProgramsCount = [
              videoEligible,
              adsEligible,
              subscriptionEligible,
              liveEligible,
              allContentEligible,
            ].filter(Boolean).length;

            const invitePrograms = [
              {
                key: 'ads',
                title: 'Fitur Iklan',
                desc: 'Dapatkan bagi hasil dari iklan yang tayang pada konten Anda.',
                eligible: adsEligible,
                iconBg: 'bg-sky-500/15 text-sky-400',
                Icon: Megaphone,
              },
              {
                key: 'subscription',
                title: 'Fitur Langganan',
                desc: 'Aktifkan akses berlangganan berbayar untuk penggemar setia.',
                eligible: subscriptionEligible,
                iconBg: 'bg-amber-500/10 text-amber-400',
                Icon: Crown,
              },
              {
                key: 'live',
                title: 'Fitur LIVE',
                desc: 'Monetisasi siaran langsung, Live Lock, dan hadiah eksklusif.',
                eligible: liveEligible,
                iconBg: 'bg-rose-500/15 text-[#FF3358]',
                Icon: Radio,
              },
              {
                key: 'allContent',
                title: 'Fitur Monetisasi Semua Konten',
                desc: 'Aktifkan monetisasi penuh di seluruh video, foto, dan siaran Anda.',
                eligible: allContentEligible,
                iconBg: 'bg-violet-50 text-violet-600',
                Icon: Sparkles,
              },
            ] as const;

            return (
              <>
                {/* Hero Earnings Card */}
                <div className="p-5 rounded-2xl bg-gradient-to-br from-emerald-500/12 via-[#13151C] to-[#13151C] border border-emerald-400/25 shadow-sm space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-zinc-400">
                        Total pendapatan monetisasi
                      </p>
                      <p className="mt-1 font-display text-3xl font-extrabold text-white tabular-nums flex items-center gap-1">
                        <DollarSign className="w-7 h-7 text-emerald-400 shrink-0 -ml-1" />
                        <span>{formattedUsd}</span>
                      </p>
                      <p className="mt-1 text-xs font-semibold text-emerald-300 tabular-nums">
                        Estimasi ≈ Rp{estimatedIdr.toLocaleString('id-ID')}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                        activeProgramsCount > 0
                          ? 'bg-emerald-500/20 text-emerald-200'
                          : 'bg-[#1A1D26] text-zinc-400'
                      }`}
                    >
                      <BadgeDollarSign className="w-3.5 h-3.5" />
                      <span>{activeProgramsCount}/5 Aktif</span>
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-emerald-400/20">
                    <div className="rounded-xl bg-[#13151C] border border-white/[0.08] px-3 py-2.5">
                      <p className="text-[11px] text-zinc-400">Pendapatan bulan ini</p>
                      <p className="mt-0.5 font-mono text-sm font-bold text-emerald-300 tabular-nums">
                        ${formattedMonthlyUsd}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#13151C] border border-white/[0.08] px-3 py-2.5">
                      <p className="text-[11px] text-zinc-400">Total pendapatan</p>
                      <p className="mt-0.5 font-mono text-sm font-bold text-white tabular-nums">
                        ${formattedUsd}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => goTo('wallet-withdraw')}
                      className="h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <ArrowUpRight className="w-4 h-4" />
                      <span>Cairkan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => goTo('content-earnings')}
                      className="h-10 rounded-xl bg-[#13151C] hover:bg-white/[0.05] border border-white/[0.08] text-xs font-bold text-zinc-100 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <BarChart3 className="w-4 h-4" />
                      <span>Rincian Pendapatan</span>
                    </button>
                  </div>
                </div>

                {/* Program Monetisasi & Status Kelayakan */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Program Monetisasi
                    </h3>
                    <span className="text-[11px] font-medium text-zinc-400 tabular-nums">
                      {activeProgramsCount} dari 5 terpenuhi
                    </span>
                  </div>

                  <div className="rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm divide-y divide-white/[0.06]">
                    {/* 1. Fitur Video — 1.000 pengikut */}
                    <div className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0">
                            <Clapperboard className="w-4.5 h-4.5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white">
                              Fitur Video
                            </p>
                            <p className="mt-0.5 text-xs text-zinc-400 leading-snug">
                              {videoEligible
                                ? followers >= MIN_FOLLOWERS_FOR_VIDEO_MONETIZATION
                                  ? 'Syarat 1.000 pengikut sudah terpenuhi. Fitur video aktif.'
                                  : 'Diaktifkan melalui undangan admin.'
                                : `Bisa diaktifkan setelah ${MIN_FOLLOWERS_FOR_VIDEO_MONETIZATION.toLocaleString('id-ID')} pengikut.`}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                            videoEligible
                              ? 'bg-emerald-500/10 text-emerald-300'
                              : 'bg-amber-500/10 text-amber-300'
                          }`}
                        >
                          {videoEligible ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <Lock className="w-3 h-3" />
                          )}
                          <span>
                            {videoEligible
                              ? 'Aktif'
                              : `${followers.toLocaleString('id-ID')}/${MIN_FOLLOWERS_FOR_VIDEO_MONETIZATION.toLocaleString('id-ID')}`}
                          </span>
                        </span>
                      </div>
                      {!videoEligible && (
                        <div className="space-y-1">
                          <div className="h-1.5 rounded-full bg-[#1A1D26] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-emerald-500 transition-all"
                              style={{ width: `${videoProgressPct}%` }}
                            />
                          </div>
                          <p className="text-[11px] text-zinc-500 tabular-nums">
                            {followers.toLocaleString('id-ID')} dari{' '}
                            {MIN_FOLLOWERS_FOR_VIDEO_MONETIZATION.toLocaleString('id-ID')} pengikut ({videoProgressPct}%)
                          </p>
                        </div>
                      )}
                    </div>

                    {/* 2–5. Fitur Khusus Undangan dari Admin */}
                    {invitePrograms.map(({ key, title, desc, eligible, iconBg, Icon }) => (
                      <div key={key} className="p-4 flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconBg}`}
                          >
                            <Icon className="w-4.5 h-4.5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white">{title}</p>
                            <p className="mt-0.5 text-xs text-zinc-400 leading-snug">
                              {eligible ? desc : 'Khusus undangan dari admin.'}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                            eligible
                              ? 'bg-emerald-500/10 text-emerald-300'
                              : 'bg-[#1A1D26] text-zinc-400'
                          }`}
                        >
                          {eligible ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <Lock className="w-3 h-3" />
                          )}
                          <span>{eligible ? 'Aktif' : 'Undangan Admin'}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Performa Konten */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Performa Konten
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm">
                      <p className="text-xs text-zinc-400">Video diposting</p>
                      <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                        {videoPosts.length}
                      </p>
                    </div>
                    <div className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm">
                      <p className="text-xs text-zinc-400">Total suka</p>
                      <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                        {totalLikes.toLocaleString('id-ID')}
                      </p>
                    </div>
                    <div className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm">
                      <p className="text-xs text-zinc-400">Total tayangan</p>
                      <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                        {totalViews.toLocaleString('id-ID')}
                      </p>
                    </div>
                    <div className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm">
                      <p className="text-xs text-zinc-400">Hadiah diterima</p>
                      <p className="mt-1 font-display text-2xl font-bold text-amber-400 tabular-nums">
                        {totalGifts.toLocaleString('id-ID')} koin
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenCreate('video');
                    }}
                    className="h-11 rounded-xl bg-[#13151C] hover:bg-white/[0.08] border border-white/[0.08] shadow-sm text-sm font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Unggah Video</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenCreate('live');
                    }}
                    className="h-11 rounded-xl bg-[#FF3358] hover:bg-[#E6274A] text-sm font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Radio className="w-4 h-4" />
                    <span>Mulai LIVE</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Konten terbaru Anda ({posts.length})
                  </h3>
                  {posts.length === 0 ? (
                    <p className="p-6 text-center text-xs text-zinc-400 rounded-2xl bg-[#13151C] border border-white/[0.08]">
                      Belum ada konten yang diposting.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {posts.slice(0, 12).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectPost(item.id);
                          }}
                          className="w-full p-3 rounded-xl bg-[#13151C] hover:bg-white/[0.05] border border-white/[0.08] shadow-sm flex items-center gap-3 text-left cursor-pointer"
                        >
                          <div className="w-10 h-10 rounded-lg bg-rose-500/15 flex items-center justify-center text-[#FF3358] shrink-0">
                            {item.kind === 'video' ? (
                              <Video className="w-5 h-5" />
                            ) : (
                              <Radio className="w-5 h-5" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-white truncate">
                              {item.title}
                            </p>
                            <p className="text-xs text-zinc-400 font-mono tabular-nums">
                              {item.likesCount} suka · {item.giftsCoins} koin · {item.category}
                            </p>
                          </div>
                          <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}
                  {livePosts.length > 0 && (
                    <p className="text-xs text-zinc-400">
                      Saat ini Anda memiliki {livePosts.length} siaran LIVE aktif.
                    </p>
                  )}
                </div>
              </>
            );
          })()}

          {/* PAGE: Pendapatan konten */}
          {page === 'content-earnings' && (
            <>
              {(() => {
                const videoGiftsCoins = videoPosts.reduce(
                  (sum, p) => sum + (p.giftsCoins ?? 0),
                  0
                );
                const liveGiftsCoins = Math.max(0, giftEarningsCoins - videoGiftsCoins);
                const totalEarnedCoins = Math.max(giftEarningsCoins, videoGiftsCoins);
                const toUsd = (coins: number) =>
                  ((coins * coinToIdrRate) / 16000).toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  });
                const liveIncomeTx = transactions.filter((tx) => tx.type === 'gift_received');

                return (
                  <>
                    <div className="p-5 rounded-2xl bg-gradient-to-br from-rose-500/12 via-[#13151C] to-[#13151C] border border-rose-400/30 shadow-sm space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-xs text-zinc-400">
                            Total pendapatan dolar (konten &amp; live)
                          </p>
                          <p className="mt-1 font-display text-3xl font-extrabold text-white tabular-nums flex items-center gap-1">
                            <DollarSign className="w-7 h-7 text-emerald-400 shrink-0 -ml-1" />
                            <span>{toUsd(totalEarnedCoins)}</span>
                          </p>
                          <p className="mt-1 text-xs font-semibold text-emerald-300 tabular-nums">
                            ≈ Rp{(totalEarnedCoins * coinToIdrRate).toLocaleString('id-ID')}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-[11px] text-zinc-400">Live aktif</p>
                          <p className="mt-0.5 font-mono text-base font-bold text-white tabular-nums">
                            {livePosts.length}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-rose-400/20">
                        <div className="rounded-xl bg-[#13151C]/80 border border-rose-400/20 px-3 py-2">
                          <p className="text-[11px] text-zinc-400">Dolar dari video</p>
                          <p className="mt-0.5 font-mono text-sm font-bold text-white tabular-nums">
                            +${toUsd(videoGiftsCoins)}
                          </p>
                        </div>
                        <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/20 px-3 py-2">
                          <p className="text-[11px] text-emerald-300">Dolar dari live</p>
                          <p className="mt-0.5 font-mono text-sm font-bold text-emerald-300 tabular-nums">
                            +${toUsd(liveGiftsCoins)}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-rose-400/20">
                        <div>
                          <p className="text-[11px] text-zinc-400">Video</p>
                          <p className="font-mono text-sm font-bold text-white tabular-nums">
                            {videoPosts.length}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-zinc-400">Tayangan</p>
                          <p className="font-mono text-sm font-bold text-white tabular-nums">
                            {videoPosts
                              .reduce((sum, p) => sum + (p.viewsCount ?? p.viewersCount ?? 0), 0)
                              .toLocaleString('id-ID')}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-zinc-400">Suka</p>
                          <p className="font-mono text-sm font-bold text-white tabular-nums">
                            {videoPosts
                              .reduce((sum, p) => sum + (p.likesCount ?? 0), 0)
                              .toLocaleString('id-ID')}
                          </p>
                        </div>
                      </div>
                      <p className="text-[11px] text-zinc-400">
                        Mencakup hadiah dari video unggahan, gift siaran live, dan tiket Live Lock.
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Performa video Anda
                      </h3>
                      {videoPosts.length === 0 ? (
                        <p className="p-6 text-center text-xs text-zinc-400 rounded-2xl bg-[#13151C] border border-white/[0.08]">
                          Belum ada video unggahan.
                        </p>
                      ) : (
                        <div className="rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm divide-y divide-white/[0.06]">
                          {videoPosts.map((vid) => (
                            <button
                              key={vid.id}
                              type="button"
                              onClick={() => {
                                onClose();
                                onSelectPost(vid.id);
                              }}
                              className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-white/[0.05] cursor-pointer"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-white truncate">
                                  {vid.title}
                                </p>
                                <p className="text-[11px] text-zinc-400 font-mono tabular-nums">
                                  {(vid.viewsCount ?? vid.viewersCount ?? 0).toLocaleString('id-ID')}{' '}
                                  tayangan · {(vid.likesCount ?? 0).toLocaleString('id-ID')} suka
                                </p>
                              </div>
                              <span className="text-xs font-mono font-bold tabular-nums text-amber-400 shrink-0">
                                +{(vid.giftsCoins ?? 0).toLocaleString('id-ID')}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Riwayat pendapatan koin &amp; live
                      </h3>
                      {walletLoading ? (
                        <p className="py-6 text-center text-xs text-zinc-400">Memuat riwayat...</p>
                      ) : liveIncomeTx.length === 0 ? (
                        <p className="p-6 text-center text-xs text-zinc-400 rounded-2xl bg-[#13151C] border border-white/[0.08]">
                          Belum ada pendapatan koin dari hadiah atau siaran live.
                        </p>
                      ) : (
                        <div className="rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm divide-y divide-white/[0.06]">
                          {liveIncomeTx.map((tx) => (
                            <div
                              key={tx.id}
                              className="px-4 py-3 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-sm text-white truncate">{tx.label}</p>
                                <p className="text-[11px] text-zinc-400">
                                  {formatDateTimeId(tx.createdAt)}
                                </p>
                              </div>
                              <span className="text-xs font-mono font-bold tabular-nums shrink-0 text-emerald-400">
                                +{tx.coins.toLocaleString('id-ID')}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}
            </>
          )}

          {/* PAGE: Top Up */}
          {page === 'topup' && (
            <>
              <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/12 via-[#13151C] to-[#13151C] border border-amber-400/25 shadow-sm flex items-center justify-between">
                <div>
                  <p className="text-xs text-zinc-400">Koin Anda saat ini</p>
                  <p className="mt-1 font-display text-2xl font-extrabold text-white tabular-nums flex items-center gap-2">
                    <Coins className="w-6 h-6 text-amber-500" />
                    <span>{coinBalance.toLocaleString('id-ID')}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => goTo('wallet')}
                  className="text-xs font-semibold text-amber-300 hover:underline cursor-pointer"
                >
                  Lihat riwayat
                </button>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Pilih paket Top Up
                </h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Pilih paket koin di bawah untuk langsung menampilkan kode pembayaran QRIS.
                </p>
                {walletLoading ? (
                  <p className="py-6 text-center text-xs text-zinc-400">Memuat paket...</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    {packages.map((pkg) => (
                      <button
                        key={pkg.id}
                        type="button"
                        disabled={toppingUpId !== null}
                        onClick={() => {
                          setSelectedPackage(pkg);
                          setPaymentNote('');
                          goTo('wallet-qris');
                        }}
                        className="p-3.5 rounded-xl border text-left space-y-1 transition-all disabled:opacity-60 cursor-pointer bg-[#13151C] hover:bg-amber-500/10 active:scale-[0.99] border-white/[0.08] hover:border-amber-400 shadow-sm"
                      >
                        <div className="flex items-center gap-1.5 font-display font-bold text-white">
                          <Coins className="w-4 h-4 text-amber-500" />
                          <span>{pkg.coins.toLocaleString('id-ID')}</span>
                        </div>
                        <p className="text-xs font-medium text-zinc-400">{pkg.priceLabel}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {topUpRequests.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Status Pengajuan Top Up
                  </h3>
                  <div className="rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm divide-y divide-white/[0.06]">
                    {topUpRequests.map((req) => {
                      const statusLabel =
                        req.status === 'approved'
                          ? 'Disetujui'
                          : req.status === 'rejected'
                          ? 'Ditolak'
                          : 'Menunggu';
                      const statusClass =
                        req.status === 'approved'
                          ? 'text-emerald-300 bg-emerald-500/10 border-emerald-400/25'
                          : req.status === 'rejected'
                          ? 'text-rose-300 bg-rose-500/15 border-rose-400/30'
                          : 'text-amber-300 bg-amber-500/10 border-amber-400/25';
                      return (
                        <div key={req.id} className="px-4 py-3 space-y-1">
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-white truncate">
                                +{req.coins.toLocaleString('id-ID')} koin · {req.paymentMethod}
                              </p>
                              <p className="text-[11px] text-zinc-400">
                                {req.priceLabel} · {formatDateTimeId(req.createdAt)}
                              </p>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 ${statusClass}`}
                            >
                              {statusLabel}
                            </span>
                          </div>
                          {req.adminNote && (
                            <p className="text-[11px] text-zinc-400">
                              Catatan admin: {req.adminNote}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}

          {/* PAGE: Koin */}
          {page === 'wallet' && (
            <>
              <div className="p-5 rounded-2xl bg-gradient-to-br from-amber-500/12 via-[#13151C] to-[#13151C] border border-amber-400/25 shadow-sm space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-zinc-400">Koin Anda</p>
                    <p className="mt-1 font-display text-3xl font-extrabold text-white tabular-nums flex items-center gap-2">
                      <Coins className="w-7 h-7 text-amber-500" />
                      <span>{coinBalance.toLocaleString('id-ID')}</span>
                    </p>
                    <p className="mt-1 text-xs font-semibold text-emerald-300 tabular-nums">
                      ≈ Rp{(coinBalance * coinToIdrRate).toLocaleString('id-ID')}
                      <span className="ml-1.5 font-normal text-zinc-400">
                        (100 koin = Rp{(100 * coinToIdrRate).toLocaleString('id-ID')})
                      </span>
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        goTo('wallet-withdraw');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white text-sm font-semibold shadow-sm transition-all cursor-pointer"
                    >
                      <span>Tarik</span>
                      <ArrowUpRight className="w-4 h-4" />
                    </button>
                    <p className="mt-1.5 text-[11px] text-zinc-400">
                      E-Wallet &amp; Bank
                    </p>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* PAGE: Tarik Koin (tampilan dolar, 100 koin = Rp20.000) */}
          {page === 'wallet-withdraw' && (() => {
            const paymentMethods = [
              { id: 'PayPal', label: 'PayPal', logo: '/assets/payment-logos/paypal.svg' },
              { id: 'DANA', label: 'DANA', logo: '/assets/payment-logos/dana.svg' },
              { id: 'Bank', label: 'Bank', logo: '/assets/payment-logos/bank.svg' },
            ] as const;
            const savedPayout =
              user.payoutAccount && user.payoutAccount.method && user.payoutAccount.accountNumber
                ? user.payoutAccount
                : null;
            const savedLogo = savedPayout
              ? savedPayout.method === 'PayPal'
                ? '/assets/payment-logos/paypal.svg'
                : savedPayout.method === 'DANA'
                ? '/assets/payment-logos/dana.svg'
                : savedPayout.method === 'Bank' || savedPayout.method === 'Transfer Bank'
                ? '/assets/payment-logos/bank.svg'
                : null
              : null;
            const savedMethodLabel = savedPayout
              ? savedPayout.method === 'Bank' || savedPayout.method === 'Transfer Bank'
                ? savedPayout.bankName?.trim() || 'Bank'
                : savedPayout.method
              : '';
            const savedNumberLabel = savedPayout
              ? savedPayout.method === 'PayPal'
                ? 'Email PayPal'
                : savedPayout.method === 'Bank' || savedPayout.method === 'Transfer Bank'
                ? 'No. Rekening'
                : `Nomor ${savedPayout.method}`
              : '';
            const usdToIdrRate = 16000;
            const rateIdr = coinToIdrRate > 0 ? coinToIdrRate : 200;
            const coinsToUsd = (coins: number) => (coins * rateIdr) / usdToIdrRate;
            const formatUsd = (val: number) =>
              val.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              });
            const availableUsd = coinsToUsd(coinBalance);
            const minUsd = coinsToUsd(minWithdrawalCoins);

            return (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-500/12 via-[#13151C] to-[#13151C] border border-emerald-400/25 shadow-sm flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-zinc-400">Saldo dolar tersedia</p>
                    <p className="mt-1 font-display text-2xl font-extrabold text-white tabular-nums flex items-center gap-1">
                      <DollarSign className="w-6 h-6 text-emerald-400 shrink-0 -ml-1" />
                      <span>{formatUsd(availableUsd)}</span>
                    </p>
                    <p className="mt-0.5 text-xs font-semibold text-emerald-300 tabular-nums">
                      ≈ Rp{(coinBalance * rateIdr).toLocaleString('id-ID')}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <button
                      type="button"
                      onClick={handleQuickWithdrawAll}
                      disabled={withdrawingCoins}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-white/[0.08] disabled:text-zinc-500 active:scale-[0.98] text-white text-sm font-semibold shadow-sm transition-all cursor-pointer disabled:cursor-not-allowed"
                    >
                      <span>{withdrawingCoins ? 'Mengajukan...' : 'Tarik'}</span>
                      {!withdrawingCoins && <ArrowUpRight className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {!savedPayout ? (
                  <form onSubmit={handleSavePayoutAccount} className="space-y-4">
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Pilih tujuan penarikan
                      </h3>
                      <p className="text-xs text-zinc-400">
                        Pilih salah satu metode di bawah untuk mengisi detail akun penarikan Anda.
                      </p>
                      <div className="grid grid-cols-3 gap-2.5">
                        {paymentMethods.map((pm) => {
                          const active = selectedWithdrawMethod === pm.id;
                          return (
                            <button
                              key={pm.id}
                              type="button"
                              onClick={() => {
                                setError(null);
                                if (selectedWithdrawMethod !== pm.id) {
                                  setSelectedWithdrawMethod(pm.id);
                                  setWithdrawBankName('');
                                  setWithdrawAccountNumber('');
                                }
                              }}
                              className={`p-3 rounded-2xl border flex flex-col items-center justify-center gap-2 transition-all cursor-pointer ${
                                active
                                  ? 'bg-emerald-500/10 border-emerald-600 ring-2 ring-emerald-500/20 shadow-sm'
                                  : 'bg-[#13151C] border-white/[0.08] hover:border-white/[0.18]'
                              }`}
                            >
                              <div className="h-9 w-full flex items-center justify-center rounded-xl bg-white px-2">
                                <img
                                  src={pm.logo}
                                  alt={`Logo ${pm.label}`}
                                  className="max-h-7 w-full object-contain"
                                />
                              </div>
                              <span
                                className={`text-[11px] font-semibold ${
                                  active ? 'text-emerald-200' : 'text-zinc-400'
                                }`}
                              >
                                {pm.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {selectedWithdrawMethod && (
                      <div className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm space-y-3">
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
                          <span className="text-xs font-semibold text-zinc-100">
                            Detail Akun {selectedWithdrawMethod}
                          </span>
                          <img
                            src={
                              selectedWithdrawMethod === 'PayPal'
                                ? '/assets/payment-logos/paypal.svg'
                                : selectedWithdrawMethod === 'DANA'
                                ? '/assets/payment-logos/dana.svg'
                                : '/assets/payment-logos/bank.svg'
                            }
                            alt={`Logo ${selectedWithdrawMethod}`}
                            className="h-5 w-auto object-contain"
                          />
                        </div>

                        {selectedWithdrawMethod === 'Bank' && (
                          <div>
                            <label
                              htmlFor="coin-withdraw-bank"
                              className="block text-xs font-medium text-zinc-300 mb-1"
                            >
                              Nama Bank
                            </label>
                            <input
                              id="coin-withdraw-bank"
                              type="text"
                              maxLength={40}
                              value={withdrawBankName}
                              onChange={(e) => setWithdrawBankName(e.target.value)}
                              placeholder="Contoh: BCA, BRI, BNI, Mandiri"
                              className="w-full px-3.5 py-2.5 rounded-xl border border-white/[0.14] bg-[#13151C] text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                            />
                          </div>
                        )}

                        <div>
                          <label
                            htmlFor="coin-withdraw-name"
                            className="block text-xs font-medium text-zinc-300 mb-1"
                          >
                            {selectedWithdrawMethod === 'PayPal'
                              ? 'Nama penerima PayPal'
                              : selectedWithdrawMethod === 'DANA'
                              ? 'Nama penerima DANA'
                              : 'Nama pemilik rekening'}
                          </label>
                          <input
                            id="coin-withdraw-name"
                            type="text"
                            maxLength={60}
                            value={withdrawAccountName}
                            onChange={(e) => setWithdrawAccountName(e.target.value)}
                            placeholder={
                              selectedWithdrawMethod === 'PayPal'
                                ? 'Sesuai nama akun PayPal'
                                : selectedWithdrawMethod === 'DANA'
                                ? 'Sesuai nama akun DANA'
                                : 'Sesuai nama di buku rekening'
                            }
                            className="w-full px-3.5 py-2.5 rounded-xl border border-white/[0.14] bg-[#13151C] text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="coin-withdraw-number"
                            className="block text-xs font-medium text-zinc-300 mb-1"
                          >
                            {selectedWithdrawMethod === 'PayPal'
                              ? 'Email PayPal'
                              : selectedWithdrawMethod === 'DANA'
                              ? 'Nomor DANA'
                              : 'Nomor Rekening Bank'}
                          </label>
                          <input
                            id="coin-withdraw-number"
                            type={selectedWithdrawMethod === 'PayPal' ? 'email' : 'text'}
                            maxLength={selectedWithdrawMethod === 'PayPal' ? 100 : 25}
                            value={withdrawAccountNumber}
                            onChange={(e) => setWithdrawAccountNumber(e.target.value)}
                            placeholder={
                              selectedWithdrawMethod === 'PayPal'
                                ? 'Contoh: nama@email.com'
                                : selectedWithdrawMethod === 'DANA'
                                ? 'Contoh: 081234567890'
                                : 'Contoh: 1234567890'
                            }
                            className="w-full px-3.5 py-2.5 rounded-xl border border-white/[0.14] bg-[#13151C] text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                          />
                        </div>

                        <p className="flex items-start gap-2 text-[11px] leading-relaxed text-amber-200 bg-amber-500/10 border border-amber-400/25 rounded-xl px-3 py-2">
                          <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                          <span>
                            Setelah disimpan, metode pembayaran tidak dapat diubah atau diganti ke
                            metode lain. Pastikan data sudah benar.
                          </span>
                        </p>

                        <button
                          type="submit"
                          disabled={savingPayout}
                          className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-white/[0.08] disabled:text-zinc-500 text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:cursor-not-allowed"
                        >
                          {savingPayout
                            ? 'Menyimpan...'
                            : `Simpan Akun ${selectedWithdrawMethod}`}
                        </button>
                      </div>
                    )}
                  </form>
                ) : (
                  <div className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {savedLogo ? (
                          <div className="h-10 w-16 rounded-xl border border-white/15 bg-white flex items-center justify-center px-2 shrink-0">
                            <img
                              src={savedLogo}
                              alt={`Logo ${savedMethodLabel}`}
                              className="max-h-6 w-full object-contain"
                            />
                          </div>
                        ) : (
                          <div className="h-10 w-10 rounded-xl bg-emerald-500/10 border border-emerald-400/25 flex items-center justify-center text-emerald-300 shrink-0">
                            <Wallet className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs text-zinc-400">Tujuan penarikan</p>
                          <p className="text-sm font-bold text-white truncate">
                            {savedMethodLabel}
                          </p>
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1A1D26] text-zinc-400 text-[11px] font-semibold shrink-0">
                        <Lock className="w-3 h-3" />
                        <span>Tersimpan</span>
                      </span>
                    </div>
                    <div className="pt-2 border-t border-white/[0.06] grid grid-cols-1 gap-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-400">Nama penerima</span>
                        <span className="font-semibold text-zinc-100 truncate">
                          {savedPayout.accountName}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-400">{savedNumberLabel}</span>
                        <span className="font-semibold text-zinc-100 tabular-nums truncate">
                          {savedPayout.accountNumber}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {coinWithdrawals.length > 0 && (
                  <div className="space-y-2.5 pt-1">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Riwayat Penarikan
                    </h3>
                    <div className="rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm divide-y divide-white/[0.06]">
                      {coinWithdrawals.map((w) => {
                        const statusLabel =
                          w.status === 'approved'
                            ? 'Sukses'
                            : w.status === 'rejected'
                            ? 'Ditolak'
                            : 'Menunggu';
                        const statusClass =
                          w.status === 'approved'
                            ? 'text-emerald-300 bg-emerald-500/10 border-emerald-400/25'
                            : w.status === 'rejected'
                            ? 'text-rose-300 bg-rose-500/15 border-rose-400/30'
                            : 'text-amber-300 bg-amber-500/10 border-amber-400/25';
                        return (
                          <div key={w.id} className="px-4 py-3 space-y-1">
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-white truncate tabular-nums">
                                  ${formatUsd(coinsToUsd(w.coins ?? 0))} → Rp
                                  {w.amount.toLocaleString('id-ID')}
                                </p>
                                <p className="text-[11px] text-zinc-400 truncate">
                                  {w.method} · {w.accountNumber} · {formatDateTimeId(w.createdAt)}
                                </p>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 ${statusClass}`}
                              >
                                {statusLabel}
                              </span>
                            </div>
                            {w.adminNote && (
                              <p className="text-[11px] text-zinc-400">
                                Catatan admin: {w.adminNote}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* PAGE: Pembayaran QRIS */}
          {page === 'wallet-qris' && selectedPackage && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-400/25 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-medium text-amber-200">Paket dipilih</p>
                  <p className="mt-0.5 font-display text-lg font-bold text-white flex items-center gap-1.5">
                    <Coins className="w-5 h-5 text-amber-500" />
                    <span>{selectedPackage.coins.toLocaleString('id-ID')} Koin</span>
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] font-medium text-amber-200">Total bayar</p>
                  <p className="mt-0.5 font-display text-lg font-extrabold text-amber-300 tabular-nums">
                    {selectedPackage.priceLabel}
                  </p>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm flex flex-col items-center text-center space-y-3.5">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                    QRIS Pembayaran
                  </p>
                  <p className="mt-0.5 font-display text-base font-bold text-white">
                    {qrisSettings.merchantName}
                  </p>
                </div>

                {qrisLoading ? (
                  <div className="w-60 h-60 rounded-2xl bg-[#1A1D26] border border-white/[0.08] flex items-center justify-center">
                    <p className="text-xs text-zinc-400">Memuat gambar QRIS...</p>
                  </div>
                ) : qrisSettings.imageUrl ? (
                  <div className="space-y-2.5 flex flex-col items-center">
                    <div className="p-2.5 rounded-2xl bg-white border border-white/20 shadow-md">
                      <img
                        src={`${qrisSettings.imageUrl}?v=${qrisSettings.updatedAt}`}
                        alt="Kode QRIS Pembayaran"
                        className="w-60 h-60 sm:w-64 sm:h-64 object-contain rounded-lg"
                      />
                    </div>
                    <a
                      href={`${qrisSettings.imageUrl}?v=${qrisSettings.updatedAt}`}
                      download="qris-pembayaran.png"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1A1D26] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-semibold text-zinc-100 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Simpan Gambar QRIS</span>
                    </a>
                  </div>
                ) : (
                  <div className="w-full max-w-xs py-10 px-5 rounded-2xl bg-[#161922] border border-dashed border-white/[0.14] space-y-2">
                    <QrCode className="w-10 h-10 mx-auto text-zinc-500" />
                    <p className="text-sm font-semibold text-zinc-100">
                      Gambar QRIS belum tersedia
                    </p>
                    <p className="text-xs text-zinc-400">
                      Silakan coba beberapa saat lagi atau hubungi pengelola aplikasi.
                    </p>
                  </div>
                )}

                <p className="text-xs text-zinc-400 leading-relaxed max-w-sm">
                  {qrisSettings.instructions}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="qris-payment-note"
                    className="block text-xs font-semibold text-zinc-300"
                  >
                    Nama pengirim / catatan transfer (opsional)
                  </label>
                  <input
                    id="qris-payment-note"
                    type="text"
                    value={paymentNote}
                    onChange={(e) => setPaymentNote(e.target.value)}
                    maxLength={120}
                    placeholder="Contoh: Transfer a.n. Budi via DANA"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#1A1D26] border border-white/[0.08] text-sm text-white placeholder:text-zinc-500 focus:bg-[#1E222D] focus:outline-none focus:border-amber-500"
                  />
                </div>

                <button
                  type="button"
                  disabled={toppingUpId !== null}
                  onClick={() => void handleTopUp(selectedPackage.id)}
                  className="w-full h-11 rounded-xl bg-[#FF3358] hover:bg-[#E6274A] text-sm font-bold text-white transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {toppingUpId === selectedPackage.id
                    ? 'Mengirim pengajuan...'
                    : 'Saya Sudah Bayar • Ajukan Verifikasi'}
                </button>
                <button
                  type="button"
                  onClick={goBack}
                  className="w-full h-10 rounded-xl bg-[#1A1D26] hover:bg-white/[0.12] text-xs font-semibold text-zinc-300 transition-colors cursor-pointer"
                >
                  Pilih paket lain
                </button>
              </div>
            </div>
          )}

          {/* PAGE: Kode QR saya */}
          {page === 'qr' && (
            <div className="flex flex-col items-center text-center space-y-5 pt-4">
              <div className="p-6 rounded-3xl bg-[#13151C] border border-white/[0.08] shadow-sm flex flex-col items-center gap-4 w-full max-w-xs">
                <Avatar
                  name={user.displayName}
                  color={user.avatarColor}
                  src={user.avatarUrl}
                  size="lg"
                />
                <div>
                  <p className="font-display text-lg font-bold text-white">{user.displayName}</p>
                  <p className="text-xs text-zinc-400">@{user.username}</p>
                </div>
                <DeterministicQr value={profileUrl} />
                <p className="text-[11px] text-zinc-400 break-all">{profileUrl}</p>
              </div>
              <div className="w-full max-w-xs grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleCopyProfileLink()}
                  className="h-11 rounded-xl bg-[#13151C] hover:bg-white/[0.08] border border-white/[0.08] shadow-sm text-sm font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
                >
                  {copiedLink ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedLink ? 'Disalin' : 'Salin tautan'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="h-11 rounded-xl bg-[#FF3358] hover:bg-[#E6274A] text-sm font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Bagikan</span>
                </button>
              </div>
            </div>
          )}

          {/* PAGE: Pengaturan dan privasi (TikTok Hub) */}
          {page === 'settings' && (
            <div className="space-y-5">
              <div>
                <p className="px-1 pb-2 text-xs font-semibold text-zinc-400">Akun</p>
                <div className="rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm divide-y divide-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => goTo('account')}
                    className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-white/[0.05] cursor-pointer"
                  >
                    <UserCheck className="w-5 h-5 text-zinc-400" />
                    <span className="flex-1 text-sm font-medium text-white">Informasi akun</span>
                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => goTo('password')}
                    className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-white/[0.05] cursor-pointer"
                  >
                    <KeyRound className="w-5 h-5 text-zinc-400" />
                    <span className="flex-1 text-sm font-medium text-white">Kata sandi</span>
                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => goTo('privacy')}
                    className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-white/[0.05] cursor-pointer"
                  >
                    <Lock className="w-5 h-5 text-zinc-400" />
                    <span className="flex-1 text-sm font-medium text-white">Privasi</span>
                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => goTo('wallet')}
                    className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-white/[0.05] cursor-pointer"
                  >
                    <Coins className="w-5 h-5 text-zinc-400" />
                    <span className="flex-1 text-sm font-medium text-white">Koin</span>
                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                  </button>
                </div>
              </div>

              <div>
                <p className="px-1 pb-2 text-xs font-semibold text-zinc-400">Konten & Tampilan</p>
                <div className="rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm divide-y divide-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => goTo('notifications')}
                    className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-white/[0.05] cursor-pointer"
                  >
                    <Bell className="w-5 h-5 text-zinc-400" />
                    <span className="flex-1 text-sm font-medium text-white">Notifikasi</span>
                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => goTo('preferences')}
                    className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-white/[0.05] cursor-pointer"
                  >
                    <Globe className="w-5 h-5 text-zinc-400" />
                    <span className="flex-1 text-sm font-medium text-white">Bahasa & Kualitas</span>
                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => goTo('creator')}
                    className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-white/[0.05] cursor-pointer"
                  >
                    <BadgeDollarSign className="w-5 h-5 text-emerald-400" />
                    <span className="flex-1 text-sm font-medium text-white">Monetisasi</span>
                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                  </button>
                </div>
              </div>

              <div>
                <p className="px-1 pb-2 text-xs font-semibold text-zinc-400">Dukungan & Tentang</p>
                <div className="rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm divide-y divide-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => goTo('report')}
                    className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-white/[0.05] cursor-pointer"
                  >
                    <MessageSquareWarning className="w-5 h-5 text-zinc-400" />
                    <span className="flex-1 text-sm font-medium text-white">Laporkan masalah</span>
                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => goTo('help')}
                    className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-white/[0.05] cursor-pointer"
                  >
                    <HelpCircle className="w-5 h-5 text-zinc-400" />
                    <span className="flex-1 text-sm font-medium text-white">Pusat bantuan</span>
                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => goTo('terms')}
                    className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-white/[0.05] cursor-pointer"
                  >
                    <FileText className="w-5 h-5 text-zinc-400" />
                    <span className="flex-1 text-sm font-medium text-white">
                      Ketentuan dan kebijakan
                    </span>
                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                  </button>
                </div>
              </div>

              <div>
                <p className="px-1 pb-2 text-xs font-semibold text-zinc-400">Sesi</p>
                <div className="rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm divide-y divide-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => goTo('delete')}
                    className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-white/[0.05] cursor-pointer"
                  >
                    <Trash2 className="w-5 h-5 text-zinc-400" />
                    <span className="flex-1 text-sm font-medium text-zinc-100">Hapus akun</span>
                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onLogout();
                    }}
                    className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-rose-500/15 cursor-pointer"
                  >
                    <LogOut className="w-5 h-5 text-[#FF3358]" />
                    <span className="flex-1 text-sm font-semibold text-[#FF3358]">Keluar</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* PAGE: Informasi akun */}
          {page === 'account' && (
            <form onSubmit={handleSaveAccount} className="space-y-4">
              <div className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm space-y-1 text-xs text-zinc-400">
                <p>
                  Email akun: <span className="text-white font-medium">{email || 'Memuat...'}</span>
                </p>
                <p>
                  Bergabung sejak:{' '}
                  <span className="text-white font-medium">{formatDateId(user.createdAt)}</span>
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Nama tampilan
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={40}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#13151C] border border-white/[0.08] text-sm text-white focus:outline-none focus:border-[#FF3358]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">Username</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={24}
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#13151C] border border-white/[0.08] text-sm text-white focus:outline-none focus:border-[#FF3358]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">Bio</label>
                <textarea
                  rows={3}
                  maxLength={140}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#13151C] border border-white/[0.08] text-sm text-white focus:outline-none focus:border-[#FF3358] resize-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-xl bg-[#FF3358] hover:bg-[#E6274A] disabled:opacity-50 text-sm font-bold text-white cursor-pointer"
              >
                {busy ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </form>
          )}

          {/* PAGE: Kata sandi */}
          {page === 'password' && (
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Kata sandi saat ini
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#13151C] border border-white/[0.08] text-sm text-white focus:outline-none focus:border-[#FF3358]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Kata sandi baru
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#13151C] border border-white/[0.08] text-sm text-white focus:outline-none focus:border-[#FF3358]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Ulangi kata sandi baru
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#13151C] border border-white/[0.08] text-sm text-white focus:outline-none focus:border-[#FF3358]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-xl bg-[#FF3358] hover:bg-[#E6274A] disabled:opacity-50 text-sm font-bold text-white cursor-pointer"
              >
                {busy ? 'Memperbarui...' : 'Perbarui Kata Sandi'}
              </button>
            </form>
          )}

          {/* PAGE: Hapus akun */}
          {page === 'delete' && (
            <form onSubmit={handleDeleteAccount} className="space-y-4">
              <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-400/30 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-[#FF3358] shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs text-rose-200 leading-relaxed">
                  <p className="font-bold text-rose-200">Tindakan ini tidak dapat dibatalkan</p>
                  <p>
                    Semua video unggahan, profil, saldo koin, dan riwayat transaksi akun @{user.username} akan dihapus secara permanen.
                  </p>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Masukkan kata sandi untuk konfirmasi
                </label>
                <input
                  type="password"
                  required
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="Kata sandi akun Anda"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#13151C] border border-white/[0.08] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#FF3358]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-xl bg-[#FF3358] hover:bg-[#E6274A] disabled:opacity-50 text-sm font-bold text-white cursor-pointer"
              >
                {busy ? 'Menghapus akun...' : 'Hapus Akun Permanen'}
              </button>
            </form>
          )}

          {/* PAGE: Privasi */}
          {page === 'privacy' && (
            <div className="space-y-4">
              <div className="px-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm divide-y divide-white/[0.06]">
                <ToggleRow
                  label="Akun privat"
                  description="Hanya pengikut yang disetujui yang dapat melihat konten Anda."
                  checked={settings.privateAccount}
                  disabled={savingSettings}
                  onChange={(v) => void patchSettings({ privateAccount: v })}
                />
                <ToggleRow
                  label="Status aktivitas online"
                  description="Perlihatkan saat Anda sedang aktif di KlipLive."
                  checked={settings.showOnlineStatus}
                  disabled={savingSettings}
                  onChange={(v) => void patchSettings({ showOnlineStatus: v })}
                />
                <ToggleRow
                  label="Izinkan hadiah LIVE"
                  description="Penonton dapat mengirim hadiah koin saat Anda siaran."
                  checked={settings.allowLiveGifts}
                  disabled={savingSettings}
                  onChange={(v) => void patchSettings({ allowLiveGifts: v })}
                />
              </div>

              <div className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm space-y-2.5">
                <p className="text-sm font-medium text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-cyan-400" />
                  <span>Siapa yang dapat berkomentar</span>
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { key: 'everyone', label: 'Semua' },
                      { key: 'followers', label: 'Pengikut' },
                      { key: 'none', label: 'Nonaktif' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      disabled={savingSettings}
                      onClick={() => void patchSettings({ allowComments: opt.key })}
                      className={`h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        settings.allowComments === opt.key
                          ? 'bg-[#232734] text-white'
                          : 'bg-[#1A1D26] text-zinc-300 hover:bg-white/[0.12]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* PAGE: Notifikasi */}
          {page === 'notifications' && (
            <div className="px-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm divide-y divide-white/[0.06]">
              <ToggleRow
                label="Suka"
                description="Beri tahu saat seseorang menyukai video atau LIVE Anda."
                checked={settings.notifications.likes}
                disabled={savingSettings}
                onChange={(v) =>
                  void patchSettings({ notifications: { ...settings.notifications, likes: v } })
                }
              />
              <ToggleRow
                label="Komentar"
                description="Beri tahu saat ada komentar baru masuk."
                checked={settings.notifications.comments}
                disabled={savingSettings}
                onChange={(v) =>
                  void patchSettings({ notifications: { ...settings.notifications, comments: v } })
                }
              />
              <ToggleRow
                label="Pengikut baru"
                description="Beri tahu saat akun lain mulai mengikuti Anda."
                checked={settings.notifications.newFollowers}
                disabled={savingSettings}
                onChange={(v) =>
                  void patchSettings({
                    notifications: { ...settings.notifications, newFollowers: v },
                  })
                }
              />
              <ToggleRow
                label="Hadiah LIVE"
                description="Tampilkan notifikasi setiap hadiah koin diterima."
                checked={settings.notifications.gifts}
                disabled={savingSettings}
                onChange={(v) =>
                  void patchSettings({ notifications: { ...settings.notifications, gifts: v } })
                }
              />
              <ToggleRow
                label="Pengingat siaran LIVE"
                description="Dapatkan kabar saat kreator yang Anda ikuti mulai LIVE."
                checked={settings.notifications.liveAlerts}
                disabled={savingSettings}
                onChange={(v) =>
                  void patchSettings({
                    notifications: { ...settings.notifications, liveAlerts: v },
                  })
                }
              />
            </div>
          )}

          {/* PAGE: Bahasa & Preferensi */}
          {page === 'preferences' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm space-y-2.5">
                <p className="text-sm font-medium text-white">Bahasa aplikasi</p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { key: 'id', label: 'Bahasa Indonesia' },
                      { key: 'en', label: 'English' },
                    ] as const
                  ).map((lang) => (
                    <button
                      key={lang.key}
                      type="button"
                      disabled={savingSettings}
                      onClick={() => void patchSettings({ language: lang.key })}
                      className={`h-10 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        settings.language === lang.key
                          ? 'bg-[#232734] text-white'
                          : 'bg-[#1A1D26] text-zinc-300 hover:bg-white/[0.12]'
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm space-y-2.5">
                <p className="text-sm font-medium text-white">Kualitas video & streaming</p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { key: 'auto', label: 'Otomatis' },
                      { key: 'saver', label: 'Hemat data' },
                      { key: 'high', label: 'Tinggi' },
                    ] as const
                  ).map((q) => (
                    <button
                      key={q.key}
                      type="button"
                      disabled={savingSettings}
                      onClick={() => void patchSettings({ videoQuality: q.key })}
                      className={`h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        settings.videoQuality === q.key
                          ? 'bg-[#232734] text-white'
                          : 'bg-[#1A1D26] text-zinc-300 hover:bg-white/[0.12]'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-white">Kosongkan cache</p>
                  <p className="text-xs text-zinc-400">
                    {cacheInfo || 'Bersihkan preferensi tampilan sementara di perangkat ini.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleClearCache}
                  className="h-9 px-3.5 rounded-lg bg-[#1A1D26] hover:bg-white/[0.12] text-xs font-semibold text-white shrink-0 cursor-pointer"
                >
                  Bersihkan
                </button>
              </div>
            </div>
          )}

          {/* PAGE: Laporkan masalah */}
          {page === 'report' && (
            <form onSubmit={handleSubmitReport} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">Kategori</label>
                <select
                  value={reportCategory}
                  onChange={(e) => setReportCategory(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#13151C] border border-white/[0.08] text-sm text-white focus:outline-none focus:border-[#FF3358]"
                >
                  <option>Masalah teknis / bug</option>
                  <option>Kamera / Siaran LIVE</option>
                  <option>Koin & Hadiah</option>
                  <option>Akun & Keamanan</option>
                  <option>Saran fitur</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Jelaskan masalah Anda
                </label>
                <textarea
                  rows={4}
                  required
                  minLength={10}
                  maxLength={600}
                  value={reportMessage}
                  onChange={(e) => setReportMessage(e.target.value)}
                  placeholder="Ceritakan apa yang terjadi..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#13151C] border border-white/[0.08] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#FF3358] resize-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-xl bg-[#FF3358] hover:bg-[#E6274A] disabled:opacity-50 text-sm font-bold text-white cursor-pointer"
              >
                {busy ? 'Mengirim...' : 'Kirim Laporan'}
              </button>
            </form>
          )}

          {/* PAGE: Pusat bantuan */}
          {page === 'help' && (
            <div className="rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm divide-y divide-white/[0.06]">
              {FAQ_ITEMS.map((item, idx) => {
                const open = openFaq === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      onClick={() => setOpenFaq(open ? null : idx)}
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer"
                    >
                      <span className="text-sm font-medium text-white">{item.q}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-zinc-500 shrink-0 transition-transform ${
                          open ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {open && (
                      <p className="px-4 pb-3.5 text-xs text-zinc-400 leading-relaxed">{item.a}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* PAGE: Ketentuan dan kebijakan */}
          {page === 'terms' && (
            <div className="p-5 rounded-2xl bg-[#13151C] border border-white/[0.08] shadow-sm space-y-4 text-xs text-zinc-400 leading-relaxed">
              <div>
                <h3 className="text-sm font-bold text-white mb-1">Ketentuan Layanan KlipLive</h3>
                <p>
                  Dengan menggunakan KlipLive, Anda setuju untuk menjaga keamanan akun, mengunggah konten yang aman serta tidak melanggar hukum, dan menghormati pengguna lain di siaran langsung maupun kolom komentar.
                </p>
              </div>
              <div>
                <h3 className="text-sm font-bold text-white mb-1">Kebijakan Privasi</h3>
                <p>
                  Data akun, video unggahan, pengaturan privasi, saldo koin, dan riwayat transaksi disimpan di server aplikasi. Kata sandi Anda dienkripsi dengan algoritma acak satu arah dan tidak pernah disimpan dalam bentuk teks biasa.
                </p>
              </div>
              <div>
                <h3 className="text-sm font-bold text-white mb-1">Kontrol Pengguna</h3>
                <p>
                  Anda dapat memperbarui informasi akun, mengatur privasi komentar, mengubah kata sandi, atau menghapus akun secara permanen kapan saja melalui menu Pengaturan dan privasi.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
