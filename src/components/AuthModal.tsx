import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, X } from 'lucide-react';
import type { PublicUser } from '../types.ts';

interface AuthModalProps {
  isOpen: boolean;
  initialMode?: 'login' | 'register';
  contextMessage?: string | null;
  onClose: () => void;
  onSuccess: (token: string, user: PublicUser) => void;
}

interface OwnerStatus {
  claimed: boolean;
  username: string;
  displayName: string;
  email: string;
}

export function AuthModal({
  isOpen,
  initialMode = 'login',
  contextMessage,
  onClose,
  onSuccess,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [identifier, setIdentifier] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const popupRef = useRef<Window | null>(null);
  const popupPollRef = useRef<number | null>(null);

  const [ownerStatus, setOwnerStatus] = useState<OwnerStatus | null>(null);
  const [claimPassword, setClaimPassword] = useState('');
  const [claimMode, setClaimMode] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setMode(initialMode);
    setError(null);
    setClaimMode(false);

    let active = true;
    fetch('/api/auth/owner-status')
      .then((r) => r.json())
      .then((data: OwnerStatus) => {
        if (!active) return;
        setOwnerStatus(data);
        if (!data.claimed) {
          setClaimMode(true);
        }
      })
      .catch(() => {
        // Ignore status check error; regular login/register remains available
      });

    return () => {
      active = false;
    };
  }, [isOpen, initialMode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      if (popupPollRef.current !== null) {
        window.clearInterval(popupPollRef.current);
        popupPollRef.current = null;
      }
      setGoogleLoading(false);
      return;
    }

    const completeGoogleSession = async () => {
      try {
        const res = await fetch('/api/auth/me', {
          credentials: 'include',
        });
        if (!res.ok) {
          setError('Gagal memuat sesi akun Google. Pastikan cookie pihak ketiga diizinkan lalu coba lagi.');
          return false;
        }
        const data = (await res.json()) as { token?: string; user?: PublicUser };
        if (data.token && data.user) {
          onSuccess(data.token, data.user);
          onClose();
          return true;
        }
      } catch {
        setError('Gagal terhubung ke server.');
      }
      return false;
    };

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source !== popupRef.current) return;
      const data = event.data as { type?: string; error?: string } | null;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'OAUTH_AUTH_SUCCESS') {
        if (popupPollRef.current !== null) {
          window.clearInterval(popupPollRef.current);
          popupPollRef.current = null;
        }
        popupRef.current = null;
        void completeGoogleSession().finally(() => setGoogleLoading(false));
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        if (popupPollRef.current !== null) {
          window.clearInterval(popupPollRef.current);
          popupPollRef.current = null;
        }
        popupRef.current = null;
        setGoogleLoading(false);
        setError(data.error || 'Login Google gagal. Silakan coba lagi.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      if (popupPollRef.current !== null) {
        window.clearInterval(popupPollRef.current);
        popupPollRef.current = null;
      }
    };
  }, [isOpen, onClose, onSuccess]);

  async function handleGoogleAuth() {
    setError(null);
    setGoogleLoading(true);
    try {
      const res = await fetch('/api/auth/google/url', {
        credentials: 'include',
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setError(data.error || 'Login Google belum tersedia saat ini.');
        setGoogleLoading(false);
        return;
      }

      const authWindow = window.open(
        data.url,
        'kliplive_google_oauth',
        'width=520,height=660'
      );
      if (!authWindow) {
        setError('Popup diblokir oleh browser. Izinkan popup untuk melanjutkan dengan Google.');
        setGoogleLoading(false);
        return;
      }

      popupRef.current = authWindow;
      if (popupPollRef.current !== null) {
        window.clearInterval(popupPollRef.current);
      }
      popupPollRef.current = window.setInterval(() => {
        if (!popupRef.current || popupRef.current.closed) {
          if (popupPollRef.current !== null) {
            window.clearInterval(popupPollRef.current);
            popupPollRef.current = null;
          }
          popupRef.current = null;
          void fetch('/api/auth/me', { credentials: 'include' })
            .then(async (r) => {
              if (!r.ok) return;
              const meData = (await r.json()) as { token?: string; user?: PublicUser };
              if (meData.token && meData.user) {
                onSuccess(meData.token, meData.user);
                onClose();
              }
            })
            .catch(() => {})
            .finally(() => setGoogleLoading(false));
        }
      }, 500);
    } catch {
      setError('Gagal menghubungi server untuk login Google.');
      setGoogleLoading(false);
    }
  }

  if (!isOpen) return null;

  async function handleClaimOwner(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/claim-owner', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          password: claimPassword,
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: PublicUser;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        setError(data.error || 'Gagal mengaktifkan akun.');
        setSubmitting(false);
        return;
      }
      onSuccess(data.token, data.user);
      setClaimPassword('');
      onClose();
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { identifier, password }
          : { displayName, username, email, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: PublicUser;
        error?: string;
      };

      if (!res.ok || !data.token || !data.user) {
        setError(data.error || 'Terjadi kesalahan. Silakan coba lagi.');
        setSubmitting(false);
        return;
      }

      onSuccess(data.token, data.user);
      setPassword('');
      onClose();
    } catch {
      setError('Gagal terhubung ke server. Periksa koneksi Anda.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[420px] max-h-[92vh] overflow-y-auto kl-page-bg border border-slate-300/65 rounded-3xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="flex items-center justify-between px-6 pt-5 pb-3">
          <div className="flex items-center gap-2">
            <span
              className="flex items-center justify-center w-7 h-7 rounded-lg bg-gradient-to-br from-[#FF3358] to-[#D91B42]"
              aria-hidden="true"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 text-slate-900" fill="currentColor">
                <path d="M8 6.5a1.2 1.2 0 0 1 1.82-1.03l8.5 5.5a1.2 1.2 0 0 1 0 2.06l-8.5 5.5A1.2 1.2 0 0 1 8 17.5v-11Z" />
              </svg>
            </span>
            <span className="font-display font-extrabold text-base tracking-tight text-slate-900">
              Klip<span className="text-[#FF3358]">Live</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela login"
            className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3358] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pb-6">
          <h2
            id="auth-modal-title"
            className="font-display text-2xl font-bold text-slate-900 tracking-tight"
          >
            {claimMode
              ? 'Aktifkan Akun Tetap'
              : mode === 'login'
                ? 'Masuk ke KlipLive'
                : 'Daftar akun baru'}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {claimMode
              ? `Buat kata sandi sekali saja untuk akun @${ownerStatus?.username ?? 'selvita'} agar tersimpan permanen.`
              : contextMessage ||
                (mode === 'login'
                  ? 'Masuk untuk mengirim komentar real-time, menyukai, dan siaran live.'
                  : 'Buat profil kreator Anda dalam hitungan detik.')}
          </p>

          {claimMode && ownerStatus && !ownerStatus.claimed ? (
            <form onSubmit={handleClaimOwner} className="mt-5 space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-200 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <KeyRound className="w-3.5 h-3.5 text-[#FF3358]" />
                  <span>{ownerStatus.displayName}</span>
                </div>
                <p className="text-xs text-slate-500">
                  @{ownerStatus.username} · {ownerStatus.email}
                </p>
              </div>

              <div>
                <label
                  htmlFor="claim-password"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Kata sandi permanen Anda
                </label>
                <div className="relative">
                  <input
                    id="claim-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={claimPassword}
                    onChange={(e) => setClaimPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-slate-100 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#FF3358]/70 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-800"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-xl bg-[#FF3358] hover:bg-[#E6274A] disabled:opacity-60 text-white font-semibold text-sm transition-colors cursor-pointer"
              >
                {submitting ? 'Mengaktifkan...' : 'Aktifkan & Masuk'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setClaimMode(false);
                  setError(null);
                }}
                className="w-full text-center text-xs text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
              >
                Gunakan form Masuk / Daftar biasa
              </button>
            </form>
          ) : (
            <>
              <div
                className="mt-5 grid grid-cols-2 p-1 bg-slate-100 rounded-xl border border-slate-200"
                role="tablist"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`min-h-[38px] rounded-lg text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'login'
                      ? 'bg-[#FF3358] text-white'
                      : 'text-slate-500 hover:text-white'
                  }`}
                >
                  Masuk
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'register'}
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`min-h-[38px] rounded-lg text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'register'
                      ? 'bg-[#FF3358] text-white'
                      : 'text-slate-500 hover:text-white'
                  }`}
                >
                  Daftar
                </button>
              </div>

              <button
                type="button"
                disabled={submitting || googleLoading}
                onClick={() => void handleGoogleAuth()}
                className="w-full h-11 mt-5 rounded-xl bg-white hover:bg-slate-50 active:scale-[0.99] border border-slate-300 text-slate-800 font-semibold text-sm flex items-center justify-center gap-2.5 shadow-2xs transition-all disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3358]/40"
              >
                {googleLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
                    <span>Menghubungkan ke Google...</span>
                  </>
                ) : (
                  <>
                    <svg viewBox="0 0 24 24" className="w-4.5 h-4.5 shrink-0" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14A11.995 11.995 0 0 0 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24A7.12 7.12 0 0 1 4.9 12c0-.78.14-1.53.38-2.24V6.62H1.29A11.995 11.995 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A11.995 11.995 0 0 0 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    <span>
                      {mode === 'login' ? 'Lanjutkan dengan Google' : 'Daftar dengan Google'}
                    </span>
                  </>
                )}
              </button>

              <div className="my-4 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  atau
                </span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <form onSubmit={handleSubmit} className="space-y-3.5">
                {mode === 'login' ? (
                  <div>
                    <label
                      htmlFor="login-identifier"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Username atau email
                    </label>
                    <input
                      id="login-identifier"
                      type="text"
                      required
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder=""
                      className="w-full h-11 px-3.5 rounded-xl bg-slate-100 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#FF3358]/70 transition-colors"
                    />
                  </div>
                ) : (
                  <>
                    <div>
                      <label
                        htmlFor="reg-display"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        Nama tampilan
                      </label>
                      <input
                        id="reg-display"
                        type="text"
                        required
                        minLength={2}
                        maxLength={40}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Nama lengkap atau nama panggung"
                        className="w-full h-11 px-3.5 rounded-xl bg-slate-100 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#FF3358]/70 transition-colors"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="reg-username"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        Username
                      </label>
                      <div className="relative">
                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">
                          @
                        </span>
                        <input
                          id="reg-username"
                          type="text"
                          required
                          minLength={3}
                          maxLength={24}
                          value={username}
                          onChange={(e) =>
                            setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))
                          }
                          placeholder="username_anda"
                          className="w-full h-11 pl-8 pr-3.5 rounded-xl bg-slate-100 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#FF3358]/70 transition-colors"
                        />
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="reg-email"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        Email
                      </label>
                      <input
                        id="reg-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="nama@email.com"
                        className="w-full h-11 px-3.5 rounded-xl bg-slate-100 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#FF3358]/70 transition-colors"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Kata sandi
                  </label>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimal 6 karakter"
                      className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-slate-100 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#FF3358]/70 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-800"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || googleLoading}
                  className="w-full h-11 mt-1 rounded-xl bg-[#FF3358] hover:bg-[#E6274A] disabled:opacity-60 text-white font-semibold text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3358]/40"
                >
                  {submitting
                    ? 'Memproses...'
                    : mode === 'login'
                      ? 'Masuk'
                      : 'Daftar Sekarang'}
                </button>
              </form>

              <div className="mt-5 pt-4 border-t border-slate-200 text-center text-sm text-slate-500">
                {mode === 'login' ? (
                  <>
                    Belum punya akun?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('register');
                        setError(null);
                      }}
                      className="text-[#FF3358] font-semibold hover:underline cursor-pointer"
                    >
                      Daftar
                    </button>
                  </>
                ) : (
                  <>
                    Sudah punya akun?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setError(null);
                      }}
                      className="text-[#FF3358] font-semibold hover:underline cursor-pointer"
                    >
                      Masuk
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
