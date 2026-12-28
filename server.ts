import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import pg from 'pg';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { AccessToken } from 'livekit-server-sdk';
import { WebSocketServer, WebSocket } from 'ws';
import { MIN_APPROVED_TOPUP_COINS, MIN_FOLLOWERS_FOR_LIVE } from './src/types.ts';
import type {
  BotLiveSlot,
  ChatPeer,
  CoinTransaction,
  DirectMessage,
  DirectThreadSummary,
  EventMission,
  EventState,
  LiveComment,
  LiveRoom,
  PayoutAccount,
  PublicUser,
  QrisSettings,
  StreamCategory,
  TopUpRequest,
  TopUpStatus,
  UserSettings,
  WithdrawalRequest,
  WithdrawalStatus,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(
  process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.resolve(__dirname, 'data')
);
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');
const STORE_BACKUP_PATH = path.resolve(DATA_DIR, 'store.backup.json');
const SESSION_SECRET_PATH = path.resolve(DATA_DIR, '.session_secret');

function loadOrCreateSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(SESSION_SECRET_PATH)) {
      const existing = fs.readFileSync(SESSION_SECRET_PATH, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SESSION_SECRET_PATH, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = loadOrCreateSessionSecret();
const SESSION_COOKIE_NAME = 'kliplive_session';
const OWNER_EMAIL = 'selvitasel8@gmail.com';
const OWNER_DEFAULT_USERNAME = 'selvita';
const OWNER_DEFAULT_DISPLAY = 'Selvita';

function resolveAdminPanelPath(): string {
  const raw = (process.env.ADMIN_PANEL_PATH || '').trim().replace(/^\/+|\/+$/g, '');
  if (raw && /^[a-zA-Z0-9_-]{6,64}$/.test(raw)) {
    return raw;
  }
  return 'ops-kl-9f4c2a7e';
}

const ADMIN_PANEL_PATH = resolveAdminPanelPath();
const ADMIN_CONSOLE_HTML_PATH = path.resolve(__dirname, 'private', 'admin-console.html');
const ADMIN_API_PREFIX = `/${ADMIN_PANEL_PATH}/api`;
const ADMIN_COOKIE_NAME = 'kliplive_admin_session';
const DEFAULT_ADMIN_PIN_SCRYPT =
  '05e1bfe9f45150cb4fc3640c5a89dd79:8c88c91d62fd75b2ed6316fe19f62c0d9fb094fb57c690752509f922506221e9';
const ADMIN_PIN_MAX_ATTEMPTS = 5;
const ADMIN_PIN_WINDOW_MS = 15 * 60 * 1000;
const adminPinAttempts = new Map<string, { count: number; resetAt: number }>();

interface SupportReport {
  id: string;
  userId: string;
  username: string;
  category: string;
  message: string;
  createdAt: number;
}

interface StoredUser extends PublicUser {
  email: string;
  passwordHash: string;
  googleId?: string;
  authProvider?: 'local' | 'google';
  registerIpHash?: string;
  lastIpHash?: string;
}

interface UserEventRecord {
  checkInStreak: number;
  lastCheckInDate: string | null;
  progressByDate: Record<string, string[]>;
  claimedByDate: Record<string, string[]>;
  referralCode: string;
  referralsCount: number;
  referredBy: string | null;
  invite15Claimed?: boolean;
  watchSecondsByDate?: Record<string, number>;
  lastWatchTickByDate?: Record<string, number>;
  redeemedIpHashes?: string[];
  redeemedFromIpHash?: string;
}

interface StoreData {
  users: StoredUser[];
  rooms: LiveRoom[];
  commentsByRoom: Record<string, LiveComment[]>;
  transactions?: CoinTransaction[];
  supportReports?: SupportReport[];
  userEvents?: Record<string, UserEventRecord>;
  topUpRequests?: TopUpRequest[];
  withdrawals?: WithdrawalRequest[];
  paymentSettings?: QrisSettings;
  referralUsedIpHashes?: string[];
  unlockedRoomViewers?: Record<string, string[]>;
  botLiveSlots?: BotLiveSlot[];
  directMessages?: DirectMessage[];
}

const DEFAULT_USER_SETTINGS: UserSettings = {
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

function normalizeUserSettings(raw: Partial<UserSettings> | undefined, base?: UserSettings): UserSettings {
  const prev = base ?? DEFAULT_USER_SETTINGS;
  const allowComments =
    raw?.allowComments === 'everyone' || raw?.allowComments === 'followers' || raw?.allowComments === 'none'
      ? raw.allowComments
      : prev.allowComments;
  const language = raw?.language === 'id' || raw?.language === 'en' ? raw.language : prev.language;
  const videoQuality =
    raw?.videoQuality === 'auto' || raw?.videoQuality === 'saver' || raw?.videoQuality === 'high'
      ? raw.videoQuality
      : prev.videoQuality;
  return {
    privateAccount: typeof raw?.privateAccount === 'boolean' ? raw.privateAccount : prev.privateAccount,
    allowComments,
    showOnlineStatus: typeof raw?.showOnlineStatus === 'boolean' ? raw.showOnlineStatus : prev.showOnlineStatus,
    allowLiveGifts: typeof raw?.allowLiveGifts === 'boolean' ? raw.allowLiveGifts : prev.allowLiveGifts,
    notifications: {
      likes: typeof raw?.notifications?.likes === 'boolean' ? raw.notifications.likes : prev.notifications.likes,
      comments: typeof raw?.notifications?.comments === 'boolean' ? raw.notifications.comments : prev.notifications.comments,
      newFollowers: typeof raw?.notifications?.newFollowers === 'boolean' ? raw.notifications.newFollowers : prev.notifications.newFollowers,
      gifts: typeof raw?.notifications?.gifts === 'boolean' ? raw.notifications.gifts : prev.notifications.gifts,
      liveAlerts: typeof raw?.notifications?.liveAlerts === 'boolean' ? raw.notifications.liveAlerts : prev.notifications.liveAlerts,
    },
    language,
    videoQuality,
  };
}

const COIN_PACKAGES = [
  { id: 'p25', coins: 25, priceLabel: 'Rp7.000' },
  { id: 'p50', coins: 50, priceLabel: 'Rp14.000' },
  { id: 'p70', coins: 70, priceLabel: 'Rp19.000' },
  { id: 'p100', coins: 100, priceLabel: 'Rp27.000' },
  { id: 'p300', coins: 300, priceLabel: 'Rp55.000' },
  { id: 'p500', coins: 500, priceLabel: 'Rp75.000' },
  { id: 'p1000', coins: 1000, priceLabel: 'Rp149.000' },
  { id: 'p2500', coins: 2500, priceLabel: 'Rp359.000' },
] as const;

const COIN_TO_IDR_RATE = 200; // 100 koin = Rp20.000
const MIN_COIN_WITHDRAWAL = 2000; // $25 = Rp400.000 (kurs $1 = Rp16.000)
const COIN_WITHDRAWAL_METHODS = new Set([
  'PayPal',
  'DANA',
  'Bank',
  'GoPay',
  'OVO',
  'ShopeePay',
  'BCA',
  'BRI',
  'BNI',
  'Mandiri',
  'BSI',
  'Bank Lainnya',
]);
const PAYOUT_ACCOUNT_METHODS = new Set<PayoutAccount['method']>([
  'PayPal',
  'DANA',
  'Bank',
  'GoPay',
  'OVO',
  'ShopeePay',
  'Transfer Bank',
]);
const USER_SAVEABLE_PAYOUT_METHODS = new Set<'PayPal' | 'DANA' | 'Bank'>([
  'PayPal',
  'DANA',
  'Bank',
]);
const EWALLET_METHODS = new Set<PayoutAccount['method']>([
  'PayPal',
  'DANA',
  'GoPay',
  'OVO',
  'ShopeePay',
]);
const ALL_WITHDRAWAL_EDIT_METHODS = new Set([
  'PayPal',
  'DANA',
  'Bank',
  'GoPay',
  'OVO',
  'ShopeePay',
  'Transfer Bank',
  'BCA',
  'BRI',
  'BNI',
  'Mandiri',
  'BSI',
  'Bank Lainnya',
]);

function buildPayoutAccountFromWithdrawal(
  method: string,
  accountName: string,
  accountNumber: string
): PayoutAccount {
  const trimmedMethod = method.trim();
  if (EWALLET_METHODS.has(trimmedMethod as PayoutAccount['method'])) {
    return {
      method: trimmedMethod as PayoutAccount['method'],
      accountName,
      accountNumber,
      updatedAt: Date.now(),
    };
  }
  if (trimmedMethod === 'Bank') {
    return {
      method: 'Bank',
      accountName,
      accountNumber,
      updatedAt: Date.now(),
    };
  }
  return {
    method: 'Transfer Bank',
    bankName: trimmedMethod === 'Transfer Bank' ? undefined : trimmedMethod.slice(0, 40),
    accountName,
    accountNumber,
    updatedAt: Date.now(),
  };
}

function canUserGoLive(user: StoredUser): boolean {
  if (user.email.toLowerCase() === OWNER_EMAIL.toLowerCase()) return true;
  if (Boolean(user.liveApproved)) return true;
  return (Number(user.followersCount) || 0) >= MIN_FOLLOWERS_FOR_LIVE;
}

function normalizeMonetization(
  raw: Partial<{
    video: boolean;
    ads: boolean;
    subscription: boolean;
    live: boolean;
    allContent: boolean;
  }> | null | undefined
) {
  return {
    video: Boolean(raw?.video),
    ads: Boolean(raw?.ads),
    subscription: Boolean(raw?.subscription),
    live: Boolean(raw?.live),
    allContent: Boolean(raw?.allContent),
  };
}

function serializeAdminUser(user: StoredUser) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarColor: user.avatarColor,
    isVerified: Boolean(user.isVerified),
    liveApproved: Boolean(user.liveApproved),
    canGoLive: canUserGoLive(user),
    monetization: normalizeMonetization(user.monetization),
    isOwner: user.email.toLowerCase() === OWNER_EMAIL.toLowerCase(),
    followersCount: user.followersCount,
    coinBalance: typeof user.coinBalance === 'number' ? user.coinBalance : 0,
    eventSaldo: typeof user.eventSaldo === 'number' ? user.eventSaldo : 0,
    payoutAccount: user.payoutAccount ?? null,
    isBlocked: Boolean(user.isBlocked),
    blockedReason: user.blockedReason ?? null,
    blockedAt: user.blockedAt ?? null,
    warningMessage: user.warningMessage ?? null,
    warningCount: typeof user.warningCount === 'number' ? user.warningCount : 0,
    warnedAt: user.warnedAt ?? null,
    createdAt: user.createdAt,
  };
}

const PAYMENT_METHODS = new Set(['DANA', 'GoPay', 'OVO', 'Transfer Bank', 'QRIS']);
const MAX_PENDING_TOPUPS_PER_USER = 1;
const MAX_QRIS_IMAGE_BYTES = 4 * 1024 * 1024;
const QRIS_FILENAME_RE = /^qris_[a-f0-9-]+\.(png|jpg|webp)$/;
const MAX_AVATAR_IMAGE_BYTES = 3 * 1024 * 1024;
const AVATAR_FILENAME_RE = /^avatar_[a-f0-9-]+\.(png|jpg|webp)$/;

const DEFAULT_QRIS_SETTINGS: QrisSettings = {
  imageUrl: null,
  merchantName: 'KlipLive Official',
  instructions:
    'Scan kode QRIS di atas dengan e-wallet atau m-banking Anda, bayar sesuai nominal paket, lalu tekan tombol "Saya Sudah Bayar" di bawah.',
  updatedAt: 0,
};

const R2_ACCOUNT_ID = (process.env.R2_ACCOUNT_ID || '').trim();
const R2_ACCESS_KEY_ID = (process.env.R2_ACCESS_KEY_ID || '').trim();
const R2_SECRET_ACCESS_KEY = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
const R2_BUCKET_NAME = (process.env.R2_BUCKET_NAME || '').trim();
const R2_PUBLIC_URL = (process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');
const VIDEO_FILENAME_RE = /^vid_[a-f0-9-]+\.(mp4|webm|mov)$/;
const PHOTO_FILENAME_RE = /^photo_[a-f0-9-]+\.(jpg|png|webp)$/;
const COVER_FILENAME_RE = /^(?:cover|vcover)_[a-f0-9-]+\.jpg$/;

function isStaticPost(room: { kind?: string } | null | undefined): boolean {
  return Boolean(room && (room.kind === 'video' || room.kind === 'photo'));
}

const r2Client: S3Client | null =
  R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_BUCKET_NAME && R2_PUBLIC_URL
    ? new S3Client({
        region: 'auto',
        endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: R2_ACCESS_KEY_ID,
          secretAccessKey: R2_SECRET_ACCESS_KEY,
        },
      })
    : null;

if (r2Client) {
  console.log(`[r2] Cloudflare R2 aktif (bucket: ${R2_BUCKET_NAME}).`);
}

const LIVEKIT_URL = (process.env.LIVEKIT_URL || '').trim().replace(/\/+$/, '');
const LIVEKIT_API_KEY = (process.env.LIVEKIT_API_KEY || '').trim();
const LIVEKIT_API_SECRET = (process.env.LIVEKIT_API_SECRET || '').trim();
const isLiveKitEnabled = Boolean(
  LIVEKIT_URL &&
    (LIVEKIT_URL.startsWith('wss://') || LIVEKIT_URL.startsWith('ws://')) &&
    LIVEKIT_API_KEY &&
    LIVEKIT_API_SECRET
);
const liveKitTokenHits = new Map<string, { count: number; resetAt: number }>();

if (isLiveKitEnabled) {
  console.log('[livekit] LiveKit SFU aktif.');
}

function isValidStoredMediaUrl(value: unknown, prefix: string): value is string {
  if (typeof value !== 'string') return false;
  if (value.startsWith(`/uploads/${prefix}`)) return true;
  if (R2_PUBLIC_URL && value.startsWith(`${R2_PUBLIC_URL}/${prefix}`)) return true;
  return false;
}

async function storeUploadedMedia(
  filename: string,
  buffer: Buffer,
  contentType: string,
  cacheControl = 'public, max-age=31536000, immutable'
): Promise<string> {
  if (r2Client) {
    await r2Client.send(
      new PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: filename,
        Body: buffer,
        ContentType: contentType,
        CacheControl: cacheControl,
      })
    );
    return `${R2_PUBLIC_URL}/${filename}`;
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    await fs.promises.mkdir(UPLOADS_DIR, { recursive: true });
  }
  const targetPath = path.resolve(UPLOADS_DIR, filename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Lokasi penyimpanan tidak valid.');
  }
  await fs.promises.writeFile(targetPath, buffer);
  return `/uploads/${filename}`;
}

function getQrisSettings(data: StoreData): QrisSettings {
  const s = data.paymentSettings;
  if (!s) return { ...DEFAULT_QRIS_SETTINGS };
  return {
    imageUrl: isValidStoredMediaUrl(s.imageUrl, 'qris_') ? s.imageUrl : null,
    merchantName:
      typeof s.merchantName === 'string' && s.merchantName.trim()
        ? s.merchantName.trim().slice(0, 80)
        : DEFAULT_QRIS_SETTINGS.merchantName,
    instructions:
      typeof s.instructions === 'string' && s.instructions.trim()
        ? s.instructions.trim().slice(0, 400)
        : DEFAULT_QRIS_SETTINGS.instructions,
    updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : 0,
  };
}

function parseSafeImageDataUrl(
  raw: string,
  maxBytes: number
): { buffer: Buffer; ext: 'png' | 'jpg' | 'webp' } | null {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(raw);
  if (!match) return null;
  const mime = match[1];
  const base64Body = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length < 32 || buffer.length > maxBytes) return null;

  // Verify magic bytes match claimed MIME type (blocks SVG / spoofed uploads)
  if (mime === 'image/png') {
    const isPng =
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a;
    return isPng ? { buffer, ext: 'png' } : null;
  }
  if (mime === 'image/jpeg') {
    const isJpg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    return isJpg ? { buffer, ext: 'jpg' } : null;
  }
  if (mime === 'image/webp') {
    const isWebp =
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    return isWebp ? { buffer, ext: 'webp' } : null;
  }
  return null;
}

function parseQrisImageDataUrl(
  raw: string
): { buffer: Buffer; ext: 'png' | 'jpg' | 'webp' } | null {
  return parseSafeImageDataUrl(raw, MAX_QRIS_IMAGE_BYTES);
}

function removeConfinedUploadFile(imageUrl: string | null | undefined, pattern: RegExp): void {
  if (!imageUrl) return;
  if (imageUrl.startsWith('/uploads/')) {
    const filename = path.basename(imageUrl);
    if (!pattern.test(filename)) return;
    const target = path.resolve(UPLOADS_DIR, filename);
    if (target.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(target)) {
      try {
        fs.unlinkSync(target);
      } catch {
        // Ignore cleanup errors
      }
    }
    return;
  }
  if (r2Client && R2_PUBLIC_URL && imageUrl.startsWith(`${R2_PUBLIC_URL}/`)) {
    const filename = imageUrl.slice(R2_PUBLIC_URL.length + 1);
    if (!pattern.test(filename)) return;
    r2Client
      .send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: filename }))
      .catch(() => {
        // Ignore R2 cleanup errors
      });
  }
}

function removeOldQrisFile(imageUrl: string | null | undefined): void {
  removeConfinedUploadFile(imageUrl, QRIS_FILENAME_RE);
}

function removeOldAvatarFile(imageUrl: string | null | undefined): void {
  removeConfinedUploadFile(imageUrl, AVATAR_FILENAME_RE);
}

function removeOldBotCoverFile(imageUrl: string | null | undefined): void {
  removeConfinedUploadFile(imageUrl, PHOTO_FILENAME_RE);
}

function removeOldBotVideoFile(videoUrl: string | null | undefined): void {
  removeConfinedUploadFile(videoUrl, VIDEO_FILENAME_RE);
}

const BOT_LIVE_SLOT_COUNT = 58;

const DEFAULT_BOT_LIVE_SLOTS: ReadonlyArray<Omit<BotLiveSlot, 'updatedAt'>> = [
  {
    slot: 1,
    roomId: 'bot_live_1',
    active: true,
    displayName: 'Clara Vania',
    username: 'clara.vania',
    avatarColor: '#FE2C55',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Sesi Eksklusif Malam Ini ✨',
    lockPriceCoins: 20,
    viewersCount: 428,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 2,
    roomId: 'bot_live_2',
    active: true,
    displayName: 'Sinta Kirana',
    username: 'sinta.kirana',
    avatarColor: '#F59E0B',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_kuliner_wok_1797354464608.jpg',
    title: 'Room VIP Santai & Ngobrol',
    lockPriceCoins: 30,
    viewersCount: 492,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 3,
    roomId: 'bot_live_3',
    active: true,
    displayName: 'Raka Mahendra',
    username: 'raka.vip',
    avatarColor: '#0284C7',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_gaming_desk_1797354464332.jpg',
    title: 'Live Lock Spesial Weekend',
    lockPriceCoins: 50,
    viewersCount: 531,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 4,
    roomId: 'bot_live_4',
    active: true,
    displayName: 'Luna Aurelia',
    username: 'luna.aurelia',
    avatarColor: '#8B5CF6',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Sesi Private Studio Eksklusif',
    lockPriceCoins: 15,
    viewersCount: 396,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 5,
    roomId: 'bot_live_5',
    active: true,
    displayName: 'Nadia Safira',
    username: 'nadia.safira',
    avatarColor: '#EC4899',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Ngobrol Malam & Request Lagu',
    lockPriceCoins: 25,
    viewersCount: 447,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 6,
    roomId: 'bot_live_6',
    active: true,
    displayName: 'Diva Maharani',
    username: 'diva.maharani',
    avatarColor: '#14B8A6',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_kuliner_wok_1797354464608.jpg',
    title: 'Room Spesial Tanya Jawab VIP',
    lockPriceCoins: 20,
    viewersCount: 518,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 7,
    roomId: 'bot_live_7',
    active: true,
    displayName: 'Dimas Saputra',
    username: 'dimas.live',
    avatarColor: '#2563EB',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_gaming_desk_1797354464332.jpg',
    title: 'Mabar Private Room Santai',
    lockPriceCoins: 35,
    viewersCount: 463,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 8,
    roomId: 'bot_live_8',
    active: true,
    displayName: 'Bella Kartika',
    username: 'bella.kartika',
    avatarColor: '#E11D48',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Cerita Malam Eksklusif Bareng Bella',
    lockPriceCoins: 30,
    viewersCount: 412,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 9,
    roomId: 'bot_live_9',
    active: true,
    displayName: 'Ayu Lestari',
    username: 'ayu.lestari',
    avatarColor: '#D97706',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Live Santai Tengah Malam',
    lockPriceCoins: 20,
    viewersCount: 549,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 10,
    roomId: 'bot_live_10',
    active: true,
    displayName: 'Fajar Nugroho',
    username: 'fajar.nugroho',
    avatarColor: '#059669',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_gaming_desk_1797354464332.jpg',
    title: 'Push Rank VIP Eksklusif',
    lockPriceCoins: 40,
    viewersCount: 476,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 11,
    roomId: 'bot_live_11',
    active: true,
    displayName: 'Keisha Putri',
    username: 'keisha.putri',
    avatarColor: '#9333EA',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Behind The Scene Studio VIP',
    lockPriceCoins: 25,
    viewersCount: 405,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 12,
    roomId: 'bot_live_12',
    active: true,
    displayName: 'Rania Amanda',
    username: 'rania.amanda',
    avatarColor: '#EA580C',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_kuliner_wok_1797354464608.jpg',
    title: 'Ngopi & Curhat Private Room',
    lockPriceCoins: 15,
    viewersCount: 523,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 13,
    roomId: 'bot_live_13',
    active: true,
    displayName: 'Tiara Puspita',
    username: 'tiara.puspita',
    avatarColor: '#DB2777',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Sesi Akustik Private Malam Ini',
    lockPriceCoins: 30,
    viewersCount: 489,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 14,
    roomId: 'bot_live_14',
    active: true,
    displayName: 'Bima Prakoso',
    username: 'bima.prakoso',
    avatarColor: '#0369A1',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_gaming_desk_1797354464332.jpg',
    title: 'Room Nongkrong & Mini Game',
    lockPriceCoins: 20,
    viewersCount: 438,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 15,
    roomId: 'bot_live_15',
    active: true,
    displayName: 'Citra Dewi',
    username: 'citra.dewi',
    avatarColor: '#4F46E5',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Sesi Eksklusif Bareng Citra',
    lockPriceCoins: 35,
    viewersCount: 556,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 16,
    roomId: 'bot_live_16',
    active: true,
    displayName: 'Vina Rosalia',
    username: 'vina.rosalia',
    avatarColor: '#BE123C',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_kuliner_wok_1797354464608.jpg',
    title: 'Live Lock Spesial Akhir Pekan',
    lockPriceCoins: 25,
    viewersCount: 419,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 17,
    roomId: 'bot_live_17',
    active: true,
    displayName: 'Gita Savitri',
    username: 'gita.vip',
    avatarColor: '#0F766E',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Ngobrol Hangat Khusus Member',
    lockPriceCoins: 20,
    viewersCount: 504,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 18,
    roomId: 'bot_live_18',
    active: true,
    displayName: 'Zara Nabila',
    username: 'zara.nabila',
    avatarColor: '#7C3AED',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Room Eksklusif Late Night',
    lockPriceCoins: 45,
    viewersCount: 472,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 19,
    roomId: 'bot_live_19',
    active: true,
    displayName: 'Meylani Putri',
    username: 'meylani.putri',
    avatarColor: '#FE2C55',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Ngobrol Malam Santai Bareng Mey',
    lockPriceCoins: 20,
    viewersCount: 416,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 20,
    roomId: 'bot_live_20',
    active: true,
    displayName: 'Syifa Azzahra',
    username: 'syifa.azzahra',
    avatarColor: '#F59E0B',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_kuliner_wok_1797354464608.jpg',
    title: 'Sesi Curhat & Tanya Jawab VIP',
    lockPriceCoins: 25,
    viewersCount: 484,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 21,
    roomId: 'bot_live_21',
    active: true,
    displayName: 'Arga Wijaya',
    username: 'arga.wijaya',
    avatarColor: '#0284C7',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_gaming_desk_1797354464332.jpg',
    title: 'Mabar Malam Khusus Member VIP',
    lockPriceCoins: 30,
    viewersCount: 512,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 22,
    roomId: 'bot_live_22',
    active: true,
    displayName: 'Alisha Rahma',
    username: 'alisha.rahma',
    avatarColor: '#8B5CF6',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Room Eksklusif Santai Malam',
    lockPriceCoins: 20,
    viewersCount: 433,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 23,
    roomId: 'bot_live_23',
    active: true,
    displayName: 'Vania Oktavia',
    username: 'vania.oktavia',
    avatarColor: '#EC4899',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Request Lagu & Ngobrol Hangat',
    lockPriceCoins: 35,
    viewersCount: 469,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 24,
    roomId: 'bot_live_24',
    active: true,
    displayName: 'Nayla Salsabila',
    username: 'nayla.salsa',
    avatarColor: '#14B8A6',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_kuliner_wok_1797354464608.jpg',
    title: 'Masak Malam Bareng Nayla VIP',
    lockPriceCoins: 15,
    viewersCount: 401,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 25,
    roomId: 'bot_live_25',
    active: true,
    displayName: 'Rendi Kurniawan',
    username: 'rendi.kurnia',
    avatarColor: '#2563EB',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_gaming_desk_1797354464332.jpg',
    title: 'Push Rank Santai Room Private',
    lockPriceCoins: 40,
    viewersCount: 541,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 26,
    roomId: 'bot_live_26',
    active: true,
    displayName: 'Cantika Melati',
    username: 'cantika.melati',
    avatarColor: '#E11D48',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Sesi Private Studio Cantika',
    lockPriceCoins: 30,
    viewersCount: 458,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 27,
    roomId: 'bot_live_27',
    active: true,
    displayName: 'Intan Permata',
    username: 'intan.permata',
    avatarColor: '#D97706',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Live Akustik Eksklusif VIP',
    lockPriceCoins: 25,
    viewersCount: 507,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 28,
    roomId: 'bot_live_28',
    active: true,
    displayName: 'Bagas Pratama',
    username: 'bagas.pratama',
    avatarColor: '#059669',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_gaming_desk_1797354464332.jpg',
    title: 'Room Nongkrong & Kuis Seru',
    lockPriceCoins: 20,
    viewersCount: 394,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 29,
    roomId: 'bot_live_29',
    active: true,
    displayName: 'Salma Khairunnisa',
    username: 'salma.khaira',
    avatarColor: '#9333EA',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Ngobrol Tengah Malam Bareng Salma',
    lockPriceCoins: 25,
    viewersCount: 529,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 30,
    roomId: 'bot_live_30',
    active: true,
    displayName: 'Mawar Anggraini',
    username: 'mawar.anggraini',
    avatarColor: '#EA580C',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_kuliner_wok_1797354464608.jpg',
    title: 'Ngopi Santai Room Lock VIP',
    lockPriceCoins: 15,
    viewersCount: 445,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 31,
    roomId: 'bot_live_31',
    active: true,
    displayName: 'Tasya Kamila',
    username: 'tasya.vip',
    avatarColor: '#DB2777',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Cerita Malam Spesial Member',
    lockPriceCoins: 30,
    viewersCount: 493,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 32,
    roomId: 'bot_live_32',
    active: true,
    displayName: 'Galih Ramadhan',
    username: 'galih.rama',
    avatarColor: '#0369A1',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_gaming_desk_1797354464332.jpg',
    title: 'Turnamen Mini Private Room',
    lockPriceCoins: 45,
    viewersCount: 421,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 33,
    roomId: 'bot_live_33',
    active: true,
    displayName: 'Larasati Dewi',
    username: 'larasati.dewi',
    avatarColor: '#4F46E5',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Behind The Scene Pemotretan',
    lockPriceCoins: 35,
    viewersCount: 552,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 34,
    roomId: 'bot_live_34',
    active: true,
    displayName: 'Kirana Laras',
    username: 'kirana.laras',
    avatarColor: '#BE123C',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_kuliner_wok_1797354464608.jpg',
    title: 'Sesi Tanya Jawab Spesial Malam',
    lockPriceCoins: 20,
    viewersCount: 408,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 35,
    roomId: 'bot_live_35',
    active: true,
    displayName: 'Putri Handayani',
    username: 'putri.handa',
    avatarColor: '#0F766E',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Live Santai Karaoke VIP',
    lockPriceCoins: 25,
    viewersCount: 477,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 36,
    roomId: 'bot_live_36',
    active: true,
    displayName: 'Jihan Maulida',
    username: 'jihan.maulida',
    avatarColor: '#7C3AED',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Room Eksklusif Late Night VIP',
    lockPriceCoins: 50,
    viewersCount: 536,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 37,
    roomId: 'bot_live_37',
    active: true,
    displayName: 'Nisa Fitriani',
    username: 'nisa.fitriani',
    avatarColor: '#FE2C55',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Sapa Penonton & Obrolan Seru',
    lockPriceCoins: 20,
    viewersCount: 414,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 38,
    roomId: 'bot_live_38',
    active: true,
    displayName: 'Sherly Amelia',
    username: 'sherly.amelia',
    avatarColor: '#F59E0B',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_kuliner_wok_1797354464608.jpg',
    title: 'Mukbang Malam Khusus Member',
    lockPriceCoins: 15,
    viewersCount: 462,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 39,
    roomId: 'bot_live_39',
    active: true,
    displayName: 'Kevin Julio',
    username: 'kevin.julio',
    avatarColor: '#0284C7',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_gaming_desk_1797354464332.jpg',
    title: 'Live Lock Mabar Santai Weekend',
    lockPriceCoins: 30,
    viewersCount: 519,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 40,
    roomId: 'bot_live_40',
    active: true,
    displayName: 'Celine Natasha',
    username: 'celine.natasha',
    avatarColor: '#8B5CF6',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Sesi Exclusive Private Chat',
    lockPriceCoins: 40,
    viewersCount: 441,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 41,
    roomId: 'bot_live_41',
    active: true,
    displayName: 'Dewi Puspitasari',
    username: 'dewi.puspita',
    avatarColor: '#EC4899',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Nyanyi Bareng & Santai Malam',
    lockPriceCoins: 20,
    viewersCount: 498,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 42,
    roomId: 'bot_live_42',
    active: true,
    displayName: 'Hana Safitri',
    username: 'hana.safitri',
    avatarColor: '#14B8A6',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_kuliner_wok_1797354464608.jpg',
    title: 'Ngobrol Asik Room VIP Hana',
    lockPriceCoins: 25,
    viewersCount: 389,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 43,
    roomId: 'bot_live_43',
    active: true,
    displayName: 'Yuda Mahesa',
    username: 'yuda.mahesa',
    avatarColor: '#2563EB',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_gaming_desk_1797354464332.jpg',
    title: 'Mabar Squad VIP Malam Ini',
    lockPriceCoins: 35,
    viewersCount: 547,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 44,
    roomId: 'bot_live_44',
    active: true,
    displayName: 'Nabila Azhari',
    username: 'nabila.azhari',
    avatarColor: '#E11D48',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Sesi Cerita Hangat Eksklusif',
    lockPriceCoins: 30,
    viewersCount: 427,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 45,
    roomId: 'bot_live_45',
    active: true,
    displayName: 'Rika Damayanti',
    username: 'rika.damayanti',
    avatarColor: '#D97706',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Akustik Malam Khusus VIP',
    lockPriceCoins: 20,
    viewersCount: 503,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 46,
    roomId: 'bot_live_46',
    active: true,
    displayName: 'Ilham Firmansyah',
    username: 'ilham.firman',
    avatarColor: '#059669',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_gaming_desk_1797354464332.jpg',
    title: 'Room Santai & Obrolan Game',
    lockPriceCoins: 25,
    viewersCount: 455,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 47,
    roomId: 'bot_live_47',
    active: true,
    displayName: 'Aulia Rahman',
    username: 'aulia.rahman',
    avatarColor: '#9333EA',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Live Studio Eksklusif Aulia',
    lockPriceCoins: 35,
    viewersCount: 534,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 48,
    roomId: 'bot_live_48',
    active: true,
    displayName: 'Mega Lestari',
    username: 'mega.lestari',
    avatarColor: '#EA580C',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_kuliner_wok_1797354464608.jpg',
    title: 'Kuliner Malam Bareng Mega',
    lockPriceCoins: 15,
    viewersCount: 410,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 49,
    roomId: 'bot_live_49',
    active: true,
    displayName: 'Olivia Tan',
    username: 'olivia.tan',
    avatarColor: '#DB2777',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Ngobrol Malam Santai & Musik',
    lockPriceCoins: 40,
    viewersCount: 486,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 50,
    roomId: 'bot_live_50',
    active: true,
    displayName: 'Reza Pahlevi',
    username: 'reza.pahlevi',
    avatarColor: '#0369A1',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_gaming_desk_1797354464332.jpg',
    title: 'Challenge Malam Private Room',
    lockPriceCoins: 30,
    viewersCount: 439,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 51,
    roomId: 'bot_live_51',
    active: true,
    displayName: 'Jessica Halim',
    username: 'jessica.halim',
    avatarColor: '#4F46E5',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Sesi Private Eksklusif Jessica',
    lockPriceCoins: 45,
    viewersCount: 559,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 52,
    roomId: 'bot_live_52',
    active: true,
    displayName: 'Sari Wulandari',
    username: 'sari.wulan',
    avatarColor: '#BE123C',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_kuliner_wok_1797354464608.jpg',
    title: 'Resep Malam & Obrolan Hangat',
    lockPriceCoins: 20,
    viewersCount: 403,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 53,
    roomId: 'bot_live_53',
    active: true,
    displayName: 'Angelina Putri',
    username: 'angelina.vip',
    avatarColor: '#0F766E',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Room Spesial Request Lagu VIP',
    lockPriceCoins: 30,
    viewersCount: 515,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 54,
    roomId: 'bot_live_54',
    active: true,
    displayName: 'Dinda Permatasari',
    username: 'dinda.permata',
    avatarColor: '#7C3AED',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Cerita Larut Malam Bareng Dinda',
    lockPriceCoins: 25,
    viewersCount: 468,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 55,
    roomId: 'bot_live_55',
    active: true,
    displayName: 'Fiona Angelica',
    username: 'fiona.angel',
    avatarColor: '#FE2C55',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
    title: 'Live Lock Eksklusif Akhir Pekan',
    lockPriceCoins: 35,
    viewersCount: 495,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 56,
    roomId: 'bot_live_56',
    active: true,
    displayName: 'Tania Kurniawati',
    username: 'tania.kurnia',
    avatarColor: '#F59E0B',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_kuliner_wok_1797354464608.jpg',
    title: 'Ngopi Bareng & Curhat Malam',
    lockPriceCoins: 15,
    viewersCount: 422,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 57,
    roomId: 'bot_live_57',
    active: true,
    displayName: 'Aditya Nugraha',
    username: 'aditya.nugraha',
    avatarColor: '#0284C7',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_gaming_desk_1797354464332.jpg',
    title: 'Live Rank Push Room Private',
    lockPriceCoins: 50,
    viewersCount: 543,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
  {
    slot: 58,
    roomId: 'bot_live_58',
    active: true,
    displayName: 'Vanesha Priscilia',
    username: 'vanesha.vip',
    avatarColor: '#8B5CF6',
    avatarUrl: null,
    coverImage: '/assets/bot-covers/live_art_studio_1797354464331.jpg',
    title: 'Room VIP Spesial Tengah Malam',
    lockPriceCoins: 40,
    viewersCount: 479,
    viewersMin: 380,
    viewersMax: 570,
    videoUrl: null,
  },
];

const botLiveCurrentViewers = new Map<string, number>();

function getBotEffectiveViewerCount(room: LiveRoom | undefined, fallbackRoomId: string): number {
  const baseViewers = getLiveViewerCount(fallbackRoomId);
  if (!room?.isBotLive) return baseViewers;
  const minV = typeof room.botViewersMin === 'number' ? room.botViewersMin : 0;
  const maxV = typeof room.botViewersMax === 'number' ? Math.max(minV, room.botViewersMax) : Math.max(minV, room.botViewersCount ?? 0);
  const current = botLiveCurrentViewers.get(room.id) ?? room.botViewersCount ?? minV;
  const clamped = Math.min(maxV, Math.max(minV, current));
  return Math.max(baseViewers, clamped);
}

function ensureBotLiveSlotsAndRooms(targetStore: StoreData): BotLiveSlot[] {
  const existing = Array.isArray(targetStore.botLiveSlots) ? targetStore.botLiveSlots : [];
  const nextSlots: BotLiveSlot[] = DEFAULT_BOT_LIVE_SLOTS.map((def) => {
    const found = existing.find((s) => s.slot === def.slot);
    if (!found) {
      return { ...def, updatedAt: Date.now() };
    }
    return {
      slot: def.slot,
      roomId: def.roomId,
      active: typeof found.active === 'boolean' ? found.active : def.active,
      displayName:
        typeof found.displayName === 'string' && found.displayName.trim()
          ? found.displayName.trim().slice(0, 40)
          : def.displayName,
      username:
        typeof found.username === 'string' && found.username.trim()
          ? found.username.trim().toLowerCase().replace(/^@+/, '').slice(0, 24)
          : def.username,
      avatarColor:
        typeof found.avatarColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(found.avatarColor)
          ? found.avatarColor
          : def.avatarColor,
      avatarUrl: isValidStoredMediaUrl(found.avatarUrl, 'avatar_') ? found.avatarUrl : null,
      coverImage:
        typeof found.coverImage === 'string' && found.coverImage.trim()
          ? found.coverImage.trim().replace(/^\/src\/assets\/images\//, '/assets/bot-covers/')
          : def.coverImage,
      title:
        typeof found.title === 'string' && found.title.trim()
          ? found.title.trim().slice(0, 80)
          : def.title,
      lockPriceCoins:
        typeof found.lockPriceCoins === 'number' && Number.isFinite(found.lockPriceCoins)
          ? Math.min(100_000, Math.max(1, Math.floor(found.lockPriceCoins)))
          : def.lockPriceCoins,
      viewersMin: (function () {
        const rawMin =
          typeof found.viewersMin === 'number' && Number.isFinite(found.viewersMin)
            ? Math.min(999_999, Math.max(0, Math.floor(found.viewersMin)))
            : def.viewersMin ?? 380;
        const rawMax =
          typeof found.viewersMax === 'number' && Number.isFinite(found.viewersMax)
            ? Math.min(999_999, Math.max(0, Math.floor(found.viewersMax)))
            : def.viewersMax ?? 570;
        return Math.min(rawMin, rawMax);
      })(),
      viewersMax: (function () {
        const rawMin =
          typeof found.viewersMin === 'number' && Number.isFinite(found.viewersMin)
            ? Math.min(999_999, Math.max(0, Math.floor(found.viewersMin)))
            : def.viewersMin ?? 380;
        const rawMax =
          typeof found.viewersMax === 'number' && Number.isFinite(found.viewersMax)
            ? Math.min(999_999, Math.max(0, Math.floor(found.viewersMax)))
            : def.viewersMax ?? 570;
        return Math.max(rawMin, rawMax);
      })(),
      viewersCount: (function () {
        const rawMin =
          typeof found.viewersMin === 'number' && Number.isFinite(found.viewersMin)
            ? Math.min(999_999, Math.max(0, Math.floor(found.viewersMin)))
            : def.viewersMin ?? 380;
        const rawMax =
          typeof found.viewersMax === 'number' && Number.isFinite(found.viewersMax)
            ? Math.min(999_999, Math.max(0, Math.floor(found.viewersMax)))
            : def.viewersMax ?? 570;
        const lo = Math.min(rawMin, rawMax);
        const hi = Math.max(rawMin, rawMax);
        const base =
          typeof found.viewersCount === 'number' && Number.isFinite(found.viewersCount)
            ? Math.floor(found.viewersCount)
            : def.viewersCount;
        return Math.min(hi, Math.max(lo, base));
      })(),
      videoUrl:
        typeof found.videoUrl === 'string' && found.videoUrl.trim()
          ? found.videoUrl.trim()
          : null,
      updatedAt: typeof found.updatedAt === 'number' ? found.updatedAt : Date.now(),
    };
  });

  targetStore.botLiveSlots = nextSlots;

  for (const s of nextSlots) {
    const idx = targetStore.rooms.findIndex((r) => r.id === s.roomId);
    const prevStartedAt = idx >= 0 ? targetStore.rooms[idx].startedAt : Date.now() - s.slot * 480_000;
    const prevLikes = idx >= 0 ? targetStore.rooms[idx].likesCount : 120 + s.slot * 47;
    const prevGifts = idx >= 0 ? targetStore.rooms[idx].giftsCoins : 0;
    const minV = typeof s.viewersMin === 'number' ? s.viewersMin : 380;
    const maxV = typeof s.viewersMax === 'number' ? Math.max(minV, s.viewersMax) : 570;
    const existingLive = botLiveCurrentViewers.get(s.roomId);
    const spreadStart =
      maxV > minV && s.viewersCount <= minV
        ? Math.min(maxV, minV + Math.round(((s.slot * 0.27) % 0.82) * (maxV - minV)))
        : Math.min(maxV, Math.max(minV, s.viewersCount));
    const currentViewers =
      typeof existingLive === 'number'
        ? Math.min(maxV, Math.max(minV, existingLive))
        : spreadStart;
    botLiveCurrentViewers.set(s.roomId, currentViewers);

    const syncedRoom: LiveRoom = {
      id: s.roomId,
      kind: 'live',
      isBotLive: true,
      botSlot: s.slot,
      botViewersCount: s.viewersCount,
      botViewersMin: minV,
      botViewersMax: maxV,
      hostId: `bot_host_${s.slot}`,
      hostUsername: s.username,
      hostDisplayName: s.displayName,
      hostAvatarColor: s.avatarColor,
      hostAvatarUrl: s.avatarUrl,
      hostVerified: true,
      title: s.title,
      category: 'VIP',
      coverImage: s.coverImage,
      videoUrl: s.videoUrl || undefined,
      viewersCount: currentViewers,
      likesCount: prevLikes,
      giftsCoins: prevGifts,
      startedAt: prevStartedAt,
      isLive: s.active,
      lockPriceCoins: s.lockPriceCoins,
    };

    if (idx >= 0) {
      targetStore.rooms[idx] = syncedRoom;
    } else {
      targetStore.rooms.push(syncedRoom);
    }
    if (!targetStore.commentsByRoom[s.roomId]) {
      targetStore.commentsByRoom[s.roomId] = [
        {
          id: `msg_bot_welcome_${s.slot}`,
          roomId: s.roomId,
          userId: `bot_host_${s.slot}`,
          username: s.username,
          displayName: s.displayName,
          avatarColor: s.avatarColor,
          text: `Selamat datang di Live Lock ${s.displayName}!`,
          kind: 'join',
          isHost: true,
          createdAt: prevStartedAt,
        },
      ];
    }
  }

  return nextSlots;
}

function findBotSlotByIdOrUsername(targetIdOrUsername: string): BotLiveSlot | undefined {
  const clean = targetIdOrUsername.trim().toLowerCase().replace(/^@+/, '');
  if (!clean) return undefined;
  const slots = ensureBotLiveSlotsAndRooms(store);
  const byHostId = /^bot_host_(\d+)$/.exec(clean);
  if (byHostId) {
    const slotNum = Number(byHostId[1]);
    return slots.find((s) => s.slot === slotNum);
  }
  return slots.find((s) => s.username.toLowerCase() === clean);
}

function getBotHostId(slot: BotLiveSlot): string {
  return `bot_host_${slot.slot}`;
}

function getBotFollowersCount(hostId: string): number {
  let count = 0;
  for (const u of store.users) {
    if (Array.isArray(u.followingIds) && u.followingIds.includes(hostId)) {
      count += 1;
    }
  }
  return count;
}

function getBotFeedVideos(slotNum: number): LiveRoom[] {
  const hostId = `bot_host_${slotNum}`;
  return store.rooms
    .filter((r) => r.hostId === hostId && r.kind === 'video' && r.isLive)
    .sort((a, b) => b.startedAt - a.startedAt);
}

const CHECKIN_REWARDS = [1000, 1500, 2000, 2500, 3000, 4000, 6000];
const REFERRAL_REWARD_SALDO = 3000;
const WATCH_VIDEO_TARGET_SECONDS = 20 * 60;
const INVITE_15_TARGET = 30;
const INVITE_15_REWARD_SALDO = 1500000;
const MIN_WITHDRAWAL_SALDO = 20000;
const ALLOWED_WITHDRAWAL_AMOUNTS = new Set([20000, 50000, 100000, 200000]);
const WITHDRAWAL_METHODS = new Set(['DANA', 'GoPay', 'OVO', 'ShopeePay', 'Transfer Bank']);

const MISSION_CATALOG: ReadonlyArray<{
  id: EventMission['id'];
  title: string;
  description: string;
  rewardSaldo: number;
  target?: number;
}> = [
  {
    id: 'watch_video',
    title: 'Tonton selama 20 menit',
    description: 'Tonton video atau live di Beranda selama 20 menit untuk membuka bonus.',
    rewardSaldo: 2000,
    target: WATCH_VIDEO_TARGET_SECONDS,
  },
  {
    id: 'invite_15',
    title: 'Undang 30 teman',
    description: 'Ajak 30 teman bergabung pakai kode undangan Anda.',
    rewardSaldo: INVITE_15_REWARD_SALDO,
    target: INVITE_15_TARGET,
  },
  {
    id: 'upload_video',
    title: 'Unggah 1 video hari ini',
    description: 'Posting video baru dari kamera atau galeri.',
    rewardSaldo: 2000,
  },
  {
    id: 'go_live',
    title: 'Mulai siaran LIVE hari ini',
    description: 'Siarkan langsung minimal 1 kali hari ini.',
    rewardSaldo: 6000,
  },
];

function getWibDateKey(ts: number = Date.now()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date(ts));
}

function getPrevWibDateKey(): string {
  return getWibDateKey(Date.now() - 24 * 60 * 60 * 1000);
}

function normalizeClientIp(req: Request): string {
  const raw = String(req.ip || req.socket.remoteAddress || '').trim().toLowerCase();
  if (!raw || raw === 'unknown') return '';
  if (raw.startsWith('::ffff:')) return raw.slice(7);
  return raw;
}

function getClientIpHash(req: Request): string | null {
  const normalized = normalizeClientIp(req);
  if (!normalized) return null;
  return crypto.createHmac('sha256', SESSION_SECRET).update(`ip:${normalized}`).digest('hex');
}

function generateReferralCode(username: string, uid: string): string {
  const clean = username.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 5) || 'KLIP';
  const suffix = crypto.createHash('sha256').update(uid).digest('hex').slice(0, 4).toUpperCase();
  return `${clean}${suffix}`;
}

function getOrCreateUserEvent(data: StoreData, user: StoredUser): UserEventRecord {
  if (!data.userEvents) data.userEvents = {};
  const existing = data.userEvents[user.id];
  if (existing) {
    if (!existing.referralCode) {
      existing.referralCode = generateReferralCode(user.username, user.id);
    }
    if (!existing.progressByDate) existing.progressByDate = {};
    if (!existing.claimedByDate) existing.claimedByDate = {};
    if (!existing.watchSecondsByDate) existing.watchSecondsByDate = {};
    if (!existing.lastWatchTickByDate) existing.lastWatchTickByDate = {};
    return existing;
  }
  const created: UserEventRecord = {
    checkInStreak: 0,
    lastCheckInDate: null,
    progressByDate: {},
    claimedByDate: {},
    referralCode: generateReferralCode(user.username, user.id),
    referralsCount: 0,
    referredBy: null,
  };
  data.userEvents[user.id] = created;
  return created;
}

function pruneOldEventDates(record: UserEventRecord, todayKey: string): void {
  const keep = new Set([todayKey, getPrevWibDateKey()]);
  for (const key of Object.keys(record.progressByDate)) {
    if (!keep.has(key)) delete record.progressByDate[key];
  }
  for (const key of Object.keys(record.claimedByDate)) {
    if (!keep.has(key)) delete record.claimedByDate[key];
  }
  if (record.watchSecondsByDate) {
    for (const key of Object.keys(record.watchSecondsByDate)) {
      if (!keep.has(key)) delete record.watchSecondsByDate[key];
    }
  }
  if (record.lastWatchTickByDate) {
    for (const key of Object.keys(record.lastWatchTickByDate)) {
      if (!keep.has(key)) delete record.lastWatchTickByDate[key];
    }
  }
}

function creditEventSaldo(user: StoredUser, amountRp: number): void {
  const current = typeof user.eventSaldo === 'number' ? user.eventSaldo : 0;
  user.eventSaldo = current + amountRp;
}

function buildEventState(data: StoreData, user: StoredUser): EventState {
  const record = getOrCreateUserEvent(data, user);
  const todayKey = getWibDateKey();
  const prevKey = getPrevWibDateKey();
  const checkedInToday = record.lastCheckInDate === todayKey;

  let displayStreak = record.checkInStreak;
  if (!checkedInToday && record.lastCheckInDate !== prevKey) {
    displayStreak = 0;
  }
  const nextDayIndex = checkedInToday
    ? displayStreak % CHECKIN_REWARDS.length
    : displayStreak % CHECKIN_REWARDS.length;
  const nextCheckInDay = checkedInToday
    ? Math.min(CHECKIN_REWARDS.length, displayStreak)
    : nextDayIndex + 1;
  const nextCheckInReward = CHECKIN_REWARDS[nextDayIndex] ?? CHECKIN_REWARDS[0];

  const todayProgress = new Set(record.progressByDate[todayKey] ?? []);
  const todayClaimed = new Set(record.claimedByDate[todayKey] ?? []);

  const hasUploadedVideoToday = data.rooms.some(
    (r) => r.hostId === user.id && r.kind === 'video' && getWibDateKey(r.startedAt) === todayKey
  );
  const hasStartedLiveToday = data.rooms.some(
    (r) => r.hostId === user.id && r.kind !== 'video' && getWibDateKey(r.startedAt) === todayKey
  );

  const missions: EventMission[] = MISSION_CATALOG.map((m) => {
    if (m.id === 'invite_15') {
      const target = m.target ?? INVITE_15_TARGET;
      const progress = Math.min(Math.max(0, record.referralsCount), target);
      return {
        id: m.id,
        title: m.title,
        description: m.description,
        rewardSaldo: m.rewardSaldo,
        completed: record.referralsCount >= target,
        claimed: Boolean(record.invite15Claimed),
        progress,
        target,
      };
    }
    if (m.id === 'watch_video') {
      const target = m.target ?? WATCH_VIDEO_TARGET_SECONDS;
      const watchedSec = Math.max(0, Math.floor(record.watchSecondsByDate?.[todayKey] ?? 0));
      const progress = Math.min(target, watchedSec);
      const completed = watchedSec >= target || todayProgress.has(m.id);
      return {
        id: m.id,
        title: m.title,
        description: m.description,
        rewardSaldo: m.rewardSaldo,
        completed,
        claimed: todayClaimed.has(m.id),
        progress: completed ? target : progress,
        target,
      };
    }
    let completed = todayProgress.has(m.id);
    if (m.id === 'upload_video' && hasUploadedVideoToday) completed = true;
    if (m.id === 'go_live' && hasStartedLiveToday) completed = true;
    return {
      id: m.id,
      title: m.title,
      description: m.description,
      rewardSaldo: m.rewardSaldo,
      completed,
      claimed: todayClaimed.has(m.id),
    };
  });

  return {
    saldoBalance: typeof user.eventSaldo === 'number' ? user.eventSaldo : 0,
    todayKey,
    checkInStreak: displayStreak,
    checkedInToday,
    checkInRewards: CHECKIN_REWARDS,
    nextCheckInDay,
    nextCheckInReward,
    missions,
    referralCode: record.referralCode,
    referralsCount: record.referralsCount,
    referredBy: record.referredBy,
    referralRewardSaldo: REFERRAL_REWARD_SALDO,
  };
}

const VALID_CATEGORIES = new Set<Exclude<StreamCategory, 'Semua'>>([
  'Musik',
  'Kuliner',
  'Gaming',
  'Seni',
  'Obrolan',
  'Live Video',
  'VIP',
]);

const AVATAR_PALETTE = [
  '#FE2C55',
  '#EA580C',
  '#D97706',
  '#0D9488',
  '#2563EB',
  '#7C3AED',
  '#DB2777',
];

const GIFT_MAP: Record<string, { name: string; coins: number }> = {
  rose: { name: 'Mawar', coins: 1 },
  coffee: { name: 'Kopi Susu', coins: 10 },
  crown: { name: 'Mahkota', coins: 99 },
  fireworks: { name: 'Kembang Api', coins: 299 },
};

function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function signToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token: string): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: unknown;
      exp?: unknown;
    };
    if (typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    return parsed.sub;
  } catch {
    return null;
  }
}

function getApprovedTopUpCoins(userId: string): number {
  return (store.topUpRequests ?? []).reduce((sum, r) => {
    if (r.userId === userId && r.status === 'approved') {
      return sum + (Number.isFinite(r.coins) ? r.coins : 0);
    }
    return sum;
  }, 0);
}

function hasRequiredTopUp(userId: string): boolean {
  return getApprovedTopUpCoins(userId) >= MIN_APPROVED_TOPUP_COINS;
}

function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarColor: user.avatarColor,
    avatarUrl: isValidStoredMediaUrl(user.avatarUrl, 'avatar_') ? user.avatarUrl : null,
    bio: user.bio,
    followersCount: user.followersCount,
    followingIds: user.followingIds,
    createdAt: user.createdAt,
    settings: normalizeUserSettings(user.settings),
    coinBalance: typeof user.coinBalance === 'number' ? user.coinBalance : 0,
    approvedTopUpCoins: getApprovedTopUpCoins(user.id),
    eventSaldo: typeof user.eventSaldo === 'number' ? user.eventSaldo : 0,
    giftEarningsCoins: typeof user.giftEarningsCoins === 'number' ? user.giftEarningsCoins : 0,
    isVerified: Boolean(user.isVerified),
    isVip: getApprovedTopUpCoins(user.id) >= MIN_APPROVED_TOPUP_COINS,
    liveApproved: Boolean(user.liveApproved),
    canGoLive: canUserGoLive(user),
    monetization: normalizeMonetization(user.monetization),
    payoutAccount: user.payoutAccount ?? null,
    isBlocked: Boolean(user.isBlocked),
    blockedReason: user.blockedReason ?? null,
    blockedAt: user.blockedAt ?? null,
    warningMessage: user.warningMessage ?? null,
    warningCount: typeof user.warningCount === 'number' ? user.warningCount : 0,
    warnedAt: user.warnedAt ?? null,
  };
}

function createInitialStore(): StoreData {
  const now = Date.now();
  const hostMusic: StoredUser = {
    id: 'creator_nadia',
    username: 'nadia.akustik',
    displayName: 'Nadia Larasati',
    email: 'nadia@kliplive.local',
    passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
    avatarColor: '#FE2C55',
    bio: 'Sesi akustik malam dari kamar studio Jakarta.',
    followersCount: 18400,
    followingIds: [],
    createdAt: now - 86400000 * 30,
  };
  const hostFood: StoredUser = {
    id: 'creator_wayan',
    username: 'warung.maswayan',
    displayName: 'Mas Wayan Kuliner',
    email: 'wayan@kliplive.local',
    passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
    avatarColor: '#EA580C',
    bio: 'Masak nasi goreng kaki lima live setiap malam.',
    followersCount: 24900,
    followingIds: [],
    createdAt: now - 86400000 * 45,
  };
  const hostGaming: StoredUser = {
    id: 'creator_rizky',
    username: 'rizky.arena',
    displayName: 'Rizky Pratama',
    email: 'rizky@kliplive.local',
    passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
    avatarColor: '#2563EB',
    bio: 'Mabar ranked santai sambil ngobrol di kolom komentar.',
    followersCount: 12100,
    followingIds: [],
    createdAt: now - 86400000 * 18,
  };
  const hostArt: StoredUser = {
    id: 'creator_clara',
    username: 'clara.ilustrasi',
    displayName: 'Clara Wijaya',
    email: 'clara@kliplive.local',
    passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
    avatarColor: '#0D9488',
    bio: 'Sketsa karakter digital dan review portofolio.',
    followersCount: 9300,
    followingIds: [],
    createdAt: now - 86400000 * 12,
  };

  const rooms: LiveRoom[] = [];
  const commentsByRoom: Record<string, LiveComment[]> = {};

  return {
    users: [hostMusic, hostFood, hostGaming, hostArt],
    rooms,
    commentsByRoom,
  };
}

function isValidStoreData(value: unknown): value is StoreData {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<StoreData>;
  return (
    Array.isArray(candidate.users) &&
    Array.isArray(candidate.rooms) &&
    Boolean(candidate.commentsByRoom && typeof candidate.commentsByRoom === 'object')
  );
}

function readStoreFile(filePath: string): StoreData | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    return isValidStoreData(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function loadStore(): StoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const primary = readStoreFile(STORE_PATH);
  if (primary) {
    return primary;
  }
  const backup = readStoreFile(STORE_BACKUP_PATH);
  if (backup) {
    saveStore(backup);
    return backup;
  }
  const initial = createInitialStore();
  saveStore(initial);
  return initial;
}

const SAVE_DEBOUNCE_MS = 300;
const BACKUP_INTERVAL_MS = 30_000;
const MAX_TRANSACTIONS_KEEP = 2_000;

let pendingSaveData: StoreData | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saveInFlight = false;
let lastBackupAt = 0;

function flushStoreSync(data: StoreData): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  pendingSaveData = null;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  const serialized = JSON.stringify(data);
  const fd = fs.openSync(tmpPath, 'w');
  try {
    fs.writeFileSync(fd, serialized, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  if (fs.existsSync(STORE_PATH)) {
    try {
      fs.copyFileSync(STORE_PATH, STORE_BACKUP_PATH);
      lastBackupAt = Date.now();
    } catch {
      // Proceed with atomic replace even if backup copy fails
    }
  }
  fs.renameSync(tmpPath, STORE_PATH);
}

const DATABASE_URL = (process.env.DATABASE_URL || '').trim();
let pgPool: pg.Pool | null = null;
let pgReady = false;

function createPgPool(): pg.Pool | null {
  if (!DATABASE_URL) return null;
  let useSsl: boolean | { rejectUnauthorized: boolean } = { rejectUnauthorized: false };
  try {
    const parsed = new URL(DATABASE_URL);
    const host = parsed.hostname.toLowerCase();
    const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
    if (
      sslMode === 'disable' ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.railway.internal')
    ) {
      useSsl = false;
    }
  } catch {
    useSsl = false;
  }
  return new pg.Pool({
    connectionString: DATABASE_URL,
    ssl: useSsl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
}

async function upsertStoreToPostgres(data: StoreData): Promise<void> {
  if (!pgPool || !pgReady) return;
  const serialized = JSON.stringify(data);
  await pgPool.query(
    `INSERT INTO app_state (key, data, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE
     SET data = EXCLUDED.data, updated_at = NOW()`,
    ['main', serialized]
  );
}

async function initPostgresAndSyncStore(): Promise<void> {
  pgPool = createPgPool();
  if (!pgPool) return;

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await pgPool.query(`
        CREATE TABLE IF NOT EXISTS app_state (
          key TEXT PRIMARY KEY,
          data JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      pgReady = true;

      const result = await pgPool.query<{ data: unknown }>(
        'SELECT data FROM app_state WHERE key = $1',
        ['main']
      );
      const row = result.rows[0];
      if (row && isValidStoreData(row.data)) {
        const dbData = row.data;
        store.users = dbData.users;
        store.rooms = dbData.rooms;
        store.commentsByRoom = dbData.commentsByRoom;
        store.transactions = dbData.transactions;
        store.supportReports = dbData.supportReports;
        store.userEvents = dbData.userEvents;
        store.topUpRequests = dbData.topUpRequests;
        store.withdrawals = dbData.withdrawals;
        store.paymentSettings = dbData.paymentSettings;
        store.referralUsedIpHashes = dbData.referralUsedIpHashes;
        store.directMessages = Array.isArray(dbData.directMessages) ? dbData.directMessages : [];
        if (cleanupStaleLiveRooms(store)) {
          await upsertStoreToPostgres(store);
        }
        console.log('[postgres] Terhubung dan data berhasil dimuat dari PostgreSQL.');
      } else {
        await upsertStoreToPostgres(store);
        console.log('[postgres] Terhubung. Data awal dari store.json berhasil dimigrasikan ke PostgreSQL.');
      }
      return;
    } catch (err) {
      pgReady = false;
      console.warn(
        `[postgres] Percobaan koneksi ${attempt}/3 gagal:`,
        err instanceof Error ? err.message : err
      );
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
  }
  console.warn('[postgres] Melanjutkan dengan fallback penyimpanan store.json lokal.');
}

async function runAsyncFlush(): Promise<void> {
  if (saveInFlight || !pendingSaveData) return;
  const dataToWrite = pendingSaveData;
  pendingSaveData = null;
  saveInFlight = true;
  const tmpPath = `${STORE_PATH}.tmp`;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      await fs.promises.mkdir(DATA_DIR, { recursive: true });
    }
    const serialized = JSON.stringify(dataToWrite);
    await fs.promises.writeFile(tmpPath, serialized, 'utf8');
    const now = Date.now();
    if (now - lastBackupAt >= BACKUP_INTERVAL_MS && fs.existsSync(STORE_PATH)) {
      try {
        await fs.promises.copyFile(STORE_PATH, STORE_BACKUP_PATH);
        lastBackupAt = now;
      } catch {
        // Proceed with atomic rename even if backup copy fails
      }
    }
    await fs.promises.rename(tmpPath, STORE_PATH);
    if (pgPool && pgReady) {
      await pgPool.query(
        `INSERT INTO app_state (key, data, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE
         SET data = EXCLUDED.data, updated_at = NOW()`,
        ['main', serialized]
      );
    }
  } catch (err) {
    console.error('[store] Gagal menyimpan data secara asinkron:', err);
  } finally {
    saveInFlight = false;
    if (pendingSaveData && !saveTimer) {
      saveTimer = setTimeout(() => {
        saveTimer = null;
        void runAsyncFlush();
      }, SAVE_DEBOUNCE_MS);
    }
  }
}

function saveStore(data: StoreData): void {
  pendingSaveData = data;
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void runAsyncFlush();
  }, SAVE_DEBOUNCE_MS);
}

const SEED_DEMO_ROOM_IDS = new Set([
  'room_akustik_malam',
  'room_nasgor_malam',
  'room_ranked_malam',
  'room_sketsa_karakter',
]);

function cleanupStaleLiveRooms(data: StoreData): boolean {
  let changed = false;
  const beforeLen = data.rooms.length;
  data.rooms = data.rooms.filter((r) => !SEED_DEMO_ROOM_IDS.has(r.id));
  if (data.rooms.length !== beforeLen) {
    changed = true;
    for (const demoId of SEED_DEMO_ROOM_IDS) {
      delete data.commentsByRoom[demoId];
    }
  }
  // On server boot, no broadcaster WebSocket is actively connected yet,
  // so mark any previously active non-video live rooms as ended.
  for (const room of data.rooms) {
    if (!isStaticPost(room) && room.isLive) {
      room.isLive = false;
      changed = true;
    }
  }
  return changed;
}

const store = loadStore();
if (cleanupStaleLiveRooms(store)) {
  saveStore(store);
}

// Flush data safely during graceful redeploy/shutdown signals (e.g. Railway)
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    try {
      flushStoreSync(store);
    } catch {
      // Ignore write errors during shutdown
    }
    if (pgPool && pgReady) {
      const pool = pgPool;
      Promise.race([
        upsertStoreToPostgres(store).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ])
        .then(() => pool.end().catch(() => {}))
        .finally(() => process.exit(0));
      return;
    }
    process.exit(0);
  });
}

// Track active WebSocket connections, room presence, and WebRTC signaling sockets
const roomSubscribers = new Map<string, Set<WebSocket>>();
const socketRoom = new Map<WebSocket, string | null>();
const socketUserId = new Map<WebSocket, string | null>();
const socketToId = new Map<WebSocket, string>();
const idToSocket = new Map<string, WebSocket>();
const HOST_DISCONNECT_GRACE_MS = 8_000;
const HOST_STARTUP_GRACE_MS = 15_000;
const roomHostSocket = new Map<string, WebSocket>();
const hostGraceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const latestLiveFrame = new Map<string, string>();
const socketLastFrameAt = new Map<WebSocket, number>();
const socketLastAudioAt = new Map<WebSocket, number>();

function clearHostGraceTimer(roomId: string): void {
  const timer = hostGraceTimers.get(roomId);
  if (timer) {
    clearTimeout(timer);
    hostGraceTimers.delete(roomId);
  }
}

function endLiveRoom(roomId: string, wss: WebSocketServer): boolean {
  clearHostGraceTimer(roomId);
  roomHostSocket.delete(roomId);
  latestLiveFrame.delete(roomId);
  const room = store.rooms.find((r) => r.id === roomId && r.kind !== 'video' && r.isLive);
  if (!room) return false;
  room.isLive = false;
  if (store.unlockedRoomViewers && store.unlockedRoomViewers[room.id]) {
    delete store.unlockedRoomViewers[room.id];
  }
  saveStore(store);
  broadcastAll(wss, { type: 'room:ended', roomId: room.id });
  return true;
}

function scheduleHostEnd(roomId: string, wss: WebSocketServer, delayMs: number): void {
  clearHostGraceTimer(roomId);
  const timer = setTimeout(() => {
    hostGraceTimers.delete(roomId);
    const activeHost = roomHostSocket.get(roomId);
    if (!activeHost || activeHost.readyState !== WebSocket.OPEN) {
      endLiveRoom(roomId, wss);
    }
  }, delayMs);
  hostGraceTimers.set(roomId, timer);
}

function getLiveViewerCount(roomId: string): number {
  return roomSubscribers.get(roomId)?.size ?? 0;
}

const videoViewCooldowns = new Map<string, number>();
const VIDEO_VIEW_COOLDOWN_MS = 30_000;

function getVideoCommentsCount(roomId: string): number {
  const list = store.commentsByRoom[roomId] ?? [];
  let count = 0;
  for (const c of list) {
    if (c.kind === 'comment') count += 1;
  }
  return count;
}

function getPersistentViewsCount(room: LiveRoom): number {
  return Math.max(0, Math.floor(room.viewsCount ?? 0));
}

function computeFypScore(room: LiveRoom, now = Date.now()): number {
  const views = getPersistentViewsCount(room);
  const likes = Math.max(0, room.likesCount ?? 0);
  const comments = getVideoCommentsCount(room.id);
  const gifts = Math.max(0, room.giftsCoins ?? 0);
  const ageHours = Math.max(0, (now - (room.startedAt || now)) / 3_600_000);
  const engagement =
    views * 1 + likes * 4 + comments * 6 + Math.min(gifts, 5000) * 0.5 + (room.hostVerified ? 15 : 0);
  const freshnessBoost = ageHours < 1 ? 80 : ageHours < 6 ? 45 : ageHours < 24 ? 20 : 0;
  const score = (engagement + freshnessBoost) / Math.pow(ageHours + 2, 0.55);
  return Math.round(score * 100) / 100;
}

function rankFypVideos(rooms: LiveRoom[]): LiveRoom[] {
  const now = Date.now();
  const scored = rooms
    .map((r) => ({ room: r, score: computeFypScore(r, now) }))
    .sort((a, b) => b.score - a.score || b.room.startedAt - a.room.startedAt);

  // Interleave creators so one account does not stack multiple back-to-back videos at the top of FYP
  const result: LiveRoom[] = [];
  const pool = [...scored];
  let lastHostId: string | null = null;
  while (pool.length > 0) {
    let pickIdx = pool.findIndex((item) => item.room.hostId !== lastHostId);
    if (pickIdx === -1) pickIdx = 0;
    const [picked] = pool.splice(pickIdx, 1);
    result.push(picked.room);
    lastHostId = picked.room.hostId;
  }
  return result;
}

function getRoomLockPrice(room: LiveRoom): number {
  if (isStaticPost(room)) return 0;
  const price = typeof room.lockPriceCoins === 'number' ? Math.floor(room.lockPriceCoins) : 0;
  return price > 0 ? price : 0;
}

function hasViewerUnlockedRoom(room: LiveRoom, userId: string | null | undefined): boolean {
  const price = getRoomLockPrice(room);
  if (price <= 0) return true;
  if (!userId) return false;
  if (room.hostId === userId) return true;
  const list = store.unlockedRoomViewers?.[room.id];
  return Array.isArray(list) && list.includes(userId);
}

function getOptionalRequestUserId(req: Request): string | null {
  const bearer = extractBearerToken(req);
  const cookieToken = bearer ? null : extractCookieToken(req);
  const token = bearer || (cookieToken && isCsrfSafe(req) ? cookieToken : null);
  return token ? verifyToken(token) : null;
}

function serializeRoom(room: LiveRoom, viewerUserId?: string | null): LiveRoom {
  if (isStaticPost(room)) {
    const viewsCount = getPersistentViewsCount(room);
    return {
      ...room,
      viewsCount,
      viewersCount: viewsCount,
      commentsCount: getVideoCommentsCount(room.id),
      fypScore: computeFypScore(room),
      lockPriceCoins: 0,
      isUnlocked: true,
    };
  }
  const lockPriceCoins = getRoomLockPrice(room);
  const isUnlocked = hasViewerUnlockedRoom(room, viewerUserId);
  const effectiveViewers = getBotEffectiveViewerCount(room, room.id);
  return {
    ...room,
    viewersCount: effectiveViewers,
    commentsCount: getVideoCommentsCount(room.id),
    lockPriceCoins,
    isUnlocked,
    videoUrl: room.isBotLive && !isUnlocked ? undefined : room.videoUrl,
  };
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(roomId: string, payload: unknown, authedOnly = false): void {
  const subs = roomSubscribers.get(roomId);
  if (!subs) return;
  const serialized = JSON.stringify(payload);
  for (const client of subs) {
    if (client.readyState !== WebSocket.OPEN) continue;
    if (authedOnly && !socketUserId.get(client)) continue;
    client.send(serialized);
  }
}

function broadcastAll(wss: WebSocketServer, payload: unknown): void {
  const serialized = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}

function broadcastAuthed(wss: WebSocketServer, payload: unknown): void {
  const serialized = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN && socketUserId.get(client)) {
      client.send(serialized);
    }
  }
}

function sendToUserSockets(
  userId: string,
  payload: unknown,
  opts?: { disconnectAuth?: boolean; wss?: WebSocketServer }
): void {
  const serialized = JSON.stringify(payload);
  for (const [client, uid] of Array.from(socketUserId.entries())) {
    if (uid !== userId) continue;
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
    if (opts?.disconnectAuth) {
      socketUserId.set(client, null);
      if (opts.wss) {
        leaveCurrentRoom(client, opts.wss);
      }
    }
  }
}

function leaveCurrentRoom(ws: WebSocket, wss: WebSocketServer): void {
  const current = socketRoom.get(ws);
  if (!current) return;
  const subs = roomSubscribers.get(current);
  if (subs) {
    subs.delete(ws);
    if (subs.size === 0) {
      roomSubscribers.delete(current);
    }
  }
  const hostWs = roomHostSocket.get(current);
  if (hostWs === ws) {
    roomHostSocket.delete(current);
    latestLiveFrame.delete(current);
    broadcastToRoom(current, { type: 'rtc:host-left', roomId: current });
    scheduleHostEnd(current, wss, HOST_DISCONNECT_GRACE_MS);
  } else if (hostWs && hostWs.readyState === WebSocket.OPEN) {
    const viewerId = socketToId.get(ws);
    if (viewerId) {
      sendJson(hostWs, { type: 'rtc:viewer-left', roomId: current, viewerId });
    }
  }
  socketRoom.set(ws, null);
  const leftRoom = store.rooms.find((r) => r.id === current);
  if (!leftRoom || !isStaticPost(leftRoom)) {
    const effectiveViewers = getBotEffectiveViewerCount(leftRoom, current);
    broadcastAll(wss, {
      type: 'room:viewers',
      roomId: current,
      viewersCount: effectiveViewers,
    });
  }
}

interface AuthedRequest extends Request {
  user?: StoredUser;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  return header.slice(7).trim();
}

function extractCookieToken(req: http.IncomingMessage): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name === SESSION_COOKIE_NAME) {
      return decodeURIComponent(part.slice(eqIdx + 1).trim());
    }
  }
  return null;
}

function setSessionCookie(res: Response, token: string): void {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=604800`
  );
}

function clearSessionCookie(res: Response): void {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0`
  );
}

const GOOGLE_OAUTH_STATE_COOKIE = 'oauth_state_nonce';
const GOOGLE_OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const GOOGLE_OAUTH_MAX_STATES = 1000;
const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';

interface GooglePendingState {
  nonceHash: string;
  codeVerifier: string;
  expiresAt: number;
}

const googleOAuthGlobal = globalThis as typeof globalThis & {
  __klipliveGoogleOAuthStates?: Map<string, GooglePendingState>;
};
const googleOAuthStates = (googleOAuthGlobal.__klipliveGoogleOAuthStates ??= new Map());

function getGoogleOAuthConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = (process.env['GOOGLE_CLIENT_ID'] || '').trim();
  const clientSecret = (process.env['GOOGLE_CLIENT_SECRET'] || '').trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

function getAppBaseUrl(): string {
  const rawAppUrl = (process.env['APP_URL'] || '').trim().replace(/\/+$/, '');
  if (rawAppUrl && /^https?:\/\//i.test(rawAppUrl)) {
    try {
      return new URL(rawAppUrl).origin;
    } catch {
      // Fall through to RAILWAY_PUBLIC_DOMAIN
    }
  }
  const railwayDomain = (process.env['RAILWAY_PUBLIC_DOMAIN'] || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  if (railwayDomain) {
    return `https://${railwayDomain}`;
  }
  return `http://localhost:${PORT}`;
}

function getGoogleRedirectUri(): string {
  return `${getAppBaseUrl()}/auth/callback`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function setGoogleStateNonceCookie(res: Response, nonce: string): void {
  res.append(
    'Set-Cookie',
    `${GOOGLE_OAUTH_STATE_COOKIE}=${encodeURIComponent(nonce)}; HttpOnly; Secure; SameSite=None; Path=/auth/callback; Max-Age=600`
  );
}

function clearGoogleStateNonceCookie(res: Response): void {
  res.append(
    'Set-Cookie',
    `${GOOGLE_OAUTH_STATE_COOKIE}=; HttpOnly; Secure; SameSite=None; Path=/auth/callback; Max-Age=0`
  );
}

function createGoogleOAuthState(): {
  state: string;
  nonce: string;
  codeChallenge: string;
} {
  const now = Date.now();
  for (const [key, entry] of googleOAuthStates.entries()) {
    if (entry.expiresAt <= now) googleOAuthStates.delete(key);
  }
  while (googleOAuthStates.size >= GOOGLE_OAUTH_MAX_STATES) {
    const oldestKey = googleOAuthStates.keys().next().value;
    if (!oldestKey) break;
    googleOAuthStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  googleOAuthStates.set(state, {
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    expiresAt: now + GOOGLE_OAUTH_STATE_TTL_MS,
  });
  return { state, nonce, codeChallenge };
}

function consumeGoogleOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | null
): { codeVerifier: string } | null {
  if (!incomingState || !cookieNonce) return null;
  const entry = googleOAuthStates.get(incomingState);
  if (!entry) return null;
  googleOAuthStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return null;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return null;
  }
  return { codeVerifier: entry.codeVerifier };
}

function renderGoogleCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider: 'google' }
    : {
        type: 'OAUTH_AUTH_ERROR',
        provider: 'google',
        error: errorMessage || 'Autentikasi Google gagal. Silakan coba lagi.',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const safeTitle = success ? 'Login Berhasil' : 'Login Gagal';
  const safeText = success
    ? 'Berhasil masuk dengan akun Google. Jendela ini akan tertutup otomatis.'
    : 'Autentikasi Google gagal. Anda dapat menutup jendela ini dan mencoba lagi.';

  return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle} — KlipLive</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #f8fafc; color: #0f172a; padding: 24px; text-align: center; }
      p { font-size: 14px; color: #475569; max-width: 320px; line-height: 1.5; }
    </style>
  </head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${safeText}</p>
  </body>
</html>`;
}

function isSafeGoogleAvatarUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 500) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function generateUniqueUsernameFromGoogle(email: string, displayName: string): string {
  const emailBase = email.split('@')[0] || '';
  const source = emailBase || displayName || 'user';
  let base = source
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '')
    .replace(/^[_.]+|[_.]+$/g, '')
    .slice(0, 18);
  if (base.length < 3) {
    base = `user_${crypto.randomBytes(2).toString('hex')}`;
  }
  const taken = new Set(store.users.map((u) => u.username.toLowerCase()));
  if (!taken.has(base)) return base;
  for (let i = 0; i < 20; i += 1) {
    const suffix = String(Math.floor(100 + Math.random() * 9000));
    const candidate = `${base.slice(0, 24 - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `user_${crypto.randomBytes(4).toString('hex')}`;
}

function isCsrfSafe(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
  if (!origin || !host) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}

function verifyEnvPasscode(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const bearer = extractBearerToken(req);
  const cookieToken = bearer ? null : extractCookieToken(req);
  const token = bearer || cookieToken;
  if (!token) {
    res.status(401).json({ error: 'Silakan masuk terlebih dahulu.' });
    return;
  }
  if (
    cookieToken &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase()) &&
    !isCsrfSafe(req)
  ) {
    res.status(403).json({ error: 'Permintaan tidak valid.' });
    return;
  }
  const userId = verifyToken(token);
  if (!userId) {
    res.status(401).json({ error: 'Sesi telah berakhir. Silakan masuk kembali.' });
    return;
  }
  const user = store.users.find((u) => u.id === userId);
  if (!user) {
    res.status(401).json({ error: 'Akun tidak ditemukan.' });
    return;
  }
  if (user.isBlocked && user.email.toLowerCase() !== OWNER_EMAIL.toLowerCase()) {
    const reasonText = user.blockedReason?.trim()
      ? ` Akun diblokir: ${user.blockedReason.trim()}`
      : ' Akun Anda telah diblokir oleh admin.';
    res.status(403).json({ error: reasonText.trim(), code: 'account_blocked' });
    return;
  }
  req.user = user;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.email.toLowerCase() !== OWNER_EMAIL.toLowerCase()) {
    // Return 404 to keep admin endpoints hidden from non-admin users
    res.status(404).json({ error: 'Halaman tidak ditemukan.' });
    return;
  }
  next();
}

function verifyAdminPin(pin: string): boolean {
  const envPin = (process.env.ADMIN_PANEL_PIN || '').trim();
  if (envPin) {
    return verifyEnvPasscode(pin, envPin);
  }
  const [salt, expectedHex] = DEFAULT_ADMIN_PIN_SCRYPT.split(':');
  if (!salt || !expectedHex) return false;
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const derivedBuf = crypto.scryptSync(pin, salt, 32);
  if (expectedBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, derivedBuf);
}

function signAdminSessionToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      scope: 'private_admin',
      exp: Date.now() + 12 * 60 * 60 * 1000,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`admin:${payload}`)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminSessionToken(token: string): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`admin:${payload}`)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      scope?: unknown;
      exp?: unknown;
    };
    if (parsed.scope !== 'private_admin' || typeof parsed.exp !== 'number') return false;
    return Date.now() <= parsed.exp;
  } catch {
    return false;
  }
}

function extractCookieByName(req: http.IncomingMessage, cookieName: string): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name === cookieName) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function setAdminSessionCookie(res: Response, token: string): void {
  res.append(
    'Set-Cookie',
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/${ADMIN_PANEL_PATH}; Max-Age=43200`
  );
}

function clearAdminSessionCookie(res: Response): void {
  res.append(
    'Set-Cookie',
    `${ADMIN_COOKIE_NAME}=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/${ADMIN_PANEL_PATH}; Max-Age=0`
  );
}

interface PrivateAdminRequest extends AuthedRequest {
  adminReviewer?: string;
}

function requirePrivateAdmin(req: PrivateAdminRequest, res: Response, next: NextFunction): void {
  if (req.method !== 'GET' && req.method !== 'HEAD' && !isCsrfSafe(req)) {
    res.status(403).json({ error: 'Permintaan tidak diizinkan.' });
    return;
  }
  const bearer = extractBearerToken(req);
  const adminCookie = bearer ? null : extractCookieByName(req, ADMIN_COOKIE_NAME);
  const candidate = bearer || adminCookie;
  if (!candidate || !verifyAdminSessionToken(candidate)) {
    res.status(401).json({ error: 'Masukkan PIN untuk mengakses konsol ini.' });
    return;
  }
  const owner = store.users.find((u) => u.email.toLowerCase() === OWNER_EMAIL.toLowerCase());
  req.user = owner;
  req.adminReviewer = owner?.username || 'admin';
  next();
}

async function startServer(): Promise<void> {
  await initPostgresAndSyncStore();
  ensureBotLiveSlotsAndRooms(store);
  saveStore(store);
  const app = express();
  app.set('trust proxy', 1);
  const defaultJsonParser = express.json({ limit: '512kb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    const p = req.path;
    if (
      req.method === 'POST' &&
      (p === '/api/auth/avatar' ||
        p === `${ADMIN_API_PREFIX}/qris` ||
        p.startsWith(`${ADMIN_API_PREFIX}/bot-live/`))
    ) {
      next();
      return;
    }
    defaultJsonParser(req, res, (err?: unknown) => {
      if (err && typeof err === 'object' && (err as { type?: string }).type === 'entity.too.large') {
        res.status(413).json({ error: 'Ukuran data terlalu besar.' });
        return;
      }
      if (err) {
        res.status(400).json({ error: 'Format permintaan tidak valid.' });
        return;
      }
      next();
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  // --- AUTH ROUTES (TikTok-style Register & Login) ---
  app.post('/api/auth/register', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const rawDisplay = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    const rawUsername = typeof body.username === 'string' ? body.username.trim().toLowerCase().replace(/^@+/, '') : '';
    const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const rawPassword = typeof body.password === 'string' ? body.password : '';

    if (rawDisplay.length < 2 || rawDisplay.length > 40) {
      res.status(400).json({ error: 'Nama tampilan harus antara 2 hingga 40 karakter.' });
      return;
    }
    if (!/^[a-z0-9_.]{3,24}$/.test(rawUsername)) {
      res.status(400).json({
        error: 'Username hanya boleh berisi huruf kecil, angka, titik, atau garis bawah (3-24 karakter).',
      });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) || rawEmail.length > 100) {
      res.status(400).json({ error: 'Masukkan alamat email yang valid.' });
      return;
    }
    if (rawPassword.length < 6 || rawPassword.length > 100) {
      res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
      return;
    }

    const usernameExists = store.users.some((u) => u.username === rawUsername);
    if (usernameExists) {
      res.status(409).json({ error: 'Username sudah dipakai. Coba username lain.' });
      return;
    }
    const emailExists = store.users.some((u) => u.email === rawEmail);
    if (emailExists) {
      res.status(409).json({ error: 'Email sudah terdaftar. Silakan masuk ke akun Anda.' });
      return;
    }

    const registerIpHash = getClientIpHash(req);
    const newUser: StoredUser = {
      id: `user_${crypto.randomUUID()}`,
      username: rawUsername,
      displayName: rawDisplay,
      email: rawEmail,
      passwordHash: hashPassword(rawPassword),
      avatarColor: pickAvatarColor(rawUsername),
      bio: 'Penggemar siaran langsung di KlipLive.',
      followersCount: 0,
      followingIds: [],
      createdAt: Date.now(),
      ...(registerIpHash ? { registerIpHash, lastIpHash: registerIpHash } : {}),
    };

    store.users.push(newUser);
    saveStore(store);

    const token = signToken(newUser.id);
    setSessionCookie(res, token);
    res.status(201).json({
      token,
      user: toPublicUser(newUser),
    });
  });

  app.get('/api/auth/owner-status', (_req: Request, res: Response) => {
    const ownerUser = store.users.find(
      (u) => u.email === OWNER_EMAIL || u.username === OWNER_DEFAULT_USERNAME
    );
    const hasEnvPass = Boolean(process.env.DEV_USER_PASSWORD?.trim());
    res.json({
      claimed: Boolean(ownerUser || hasEnvPass),
      username: ownerUser?.username ?? OWNER_DEFAULT_USERNAME,
      displayName: ownerUser?.displayName ?? OWNER_DEFAULT_DISPLAY,
      email: OWNER_EMAIL,
    });
  });

  app.post('/api/auth/claim-owner', (req: Request, res: Response) => {
    const hasEnvPass = Boolean(process.env.DEV_USER_PASSWORD?.trim());
    const existingOwner = store.users.find(
      (u) => u.email === OWNER_EMAIL || u.username === OWNER_DEFAULT_USERNAME
    );
    if (hasEnvPass || existingOwner) {
      res.status(409).json({
        error: 'Akun pengembang sudah aktif. Silakan masuk menggunakan kata sandi Anda.',
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const rawPassword = typeof body.password === 'string' ? body.password : '';
    const rawUsername =
      typeof body.username === 'string' && body.username.trim()
        ? body.username.trim().toLowerCase().replace(/^@+/, '')
        : OWNER_DEFAULT_USERNAME;
    const rawDisplay =
      typeof body.displayName === 'string' && body.displayName.trim()
        ? body.displayName.trim()
        : OWNER_DEFAULT_DISPLAY;

    if (!/^[a-z0-9_.]{3,24}$/.test(rawUsername)) {
      res.status(400).json({
        error: 'Username hanya boleh berisi huruf kecil, angka, titik, atau garis bawah (3-24 karakter).',
      });
      return;
    }
    if (rawDisplay.length < 2 || rawDisplay.length > 40) {
      res.status(400).json({ error: 'Nama tampilan harus antara 2 hingga 40 karakter.' });
      return;
    }
    if (rawPassword.length < 6 || rawPassword.length > 100) {
      res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
      return;
    }
    if (store.users.some((u) => u.username === rawUsername)) {
      res.status(409).json({ error: 'Username sudah dipakai.' });
      return;
    }

    const ownerIpHash = getClientIpHash(req);
    const ownerUser: StoredUser = {
      id: `user_${crypto.randomUUID()}`,
      username: rawUsername,
      displayName: rawDisplay,
      email: OWNER_EMAIL,
      passwordHash: hashPassword(rawPassword),
      avatarColor: '#FE2C55',
      bio: 'Kreator & pengelola KlipLive.',
      followersCount: 0,
      followingIds: [],
      createdAt: Date.now(),
      ...(ownerIpHash ? { registerIpHash: ownerIpHash, lastIpHash: ownerIpHash } : {}),
    };

    store.users.push(ownerUser);
    saveStore(store);

    const token = signToken(ownerUser.id);
    setSessionCookie(res, token);
    res.status(201).json({
      token,
      user: toPublicUser(ownerUser),
    });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const rawIdentifier =
      typeof body.identifier === 'string'
        ? body.identifier.trim().toLowerCase().replace(/^@+/, '')
        : '';
    const rawPassword = typeof body.password === 'string' ? body.password : '';

    if (!rawIdentifier || !rawPassword) {
      res.status(400).json({ error: 'Username/email dan kata sandi wajib diisi.' });
      return;
    }

    const envOwnerPassword = process.env.DEV_USER_PASSWORD?.trim() ?? '';
    const isOwnerLoginAttempt =
      rawIdentifier === OWNER_EMAIL || rawIdentifier === OWNER_DEFAULT_USERNAME;

    let user = store.users.find(
      (u) => u.username === rawIdentifier || u.email === rawIdentifier
    );

    if (isOwnerLoginAttempt && envOwnerPassword) {
      if (!verifyEnvPasscode(rawPassword, envOwnerPassword)) {
        res.status(401).json({ error: 'Username/email atau kata sandi salah.' });
        return;
      }
      if (!user) {
        user = {
          id: `user_${crypto.randomUUID()}`,
          username: OWNER_DEFAULT_USERNAME,
          displayName: OWNER_DEFAULT_DISPLAY,
          email: OWNER_EMAIL,
          passwordHash: hashPassword(envOwnerPassword),
          avatarColor: '#FE2C55',
          bio: 'Kreator & pengelola KlipLive.',
          followersCount: 0,
          followingIds: [],
          createdAt: Date.now(),
        };
        store.users.push(user);
        saveStore(store);
      }
    } else if (!user || !verifyPassword(rawPassword, user.passwordHash)) {
      res.status(401).json({ error: 'Username/email atau kata sandi salah.' });
      return;
    }

    if (user.isBlocked && user.email.toLowerCase() !== OWNER_EMAIL.toLowerCase()) {
      const reasonText = user.blockedReason?.trim()
        ? `Akun Anda diblokir oleh admin. Alasan: ${user.blockedReason.trim()}`
        : 'Akun Anda diblokir oleh admin.';
      res.status(403).json({ error: reasonText, code: 'account_blocked' });
      return;
    }

    const loginIpHash = getClientIpHash(req);
    if (loginIpHash && user.lastIpHash !== loginIpHash) {
      user.lastIpHash = loginIpHash;
      saveStore(store);
    }

    const token = signToken(user.id);
    setSessionCookie(res, token);
    res.json({
      token,
      user: toPublicUser(user),
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const token = signToken(req.user!.id);
    res.json({ token, user: toPublicUser(req.user!) });
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // --- GOOGLE OAUTH 2.0 (Popup flow + PKCE + browser-bound CSRF state) ---
  app.get('/api/auth/google/status', (_req: Request, res: Response) => {
    res.json({ configured: Boolean(getGoogleOAuthConfig()) });
  });

  app.get('/api/auth/google/url', (_req: Request, res: Response) => {
    const cfg = getGoogleOAuthConfig();
    if (!cfg) {
      res.status(503).json({
        error:
          'Login dengan Google belum diaktifkan. Tambahkan GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET di pengaturan server.',
        code: 'google_oauth_unconfigured',
      });
      return;
    }

    const { state, nonce, codeChallenge } = createGoogleOAuthState();
    setGoogleStateNonceCookie(res, nonce);

    const params = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: getGoogleRedirectUri(),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });

    res.json({ url: `${GOOGLE_AUTHORIZE_URL}?${params.toString()}` });
  });

  const handleGoogleOAuthCallback = async (req: Request, res: Response): Promise<void> => {
    res.setHeader('Cache-Control', 'no-store, private');
    const cookieNonce = extractCookieByName(req, GOOGLE_OAUTH_STATE_COOKIE);
    clearGoogleStateNonceCookie(res);

    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    if (oauthError) {
      const msg =
        oauthError === 'access_denied'
          ? 'Login Google dibatalkan.'
          : 'Login Google tidak dapat diselesaikan.';
      res.status(400).type('html').send(renderGoogleCallbackHtml(false, msg));
      return;
    }

    const cfg = getGoogleOAuthConfig();
    if (!cfg) {
      res
        .status(500)
        .type('html')
        .send(renderGoogleCallbackHtml(false, 'Konfigurasi Google OAuth belum lengkap di server.'));
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
    const stateData = consumeGoogleOAuthState(state, cookieNonce);
    if (!code || !stateData) {
      res
        .status(400)
        .type('html')
        .send(
          renderGoogleCallbackHtml(
            false,
            'Sesi login Google kedaluwarsa atau tidak valid. Silakan coba lagi.'
          )
        );
      return;
    }

    try {
      const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          redirect_uri: getGoogleRedirectUri(),
          grant_type: 'authorization_code',
          code_verifier: stateData.codeVerifier,
        }).toString(),
        signal: AbortSignal.timeout(10_000),
      });

      const tokenPayload = (await tokenRes.json().catch(() => null)) as {
        access_token?: string;
        error?: string;
      } | null;

      if (!tokenRes.ok || !tokenPayload?.access_token) {
        res
          .status(400)
          .type('html')
          .send(renderGoogleCallbackHtml(false, 'Gagal memverifikasi kode login Google.'));
        return;
      }

      const profileRes = await fetch(GOOGLE_USERINFO_URL, {
        headers: { Authorization: `Bearer ${tokenPayload.access_token}` },
        signal: AbortSignal.timeout(10_000),
      });

      const profile = (await profileRes.json().catch(() => null)) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
        picture?: string;
      } | null;

      const googleSub = typeof profile?.sub === 'string' ? profile.sub.trim() : '';
      const rawEmail = typeof profile?.email === 'string' ? profile.email.trim().toLowerCase() : '';
      const emailVerified = profile?.email_verified === true;

      if (!profileRes.ok || !googleSub || !rawEmail || !emailVerified) {
        res
          .status(400)
          .type('html')
          .send(
            renderGoogleCallbackHtml(
              false,
              'Akun Google harus memiliki email terverifikasi untuk masuk.'
            )
          );
        return;
      }

      const ipHash = getClientIpHash(req);
      let user =
        store.users.find((u) => u.googleId && u.googleId === googleSub) ??
        store.users.find((u) => u.email.toLowerCase() === rawEmail);

      if (user) {
        if (user.isBlocked && user.email.toLowerCase() !== OWNER_EMAIL.toLowerCase()) {
          const reasonText = user.blockedReason?.trim()
            ? `Akun Anda diblokir oleh admin. Alasan: ${user.blockedReason.trim()}`
            : 'Akun Anda diblokir oleh admin.';
          res.status(403).type('html').send(renderGoogleCallbackHtml(false, reasonText));
          return;
        }
        let changed = false;
        if (!user.googleId) {
          user.googleId = googleSub;
          changed = true;
        }
        if (!user.avatarUrl && isSafeGoogleAvatarUrl(profile?.picture)) {
          user.avatarUrl = profile.picture;
          changed = true;
        }
        if (ipHash && user.lastIpHash !== ipHash) {
          user.lastIpHash = ipHash;
          changed = true;
        }
        if (changed) {
          saveStore(store);
        }
      } else {
        const rawName = typeof profile?.name === 'string' ? profile.name.trim() : '';
        const fallbackName = rawEmail.split('@')[0] || 'Pengguna KlipLive';
        const displayName = (rawName || fallbackName).slice(0, 40).padEnd(2, 'K');
        const username = generateUniqueUsernameFromGoogle(rawEmail, displayName);
        user = {
          id: `user_${crypto.randomUUID()}`,
          username,
          displayName,
          email: rawEmail,
          passwordHash: hashPassword(crypto.randomBytes(32).toString('hex')),
          googleId: googleSub,
          authProvider: 'google',
          avatarColor: pickAvatarColor(username),
          ...(isSafeGoogleAvatarUrl(profile?.picture) ? { avatarUrl: profile.picture } : {}),
          bio: 'Penggemar siaran langsung di KlipLive.',
          followersCount: 0,
          followingIds: [],
          createdAt: Date.now(),
          ...(ipHash ? { registerIpHash: ipHash, lastIpHash: ipHash } : {}),
        };
        store.users.push(user);
        saveStore(store);
      }

      const sessionToken = signToken(user.id);
      setSessionCookie(res, sessionToken);
      res.status(200).type('html').send(renderGoogleCallbackHtml(true));
    } catch {
      res
        .status(500)
        .type('html')
        .send(
          renderGoogleCallbackHtml(
            false,
            'Terjadi kendala saat menghubungi server Google. Coba lagi sebentar.'
          )
        );
    }
  };

  app.get('/auth/callback', (req: Request, res: Response) => {
    void handleGoogleOAuthCallback(req, res);
  });
  app.get('/auth/callback/', (req: Request, res: Response) => {
    void handleGoogleOAuthCallback(req, res);
  });

  app.patch('/api/auth/profile', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    const bio = typeof body.bio === 'string' ? body.bio.trim() : '';
    const rawUsername = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';

    if (displayName.length < 2 || displayName.length > 40) {
      res.status(400).json({ error: 'Nama tampilan harus 2-40 karakter.' });
      return;
    }
    if (bio.length > 140) {
      res.status(400).json({ error: 'Bio maksimal 140 karakter.' });
      return;
    }

    if (rawUsername && rawUsername !== req.user!.username) {
      if (!/^[a-z0-9_.]{3,24}$/.test(rawUsername)) {
        res.status(400).json({ error: 'Username harus 3-24 karakter (huruf kecil, angka, titik, atau _).' });
        return;
      }
      const taken = store.users.some(
        (u) => u.id !== req.user!.id && u.username.toLowerCase() === rawUsername
      );
      if (taken) {
        res.status(409).json({ error: 'Username sudah digunakan oleh akun lain.' });
        return;
      }
      req.user!.username = rawUsername;
    }

    req.user!.displayName = displayName;
    req.user!.bio = bio;

    // Keep host info synced across this user's rooms & uploaded videos
    for (const room of store.rooms) {
      if (room.hostId === req.user!.id) {
        room.hostDisplayName = req.user!.displayName;
        room.hostUsername = req.user!.username;
      }
    }
    saveStore(store);

    res.json({ user: toPublicUser(req.user!) });
  });

  app.post(
    '/api/auth/avatar',
    requireAuth,
    express.json({ limit: '6mb' }),
    async (req: AuthedRequest, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawDataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';
      const parsed = parseSafeImageDataUrl(rawDataUrl, MAX_AVATAR_IMAGE_BYTES);
      if (!parsed) {
        res.status(400).json({
          error: 'Format foto tidak valid. Gunakan gambar PNG, JPG, atau WebP maksimal 3 MB.',
        });
        return;
      }

      const filename = `avatar_${crypto.randomUUID().slice(0, 12)}.${parsed.ext}`;
      const mimeMap: Record<string, string> = {
        png: 'image/png',
        jpg: 'image/jpeg',
        webp: 'image/webp',
      };
      let nextAvatarUrl: string;
      try {
        nextAvatarUrl = await storeUploadedMedia(
          filename,
          parsed.buffer,
          mimeMap[parsed.ext] || 'image/jpeg',
          'public, max-age=86400'
        );
      } catch {
        res.status(500).json({ error: 'Gagal menyimpan foto profil.' });
        return;
      }

      const previousUrl = req.user!.avatarUrl;
      req.user!.avatarUrl = nextAvatarUrl;

      for (const room of store.rooms) {
        if (room.hostId === req.user!.id) {
          room.hostAvatarUrl = nextAvatarUrl;
        }
      }
      saveStore(store);

      if (previousUrl && previousUrl !== nextAvatarUrl) {
        removeOldAvatarFile(previousUrl);
      }

      res.json({ user: toPublicUser(req.user!) });
    }
  );

  app.delete('/api/auth/avatar', requireAuth, (req: AuthedRequest, res: Response) => {
    const previousUrl = req.user!.avatarUrl;
    req.user!.avatarUrl = null;
    for (const room of store.rooms) {
      if (room.hostId === req.user!.id) {
        room.hostAvatarUrl = null;
      }
    }
    saveStore(store);
    removeOldAvatarFile(previousUrl);
    res.json({ user: toPublicUser(req.user!) });
  });

  app.get('/api/users/me/account', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({
      user: toPublicUser(req.user!),
      email: req.user!.email,
    });
  });

  app.patch('/api/users/me/settings', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as Partial<UserSettings>;
    const current = normalizeUserSettings(req.user!.settings);
    const updated = normalizeUserSettings(body, current);
    req.user!.settings = updated;
    saveStore(store);
    res.json({ user: toPublicUser(req.user!), settings: updated });
  });

  app.post('/api/users/me/password', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!currentPassword || !verifyPassword(currentPassword, req.user!.passwordHash)) {
      res.status(400).json({ error: 'Kata sandi saat ini tidak sesuai.' });
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 100) {
      res.status(400).json({ error: 'Kata sandi baru harus 6-100 karakter.' });
      return;
    }

    req.user!.passwordHash = hashPassword(newPassword);
    saveStore(store);
    res.json({ ok: true });
  });

  app.delete('/api/users/me', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const password = typeof body.password === 'string' ? body.password : '';
    if (!password || !verifyPassword(password, req.user!.passwordHash)) {
      res.status(400).json({ error: 'Kata sandi tidak sesuai untuk menghapus akun.' });
      return;
    }
    const uid = req.user!.id;
    for (const room of store.rooms) {
      if (room.hostId === uid) {
        if (!isStaticPost(room) && room.isLive) {
          endLiveRoom(room.id, wss);
        }
        room.isLive = false;
        removeConfinedUploadFile(room.videoUrl, VIDEO_FILENAME_RE);
        removeConfinedUploadFile(room.imageUrl, PHOTO_FILENAME_RE);
      }
    }
    removeOldAvatarFile(req.user!.avatarUrl);
    store.rooms = store.rooms.filter((r) => r.hostId !== uid);
    store.users = store.users.filter((u) => u.id !== uid);
    if (store.transactions) {
      store.transactions = store.transactions.filter((t) => t.userId !== uid);
    }
    if (store.userEvents) {
      delete store.userEvents[uid];
    }
    saveStore(store);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/users/me/wallet', requireAuth, (req: AuthedRequest, res: Response) => {
    const uid = req.user!.id;
    const txList = (store.transactions ?? [])
      .filter((t) => t.userId === uid)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 60);
    const topUpRequests = (store.topUpRequests ?? [])
      .filter((r) => r.userId === uid)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 30);
    const coinWithdrawals = (store.withdrawals ?? [])
      .filter((w) => w.userId === uid && w.source === 'coin')
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50);
    res.json({
      coinBalance: typeof req.user!.coinBalance === 'number' ? req.user!.coinBalance : 0,
      approvedTopUpCoins: getApprovedTopUpCoins(uid),
      giftEarningsCoins:
        typeof req.user!.giftEarningsCoins === 'number' ? req.user!.giftEarningsCoins : 0,
      coinToIdrRate: COIN_TO_IDR_RATE,
      minWithdrawalCoins: MIN_COIN_WITHDRAWAL,
      transactions: txList,
      topUpRequests,
      coinWithdrawals,
      packages: COIN_PACKAGES,
      paymentMethods: Array.from(PAYMENT_METHODS),
      qrisSettings: getQrisSettings(store),
    });
  });

  app.post('/api/users/me/payout-account', requireAuth, (req: AuthedRequest, res: Response) => {
    const existing = req.user!.payoutAccount;
    if (existing && existing.method && existing.accountNumber) {
      res.status(403).json({
        error: 'Metode pembayaran sudah tersimpan dan tidak dapat diubah lagi.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawMethod = typeof body.method === 'string' ? body.method.trim() : '';
    const rawBankName = typeof body.bankName === 'string' ? body.bankName.trim().slice(0, 40) : '';
    const accountName = typeof body.accountName === 'string' ? body.accountName.trim() : '';
    const accountNumber = typeof body.accountNumber === 'string' ? body.accountNumber.trim() : '';

    if (!USER_SAVEABLE_PAYOUT_METHODS.has(rawMethod as 'PayPal' | 'DANA' | 'Bank')) {
      res.status(400).json({ error: 'Pilih metode pembayaran PayPal, DANA, atau Bank.' });
      return;
    }
    if (rawMethod === 'Bank' && rawBankName.length < 2) {
      res.status(400).json({ error: 'Nama bank wajib diisi (minimal 2 karakter).' });
      return;
    }
    if (accountName.length < 2 || accountName.length > 60) {
      res.status(400).json({ error: 'Nama penerima harus 2-60 karakter.' });
      return;
    }
    if (rawMethod === 'PayPal') {
      if (accountNumber.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(accountNumber)) {
        res.status(400).json({ error: 'Masukkan alamat email PayPal yang valid.' });
        return;
      }
    } else if (!/^[0-9A-Za-z\s-]{6,25}$/.test(accountNumber)) {
      res.status(400).json({
        error:
          rawMethod === 'DANA'
            ? 'Masukkan nomor DANA yang valid (6-25 karakter).'
            : 'Masukkan nomor rekening bank yang valid (6-25 karakter).',
      });
      return;
    }

    const method = rawMethod as 'PayPal' | 'DANA' | 'Bank';
    req.user!.payoutAccount = {
      method,
      ...(method === 'Bank' ? { bankName: rawBankName } : {}),
      accountName,
      accountNumber,
      updatedAt: Date.now(),
    };
    saveStore(store);

    res.status(201).json({
      ok: true,
      user: toPublicUser(req.user!),
      payoutAccount: req.user!.payoutAccount,
    });
  });

  app.post('/api/users/me/wallet/withdraw', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawCoins = Number(body.coins);
    const coins = Number.isFinite(rawCoins) ? Math.floor(rawCoins) : 0;

    const savedPayout = req.user!.payoutAccount;
    if (!savedPayout || !savedPayout.method || !savedPayout.accountNumber) {
      res.status(400).json({
        error: 'Pilih dan simpan metode penarikan (PayPal, DANA, atau Bank) terlebih dahulu.',
      });
      return;
    }

    const method =
      savedPayout.method === 'Bank' || savedPayout.method === 'Transfer Bank'
        ? (savedPayout.bankName?.trim() || 'Bank')
        : savedPayout.method;
    const accountName = savedPayout.accountName.trim();
    const accountNumber = savedPayout.accountNumber.trim();

    if (coins < MIN_COIN_WITHDRAWAL) {
      const minIdr = MIN_COIN_WITHDRAWAL * COIN_TO_IDR_RATE;
      const minUsd = (minIdr / 16000).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      res.status(400).json({
        error: `Minimal penarikan adalah $${minUsd} (Rp${minIdr.toLocaleString('id-ID')}).`,
      });
      return;
    }
    const available = typeof req.user!.coinBalance === 'number' ? req.user!.coinBalance : 0;
    if (coins > available) {
      res.status(400).json({ error: 'Saldo Anda tidak mencukupi untuk penarikan ini.' });
      return;
    }

    const amount = coins * COIN_TO_IDR_RATE;
    req.user!.coinBalance = available - coins;

    if (!store.withdrawals) store.withdrawals = [];
    const withdrawal: WithdrawalRequest = {
      id: `wdc_${crypto.randomUUID().slice(0, 8)}`,
      userId: req.user!.id,
      username: req.user!.username,
      displayName: req.user!.displayName,
      amount,
      method,
      accountName,
      accountNumber,
      status: 'pending',
      source: 'coin',
      coins,
      createdAt: Date.now(),
    };
    store.withdrawals.unshift(withdrawal);

    if (!store.transactions) store.transactions = [];
    store.transactions.unshift({
      id: `tx_${crypto.randomUUID().slice(0, 8)}`,
      userId: req.user!.id,
      type: 'withdraw',
      coins,
      label: `Penarikan ${coins.toLocaleString('id-ID')} koin ke ${method} (Rp${amount.toLocaleString('id-ID')})`,
      createdAt: Date.now(),
    });
    saveStore(store);

    const coinWithdrawals = store.withdrawals
      .filter((w) => w.userId === req.user!.id && w.source === 'coin')
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50);
    const txList = store.transactions
      .filter((t) => t.userId === req.user!.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 60);

    res.status(201).json({
      withdrawal,
      user: toPublicUser(req.user!),
      coinBalance: req.user!.coinBalance,
      coinWithdrawals,
      transactions: txList,
    });
  });

  app.get('/api/wallet/qris', requireAuth, (_req: AuthedRequest, res: Response) => {
    res.json({ qrisSettings: getQrisSettings(store) });
  });

  app.post('/api/users/me/wallet/topup', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const packageId = typeof body.packageId === 'string' ? body.packageId : '';
    const pkg = COIN_PACKAGES.find((p) => p.id === packageId);
    if (!pkg) {
      res.status(400).json({ error: 'Paket koin tidak valid.' });
      return;
    }

    const rawMethod = typeof body.paymentMethod === 'string' ? body.paymentMethod.trim() : 'QRIS';
    if (!PAYMENT_METHODS.has(rawMethod)) {
      res.status(400).json({ error: 'Metode pembayaran tidak valid.' });
      return;
    }
    const paymentNote =
      typeof body.paymentNote === 'string' ? body.paymentNote.trim().slice(0, 120) : '';

    if (!store.topUpRequests) {
      store.topUpRequests = [];
    }

    const pendingCount = store.topUpRequests.filter(
      (r) => r.userId === req.user!.id && r.status === 'pending'
    ).length;
    if (pendingCount >= MAX_PENDING_TOPUPS_PER_USER) {
      const userRequests = store.topUpRequests
        .filter((r) => r.userId === req.user!.id)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 30);
      res.status(409).json({
        error:
          'Anda masih memiliki 1 pengajuan top up yang menunggu verifikasi admin. Anda baru dapat mengajukan kembali setelah pengajuan sebelumnya disetujui atau ditolak.',
        code: 'topup_pending',
        topUpRequests: userRequests,
      });
      return;
    }

    const request: TopUpRequest = {
      id: `req_${crypto.randomUUID().slice(0, 8)}`,
      userId: req.user!.id,
      username: req.user!.username,
      displayName: req.user!.displayName,
      avatarColor: req.user!.avatarColor,
      packageId: pkg.id,
      coins: pkg.coins,
      priceLabel: pkg.priceLabel,
      paymentMethod: rawMethod,
      paymentNote,
      status: 'pending',
      createdAt: Date.now(),
    };
    store.topUpRequests.unshift(request);
    saveStore(store);

    const userRequests = store.topUpRequests
      .filter((r) => r.userId === req.user!.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 30);

    res.status(201).json({
      user: toPublicUser(req.user!),
      coinBalance: typeof req.user!.coinBalance === 'number' ? req.user!.coinBalance : 0,
      request,
      topUpRequests: userRequests,
    });
  });

  // --- ISOLATED PRIVATE ADMIN CONSOLE (COMPLETELY SEPARATED FROM USER APP) ---
  app.get(`/${ADMIN_PANEL_PATH}`, (_req: Request, res: Response) => {
    if (!fs.existsSync(ADMIN_CONSOLE_HTML_PATH)) {
      res.status(404).send('Not found');
      return;
    }
    const rawHtml = fs.readFileSync(ADMIN_CONSOLE_HTML_PATH, 'utf8');
    const html = rawHtml.replaceAll('__ADMIN_API_BASE__', ADMIN_API_PREFIX);
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type('html').send(html);
  });

  app.post(`${ADMIN_API_PREFIX}/pin-login`, (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    if (!isCsrfSafe(req)) {
      res.status(403).json({ error: 'Permintaan tidak diizinkan.' });
      return;
    }

    const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown');
    const now = Date.now();
    const record = adminPinAttempts.get(clientIp);
    if (record && now > record.resetAt) {
      adminPinAttempts.delete(clientIp);
    }
    const active = adminPinAttempts.get(clientIp);
    if (active && active.count >= ADMIN_PIN_MAX_ATTEMPTS) {
      const minutesLeft = Math.max(1, Math.ceil((active.resetAt - now) / 60000));
      res.status(429).json({
        error: `Terlalu banyak percobaan PIN salah. Coba lagi dalam ${minutesLeft} menit.`,
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
    if (!/^\d{4,12}$/.test(pin) || !verifyAdminPin(pin)) {
      const current = adminPinAttempts.get(clientIp);
      const nextCount = current ? current.count + 1 : 1;
      const resetAt = current ? current.resetAt : now + ADMIN_PIN_WINDOW_MS;
      adminPinAttempts.set(clientIp, { count: nextCount, resetAt });
      const remaining = Math.max(0, ADMIN_PIN_MAX_ATTEMPTS - nextCount);
      res.status(401).json({
        error:
          remaining > 0
            ? `PIN salah. Sisa percobaan: ${remaining}.`
            : 'Terlalu banyak percobaan PIN salah. Coba lagi dalam 15 menit.',
      });
      return;
    }

    adminPinAttempts.delete(clientIp);
    const token = signAdminSessionToken();
    setAdminSessionCookie(res, token);
    const owner = store.users.find((u) => u.email.toLowerCase() === OWNER_EMAIL.toLowerCase());
    res.json({
      ok: true,
      token,
      user: {
        username: owner?.username || 'admin',
        displayName: owner?.displayName || 'Admin',
      },
    });
  });

  app.post(`${ADMIN_API_PREFIX}/logout`, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    clearAdminSessionCookie(res);
    res.json({ ok: true });
  });

  app.get(
    `${ADMIN_API_PREFIX}/session`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      res.json({
        ok: true,
        user: {
          username: req.user?.username || req.adminReviewer || 'admin',
          displayName: req.user?.displayName || 'Admin',
        },
      });
    }
  );

  app.get(
    `${ADMIN_API_PREFIX}/topup-requests`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const statusParam = typeof req.query.status === 'string' ? req.query.status : 'all';
      const allowedStatus = new Set<string>(['all', 'pending', 'approved', 'rejected']);
      const filterStatus = allowedStatus.has(statusParam) ? statusParam : 'all';

      const all = (store.topUpRequests ?? []).slice().sort((a, b) => b.createdAt - a.createdAt);
      const pending = all.filter((r) => r.status === 'pending').length;
      const approvedList = all.filter((r) => r.status === 'approved');
      const rejected = all.filter((r) => r.status === 'rejected').length;
      const totalApprovedCoins = approvedList.reduce((sum, r) => sum + r.coins, 0);

      const requests =
        filterStatus === 'all'
          ? all
          : all.filter((r) => r.status === (filterStatus as TopUpStatus));

      res.json({
        requests: requests.slice(0, 100),
        counts: {
          pending,
          approved: approvedList.length,
          rejected,
          totalApprovedCoins,
        },
      });
    }
  );

  app.post(
    `${ADMIN_API_PREFIX}/topup-requests/:id/approve`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const requestId = String(req.params.id || '');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const adminNote =
        typeof body.adminNote === 'string' ? body.adminNote.trim().slice(0, 200) : '';

      const target = (store.topUpRequests ?? []).find((r) => r.id === requestId);
      if (!target) {
        res.status(404).json({ error: 'Pengajuan isi ulang tidak ditemukan.' });
        return;
      }
      if (target.status !== 'pending') {
        res.status(409).json({ error: 'Pengajuan ini sudah diproses sebelumnya.' });
        return;
      }

      const recipient = store.users.find((u) => u.id === target.userId);
      if (!recipient) {
        res.status(404).json({ error: 'Akun pengguna penerima tidak ditemukan.' });
        return;
      }

      const currentBalance =
        typeof recipient.coinBalance === 'number' ? recipient.coinBalance : 0;
      recipient.coinBalance = currentBalance + target.coins;

      target.status = 'approved';
      target.reviewedBy = req.adminReviewer || 'admin';
      target.reviewedAt = Date.now();
      if (adminNote) target.adminNote = adminNote;

      if (!store.transactions) {
        store.transactions = [];
      }
      const tx: CoinTransaction = {
        id: `tx_${crypto.randomUUID().slice(0, 10)}`,
        userId: recipient.id,
        type: 'topup',
        coins: target.coins,
        label: `Isi ulang disetujui: ${target.coins.toLocaleString('id-ID')} koin (${target.paymentMethod})`,
        createdAt: Date.now(),
      };
      store.transactions.unshift(tx);
      saveStore(store);

      res.json({
        ok: true,
        request: target,
      });
    }
  );

  app.post(
    `${ADMIN_API_PREFIX}/topup-requests/:id/reject`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const requestId = String(req.params.id || '');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const adminNote =
        typeof body.adminNote === 'string' ? body.adminNote.trim().slice(0, 200) : '';

      const target = (store.topUpRequests ?? []).find((r) => r.id === requestId);
      if (!target) {
        res.status(404).json({ error: 'Pengajuan isi ulang tidak ditemukan.' });
        return;
      }
      if (target.status !== 'pending') {
        res.status(409).json({ error: 'Pengajuan ini sudah diproses sebelumnya.' });
        return;
      }

      target.status = 'rejected';
      target.reviewedBy = req.adminReviewer || 'admin';
      target.reviewedAt = Date.now();
      target.adminNote = adminNote || 'Pembayaran belum dapat diverifikasi oleh admin.';
      saveStore(store);

      res.json({
        ok: true,
        request: target,
      });
    }
  );

  app.get(
    `${ADMIN_API_PREFIX}/withdrawals`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const statusParam = typeof req.query.status === 'string' ? req.query.status : 'all';
      const allowedStatus = new Set<string>(['all', 'pending', 'approved', 'rejected']);
      const filterStatus = allowedStatus.has(statusParam) ? statusParam : 'all';

      const all = (store.withdrawals ?? []).slice().sort((a, b) => b.createdAt - a.createdAt);
      const pending = all.filter((w) => w.status === 'pending').length;
      const approvedList = all.filter((w) => w.status === 'approved');
      const rejected = all.filter((w) => w.status === 'rejected').length;
      const totalApprovedAmount = approvedList.reduce((sum, w) => sum + w.amount, 0);

      const withdrawals =
        filterStatus === 'all'
          ? all
          : all.filter((w) => w.status === (filterStatus as WithdrawalStatus));

      res.json({
        withdrawals: withdrawals.slice(0, 100),
        counts: {
          pending,
          approved: approvedList.length,
          rejected,
          totalApprovedAmount,
        },
      });
    }
  );

  app.post(
    `${ADMIN_API_PREFIX}/withdrawals/:id/approve`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const withdrawalId = String(req.params.id || '');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const adminNote =
        typeof body.adminNote === 'string' ? body.adminNote.trim().slice(0, 200) : '';

      const target = (store.withdrawals ?? []).find((w) => w.id === withdrawalId);
      if (!target) {
        res.status(404).json({ error: 'Pengajuan penarikan tidak ditemukan.' });
        return;
      }
      if (target.status !== 'pending') {
        res.status(409).json({ error: 'Pengajuan penarikan ini sudah diproses sebelumnya.' });
        return;
      }

      target.status = 'approved';
      target.reviewedBy = req.adminReviewer || 'admin';
      target.reviewedAt = Date.now();
      if (adminNote) target.adminNote = adminNote;
      saveStore(store);

      res.json({
        ok: true,
        withdrawal: target,
      });
    }
  );

  app.post(
    `${ADMIN_API_PREFIX}/withdrawals/:id/reject`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const withdrawalId = String(req.params.id || '');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const adminNote =
        typeof body.adminNote === 'string' ? body.adminNote.trim().slice(0, 200) : '';

      const target = (store.withdrawals ?? []).find((w) => w.id === withdrawalId);
      if (!target) {
        res.status(404).json({ error: 'Pengajuan penarikan tidak ditemukan.' });
        return;
      }
      if (target.status !== 'pending') {
        res.status(409).json({ error: 'Pengajuan penarikan ini sudah diproses sebelumnya.' });
        return;
      }

      const owner = store.users.find((u) => u.id === target.userId);
      if (owner) {
        if (target.source === 'coin' && typeof target.coins === 'number' && target.coins > 0) {
          const currentCoins = typeof owner.coinBalance === 'number' ? owner.coinBalance : 0;
          owner.coinBalance = currentCoins + target.coins;
          if (!store.transactions) store.transactions = [];
          store.transactions.unshift({
            id: `tx_${crypto.randomUUID().slice(0, 8)}`,
            userId: owner.id,
            type: 'withdraw_refund',
            coins: target.coins,
            label: `Pengembalian penarikan ${target.coins.toLocaleString('id-ID')} koin (${target.method})`,
            createdAt: Date.now(),
          });
        } else {
          const currentSaldo = typeof owner.eventSaldo === 'number' ? owner.eventSaldo : 0;
          owner.eventSaldo = currentSaldo + target.amount;
        }
      }

      target.status = 'rejected';
      target.reviewedBy = req.adminReviewer || 'admin';
      target.reviewedAt = Date.now();
      target.adminNote =
        adminNote ||
        (target.source === 'coin'
          ? 'Pengajuan penarikan koin ditolak oleh admin. Koin telah dikembalikan.'
          : 'Pengajuan penarikan ditolak oleh admin. Saldo telah dikembalikan.');
      saveStore(store);

      res.json({
        ok: true,
        withdrawal: target,
      });
    }
  );

  app.post(
    `${ADMIN_API_PREFIX}/withdrawals/:id/payout`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const withdrawalId = String(req.params.id || '');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const method = typeof body.method === 'string' ? body.method.trim() : '';
      const accountName = typeof body.accountName === 'string' ? body.accountName.trim() : '';
      const accountNumber = typeof body.accountNumber === 'string' ? body.accountNumber.trim() : '';

      const target = (store.withdrawals ?? []).find((w) => w.id === withdrawalId);
      if (!target) {
        res.status(404).json({ error: 'Pengajuan penarikan tidak ditemukan.' });
        return;
      }
      if (target.status !== 'pending') {
        res.status(409).json({ error: 'Data tujuan hanya bisa diubah pada pengajuan menunggu.' });
        return;
      }
      if (!ALL_WITHDRAWAL_EDIT_METHODS.has(method)) {
        res.status(400).json({ error: 'Metode pembayaran tidak valid.' });
        return;
      }
      if (accountName.length < 2 || accountName.length > 60) {
        res.status(400).json({ error: 'Nama penerima harus 2-60 karakter.' });
        return;
      }
      if (method === 'PayPal') {
        if (accountNumber.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(accountNumber)) {
          res.status(400).json({ error: 'Email PayPal tidak valid.' });
          return;
        }
      } else if (!/^[0-9A-Za-z\s-]{6,25}$/.test(accountNumber)) {
        res.status(400).json({ error: 'Nomor e-wallet atau rekening tidak valid.' });
        return;
      }

      target.method = method;
      target.accountName = accountName;
      target.accountNumber = accountNumber;
      const owner = store.users.find((u) => u.id === target.userId);
      if (owner) {
        owner.payoutAccount = buildPayoutAccountFromWithdrawal(method, accountName, accountNumber);
      }
      saveStore(store);

      res.json({ ok: true, withdrawal: target });
    }
  );

  app.get(
    `${ADMIN_API_PREFIX}/users`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const filterParam = typeof req.query.filter === 'string' ? req.query.filter : 'all';
      const allowedFilter = new Set<string>([
        'all',
        'verified',
        'unverified',
        'live-approved',
        'active',
        'warned',
        'blocked',
        'payout',
      ]);
      const activeFilter = allowedFilter.has(filterParam) ? filterParam : 'all';
      const q =
        typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 60) : '';

      const all = store.users.slice().sort((a, b) => b.createdAt - a.createdAt);
      const total = all.length;
      const verified = all.filter((u) => Boolean(u.isVerified)).length;
      const unverified = total - verified;
      const liveApproved = all.filter((u) => Boolean(u.liveApproved)).length;
      const warned = all.filter((u) => (u.warningCount ?? 0) > 0 || Boolean(u.warningMessage)).length;
      const blocked = all.filter((u) => Boolean(u.isBlocked)).length;
      const withPayout = all.filter((u) => Boolean(u.payoutAccount)).length;

      const filtered = all.filter((u) => {
        if (activeFilter === 'verified' && !u.isVerified) return false;
        if (activeFilter === 'unverified' && u.isVerified) return false;
        if (activeFilter === 'live-approved' && !u.liveApproved) return false;
        if (activeFilter === 'active' && u.isBlocked) return false;
        if (activeFilter === 'warned' && !u.warningMessage && !(u.warningCount ?? 0)) return false;
        if (activeFilter === 'blocked' && !u.isBlocked) return false;
        if (activeFilter === 'payout' && !u.payoutAccount) return false;
        if (!q) return true;
        const pa = u.payoutAccount;
        return (
          u.username.toLowerCase().includes(q) ||
          u.displayName.toLowerCase().includes(q) ||
          Boolean(pa?.accountName?.toLowerCase().includes(q)) ||
          Boolean(pa?.accountNumber?.toLowerCase().includes(q)) ||
          Boolean(pa?.bankName?.toLowerCase().includes(q))
        );
      });

      res.json({
        users: filtered.slice(0, 100).map(serializeAdminUser),
        counts: { total, verified, unverified, liveApproved, warned, blocked, withPayout },
      });
    }
  );

  app.post(
    `${ADMIN_API_PREFIX}/users/:id/verify`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const userId = String(req.params.id || '');
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.isVerified !== 'boolean') {
        res.status(400).json({ error: 'Status verifikasi tidak valid.' });
        return;
      }

      const target = store.users.find((u) => u.id === userId);
      if (!target) {
        res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
        return;
      }

      target.isVerified = body.isVerified;
      for (const room of store.rooms) {
        if (room.hostId === target.id) {
          room.hostVerified = body.isVerified;
        }
      }
      saveStore(store);

      res.json({
        ok: true,
        user: serializeAdminUser(target),
      });
    }
  );

  app.post(
    `${ADMIN_API_PREFIX}/users/:id/live-access`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const userId = String(req.params.id || '');
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.liveApproved !== 'boolean') {
        res.status(400).json({ error: 'Status izin LIVE tidak valid.' });
        return;
      }

      const target = store.users.find((u) => u.id === userId);
      if (!target) {
        res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
        return;
      }

      target.liveApproved = body.liveApproved;
      saveStore(store);

      sendToUserSockets(target.id, {
        type: 'account:live-access',
        liveApproved: Boolean(target.liveApproved),
        canGoLive: canUserGoLive(target),
      });

      res.json({
        ok: true,
        user: serializeAdminUser(target),
      });
    }
  );

  app.post(
    `${ADMIN_API_PREFIX}/users/:id/monetization`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const userId = String(req.params.id || '');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const target = store.users.find((u) => u.id === userId);
      if (!target) {
        res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
        return;
      }

      const current = normalizeMonetization(target.monetization);
      const allowedKeys = ['video', 'ads', 'subscription', 'live', 'allContent'] as const;
      let changed = false;
      for (const key of allowedKeys) {
        if (typeof body[key] === 'boolean') {
          current[key] = body[key];
          changed = true;
        }
      }
      if (!changed) {
        res.status(400).json({ error: 'Data izin monetisasi tidak valid.' });
        return;
      }

      target.monetization = current;
      saveStore(store);

      sendToUserSockets(target.id, {
        type: 'account:monetization',
        monetization: current,
      });

      res.json({
        ok: true,
        user: serializeAdminUser(target),
      });
    }
  );

  app.post(
    `${ADMIN_API_PREFIX}/users/:id/payout`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const userId = String(req.params.id || '');
      const body = (req.body ?? {}) as Record<string, unknown>;

      const target = store.users.find((u) => u.id === userId);
      if (!target) {
        res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
        return;
      }

      if (body.clear === true) {
        target.payoutAccount = null;
        saveStore(store);
        res.json({ ok: true, user: serializeAdminUser(target), syncedWithdrawals: 0 });
        return;
      }

      const rawMethod = typeof body.method === 'string' ? body.method.trim() : '';
      const rawBankName = typeof body.bankName === 'string' ? body.bankName.trim().slice(0, 40) : '';
      const accountName = typeof body.accountName === 'string' ? body.accountName.trim() : '';
      const accountNumber = typeof body.accountNumber === 'string' ? body.accountNumber.trim() : '';
      const syncPending = body.syncPending === true;

      if (!PAYOUT_ACCOUNT_METHODS.has(rawMethod as PayoutAccount['method'])) {
        res.status(400).json({ error: 'Pilih metode bank atau e-wallet yang valid.' });
        return;
      }
      if ((rawMethod === 'Transfer Bank' || rawMethod === 'Bank') && rawBankName.length < 2) {
        res.status(400).json({ error: 'Nama bank wajib diisi untuk Transfer Bank.' });
        return;
      }
      if (accountName.length < 2 || accountName.length > 60) {
        res.status(400).json({ error: 'Nama pemilik rekening/e-wallet harus 2-60 karakter.' });
        return;
      }
      if (rawMethod === 'PayPal') {
        if (accountNumber.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(accountNumber)) {
          res.status(400).json({ error: 'Alamat email PayPal tidak valid.' });
          return;
        }
      } else if (!/^[0-9A-Za-z\s-]{6,25}$/.test(accountNumber)) {
        res.status(400).json({ error: 'Nomor rekening atau e-wallet tidak valid (6-25 karakter).' });
        return;
      }

      const method = rawMethod as PayoutAccount['method'];
      target.payoutAccount = {
        method,
        ...(method === 'Transfer Bank' || method === 'Bank' ? { bankName: rawBankName } : {}),
        accountName,
        accountNumber,
        updatedAt: Date.now(),
      };

      let syncedWithdrawals = 0;
      if (syncPending) {
        const displayMethod =
          method === 'Transfer Bank' || method === 'Bank' ? rawBankName : method;
        for (const wd of store.withdrawals ?? []) {
          if (wd.userId === target.id && wd.status === 'pending') {
            wd.method = displayMethod;
            wd.accountName = accountName;
            wd.accountNumber = accountNumber;
            syncedWithdrawals += 1;
          }
        }
      }

      saveStore(store);
      res.json({
        ok: true,
        user: serializeAdminUser(target),
        syncedWithdrawals,
      });
    }
  );

  app.post(
    `${ADMIN_API_PREFIX}/users/:id/warn`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const userId = String(req.params.id || '');
      const body = (req.body ?? {}) as Record<string, unknown>;

      const target = store.users.find((u) => u.id === userId);
      if (!target) {
        res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
        return;
      }

      if (body.clear === true) {
        target.warningMessage = null;
        if (body.resetCount === true) {
          target.warningCount = 0;
          target.warnedAt = null;
        }
        saveStore(store);
        sendToUserSockets(target.id, {
          type: 'account:warning',
          warningMessage: null,
          warningCount: typeof target.warningCount === 'number' ? target.warningCount : 0,
          warnedAt: target.warnedAt ?? null,
        });
        res.json({ ok: true, user: serializeAdminUser(target) });
        return;
      }

      const message = typeof body.message === 'string' ? body.message.trim().slice(0, 300) : '';
      if (message.length < 5) {
        res.status(400).json({ error: 'Pesan peringatan minimal 5 karakter.' });
        return;
      }

      target.warningMessage = message;
      target.warningCount = (typeof target.warningCount === 'number' ? target.warningCount : 0) + 1;
      target.warnedAt = Date.now();
      saveStore(store);

      sendToUserSockets(target.id, {
        type: 'account:warning',
        warningMessage: target.warningMessage,
        warningCount: target.warningCount,
        warnedAt: target.warnedAt,
      });

      res.json({ ok: true, user: serializeAdminUser(target) });
    }
  );

  app.post(
    `${ADMIN_API_PREFIX}/users/:id/block`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const userId = String(req.params.id || '');
      const body = (req.body ?? {}) as Record<string, unknown>;

      if (typeof body.isBlocked !== 'boolean') {
        res.status(400).json({ error: 'Status blokir tidak valid.' });
        return;
      }

      const target = store.users.find((u) => u.id === userId);
      if (!target) {
        res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
        return;
      }

      if (body.isBlocked && target.email.toLowerCase() === OWNER_EMAIL.toLowerCase()) {
        res.status(403).json({ error: 'Akun pemilik tidak dapat diblokir.' });
        return;
      }

      if (body.isBlocked) {
        const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 240) : '';
        target.isBlocked = true;
        target.blockedReason = reason || 'Pelanggaran kebijakan komunitas KlipLive.';
        target.blockedAt = Date.now();
        saveStore(store);

        sendToUserSockets(
          target.id,
          {
            type: 'account:blocked',
            reason: target.blockedReason,
          },
          { disconnectAuth: true, wss }
        );
      } else {
        target.isBlocked = false;
        target.blockedReason = null;
        target.blockedAt = null;
        saveStore(store);
      }

      res.json({ ok: true, user: serializeAdminUser(target) });
    }
  );

  app.post('/api/users/me/warning/dismiss', requireAuth, (req: AuthedRequest, res: Response) => {
    req.user!.warningMessage = null;
    saveStore(store);
    res.json({ ok: true, user: toPublicUser(req.user!) });
  });

  app.get(
    `${ADMIN_API_PREFIX}/bot-live`,
    requirePrivateAdmin,
    (_req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const slots = ensureBotLiveSlotsAndRooms(store).map((s) => ({
        ...s,
        feedVideosCount: getBotFeedVideos(s.slot).length,
      }));
      res.json({ slots });
    }
  );

  app.post(
    `${ADMIN_API_PREFIX}/bot-live/:slot`,
    requirePrivateAdmin,
    (req: Request, res: Response, next: NextFunction) => {
      express.json({ limit: '12mb' })(req, res, (err?: unknown) => {
        if (err && typeof err === 'object' && (err as { type?: string }).type === 'entity.too.large') {
          res.status(413).json({ error: 'Ukuran foto terlalu besar. Maksimal 3 MB per foto.' });
          return;
        }
        if (err) {
          res.status(400).json({ error: 'Format permintaan tidak valid.' });
          return;
        }
        next();
      });
    },
    async (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const slotNum = Number(req.params.slot);
      if (!Number.isInteger(slotNum) || slotNum < 1 || slotNum > BOT_LIVE_SLOT_COUNT) {
        res.status(400).json({ error: `Slot akun bot tidak valid (1-${BOT_LIVE_SLOT_COUNT}).` });
        return;
      }

      const slots = ensureBotLiveSlotsAndRooms(store);
      const target = slots.find((s) => s.slot === slotNum);
      if (!target) {
        res.status(404).json({ error: 'Slot akun bot tidak ditemukan.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const wasActive = target.active;

      if (typeof body.active === 'boolean') {
        target.active = body.active;
      }
      if (typeof body.displayName === 'string') {
        const clean = body.displayName.trim().slice(0, 40);
        if (clean.length < 2) {
          res.status(400).json({ error: 'Nama tampilan minimal 2 karakter.' });
          return;
        }
        target.displayName = clean;
      }
      if (typeof body.username === 'string') {
        const clean = body.username.trim().toLowerCase().replace(/^@+/, '');
        if (!/^[a-z0-9_.]{3,24}$/.test(clean)) {
          res.status(400).json({ error: 'Username harus 3-24 karakter (huruf, angka, titik, underscore).' });
          return;
        }
        target.username = clean;
      }
      if (typeof body.title === 'string') {
        const clean = body.title.trim().slice(0, 80);
        if (clean.length < 3) {
          res.status(400).json({ error: 'Judul siaran minimal 3 karakter.' });
          return;
        }
        target.title = clean;
      }
      if (body.lockPriceCoins !== undefined) {
        const rawCoins = Math.floor(Number(body.lockPriceCoins));
        if (!Number.isFinite(rawCoins) || rawCoins < 1 || rawCoins > 100_000) {
          res.status(400).json({ error: 'Harga koin masuk harus antara 1 sampai 100.000 koin.' });
          return;
        }
        target.lockPriceCoins = rawCoins;
      }
      if (body.viewersMin !== undefined || body.viewersMax !== undefined) {
        const nextMin =
          body.viewersMin !== undefined
            ? Math.floor(Number(body.viewersMin))
            : typeof target.viewersMin === 'number'
              ? target.viewersMin
              : 380;
        const nextMax =
          body.viewersMax !== undefined
            ? Math.floor(Number(body.viewersMax))
            : typeof target.viewersMax === 'number'
              ? target.viewersMax
              : 570;
        if (!Number.isFinite(nextMin) || nextMin < 0 || nextMin > 999_999) {
          res.status(400).json({ error: 'Penonton minimal harus 0 sampai 999.999.' });
          return;
        }
        if (!Number.isFinite(nextMax) || nextMax < 0 || nextMax > 999_999) {
          res.status(400).json({ error: 'Penonton maksimal harus 0 sampai 999.999.' });
          return;
        }
        if (nextMin > nextMax) {
          res.status(400).json({ error: 'Penonton minimal tidak boleh lebih besar dari maksimal.' });
          return;
        }
        target.viewersMin = nextMin;
        target.viewersMax = nextMax;
        if (body.viewersCount === undefined) {
          const cur = botLiveCurrentViewers.get(target.roomId) ?? target.viewersCount;
          target.viewersCount = Math.min(nextMax, Math.max(nextMin, cur));
        }
        botLiveCurrentViewers.set(
          target.roomId,
          Math.min(nextMax, Math.max(nextMin, target.viewersCount))
        );
      }
      if (body.viewersCount !== undefined) {
        const rawViewers = Math.floor(Number(body.viewersCount));
        if (!Number.isFinite(rawViewers) || rawViewers < 0 || rawViewers > 999_999) {
          res.status(400).json({ error: 'Jumlah penonton tampilan harus 0 sampai 999.999.' });
          return;
        }
        const lo = typeof target.viewersMin === 'number' ? target.viewersMin : 0;
        const hi = typeof target.viewersMax === 'number' ? Math.max(lo, target.viewersMax) : 999_999;
        const clamped = Math.min(hi, Math.max(lo, rawViewers));
        target.viewersCount = clamped;
        botLiveCurrentViewers.set(target.roomId, clamped);
      }
      if (typeof body.avatarColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(body.avatarColor.trim())) {
        target.avatarColor = body.avatarColor.trim();
      }

      if (body.removeAvatar === true) {
        removeOldAvatarFile(target.avatarUrl);
        target.avatarUrl = null;
      } else if (typeof body.avatarDataUrl === 'string' && body.avatarDataUrl.trim()) {
        const parsed = parseSafeImageDataUrl(body.avatarDataUrl.trim(), MAX_AVATAR_IMAGE_BYTES);
        if (!parsed) {
          res.status(400).json({ error: 'Format foto profil tidak valid. Gunakan PNG, JPG, atau WebP maksimal 3 MB.' });
          return;
        }
        const filename = `avatar_${crypto.randomUUID()}.${parsed.ext}`;
        const mimeMap: Record<string, string> = {
          png: 'image/png',
          jpg: 'image/jpeg',
          webp: 'image/webp',
        };
        try {
          const nextUrl = await storeUploadedMedia(
            filename,
            parsed.buffer,
            mimeMap[parsed.ext] || 'image/jpeg',
            'no-store'
          );
          removeOldAvatarFile(target.avatarUrl);
          target.avatarUrl = nextUrl;
        } catch {
          res.status(500).json({ error: 'Gagal menyimpan foto profil.' });
          return;
        }
      }

      if (typeof body.coverDataUrl === 'string' && body.coverDataUrl.trim()) {
        const parsed = parseSafeImageDataUrl(body.coverDataUrl.trim(), MAX_AVATAR_IMAGE_BYTES);
        if (!parsed) {
          res.status(400).json({ error: 'Format cover tidak valid. Gunakan PNG, JPG, atau WebP maksimal 3 MB.' });
          return;
        }
        const filename = `photo_${crypto.randomUUID()}.${parsed.ext}`;
        const mimeMap: Record<string, string> = {
          png: 'image/png',
          jpg: 'image/jpeg',
          webp: 'image/webp',
        };
        try {
          const nextUrl = await storeUploadedMedia(
            filename,
            parsed.buffer,
            mimeMap[parsed.ext] || 'image/jpeg'
          );
          removeOldBotCoverFile(target.coverImage);
          target.coverImage = nextUrl;
        } catch {
          res.status(500).json({ error: 'Gagal menyimpan gambar cover.' });
          return;
        }
      }

      if (body.removeVideo === true) {
        removeOldBotVideoFile(target.videoUrl);
        target.videoUrl = null;
      }

      target.updatedAt = Date.now();
      ensureBotLiveSlotsAndRooms(store);

      // Keep bot's uploaded feed videos in sync with edited bot profile info
      const botHostId = getBotHostId(target);
      const updatedFeedVideos: LiveRoom[] = [];
      for (const r of store.rooms) {
        if (r.hostId === botHostId && r.kind === 'video') {
          r.hostUsername = target.username;
          r.hostDisplayName = target.displayName;
          r.hostAvatarColor = target.avatarColor;
          r.hostAvatarUrl = target.avatarUrl;
          updatedFeedVideos.push(r);
        }
      }

      saveStore(store);

      const room = store.rooms.find((r) => r.id === target.roomId);
      if (room) {
        if (target.active && !wasActive) {
          broadcastAuthed(wss, { type: 'room:created', room: serializeRoom(room, null) });
        } else if (!target.active && wasActive) {
          broadcastAuthed(wss, { type: 'room:ended', roomId: room.id });
        } else if (target.active) {
          broadcastAuthed(wss, { type: 'room:updated', room: serializeRoom(room, null) });
          broadcastAll(wss, {
            type: 'room:viewers',
            roomId: room.id,
            viewersCount: getBotEffectiveViewerCount(room, room.id),
          });
        }
      }

      for (const v of updatedFeedVideos) {
        if (v.isLive && !v.isPrivate) {
          broadcastAll(wss, { type: 'room:updated', room: serializeRoom(v, null) });
        }
      }

      res.json({
        ok: true,
        slot: {
          ...target,
          feedVideosCount: updatedFeedVideos.filter((v) => v.isLive).length,
        },
      });
    }
  );

  app.post(
    `${ADMIN_API_PREFIX}/bot-live/:slot/video`,
    requirePrivateAdmin,
    express.raw({
      type: ['video/mp4', 'video/webm', 'video/quicktime', 'application/octet-stream'],
      limit: '35mb',
    }),
    async (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const slotNum = Number(req.params.slot);
      if (!Number.isInteger(slotNum) || slotNum < 1 || slotNum > BOT_LIVE_SLOT_COUNT) {
        res.status(400).json({ error: `Slot akun bot tidak valid (1-${BOT_LIVE_SLOT_COUNT}).` });
        return;
      }

      const slots = ensureBotLiveSlotsAndRooms(store);
      const target = slots.find((s) => s.slot === slotNum);
      if (!target) {
        res.status(404).json({ error: 'Slot akun bot tidak ditemukan.' });
        return;
      }

      const contentType = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const extMap: Record<string, string> = {
        'video/mp4': 'mp4',
        'video/webm': 'webm',
        'video/quicktime': 'mov',
      };
      const ext = extMap[contentType];
      if (!ext) {
        res.status(400).json({ error: 'Format video harus MP4, WebM, atau MOV.' });
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Berkas video kosong.' });
        return;
      }

      const filename = `vid_${crypto.randomUUID()}.${ext}`;
      let videoUrl: string;
      try {
        videoUrl = await storeUploadedMedia(filename, req.body, contentType);
      } catch {
        res.status(500).json({ error: 'Gagal menyimpan berkas video.' });
        return;
      }

      removeOldBotVideoFile(target.videoUrl);
      target.videoUrl = videoUrl;
      target.updatedAt = Date.now();
      ensureBotLiveSlotsAndRooms(store);
      saveStore(store);

      const room = store.rooms.find((r) => r.id === target.roomId);
      if (room && target.active) {
        broadcastAuthed(wss, { type: 'room:updated', room: serializeRoom(room, null) });
      }

      res.json({ ok: true, slot: target });
    }
  );

  // Bot public feed videos (posted to Home feed & bot profile like real accounts)
  app.get(
    `${ADMIN_API_PREFIX}/bot-live/:slot/videos`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const slotNum = Number(req.params.slot);
      if (!Number.isInteger(slotNum) || slotNum < 1 || slotNum > BOT_LIVE_SLOT_COUNT) {
        res.status(400).json({ error: `Slot akun bot tidak valid (1-${BOT_LIVE_SLOT_COUNT}).` });
        return;
      }
      const videos = getBotFeedVideos(slotNum).map((r) => serializeRoom(r, null));
      res.json({ videos });
    }
  );

  app.post(
    `${ADMIN_API_PREFIX}/bot-live/:slot/videos`,
    requirePrivateAdmin,
    express.raw({
      type: ['video/mp4', 'video/webm', 'video/quicktime', 'application/octet-stream'],
      limit: '35mb',
    }),
    async (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const slotNum = Number(req.params.slot);
      if (!Number.isInteger(slotNum) || slotNum < 1 || slotNum > BOT_LIVE_SLOT_COUNT) {
        res.status(400).json({ error: `Slot akun bot tidak valid (1-${BOT_LIVE_SLOT_COUNT}).` });
        return;
      }
      const slots = ensureBotLiveSlotsAndRooms(store);
      const target = slots.find((s) => s.slot === slotNum);
      if (!target) {
        res.status(404).json({ error: 'Slot akun bot tidak ditemukan.' });
        return;
      }

      const rawTitle = typeof req.query.title === 'string' ? req.query.title : '';
      const title = rawTitle.trim().slice(0, 120);
      if (title.length < 2) {
        res.status(400).json({ error: 'Caption / judul video minimal 2 karakter.' });
        return;
      }

      const rawCategory =
        typeof req.query.category === 'string' ? req.query.category.trim() : 'Obrolan';
      const category =
        rawCategory &&
        rawCategory !== 'VIP' &&
        VALID_CATEGORIES.has(rawCategory as Exclude<StreamCategory, 'Semua'>)
          ? (rawCategory as Exclude<StreamCategory, 'Semua'>)
          : 'Obrolan';

      const contentType = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const extMap: Record<string, string> = {
        'video/mp4': 'mp4',
        'video/webm': 'webm',
        'video/quicktime': 'mov',
      };
      const ext = extMap[contentType];
      if (!ext) {
        res.status(400).json({ error: 'Format video harus MP4, WebM, atau MOV.' });
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Berkas video kosong.' });
        return;
      }

      const filename = `vid_${crypto.randomUUID()}.${ext}`;
      let videoUrl: string;
      try {
        videoUrl = await storeUploadedMedia(filename, req.body, contentType);
      } catch {
        res.status(500).json({ error: 'Gagal menyimpan berkas video.' });
        return;
      }

      const botHostId = getBotHostId(target);
      const now = Date.now();
      const newVideo: LiveRoom = {
        id: `vid_${crypto.randomUUID().slice(0, 8)}`,
        kind: 'video',
        videoUrl,
        isPrivate: false,
        hostId: botHostId,
        hostUsername: target.username,
        hostDisplayName: target.displayName,
        hostAvatarColor: target.avatarColor,
        hostAvatarUrl: target.avatarUrl,
        hostVerified: true,
        title,
        category,
        coverImage: target.coverImage || '/assets/bot-covers/live_music_acoustic_1797354464945.jpg',
        viewersCount: 0,
        viewsCount: 0,
        likesCount: 0,
        giftsCoins: 0,
        startedAt: now,
        isLive: true,
      };

      const welcomeComment: LiveComment = {
        id: `msg_${crypto.randomUUID()}`,
        roomId: newVideo.id,
        userId: botHostId,
        username: target.username,
        displayName: target.displayName,
        avatarColor: target.avatarColor,
        text: `${target.displayName} mengunggah video baru!`,
        kind: 'join',
        isHost: true,
        createdAt: now,
      };

      store.rooms.unshift(newVideo);
      store.commentsByRoom[newVideo.id] = [welcomeComment];
      saveStore(store);

      const serialized = serializeRoom(newVideo, null);
      broadcastAll(wss, {
        type: 'room:created',
        room: serialized,
      });

      res.status(201).json({
        ok: true,
        video: serialized,
        feedVideosCount: getBotFeedVideos(slotNum).length,
      });
    }
  );

  app.delete(
    `${ADMIN_API_PREFIX}/bot-live/:slot/videos/:videoId`,
    requirePrivateAdmin,
    (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const slotNum = Number(req.params.slot);
      if (!Number.isInteger(slotNum) || slotNum < 1 || slotNum > BOT_LIVE_SLOT_COUNT) {
        res.status(400).json({ error: `Slot akun bot tidak valid (1-${BOT_LIVE_SLOT_COUNT}).` });
        return;
      }
      const videoId = String(req.params.videoId || '');
      const botHostId = `bot_host_${slotNum}`;
      const roomIdx = store.rooms.findIndex(
        (r) => r.id === videoId && r.hostId === botHostId && r.kind === 'video'
      );
      if (roomIdx === -1) {
        res.status(404).json({ error: 'Video bot tidak ditemukan.' });
        return;
      }
      const room = store.rooms[roomIdx];
      removeConfinedUploadFile(room.videoUrl, VIDEO_FILENAME_RE);
      if (room.coverImage && room.coverImage.includes('vcover_')) {
        removeConfinedUploadFile(room.coverImage, COVER_FILENAME_RE);
      }
      store.rooms.splice(roomIdx, 1);
      delete store.commentsByRoom[room.id];
      saveStore(store);
      broadcastAll(wss, { type: 'room:ended', roomId: room.id });
      res.json({
        ok: true,
        deletedId: room.id,
        feedVideosCount: getBotFeedVideos(slotNum).length,
      });
    }
  );

  app.get(
    `${ADMIN_API_PREFIX}/qris`,
    requirePrivateAdmin,
    (_req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      res.json({ qrisSettings: getQrisSettings(store) });
    }
  );

  app.post(
    `${ADMIN_API_PREFIX}/qris`,
    requirePrivateAdmin,
    express.json({ limit: '8mb' }),
    async (req: PrivateAdminRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const current = getQrisSettings(store);

      const merchantName =
        typeof body.merchantName === 'string' && body.merchantName.trim()
          ? body.merchantName.trim().slice(0, 80)
          : current.merchantName;
      const instructions =
        typeof body.instructions === 'string' && body.instructions.trim()
          ? body.instructions.trim().slice(0, 400)
          : current.instructions;

      let nextImageUrl = current.imageUrl;

      if (body.removeImage === true) {
        removeOldQrisFile(current.imageUrl);
        nextImageUrl = null;
      } else if (typeof body.imageDataUrl === 'string' && body.imageDataUrl.trim()) {
        const parsed = parseQrisImageDataUrl(body.imageDataUrl.trim());
        if (!parsed) {
          res.status(400).json({
            error: 'Format gambar tidak valid. Gunakan PNG, JPG, atau WebP maksimal 4 MB.',
          });
          return;
        }
        const filename = `qris_${crypto.randomUUID().slice(0, 12)}.${parsed.ext}`;
        const mimeMap: Record<string, string> = {
          png: 'image/png',
          jpg: 'image/jpeg',
          webp: 'image/webp',
        };
        try {
          nextImageUrl = await storeUploadedMedia(
            filename,
            parsed.buffer,
            mimeMap[parsed.ext] || 'image/png',
            'public, max-age=86400'
          );
        } catch {
          res.status(500).json({ error: 'Gagal menyimpan gambar QRIS.' });
          return;
        }
        removeOldQrisFile(current.imageUrl);
      }

      const updated: QrisSettings = {
        imageUrl: nextImageUrl,
        merchantName,
        instructions,
        updatedAt: Date.now(),
      };
      store.paymentSettings = updated;
      saveStore(store);

      res.json({ ok: true, qrisSettings: updated });
    }
  );

  app.post('/api/support/reports', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const category = typeof body.category === 'string' ? body.category.trim().slice(0, 60) : 'Lainnya';
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (message.length < 10 || message.length > 600) {
      res.status(400).json({ error: 'Pesan laporan harus 10-600 karakter.' });
      return;
    }

    if (!store.supportReports) {
      store.supportReports = [];
    }
    const report: SupportReport = {
      id: `rpt_${crypto.randomUUID().slice(0, 8)}`,
      userId: req.user!.id,
      username: req.user!.username,
      category,
      message,
      createdAt: Date.now(),
    };
    store.supportReports.unshift(report);
    saveStore(store);

    res.status(201).json({ ok: true, reportId: report.id });
  });

  // --- EVENTS & POIN EMAS (CHECK-IN, MISI HARIAN, UNDANG TEMAN) ---
  app.get('/api/users/me/events', requireAuth, (req: AuthedRequest, res: Response) => {
    const state = buildEventState(store, req.user!);
    res.json({ events: state });
  });

  app.post('/api/users/me/events/checkin', requireAuth, (req: AuthedRequest, res: Response) => {
    const record = getOrCreateUserEvent(store, req.user!);
    const todayKey = getWibDateKey();
    const prevKey = getPrevWibDateKey();

    if (record.lastCheckInDate === todayKey) {
      res.status(409).json({ error: 'Anda sudah check-in hari ini.' });
      return;
    }

    const nextStreak =
      record.lastCheckInDate === prevKey && record.checkInStreak < CHECKIN_REWARDS.length
        ? record.checkInStreak + 1
        : 1;
    const rewardIdx = (nextStreak - 1) % CHECKIN_REWARDS.length;
    const rewardSaldo = CHECKIN_REWARDS[rewardIdx] ?? CHECKIN_REWARDS[0];

    record.checkInStreak = nextStreak;
    record.lastCheckInDate = todayKey;
    pruneOldEventDates(record, todayKey);

    creditEventSaldo(req.user!, rewardSaldo);
    saveStore(store);

    res.json({
      rewardSaldo,
      user: toPublicUser(req.user!),
      events: buildEventState(store, req.user!),
    });
  });

  app.post('/api/users/me/events/progress', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const missionId = typeof body.missionId === 'string' ? body.missionId : '';
    if (missionId !== 'watch_video') {
      res.status(400).json({ error: 'Misi tidak valid.' });
      return;
    }

    const rawElapsed = Number(body.elapsedSeconds);
    const requestedSeconds = Number.isFinite(rawElapsed)
      ? Math.max(0, Math.min(40, Math.floor(rawElapsed)))
      : 0;

    const record = getOrCreateUserEvent(store, req.user!);
    const todayKey = getWibDateKey();
    if (!record.watchSecondsByDate) record.watchSecondsByDate = {};
    if (!record.lastWatchTickByDate) record.lastWatchTickByDate = {};

    const currentSeconds = Math.max(0, Math.floor(record.watchSecondsByDate[todayKey] ?? 0));
    const alreadyClaimed = (record.claimedByDate[todayKey] ?? []).includes(missionId);
    if (alreadyClaimed || currentSeconds >= WATCH_VIDEO_TARGET_SECONDS) {
      res.json({ events: buildEventState(store, req.user!) });
      return;
    }

    if (requestedSeconds <= 0) {
      res.json({ events: buildEventState(store, req.user!) });
      return;
    }

    const now = Date.now();
    const lastTick = record.lastWatchTickByDate[todayKey];
    const maxCredit =
      typeof lastTick === 'number' && Number.isFinite(lastTick)
        ? Math.min(40, Math.max(0, Math.floor((now - lastTick) / 1000)))
        : Math.min(20, requestedSeconds);
    const creditSeconds = Math.min(requestedSeconds, maxCredit);

    if (creditSeconds > 0) {
      const nextSeconds = Math.min(WATCH_VIDEO_TARGET_SECONDS, currentSeconds + creditSeconds);
      record.watchSecondsByDate[todayKey] = nextSeconds;
      record.lastWatchTickByDate[todayKey] = now;
      if (nextSeconds >= WATCH_VIDEO_TARGET_SECONDS) {
        const list = new Set(record.progressByDate[todayKey] ?? []);
        list.add(missionId);
        record.progressByDate[todayKey] = Array.from(list);
      }
      pruneOldEventDates(record, todayKey);
      saveStore(store);
    }

    res.json({ events: buildEventState(store, req.user!) });
  });

  app.post(
    '/api/users/me/events/missions/:missionId/claim',
    requireAuth,
    (req: AuthedRequest, res: Response) => {
      const missionId = String(req.params.missionId || '') as EventMission['id'];
      const def = MISSION_CATALOG.find((m) => m.id === missionId);
      if (!def) {
        res.status(400).json({ error: 'Misi tidak ditemukan.' });
        return;
      }

      const state = buildEventState(store, req.user!);
      const mission = state.missions.find((m) => m.id === missionId);
      if (!mission || !mission.completed) {
        res.status(400).json({ error: 'Selesaikan misi terlebih dahulu sebelum klaim.' });
        return;
      }
      if (mission.claimed) {
        res.status(409).json({
          error:
            missionId === 'invite_15'
              ? 'Bonus undang 30 teman sudah pernah diklaim.'
              : 'Hadiah misi ini sudah diklaim hari ini.',
        });
        return;
      }

      const record = getOrCreateUserEvent(store, req.user!);
      if (missionId === 'invite_15') {
        if (record.referralsCount < INVITE_15_TARGET) {
          res.status(400).json({
            error: `Undang minimal ${INVITE_15_TARGET} teman terlebih dahulu.`,
          });
          return;
        }
        record.invite15Claimed = true;
      } else {
        const todayKey = getWibDateKey();
        const claimed = new Set(record.claimedByDate[todayKey] ?? []);
        claimed.add(missionId);
        record.claimedByDate[todayKey] = Array.from(claimed);
        pruneOldEventDates(record, todayKey);
      }

      creditEventSaldo(req.user!, def.rewardSaldo);
      saveStore(store);

      res.json({
        rewardSaldo: def.rewardSaldo,
        user: toPublicUser(req.user!),
        events: buildEventState(store, req.user!),
      });
    }
  );

  app.post('/api/users/me/events/referral', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const rawCode = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    if (!rawCode || rawCode.length < 4 || rawCode.length > 16) {
      res.status(400).json({ error: 'Masukkan kode undangan yang valid.' });
      return;
    }

    const meRecord = getOrCreateUserEvent(store, req.user!);
    if (meRecord.referredBy) {
      res.status(409).json({ error: 'Anda sudah menggunakan kode undangan sebelumnya.' });
      return;
    }
    if (rawCode === meRecord.referralCode) {
      res.status(400).json({ error: 'Tidak dapat menggunakan kode undangan sendiri.' });
      return;
    }

    const inviter = store.users.find((u) => {
      if (u.id === req.user!.id) return false;
      const rec = getOrCreateUserEvent(store, u);
      return rec.referralCode === rawCode;
    });

    if (!inviter) {
      res.status(404).json({ error: 'Kode undangan tidak ditemukan.' });
      return;
    }

    const inviterRecord = getOrCreateUserEvent(store, inviter);
    const currentIpHash = getClientIpHash(req);
    const meUser = req.user!;
    const myIpHashes = Array.from(
      new Set([currentIpHash, meUser.registerIpHash].filter((v): v is string => Boolean(v)))
    );

    if (myIpHashes.length > 0) {
      const inviterIpHashes = new Set(
        [inviter.registerIpHash, inviter.lastIpHash].filter((v): v is string => Boolean(v))
      );
      if (myIpHashes.some((h) => inviterIpHashes.has(h))) {
        res.status(403).json({
          error:
            'Tidak dapat memasukkan kode undangan karena terdeteksi kesamaan IP dengan pemilik kode.',
        });
        return;
      }

      const globalUsedIps = new Set(store.referralUsedIpHashes ?? []);
      const inviterUsedIps = new Set(inviterRecord.redeemedIpHashes ?? []);
      if (myIpHashes.some((h) => globalUsedIps.has(h) || inviterUsedIps.has(h))) {
        res.status(403).json({
          error:
            'Kode undangan tidak dapat digunakan karena IP ini sudah pernah memasukkan kode undangan.',
        });
        return;
      }

      const hasEarlierAccountOnSameIp = store.users.some(
        (u) =>
          u.id !== meUser.id &&
          u.createdAt < meUser.createdAt &&
          Boolean(u.registerIpHash) &&
          myIpHashes.includes(u.registerIpHash!)
      );
      if (hasEarlierAccountOnSameIp) {
        res.status(403).json({
          error:
            'Tidak dapat memasukkan kode undangan karena terdeteksi pendaftaran berulang dari IP yang sama.',
        });
        return;
      }
    }

    meRecord.referredBy = inviter.username;
    if (currentIpHash || meUser.registerIpHash) {
      meRecord.redeemedFromIpHash = currentIpHash || meUser.registerIpHash;
      if (currentIpHash) meUser.lastIpHash = currentIpHash;

      const updatedInviterIps = new Set(inviterRecord.redeemedIpHashes ?? []);
      const updatedGlobalIps = new Set(store.referralUsedIpHashes ?? []);
      for (const h of myIpHashes) {
        updatedInviterIps.add(h);
        updatedGlobalIps.add(h);
      }
      inviterRecord.redeemedIpHashes = Array.from(updatedInviterIps);
      store.referralUsedIpHashes = Array.from(updatedGlobalIps);
    }

    inviterRecord.referralsCount += 1;

    creditEventSaldo(meUser, REFERRAL_REWARD_SALDO);
    creditEventSaldo(inviter, REFERRAL_REWARD_SALDO);
    saveStore(store);

    res.json({
      rewardSaldo: REFERRAL_REWARD_SALDO,
      inviterUsername: inviter.username,
      user: toPublicUser(req.user!),
      events: buildEventState(store, req.user!),
    });
  });

  app.get('/api/users/me/events/withdrawals', requireAuth, (req: AuthedRequest, res: Response) => {
    const uid = req.user!.id;
    const list = (store.withdrawals ?? [])
      .filter((w) => w.userId === uid)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50);
    res.json({
      saldoBalance: typeof req.user!.eventSaldo === 'number' ? req.user!.eventSaldo : 0,
      minWithdrawal: MIN_WITHDRAWAL_SALDO,
      withdrawals: list,
    });
  });

  app.post('/api/users/me/events/withdrawals', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawAmount = Number(body.amount);
    const amount = Number.isFinite(rawAmount) ? Math.floor(rawAmount) : 0;
    const method = typeof body.method === 'string' ? body.method.trim() : '';
    const accountName = typeof body.accountName === 'string' ? body.accountName.trim() : '';
    const accountNumber = typeof body.accountNumber === 'string' ? body.accountNumber.trim() : '';

    if (!WITHDRAWAL_METHODS.has(method)) {
      res.status(400).json({ error: 'Pilih metode penarikan yang valid.' });
      return;
    }
    if (!ALLOWED_WITHDRAWAL_AMOUNTS.has(amount)) {
      res.status(400).json({
        error: 'Pilih nominal penarikan yang tersedia (Rp20.000, Rp50.000, Rp100.000, atau Rp200.000).',
      });
      return;
    }
    const available = typeof req.user!.eventSaldo === 'number' ? req.user!.eventSaldo : 0;
    if (amount > available) {
      res.status(400).json({ error: 'Saldo Anda tidak mencukupi untuk penarikan ini.' });
      return;
    }
    if (accountName.length < 2 || accountName.length > 60) {
      res.status(400).json({ error: 'Nama penerima harus 2-60 karakter.' });
      return;
    }
    if (!/^[0-9A-Za-z\s-]{6,25}$/.test(accountNumber)) {
      res.status(400).json({ error: 'Nomor e-wallet atau rekening tidak valid.' });
      return;
    }

    req.user!.eventSaldo = available - amount;
    if (!store.withdrawals) store.withdrawals = [];
    const withdrawal: WithdrawalRequest = {
      id: `wd_${crypto.randomUUID().slice(0, 8)}`,
      userId: req.user!.id,
      username: req.user!.username,
      displayName: req.user!.displayName,
      amount,
      method,
      accountName,
      accountNumber,
      status: 'pending',
      createdAt: Date.now(),
    };
    store.withdrawals.unshift(withdrawal);
    if (!req.user!.payoutAccount) {
      req.user!.payoutAccount = buildPayoutAccountFromWithdrawal(method, accountName, accountNumber);
    }
    saveStore(store);

    const list = store.withdrawals
      .filter((w) => w.userId === req.user!.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50);

    res.status(201).json({
      withdrawal,
      user: toPublicUser(req.user!),
      events: buildEventState(store, req.user!),
      withdrawals: list,
    });
  });

  // --- STATIC UPLOADED VIDEOS (PATH CONFINED) ---
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }

  app.get('/uploads/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    const isQris = QRIS_FILENAME_RE.test(filename);
    const isAvatar = AVATAR_FILENAME_RE.test(filename);
    if (
      !/^vid_[a-f0-9-]+\.(mp4|webm|mov)$/.test(filename) &&
      !PHOTO_FILENAME_RE.test(filename) &&
      !/^cover_[a-f0-9-]+\.jpg$/.test(filename) &&
      !isQris &&
      !isAvatar
    ) {
      res.status(400).json({ error: 'Nama berkas tidak valid.' });
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Berkas tidak ditemukan.' });
      return;
    }
    if (isQris || isAvatar) {
      res.setHeader('Cache-Control', 'no-store');
    } else {
      // UUID filenames for videos and covers are immutable and safe to cache aggressively
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    }
    res.sendFile(resolved);
  });

  // --- LIVE ROOMS, VIDEOS & SOCIAL ROUTES ---
  app.get('/api/rooms', (req: Request, res: Response) => {
    const viewerUserId = getOptionalRequestUserId(req);
    const liveRooms = store.rooms
      .filter((r) => {
        if (!r.isLive) return false;
        if (r.isPrivate) return false;
        if (r.isBotLive) return true;
        if (isStaticPost(r)) return true;
        if (!viewerUserId) return false;
        const hostWs = roomHostSocket.get(r.id);
        return Boolean(
          (hostWs && hostWs.readyState === WebSocket.OPEN) || hostGraceTimers.has(r.id)
        );
      })
      .map((r) => serializeRoom(r, viewerUserId));
    res.json({ rooms: liveRooms });
  });

  app.get('/api/fyp', (req: Request, res: Response) => {
    const rawCat = typeof req.query.category === 'string' ? req.query.category.trim() : 'Semua';
    const filterByCategory =
      rawCat && rawCat !== 'Semua' && VALID_CATEGORIES.has(rawCat as Exclude<StreamCategory, 'Semua'>);
    const posts = store.rooms.filter(
      (r) =>
        r.isLive &&
        !r.isPrivate &&
        isStaticPost(r) &&
        Boolean(r.kind === 'photo' ? r.imageUrl || r.coverImage : r.videoUrl) &&
        (!filterByCategory || r.category === rawCat)
    );
    const ranked = rankFypVideos(posts).map((r) => serializeRoom(r));
    res.json({ videos: ranked, total: ranked.length });
  });

  app.post('/api/videos/:id/view', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const room = store.rooms.find(
      (r) => r.id === id && r.isLive && isStaticPost(r) && !r.isPrivate
    );
    if (!room) {
      res.status(404).json({ error: 'Postingan tidak ditemukan.' });
      return;
    }

    const now = Date.now();
    const ipKey = getClientIpHash(req) || 'anon';
    const dedupeKey = `${ipKey}:${id}`;
    const lastViewAt = videoViewCooldowns.get(dedupeKey) ?? 0;

    if (videoViewCooldowns.size > 10_000) {
      for (const [k, ts] of videoViewCooldowns) {
        if (now - ts > VIDEO_VIEW_COOLDOWN_MS) videoViewCooldowns.delete(k);
      }
    }

    if (now - lastViewAt >= VIDEO_VIEW_COOLDOWN_MS) {
      videoViewCooldowns.set(dedupeKey, now);
      room.viewsCount = getPersistentViewsCount(room) + 1;
      room.viewersCount = room.viewsCount;
      saveStore(store);
      const serialized = serializeRoom(room);
      broadcastAll(wss, { type: 'room:updated', room: serialized });
      res.json({ ok: true, viewsCount: serialized.viewsCount, room: serialized });
      return;
    }

    res.json({ ok: true, viewsCount: getPersistentViewsCount(room), deduplicated: true });
  });

  app.get('/api/users/me/posts', requireAuth, (req: AuthedRequest, res: Response) => {
    const userId = req.user!.id;
    const posts = store.rooms
      .filter((r) => r.hostId === userId && r.isLive)
      .map((r) => serializeRoom(r, userId));
    const totalLikes = store.rooms
      .filter((r) => r.hostId === userId)
      .reduce((acc, r) => acc + r.likesCount, 0);
    res.json({ posts, totalLikes });
  });

  app.post(
    '/api/videos',
    requireAuth,
    express.raw({
      type: ['video/mp4', 'video/webm', 'video/quicktime'],
      limit: '35mb',
    }),
    async (req: AuthedRequest, res: Response) => {
      const user = req.user!;
      if (!hasRequiredTopUp(user.id)) {
        res.status(403).json({
          error: `Top up minimal ${MIN_APPROVED_TOPUP_COINS} koin yang disetujui admin diperlukan untuk mengunggah video.`,
          code: 'topup_required',
          minApprovedTopUpCoins: MIN_APPROVED_TOPUP_COINS,
          approvedTopUpCoins: getApprovedTopUpCoins(user.id),
        });
        return;
      }
      const rawTitleHeader = typeof req.headers['x-video-title'] === 'string' ? req.headers['x-video-title'] : '';
      let title = '';
      try {
        title = decodeURIComponent(rawTitleHeader).trim();
      } catch {
        title = rawTitleHeader.trim();
      }
      const category =
        typeof req.headers['x-video-category'] === 'string'
          ? req.headers['x-video-category'].trim()
          : 'Obrolan';

      if (title.length < 3 || title.length > 80) {
        res.status(400).json({ error: 'Caption video harus 3-80 karakter.' });
        return;
      }
      if (!VALID_CATEGORIES.has(category as Exclude<StreamCategory, 'Semua'>)) {
        res.status(400).json({ error: 'Kategori video tidak valid.' });
        return;
      }

      const contentType = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const extMap: Record<string, string> = {
        'video/mp4': 'mp4',
        'video/webm': 'webm',
        'video/quicktime': 'mov',
      };
      const ext = extMap[contentType];
      if (!ext) {
        res.status(400).json({ error: 'Format video harus MP4, WebM, atau MOV.' });
        return;
      }

      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Berkas video kosong.' });
        return;
      }

      const filename = `vid_${crypto.randomUUID()}.${ext}`;
      let videoUrl: string;
      try {
        videoUrl = await storeUploadedMedia(filename, req.body, contentType);
      } catch {
        res.status(500).json({ error: 'Gagal menyimpan berkas video.' });
        return;
      }

      const isPrivateHeader = req.headers['x-video-private'];
      const isPrivate =
        isPrivateHeader === '1' || isPrivateHeader === 'true';

      const newVideo: LiveRoom = {
        id: `vid_${crypto.randomUUID().slice(0, 8)}`,
        kind: 'video',
        videoUrl,
        isPrivate,
        hostId: user.id,
        hostUsername: user.username,
        hostDisplayName: user.displayName,
        hostAvatarColor: user.avatarColor,
        hostAvatarUrl: user.avatarUrl ?? null,
        hostVerified: Boolean(user.isVerified),
        title,
        category: category as Exclude<StreamCategory, 'Semua'>,
        coverImage: '/src/assets/images/live_music_acoustic_1797354464945.jpg',
        viewersCount: 0,
        viewsCount: 0,
        likesCount: 0,
        giftsCoins: 0,
        startedAt: Date.now(),
        isLive: true,
      };

      const welcomeComment: LiveComment = {
        id: `msg_${crypto.randomUUID()}`,
        roomId: newVideo.id,
        userId: user.id,
        username: user.username,
        displayName: user.displayName,
        avatarColor: user.avatarColor,
        text: isPrivate
          ? `${user.displayName} menyimpan video privat.`
          : `${user.displayName} mengunggah video baru!`,
        kind: 'join',
        isHost: true,
        createdAt: Date.now(),
      };

      store.rooms.unshift(newVideo);
      store.commentsByRoom[newVideo.id] = [welcomeComment];
      saveStore(store);

      if (!isPrivate) {
        broadcastAll(wss, {
          type: 'room:created',
          room: serializeRoom(newVideo),
        });
      }

      res.status(201).json({ room: serializeRoom(newVideo, user.id) });
    }
  );

  app.post(
    '/api/photos',
    requireAuth,
    express.raw({
      type: ['image/jpeg', 'image/png', 'image/webp'],
      limit: '12mb',
    }),
    async (req: AuthedRequest, res: Response) => {
      const user = req.user!;
      if (!hasRequiredTopUp(user.id)) {
        res.status(403).json({
          error: `Top up minimal ${MIN_APPROVED_TOPUP_COINS} koin yang disetujui admin diperlukan untuk mengunggah foto.`,
          code: 'topup_required',
          minApprovedTopUpCoins: MIN_APPROVED_TOPUP_COINS,
          approvedTopUpCoins: getApprovedTopUpCoins(user.id),
        });
        return;
      }
      const rawTitleHeader =
        typeof req.headers['x-photo-title'] === 'string' ? req.headers['x-photo-title'] : '';
      let title = '';
      try {
        title = decodeURIComponent(rawTitleHeader).trim();
      } catch {
        title = rawTitleHeader.trim();
      }
      const category =
        typeof req.headers['x-photo-category'] === 'string'
          ? req.headers['x-photo-category'].trim()
          : 'Obrolan';

      if (title.length < 3 || title.length > 80) {
        res.status(400).json({ error: 'Caption foto harus 3-80 karakter.' });
        return;
      }
      if (!VALID_CATEGORIES.has(category as Exclude<StreamCategory, 'Semua'>)) {
        res.status(400).json({ error: 'Kategori foto tidak valid.' });
        return;
      }

      const contentType = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const extMap: Record<string, string> = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
      };
      const ext = extMap[contentType];
      if (!ext) {
        res.status(400).json({ error: 'Format foto harus JPG, PNG, atau WebP.' });
        return;
      }

      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Berkas foto kosong.' });
        return;
      }

      const filename = `photo_${crypto.randomUUID()}.${ext}`;
      let imageUrl: string;
      try {
        imageUrl = await storeUploadedMedia(filename, req.body, contentType);
      } catch {
        res.status(500).json({ error: 'Gagal menyimpan berkas foto.' });
        return;
      }

      const newPhoto: LiveRoom = {
        id: `pho_${crypto.randomUUID().slice(0, 8)}`,
        kind: 'photo',
        imageUrl,
        isPrivate: false,
        hostId: user.id,
        hostUsername: user.username,
        hostDisplayName: user.displayName,
        hostAvatarColor: user.avatarColor,
        hostAvatarUrl: user.avatarUrl ?? null,
        hostVerified: Boolean(user.isVerified),
        title,
        category: category as Exclude<StreamCategory, 'Semua'>,
        coverImage: imageUrl,
        viewersCount: 0,
        viewsCount: 0,
        likesCount: 0,
        giftsCoins: 0,
        startedAt: Date.now(),
        isLive: true,
      };

      const welcomeComment: LiveComment = {
        id: `msg_${crypto.randomUUID()}`,
        roomId: newPhoto.id,
        userId: user.id,
        username: user.username,
        displayName: user.displayName,
        avatarColor: user.avatarColor,
        text: `${user.displayName} mengunggah foto baru!`,
        kind: 'join',
        isHost: true,
        createdAt: Date.now(),
      };

      store.rooms.unshift(newPhoto);
      store.commentsByRoom[newPhoto.id] = [welcomeComment];
      saveStore(store);

      broadcastAll(wss, {
        type: 'room:created',
        room: serializeRoom(newPhoto),
      });

      res.status(201).json({ room: serializeRoom(newPhoto, user.id) });
    }
  );

  app.post('/api/videos/:id/cover', requireAuth, async (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    const room = store.rooms.find((r) => r.id === id && r.isLive && r.kind === 'video');
    if (!room) {
      res.status(404).json({ error: 'Video tidak ditemukan.' });
      return;
    }
    if (room.hostId !== req.user!.id) {
      res.status(403).json({ error: 'Hanya pemilik yang dapat mengatur sampul video ini.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawSnapshot =
      typeof body.coverSnapshot === 'string' ? body.coverSnapshot.trim() : '';
    if (!rawSnapshot.startsWith('data:image/jpeg;base64,')) {
      res.status(400).json({ error: 'Format gambar sampul harus JPEG.' });
      return;
    }

    try {
      const b64 = rawSnapshot.slice('data:image/jpeg;base64,'.length);
      const buf = Buffer.from(b64, 'base64');
      if (buf.length === 0 || buf.length > 250_000 || buf[0] !== 0xff || buf[1] !== 0xd8) {
        res.status(400).json({ error: 'Ukuran atau isi gambar sampul tidak valid.' });
        return;
      }

      const prevCover = room.coverImage;
      const coverName = `vcover_${crypto.randomUUID()}.jpg`;
      const coverUrl = await storeUploadedMedia(coverName, buf, 'image/jpeg');
      room.coverImage = coverUrl;
      saveStore(store);

      if (prevCover && prevCover.includes('vcover_')) {
        removeConfinedUploadFile(prevCover, COVER_FILENAME_RE);
      }

      const serialized = serializeRoom(room);
      broadcastAll(wss, { type: 'room:updated', room: serialized });
      res.json({ room: serialized });
    } catch {
      res.status(500).json({ error: 'Gagal menyimpan gambar sampul video.' });
    }
  });

  app.delete('/api/videos/:id', requireAuth, (req: AuthedRequest, res: Response) => {
    const id = String(req.params.id);
    const roomIdx = store.rooms.findIndex((r) => r.id === id && isStaticPost(r));
    if (roomIdx === -1) {
      res.status(404).json({ error: 'Postingan tidak ditemukan.' });
      return;
    }
    const room = store.rooms[roomIdx];
    if (room.hostId !== req.user!.id) {
      res.status(403).json({ error: 'Hanya pemilik yang dapat menghapus postingan ini.' });
      return;
    }
    removeConfinedUploadFile(room.videoUrl, VIDEO_FILENAME_RE);
    removeConfinedUploadFile(room.imageUrl, PHOTO_FILENAME_RE);
    if (room.coverImage && room.coverImage.includes('vcover_')) {
      removeConfinedUploadFile(room.coverImage, COVER_FILENAME_RE);
    }
    store.rooms.splice(roomIdx, 1);
    delete store.commentsByRoom[room.id];
    saveStore(store);
    if (!room.isPrivate) {
      broadcastAll(wss, { type: 'room:ended', roomId: room.id });
    }
    res.json({ ok: true, deletedId: room.id });
  });

  app.get('/api/rooms/:id/comments', requireAuth, (req: AuthedRequest, res: Response) => {
    const roomId = String(req.params.id);
    const room = store.rooms.find((r) => r.id === roomId && r.isLive);
    if (!room) {
      res.status(404).json({ error: 'Siaran tidak ditemukan.' });
      return;
    }
    const comments = (store.commentsByRoom[roomId] ?? []).slice(-80);
    res.json({ comments });
  });

  app.post('/api/rooms', requireAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    if (!hasRequiredTopUp(user.id)) {
      res.status(403).json({
        error: `Top up minimal ${MIN_APPROVED_TOPUP_COINS} koin yang disetujui admin diperlukan untuk memulai siaran LIVE.`,
        code: 'topup_required',
        minApprovedTopUpCoins: MIN_APPROVED_TOPUP_COINS,
        approvedTopUpCoins: getApprovedTopUpCoins(user.id),
      });
      return;
    }
    if (!canUserGoLive(user)) {
      res.status(403).json({
        error: `Minimal ${MIN_FOLLOWERS_FOR_LIVE} pengikut untuk melakukan siaran LIVE, atau tunggu persetujuan admin.`,
        code: 'live_not_allowed',
        minFollowers: MIN_FOLLOWERS_FOR_LIVE,
        followersCount: Number(user.followersCount) || 0,
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const category = typeof body.category === 'string' ? body.category.trim() : '';

    if (title.length < 3 || title.length > 80) {
      res.status(400).json({ error: 'Judul siaran harus 3-80 karakter.' });
      return;
    }
    if (!VALID_CATEGORIES.has(category as Exclude<StreamCategory, 'Semua'>)) {
      res.status(400).json({ error: 'Kategori siaran tidak valid.' });
      return;
    }

    // End any previous active live stream by this user so a creator has 1 active stream
    // (preserve uploaded videos and photos)
    for (const existing of store.rooms) {
      if (existing.hostId === user.id && existing.isLive && !isStaticPost(existing)) {
        endLiveRoom(existing.id, wss);
      }
    }

    let coverImage = '/src/assets/images/live_music_acoustic_1797354464945.jpg';
    const rawSnapshot =
      typeof body.coverSnapshot === 'string' ? body.coverSnapshot.trim() : '';
    if (rawSnapshot.startsWith('data:image/jpeg;base64,')) {
      try {
        const b64 = rawSnapshot.slice('data:image/jpeg;base64,'.length);
        const buf = Buffer.from(b64, 'base64');
        // Verify JPEG magic bytes (FF D8) and enforce strict size cap
        if (buf.length > 0 && buf.length <= 250_000 && buf[0] === 0xff && buf[1] === 0xd8) {
          const coverName = `cover_${crypto.randomUUID()}.jpg`;
          coverImage = await storeUploadedMedia(coverName, buf, 'image/jpeg');
        }
      } catch {
        // Keep fallback cover image if snapshot decoding or upload fails
      }
    }

    let lockPriceCoins = 0;
    if (category === 'VIP') {
      const rawPrice = Number(body.lockPriceCoins);
      if (!Number.isFinite(rawPrice) || Math.floor(rawPrice) < 1 || Math.floor(rawPrice) > 100_000) {
        res.status(400).json({ error: 'Harga kunci Live Lock harus antara 1 sampai 100.000 koin.' });
        return;
      }
      lockPriceCoins = Math.floor(rawPrice);
    }

    const newRoom: LiveRoom = {
      id: `room_${crypto.randomUUID().slice(0, 8)}`,
      hostId: user.id,
      hostUsername: user.username,
      hostDisplayName: user.displayName,
      hostAvatarColor: user.avatarColor,
      hostAvatarUrl: user.avatarUrl ?? null,
      hostVerified: Boolean(user.isVerified),
      title,
      category: category as Exclude<StreamCategory, 'Semua'>,
      coverImage,
      viewersCount: 1,
      likesCount: 0,
      giftsCoins: 0,
      startedAt: Date.now(),
      isLive: true,
      lockPriceCoins,
    };

    const welcomeComment: LiveComment = {
      id: `msg_${crypto.randomUUID()}`,
      roomId: newRoom.id,
      userId: user.id,
      username: user.username,
      displayName: user.displayName,
      avatarColor: user.avatarColor,
      text: `${user.displayName} baru saja memulai siaran langsung!`,
      kind: 'join',
      isHost: true,
      createdAt: Date.now(),
    };

    store.rooms.unshift(newRoom);
    store.commentsByRoom[newRoom.id] = [welcomeComment];
    saveStore(store);

    scheduleHostEnd(newRoom.id, wss, HOST_STARTUP_GRACE_MS);

    broadcastAuthed(wss, {
      type: 'room:created',
      room: serializeRoom(newRoom, null),
    });

    res.status(201).json({ room: serializeRoom(newRoom, user.id) });
  });

  app.post('/api/rooms/:id/unlock', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const roomId = String(req.params.id);
    const room = store.rooms.find((r) => r.id === roomId && r.isLive && !isStaticPost(r));
    if (!room) {
      res.status(404).json({ error: 'Siaran langsung tidak ditemukan atau sudah berakhir.' });
      return;
    }

    const price = getRoomLockPrice(room);
    const currentBalance = typeof user.coinBalance === 'number' ? user.coinBalance : 0;

    if (price <= 0 || room.hostId === user.id || hasViewerUnlockedRoom(room, user.id)) {
      res.json({
        ok: true,
        unlocked: true,
        roomId: room.id,
        coinBalance: currentBalance,
        room: serializeRoom(room, user.id),
      });
      return;
    }

    if (currentBalance < price) {
      res.status(400).json({
        error: 'Koin tidak cukup silakan top up',
        code: 'insufficient_coins',
        coinBalance: currentBalance,
        requiredCoins: price,
      });
      return;
    }

    user.coinBalance = currentBalance - price;

    if (!store.unlockedRoomViewers) {
      store.unlockedRoomViewers = {};
    }
    if (!store.unlockedRoomViewers[room.id]) {
      store.unlockedRoomViewers[room.id] = [];
    }
    store.unlockedRoomViewers[room.id].push(user.id);

    if (!store.transactions) {
      store.transactions = [];
    }
    const hostUser = store.users.find((u) => u.id === room.hostId);
    if (hostUser) {
      hostUser.giftEarningsCoins =
        (typeof hostUser.giftEarningsCoins === 'number' ? hostUser.giftEarningsCoins : 0) + price;
      store.transactions.unshift({
        id: `tx_${crypto.randomUUID().slice(0, 10)}`,
        userId: hostUser.id,
        type: 'gift_received',
        coins: price,
        label: `Tiket Live Lock dari @${user.username}`,
        createdAt: Date.now(),
      });
    }
    store.transactions.unshift({
      id: `tx_${crypto.randomUUID().slice(0, 10)}`,
      userId: user.id,
      type: 'gift_sent',
      coins: price,
      label: `Buka Live Lock @${room.hostUsername}`,
      createdAt: Date.now(),
    });
    if (store.transactions.length > MAX_TRANSACTIONS_KEEP) {
      store.transactions.length = MAX_TRANSACTIONS_KEEP;
    }

    saveStore(store);

    // Notify unlocked viewer sockets immediately if connected
    for (const [sock, sUid] of socketUserId.entries()) {
      if (sUid === user.id && sock.readyState === WebSocket.OPEN) {
        sendJson(sock, {
          type: 'wallet:updated',
          coinBalance: user.coinBalance,
        });
      }
    }

    res.json({
      ok: true,
      unlocked: true,
      roomId: room.id,
      coinBalance: user.coinBalance,
      room: serializeRoom(room, user.id),
    });
  });

  app.post('/api/rooms/:id/end', requireAuth, (req: AuthedRequest, res: Response) => {
    const roomId = String(req.params.id);
    const room = store.rooms.find((r) => r.id === roomId && r.isLive);
    if (!room) {
      res.status(404).json({ error: 'Siaran aktif tidak ditemukan.' });
      return;
    }
    if (room.hostId !== req.user!.id) {
      res.status(403).json({ error: 'Hanya pemilik siaran yang dapat mengakhiri live ini.' });
      return;
    }
    if (!isStaticPost(room)) {
      endLiveRoom(room.id, wss);
    } else {
      room.isLive = false;
      saveStore(store);
      broadcastAll(wss, { type: 'room:ended', roomId: room.id });
    }
    res.json({ ok: true });
  });

  app.post('/api/livekit/token', async (req: Request, res: Response) => {
    if (!isLiveKitEnabled) {
      res.json({ enabled: false });
      return;
    }

    const now = Date.now();
    const rateKey = getClientIpHash(req) || 'anon';
    const hit = liveKitTokenHits.get(rateKey);
    if (!hit || now > hit.resetAt) {
      if (liveKitTokenHits.size > 5000) {
        for (const [k, v] of liveKitTokenHits) {
          if (now > v.resetAt) liveKitTokenHits.delete(k);
        }
      }
      liveKitTokenHits.set(rateKey, { count: 1, resetAt: now + 60_000 });
    } else if (hit.count >= 40) {
      res.status(429).json({ error: 'Terlalu banyak permintaan siaran. Coba sebentar lagi.' });
      return;
    } else {
      hit.count += 1;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const roomId = typeof body.roomId === 'string' ? body.roomId.trim() : '';
    if (!roomId || roomId.length > 64) {
      res.status(400).json({ error: 'ID siaran tidak valid.' });
      return;
    }

    const room = store.rooms.find((r) => r.id === roomId && r.isLive && !isStaticPost(r));
    if (!room) {
      res.status(404).json({ error: 'Siaran langsung tidak ditemukan atau sudah berakhir.' });
      return;
    }
    if (room.isBotLive) {
      res.json({ enabled: false, isBotLive: true });
      return;
    }

    let authedUser: StoredUser | null = null;
    const bearer = extractBearerToken(req);
    const cookieToken = bearer ? null : extractCookieToken(req);
    const authToken = bearer || (cookieToken && isCsrfSafe(req) ? cookieToken : null);
    if (authToken) {
      const uid = verifyToken(authToken);
      if (uid) {
        authedUser = store.users.find((u) => u.id === uid) ?? null;
      }
    }

    if (!authedUser) {
      res.status(401).json({ error: 'Silakan masuk terlebih dahulu untuk menonton siaran live.' });
      return;
    }
    const isHost = authedUser.id === room.hostId;
    if (isHost && !hasRequiredTopUp(authedUser.id)) {
      res.status(403).json({
        error: `Top up minimal ${MIN_APPROVED_TOPUP_COINS} koin yang disetujui admin diperlukan untuk memulai siaran LIVE.`,
        code: 'topup_required',
        minApprovedTopUpCoins: MIN_APPROVED_TOPUP_COINS,
        approvedTopUpCoins: getApprovedTopUpCoins(authedUser.id),
      });
      return;
    }
    if (isHost && !canUserGoLive(authedUser)) {
      res.status(403).json({
        error: `Minimal ${MIN_FOLLOWERS_FOR_LIVE} pengikut untuk melakukan siaran LIVE, atau tunggu persetujuan admin.`,
        code: 'live_not_allowed',
      });
      return;
    }
    const lockPrice = getRoomLockPrice(room);
    if (!isHost && lockPrice > 0 && !hasViewerUnlockedRoom(room, authedUser?.id)) {
      res.status(403).json({
        error: 'Siaran ini terkunci. Bayar koin untuk menonton.',
        code: 'room_locked',
        requiredCoins: lockPrice,
      });
      return;
    }

    const identity = isHost
      ? `host_${authedUser!.id}`
      : authedUser
        ? `viewer_${authedUser.id}_${crypto.randomUUID().slice(0, 8)}`
        : `guest_${crypto.randomUUID().slice(0, 12)}`;
    const displayName = authedUser ? authedUser.displayName : 'Penonton';

    try {
      const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
        identity,
        name: displayName,
        ttl: '2h',
      });
      at.addGrant({
        roomJoin: true,
        room: room.id,
        canPublish: isHost,
        canSubscribe: true,
        canPublishData: false,
      });
      const token = await at.toJwt();
      res.json({
        enabled: true,
        url: LIVEKIT_URL,
        token,
        role: isHost ? 'host' : 'viewer',
      });
    } catch (err) {
      console.error('[livekit] gagal membuat token:', err);
      res.status(500).json({ error: 'Gagal menghubungkan ke server siaran.' });
    }
  });

  app.post('/api/creators/:hostId/follow', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const hostId = String(req.params.hostId);
    if (hostId === user.id) {
      res.status(400).json({ error: 'Tidak dapat mengikuti akun sendiri.' });
      return;
    }
    const targetUser = store.users.find((u) => u.id === hostId);
    const targetBot = targetUser ? undefined : findBotSlotByIdOrUsername(hostId);
    if (!targetUser && !targetBot) {
      res.status(404).json({ error: 'Kreator tidak ditemukan.' });
      return;
    }

    const canonicalHostId = targetUser ? targetUser.id : getBotHostId(targetBot!);
    const alreadyFollowing = user.followingIds.includes(canonicalHostId);
    let nextFollowersCount = 0;

    if (targetUser) {
      if (alreadyFollowing) {
        user.followingIds = user.followingIds.filter((id) => id !== canonicalHostId);
        targetUser.followersCount = Math.max(0, targetUser.followersCount - 1);
      } else {
        user.followingIds.push(canonicalHostId);
        targetUser.followersCount += 1;
      }
      nextFollowersCount = targetUser.followersCount;
    } else {
      if (alreadyFollowing) {
        user.followingIds = user.followingIds.filter((id) => id !== canonicalHostId);
      } else {
        user.followingIds.push(canonicalHostId);
      }
      nextFollowersCount = getBotFollowersCount(canonicalHostId);
    }
    saveStore(store);

    res.json({
      following: !alreadyFollowing,
      followingIds: user.followingIds,
      followersCount: nextFollowersCount,
    });
  });

  app.get('/api/users/me/following', requireAuth, (req: AuthedRequest, res: Response) => {
    const me = req.user!;
    const followingSet = new Set(me.followingIds);
    const realUsers = store.users
      .filter((u) => followingSet.has(u.id))
      .map((u) => ({
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        avatarColor: u.avatarColor,
        avatarUrl: isValidStoredMediaUrl(u.avatarUrl, 'avatar_') ? u.avatarUrl : null,
        bio: u.bio || '',
        followersCount: u.followersCount,
        isVerified: Boolean(u.isVerified),
        isFollowing: true,
      }));
    const followedBots = ensureBotLiveSlotsAndRooms(store)
      .filter((s) => followingSet.has(getBotHostId(s)))
      .map((s) => {
        const botHostId = getBotHostId(s);
        return {
          id: botHostId,
          username: s.username,
          displayName: s.displayName,
          avatarColor: s.avatarColor,
          avatarUrl: isValidStoredMediaUrl(s.avatarUrl, 'avatar_') ? s.avatarUrl : null,
          bio: s.title || '',
          followersCount: getBotFollowersCount(botHostId),
          isVerified: true,
          isFollowing: true,
        };
      });
    res.json({ users: [...realUsers, ...followedBots] });
  });

  // Public creator profile & read-only follow lists (excludes private videos)
  app.get('/api/users/:id/profile', requireAuth, (req: AuthedRequest, res: Response) => {
    const targetId = String(req.params.id || '');
    const target = store.users.find((u) => u.id === targetId || u.username === targetId);
    const targetBot = target ? undefined : findBotSlotByIdOrUsername(targetId);
    if (!target && !targetBot) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    const viewerId = getOptionalRequestUserId(req);
    const viewer = viewerId ? store.users.find((u) => u.id === viewerId) : undefined;

    if (targetBot) {
      const botHostId = getBotHostId(targetBot);
      const visiblePosts = store.rooms
        .filter((r) => r.hostId === botHostId && r.isLive && !r.isPrivate)
        .map((r) => serializeRoom(r, viewerId));
      const totalLikes = store.rooms
        .filter((r) => r.hostId === botHostId && !r.isPrivate)
        .reduce((acc, r) => acc + r.likesCount, 0);

      res.json({
        profile: {
          id: botHostId,
          username: targetBot.username,
          displayName: targetBot.displayName,
          avatarColor: targetBot.avatarColor,
          avatarUrl: isValidStoredMediaUrl(targetBot.avatarUrl, 'avatar_')
            ? targetBot.avatarUrl
            : null,
          bio: targetBot.title || '',
          followersCount: getBotFollowersCount(botHostId),
          followingIds: [],
          createdAt: targetBot.updatedAt,
          isVerified: true,
          isVip: targetBot.lockPriceCoins > 0,
        },
        isFollowing: Boolean(viewer && viewer.followingIds.includes(botHostId)),
        isOwner: false,
        posts: visiblePosts,
        totalLikes,
      });
      return;
    }

    const isOwner = Boolean(viewer && viewer.id === target!.id);

    const visiblePosts = store.rooms
      .filter(
        (r) =>
          r.hostId === target!.id &&
          r.isLive &&
          (isOwner || !r.isPrivate)
      )
      .map((r) => serializeRoom(r, viewerId));

    const totalLikes = store.rooms
      .filter((r) => r.hostId === target!.id && (isOwner || !r.isPrivate))
      .reduce((acc, r) => acc + r.likesCount, 0);

    res.json({
      profile: {
        id: target!.id,
        username: target!.username,
        displayName: target!.displayName,
        avatarColor: target!.avatarColor,
        avatarUrl: isValidStoredMediaUrl(target!.avatarUrl, 'avatar_') ? target!.avatarUrl : null,
        bio: target!.bio || '',
        followersCount: target!.followersCount,
        followingIds: Array.isArray(target!.followingIds) ? target!.followingIds : [],
        createdAt: target!.createdAt,
        isVerified: Boolean(target!.isVerified),
        isVip: getApprovedTopUpCoins(target!.id) >= MIN_APPROVED_TOPUP_COINS,
      },
      isFollowing: Boolean(viewer && viewer.followingIds.includes(target!.id)),
      isOwner,
      posts: visiblePosts,
      totalLikes,
    });
  });

  app.get('/api/users/:id/following', requireAuth, (req: AuthedRequest, res: Response) => {
    const targetId = String(req.params.id || '');
    const target = store.users.find((u) => u.id === targetId || u.username === targetId);
    const targetBot = target ? undefined : findBotSlotByIdOrUsername(targetId);
    if (!target && !targetBot) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    if (targetBot) {
      res.json({ users: [] });
      return;
    }
    const viewerId = getOptionalRequestUserId(req);
    const viewer = viewerId ? store.users.find((u) => u.id === viewerId) : undefined;
    const viewerFollowingSet = new Set(viewer?.followingIds ?? []);
    const targetFollowingSet = new Set(target!.followingIds ?? []);
    const users = store.users
      .filter((u) => targetFollowingSet.has(u.id))
      .map((u) => ({
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        avatarColor: u.avatarColor,
        avatarUrl: isValidStoredMediaUrl(u.avatarUrl, 'avatar_') ? u.avatarUrl : null,
        bio: u.bio || '',
        followersCount: u.followersCount,
        isVerified: Boolean(u.isVerified),
        isFollowing: viewerFollowingSet.has(u.id),
      }));
    res.json({ users });
  });

  app.get('/api/users/:id/followers', requireAuth, (req: AuthedRequest, res: Response) => {
    const targetId = String(req.params.id || '');
    const target = store.users.find((u) => u.id === targetId || u.username === targetId);
    const targetBot = target ? undefined : findBotSlotByIdOrUsername(targetId);
    if (!target && !targetBot) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    const canonicalTargetId = target ? target.id : getBotHostId(targetBot!);
    const viewerId = getOptionalRequestUserId(req);
    const viewer = viewerId ? store.users.find((u) => u.id === viewerId) : undefined;
    const viewerFollowingSet = new Set(viewer?.followingIds ?? []);
    const users = store.users
      .filter(
        (u) =>
          u.id !== canonicalTargetId &&
          Array.isArray(u.followingIds) &&
          u.followingIds.includes(canonicalTargetId)
      )
      .map((u) => ({
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        avatarColor: u.avatarColor,
        avatarUrl: isValidStoredMediaUrl(u.avatarUrl, 'avatar_') ? u.avatarUrl : null,
        bio: u.bio || '',
        followersCount: u.followersCount,
        isVerified: Boolean(u.isVerified),
        isFollowing: viewerFollowingSet.has(u.id),
      }));
    res.json({ users });
  });

  app.get('/api/users/me/followers', requireAuth, (req: AuthedRequest, res: Response) => {
    const me = req.user!;
    const followingSet = new Set(me.followingIds);
    const users = store.users
      .filter((u) => u.id !== me.id && Array.isArray(u.followingIds) && u.followingIds.includes(me.id))
      .map((u) => ({
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        avatarColor: u.avatarColor,
        avatarUrl: isValidStoredMediaUrl(u.avatarUrl, 'avatar_') ? u.avatarUrl : null,
        bio: u.bio || '',
        followersCount: u.followersCount,
        isVerified: Boolean(u.isVerified),
        isFollowing: followingSet.has(u.id),
      }));
    res.json({ users });
  });

  // --- DIRECT USER-TO-USER CHAT (AUTHENTICATED & REAL-TIME) ---
  const MAX_DIRECT_MESSAGES_TOTAL = 5000;
  const MAX_DIRECT_MESSAGE_LEN = 1000;
  const chatSendBuckets = new Map<string, number[]>();

  function makeDirectThreadId(userA: string, userB: string): string {
    return userA < userB ? `${userA}__${userB}` : `${userB}__${userA}`;
  }

  function isUserOnline(targetUser: StoredUser): boolean {
    if (targetUser.settings && targetUser.settings.showOnlineStatus === false) {
      return false;
    }
    for (const [sock, uid] of socketUserId.entries()) {
      if (uid === targetUser.id && sock.readyState === WebSocket.OPEN) {
        return true;
      }
    }
    return false;
  }

  function serializeChatPeer(targetUser: StoredUser): ChatPeer {
    return {
      id: targetUser.id,
      username: targetUser.username,
      displayName: targetUser.displayName,
      avatarColor: targetUser.avatarColor,
      avatarUrl: isValidStoredMediaUrl(targetUser.avatarUrl, 'avatar_') ? targetUser.avatarUrl : null,
      isVerified: Boolean(targetUser.isVerified),
      isOnline: isUserOnline(targetUser),
    };
  }

  function getDirectMessagesStore(): DirectMessage[] {
    if (!Array.isArray(store.directMessages)) {
      store.directMessages = [];
    }
    return store.directMessages;
  }

  function isChatRateLimited(userId: string): boolean {
    const now = Date.now();
    const windowStart = now - 10_000;
    const recent = (chatSendBuckets.get(userId) ?? []).filter((ts) => ts > windowStart);
    if (recent.length >= 20) {
      chatSendBuckets.set(userId, recent);
      return true;
    }
    recent.push(now);
    chatSendBuckets.set(userId, recent);
    return false;
  }

  app.get('/api/chat/threads', requireAuth, (req: AuthedRequest, res: Response) => {
    const me = req.user!;
    const allMessages = getDirectMessagesStore();
    const userMap = new Map(store.users.map((u) => [u.id, u]));
    const threadMap = new Map<
      string,
      { peerId: string; lastMessage: DirectMessage; unreadCount: number }
    >();

    for (const msg of allMessages) {
      if (msg.senderId !== me.id && msg.recipientId !== me.id) continue;
      const peerId = msg.senderId === me.id ? msg.recipientId : msg.senderId;
      if (peerId === me.id) continue;
      const existing = threadMap.get(msg.threadId);
      const isUnread = msg.recipientId === me.id && !msg.readByRecipient;
      if (!existing) {
        threadMap.set(msg.threadId, {
          peerId,
          lastMessage: msg,
          unreadCount: isUnread ? 1 : 0,
        });
      } else {
        if (msg.createdAt >= existing.lastMessage.createdAt) {
          existing.lastMessage = msg;
        }
        if (isUnread) {
          existing.unreadCount += 1;
        }
      }
    }

    const threads: DirectThreadSummary[] = [];
    let totalUnread = 0;
    for (const [threadId, entry] of threadMap.entries()) {
      const peerUser = userMap.get(entry.peerId);
      if (!peerUser || peerUser.isBlocked) continue;
      totalUnread += entry.unreadCount;
      threads.push({
        threadId,
        peer: serializeChatPeer(peerUser),
        lastMessage: entry.lastMessage,
        unreadCount: entry.unreadCount,
      });
    }

    threads.sort((a, b) => b.lastMessage.createdAt - a.lastMessage.createdAt);
    res.json({ threads, totalUnread });
  });

  app.get('/api/chat/users', requireAuth, (req: AuthedRequest, res: Response) => {
    const me = req.user!;
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const query = rawQuery.replace(/^@+/, '').slice(0, 50);

    const candidates = store.users.filter((u) => {
      if (u.id === me.id || u.isBlocked) return false;
      if (!query) return true;
      return (
        u.username.toLowerCase().includes(query) ||
        u.displayName.toLowerCase().includes(query)
      );
    });

    candidates.sort((a, b) => {
      const aOnline = isUserOnline(a) ? 1 : 0;
      const bOnline = isUserOnline(b) ? 1 : 0;
      if (aOnline !== bOnline) return bOnline - aOnline;
      const aFollow = me.followingIds.includes(a.id) ? 1 : 0;
      const bFollow = me.followingIds.includes(b.id) ? 1 : 0;
      if (aFollow !== bFollow) return bFollow - aFollow;
      return b.followersCount - a.followersCount;
    });

    res.json({ users: candidates.slice(0, 30).map((u) => serializeChatPeer(u)) });
  });

  app.get('/api/chat/messages/:peerId', requireAuth, (req: AuthedRequest, res: Response) => {
    const me = req.user!;
    const peerId = String(req.params.peerId || '').trim();
    if (!peerId || peerId === me.id) {
      res.status(400).json({ error: 'Pengguna tujuan tidak valid.' });
      return;
    }
    const peerUser = store.users.find((u) => u.id === peerId);
    if (!peerUser || peerUser.isBlocked) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }

    const threadId = makeDirectThreadId(me.id, peerUser.id);
    const allMessages = getDirectMessagesStore();
    const threadMessages: DirectMessage[] = [];
    let markedRead = false;

    for (const msg of allMessages) {
      if (msg.threadId !== threadId) continue;
      if (msg.recipientId === me.id && !msg.readByRecipient) {
        msg.readByRecipient = true;
        markedRead = true;
      }
      threadMessages.push(msg);
    }

    threadMessages.sort((a, b) => a.createdAt - b.createdAt);
    const sliced = threadMessages.slice(-200);

    if (markedRead) {
      saveStore(store);
      const readEvent = { type: 'chat:read', threadId, readerId: me.id, peerId: peerUser.id };
      sendToUserSockets(peerUser.id, readEvent);
      sendToUserSockets(me.id, readEvent);
    }

    res.json({
      threadId,
      peer: serializeChatPeer(peerUser),
      messages: sliced,
    });
  });

  app.post('/api/chat/messages/:peerId', requireAuth, (req: AuthedRequest, res: Response) => {
    const me = req.user!;
    const peerId = String(req.params.peerId || '').trim();
    if (!peerId || peerId === me.id) {
      res.status(400).json({ error: 'Pengguna tujuan tidak valid.' });
      return;
    }
    if (isChatRateLimited(me.id)) {
      res.status(429).json({ error: 'Terlalu banyak pesan. Tunggu sebentar lalu coba lagi.' });
      return;
    }

    const peerUser = store.users.find((u) => u.id === peerId);
    if (!peerUser || peerUser.isBlocked) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }

    const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
    const text = rawText.trim();
    if (!text) {
      res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
      return;
    }
    if (text.length > MAX_DIRECT_MESSAGE_LEN) {
      res.status(400).json({ error: `Pesan maksimal ${MAX_DIRECT_MESSAGE_LEN} karakter.` });
      return;
    }

    const threadId = makeDirectThreadId(me.id, peerUser.id);
    const message: DirectMessage = {
      id: `dm_${crypto.randomUUID()}`,
      threadId,
      senderId: me.id,
      recipientId: peerUser.id,
      text,
      createdAt: Date.now(),
      readByRecipient: false,
    };

    const list = getDirectMessagesStore();
    list.push(message);
    if (list.length > MAX_DIRECT_MESSAGES_TOTAL) {
      store.directMessages = list.slice(list.length - MAX_DIRECT_MESSAGES_TOTAL);
    }
    saveStore(store);

    const payload = {
      type: 'chat:message',
      message,
      sender: serializeChatPeer(me),
      recipient: serializeChatPeer(peerUser),
    };
    sendToUserSockets(peerUser.id, payload);
    sendToUserSockets(me.id, payload);

    res.status(201).json({
      threadId,
      peer: serializeChatPeer(peerUser),
      message,
    });
  });

  app.post('/api/chat/threads/:peerId/read', requireAuth, (req: AuthedRequest, res: Response) => {
    const me = req.user!;
    const peerId = String(req.params.peerId || '').trim();
    if (!peerId || peerId === me.id) {
      res.status(400).json({ error: 'Pengguna tujuan tidak valid.' });
      return;
    }
    const peerUser = store.users.find((u) => u.id === peerId);
    if (!peerUser) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }

    const threadId = makeDirectThreadId(me.id, peerUser.id);
    let updated = false;
    for (const msg of getDirectMessagesStore()) {
      if (msg.threadId === threadId && msg.recipientId === me.id && !msg.readByRecipient) {
        msg.readByRecipient = true;
        updated = true;
      }
    }

    if (updated) {
      saveStore(store);
      const readEvent = { type: 'chat:read', threadId, readerId: me.id, peerId: peerUser.id };
      sendToUserSockets(peerUser.id, readEvent);
      sendToUserSockets(me.id, readEvent);
    }

    res.json({ ok: true, threadId });
  });

  // --- WEBSOCKET SERVER (REAL-TIME COMMENTS, LIKES, GIFTS, PRESENCE) ---
  wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
    const sockId = crypto.randomUUID();
    socketToId.set(ws, sockId);
    idToSocket.set(sockId, ws);
    socketRoom.set(ws, null);
    const cookieToken = extractCookieToken(req);
    const initialUid = cookieToken ? verifyToken(cookieToken) : null;
    const initialUser = initialUid ? store.users.find((u) => u.id === initialUid) : undefined;
    socketUserId.set(
      ws,
      initialUser &&
        !(initialUser.isBlocked && initialUser.email.toLowerCase() !== OWNER_EMAIL.toLowerCase())
        ? initialUser.id
        : null
    );

    ws.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';

      if (type === 'auth') {
        const token = typeof msg.token === 'string' ? msg.token : '';
        const uid = verifyToken(token);
        const authedUser = uid ? store.users.find((u) => u.id === uid) : undefined;
        if (
          authedUser &&
          authedUser.isBlocked &&
          authedUser.email.toLowerCase() !== OWNER_EMAIL.toLowerCase()
        ) {
          socketUserId.set(ws, null);
          leaveCurrentRoom(ws, wss);
          sendJson(ws, {
            type: 'account:blocked',
            reason: authedUser.blockedReason || 'Akun Anda telah diblokir oleh admin.',
          });
          sendJson(ws, { type: 'auth:ack', authenticated: false });
          return;
        }
        socketUserId.set(ws, authedUser ? authedUser.id : null);
        sendJson(ws, { type: 'auth:ack', authenticated: Boolean(authedUser) });
        return;
      }

      if (type === 'room:join') {
        const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
        const room = store.rooms.find((r) => r.id === roomId && r.isLive);
        const joinerUid = socketUserId.get(ws);
        if (!room || (room.isPrivate && room.hostId !== joinerUid)) {
          sendJson(ws, { type: 'error', message: 'Siaran atau postingan tidak tersedia.' });
          return;
        }

        if (!isStaticPost(room) && !joinerUid) {
          sendJson(ws, {
            type: 'auth:required',
            reason: 'Masuk atau daftar untuk menonton siaran langsung.',
          });
          return;
        }

        leaveCurrentRoom(ws, wss);
        let subs = roomSubscribers.get(roomId);
        if (!subs) {
          subs = new Set<WebSocket>();
          roomSubscribers.set(roomId, subs);
        }
        subs.add(ws);
        socketRoom.set(ws, roomId);

        const canViewMedia = hasViewerUnlockedRoom(room, joinerUid);
        const comments =
          joinerUid && canViewMedia ? (store.commentsByRoom[roomId] ?? []).slice(-80) : [];
        sendJson(ws, {
          type: 'room:init',
          room: serializeRoom(room, joinerUid),
          comments,
        });

        if (!isStaticPost(room)) {
          const effectiveViewers = getBotEffectiveViewerCount(room, roomId);
          broadcastAll(wss, {
            type: 'room:viewers',
            roomId,
            viewersCount: effectiveViewers,
          });
        }

        // Only stream frames / WebRTC offers if room is free, host, or paid/unlocked by this viewer
        const hostWs = roomHostSocket.get(roomId);
        if (canViewMedia && hostWs && hostWs !== ws && hostWs.readyState === WebSocket.OPEN) {
          const cachedFrame = latestLiveFrame.get(roomId);
          if (cachedFrame) {
            sendJson(ws, { type: 'live:frame', roomId, frame: cachedFrame });
          }
          sendJson(hostWs, {
            type: 'rtc:viewer-joined',
            roomId,
            viewerId: sockId,
          });
        }
        return;
      }

      if (type === 'rtc:host-ready') {
        const uid = socketUserId.get(ws);
        const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
        const room = store.rooms.find((r) => r.id === roomId && r.isLive && !isStaticPost(r));
        if (!uid || !room || room.hostId !== uid) return;
        clearHostGraceTimer(roomId);
        roomHostSocket.set(roomId, ws);

        // Ask host to initiate offers for any viewers already in this room
        const subs = roomSubscribers.get(roomId);
        if (subs) {
          for (const sub of subs) {
            if (sub !== ws && sub.readyState === WebSocket.OPEN) {
              const viewerId = socketToId.get(sub);
              if (viewerId) {
                sendJson(ws, { type: 'rtc:viewer-joined', roomId, viewerId });
              }
            }
          }
        }
        return;
      }

      if (type === 'rtc:offer') {
        const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
        const viewerId = typeof msg.viewerId === 'string' ? msg.viewerId : '';
        if (roomHostSocket.get(roomId) !== ws) return;
        const target = idToSocket.get(viewerId);
        if (!target || target.readyState !== WebSocket.OPEN) return;
        sendJson(target, {
          type: 'rtc:offer',
          roomId,
          sdp: msg.sdp,
          facingMode: msg.facingMode === 'environment' ? 'environment' : 'user',
        });
        return;
      }

      if (type === 'rtc:answer') {
        const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
        const hostWs = roomHostSocket.get(roomId);
        if (!hostWs || hostWs === ws || hostWs.readyState !== WebSocket.OPEN) return;
        sendJson(hostWs, {
          type: 'rtc:answer',
          roomId,
          viewerId: sockId,
          sdp: msg.sdp,
        });
        return;
      }

      if (type === 'rtc:ice') {
        const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
        const hostWs = roomHostSocket.get(roomId);
        if (hostWs === ws) {
          const viewerId = typeof msg.viewerId === 'string' ? msg.viewerId : '';
          const target = idToSocket.get(viewerId);
          if (target && target.readyState === WebSocket.OPEN) {
            sendJson(target, { type: 'rtc:ice', roomId, candidate: msg.candidate });
          }
        } else if (hostWs && hostWs.readyState === WebSocket.OPEN) {
          sendJson(hostWs, {
            type: 'rtc:ice',
            roomId,
            viewerId: sockId,
            candidate: msg.candidate,
          });
        }
        return;
      }

      if (type === 'rtc:host-facing') {
        const uid = socketUserId.get(ws);
        const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
        const room = store.rooms.find((r) => r.id === roomId && r.isLive && !isStaticPost(r));
        if (!uid || !room || room.hostId !== uid) return;
        const facingMode = msg.facingMode === 'environment' ? 'environment' : 'user';
        const subs = roomSubscribers.get(roomId);
        if (subs) {
          const payload = JSON.stringify({ type: 'rtc:host-facing', roomId, facingMode });
          for (const sub of subs) {
            if (sub !== ws && sub.readyState === WebSocket.OPEN) {
              sub.send(payload);
            }
          }
        }
        return;
      }

      if (type === 'rtc:request-offer') {
        const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
        const uid = socketUserId.get(ws);
        if (!uid) return;
        const room = store.rooms.find((r) => r.id === roomId && r.isLive && !isStaticPost(r));
        if (!room || !hasViewerUnlockedRoom(room, uid)) return;
        const hostWs = roomHostSocket.get(roomId);
        if (hostWs && hostWs !== ws && hostWs.readyState === WebSocket.OPEN) {
          sendJson(hostWs, {
            type: 'rtc:viewer-joined',
            roomId,
            viewerId: sockId,
          });
        }
        return;
      }

      if (type === 'live:frame') {
        const uid = socketUserId.get(ws);
        const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
        const frame = typeof msg.frame === 'string' ? msg.frame : '';
        const room = store.rooms.find((r) => r.id === roomId && r.isLive && !isStaticPost(r));
        if (!uid || !room || room.hostId !== uid) return;
        if (!frame.startsWith('data:image/jpeg;base64,') || frame.length > 200_000) return;

        const subs = roomSubscribers.get(roomId);
        const viewerCount = subs ? subs.size : 0;
        const minFrameIntervalMs = viewerCount > 40 ? 400 : viewerCount > 15 ? 250 : 150;
        const now = Date.now();
        const prevAt = socketLastFrameAt.get(ws) ?? 0;
        if (now - prevAt < minFrameIntervalMs) return;
        socketLastFrameAt.set(ws, now);

        clearHostGraceTimer(roomId);
        roomHostSocket.set(roomId, ws);
        latestLiveFrame.set(roomId, frame);

        if (subs) {
          const payload = JSON.stringify({ type: 'live:frame', roomId, frame });
          for (const sub of subs) {
            if (
              sub !== ws &&
              sub.readyState === WebSocket.OPEN &&
              sub.bufferedAmount < 384_000 &&
              Boolean(socketUserId.get(sub)) &&
              hasViewerUnlockedRoom(room, socketUserId.get(sub))
            ) {
              sub.send(payload);
            }
          }
        }
        return;
      }

      if (type === 'live:audio') {
        const uid = socketUserId.get(ws);
        const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
        const audio = typeof msg.audio === 'string' ? msg.audio : '';
        const rawRate = typeof msg.sampleRate === 'number' ? msg.sampleRate : 16000;
        const sampleRate = Math.min(48000, Math.max(8000, Math.round(rawRate)));
        const room = store.rooms.find((r) => r.id === roomId && r.isLive && !isStaticPost(r));
        if (!uid || !room || room.hostId !== uid) return;
        if (!audio || audio.length > 32_000) return;

        const now = Date.now();
        const prevAt = socketLastAudioAt.get(ws) ?? 0;
        if (now - prevAt < 60) return;
        socketLastAudioAt.set(ws, now);

        const subs = roomSubscribers.get(roomId);
        if (subs) {
          const payload = JSON.stringify({ type: 'live:audio', roomId, audio, sampleRate });
          for (const sub of subs) {
            if (
              sub !== ws &&
              sub.readyState === WebSocket.OPEN &&
              sub.bufferedAmount < 192_000 &&
              Boolean(socketUserId.get(sub)) &&
              hasViewerUnlockedRoom(room, socketUserId.get(sub))
            ) {
              sub.send(payload);
            }
          }
        }
        return;
      }

      if (type === 'comment:send') {
        const uid = socketUserId.get(ws);
        const user = uid ? store.users.find((u) => u.id === uid) : undefined;
        if (!user) {
          sendJson(ws, { type: 'auth:required', reason: 'Masuk untuk mengirim komentar.' });
          return;
        }

        const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
        const text = typeof msg.text === 'string' ? msg.text.trim() : '';
        if (!roomId || text.length === 0 || text.length > 280) {
          return;
        }
        const room = store.rooms.find((r) => r.id === roomId && r.isLive);
        if (!room) return;

        const comment: LiveComment = {
          id: `msg_${crypto.randomUUID()}`,
          roomId,
          userId: user.id,
          username: user.username,
          displayName: user.displayName,
          avatarColor: user.avatarColor,
          text,
          kind: 'comment',
          isHost: room.hostId === user.id,
          createdAt: Date.now(),
        };

        if (!store.commentsByRoom[roomId]) {
          store.commentsByRoom[roomId] = [];
        }
        store.commentsByRoom[roomId].push(comment);
        if (store.commentsByRoom[roomId].length > 150) {
          store.commentsByRoom[roomId] = store.commentsByRoom[roomId].slice(-120);
        }
        saveStore(store);

        broadcastToRoom(
          roomId,
          {
            type: 'comment:created',
            comment,
          },
          true
        );
        return;
      }

      if (type === 'like:send') {
        const uid = socketUserId.get(ws);
        if (!uid) {
          sendJson(ws, { type: 'auth:required', reason: 'Masuk untuk menyukai siaran.' });
          return;
        }
        const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
        const room = store.rooms.find((r) => r.id === roomId && r.isLive);
        if (!room) return;

        const rawCount = typeof msg.count === 'number' ? Math.floor(msg.count) : 1;
        const count = Math.min(5, Math.max(1, rawCount));
        room.likesCount += count;
        saveStore(store);

        broadcastToRoom(roomId, {
          type: 'like:burst',
          roomId,
          likesCount: room.likesCount,
          burstCount: count,
        });
        return;
      }

      if (type === 'gift:send') {
        const uid = socketUserId.get(ws);
        const user = uid ? store.users.find((u) => u.id === uid) : undefined;
        if (!user) {
          sendJson(ws, { type: 'auth:required', reason: 'Masuk untuk mengirim hadiah.' });
          return;
        }
        const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
        const giftId = typeof msg.giftId === 'string' ? msg.giftId : '';
        const gift = GIFT_MAP[giftId];
        const room = store.rooms.find((r) => r.id === roomId && r.isLive);
        if (!room || !gift) return;

        const senderBalance = typeof user.coinBalance === 'number' ? user.coinBalance : 0;
        if (senderBalance < gift.coins) {
          sendJson(ws, {
            type: 'gift:error',
            code: 'insufficient_coins',
            message: 'Koin tidak cukup',
            coinBalance: senderBalance,
            requiredCoins: gift.coins,
          });
          return;
        }

        user.coinBalance = senderBalance - gift.coins;
        room.giftsCoins += gift.coins;

        if (!store.transactions) {
          store.transactions = [];
        }
        const hostUser = store.users.find((u) => u.id === room.hostId);
        if (hostUser) {
          hostUser.giftEarningsCoins =
            (typeof hostUser.giftEarningsCoins === 'number' ? hostUser.giftEarningsCoins : 0) +
            gift.coins;
          store.transactions.unshift({
            id: `tx_${crypto.randomUUID().slice(0, 10)}`,
            userId: hostUser.id,
            type: 'gift_received',
            coins: gift.coins,
            label: `Hadiah ${gift.name} dari @${user.username}`,
            createdAt: Date.now(),
          });
        }
        store.transactions.unshift({
          id: `tx_${crypto.randomUUID().slice(0, 10)}`,
          userId: user.id,
          type: 'gift_sent',
          coins: gift.coins,
          label: `Kirim ${gift.name} ke @${room.hostUsername}`,
          createdAt: Date.now(),
        });

        if (store.transactions.length > MAX_TRANSACTIONS_KEEP) {
          store.transactions.length = MAX_TRANSACTIONS_KEEP;
        }

        const giftComment: LiveComment = {
          id: `msg_${crypto.randomUUID()}`,
          roomId,
          userId: user.id,
          username: user.username,
          displayName: user.displayName,
          avatarColor: user.avatarColor,
          text: `mengirim ${gift.name}`,
          kind: 'gift',
          giftName: gift.name,
          giftCoins: gift.coins,
          isHost: room.hostId === user.id,
          createdAt: Date.now(),
        };

        if (!store.commentsByRoom[roomId]) {
          store.commentsByRoom[roomId] = [];
        }
        store.commentsByRoom[roomId].push(giftComment);
        if (store.commentsByRoom[roomId].length > 150) {
          store.commentsByRoom[roomId] = store.commentsByRoom[roomId].slice(-120);
        }
        saveStore(store);

        sendJson(ws, {
          type: 'wallet:updated',
          coinBalance: user.coinBalance,
        });

        broadcastToRoom(roomId, {
          type: 'gift:received',
          roomId,
          giftsCoins: room.giftsCoins,
          comment: giftComment,
        });
        return;
      }

      // Direct 1-on-1 voice/video call signaling
      if (
        type === 'call:invite' ||
        type === 'call:accept' ||
        type === 'call:reject' ||
        type === 'call:end' ||
        type === 'call:offer' ||
        type === 'call:answer' ||
        type === 'call:ice'
      ) {
        const uid = socketUserId.get(ws);
        const caller = uid ? store.users.find((u) => u.id === uid) : undefined;
        if (!caller) {
          sendJson(ws, { type: 'auth:required', reason: 'Masuk untuk melakukan panggilan.' });
          return;
        }
        const callId = typeof msg.callId === 'string' ? msg.callId.trim().slice(0, 80) : '';
        const targetUserId =
          typeof msg.targetUserId === 'string' ? msg.targetUserId.trim() : '';
        if (!callId || !targetUserId || targetUserId === caller.id) return;

        const targetUser = store.users.find((u) => u.id === targetUserId);
        if (!targetUser) {
          if (type === 'call:invite') {
            sendJson(ws, {
              type: 'call:unavailable',
              callId,
              reason: 'Pengguna tidak dapat dihubungi.',
            });
          }
          return;
        }

        if (type === 'call:invite') {
          if (getApprovedTopUpCoins(caller.id) < MIN_APPROVED_TOPUP_COINS) {
            sendJson(ws, {
              type: 'call:unavailable',
              callId,
              reason: 'Hanya member VIP yang bisa melakukan panggilan.',
            });
            return;
          }
          let targetOnline = false;
          for (const [client, cUid] of socketUserId.entries()) {
            if (cUid === targetUser.id && client.readyState === WebSocket.OPEN) {
              targetOnline = true;
              break;
            }
          }
          if (!targetOnline) {
            sendJson(ws, {
              type: 'call:unavailable',
              callId,
              reason: `@${targetUser.username} sedang offline.`,
            });
            return;
          }
          const mode = msg.mode === 'video' ? 'video' : 'audio';
          sendToUserSockets(targetUser.id, {
            type: 'call:invite',
            callId,
            fromUserId: caller.id,
            fromUser: serializeChatPeer(caller),
            mode,
          });
          return;
        }

        if (type === 'call:accept' || type === 'call:reject' || type === 'call:end') {
          sendToUserSockets(targetUser.id, {
            type,
            callId,
            fromUserId: caller.id,
            reason:
              typeof msg.reason === 'string' ? msg.reason.trim().slice(0, 120) : undefined,
          });
          return;
        }

        if ((type === 'call:offer' || type === 'call:answer') && msg.sdp) {
          sendToUserSockets(targetUser.id, {
            type,
            callId,
            fromUserId: caller.id,
            sdp: msg.sdp,
          });
          return;
        }

        if (type === 'call:ice' && msg.candidate) {
          sendToUserSockets(targetUser.id, {
            type,
            callId,
            fromUserId: caller.id,
            candidate: msg.candidate,
          });
          return;
        }
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(ws, wss);
      for (const [rId, hWs] of roomHostSocket.entries()) {
        if (hWs === ws) {
          roomHostSocket.delete(rId);
          latestLiveFrame.delete(rId);
          broadcastToRoom(rId, { type: 'rtc:host-left', roomId: rId });
          scheduleHostEnd(rId, wss, HOST_DISCONNECT_GRACE_MS);
        }
      }
      socketRoom.delete(ws);
      socketUserId.delete(ws);
      socketLastFrameAt.delete(ws);
      socketLastAudioAt.delete(ws);
      const id = socketToId.get(ws);
      if (id) {
        idToSocket.delete(id);
        socketToId.delete(ws);
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  // Periodically fluctuate active bot Live Lock viewer counts within each slot's [min, max] range
  const botViewerTimer = setInterval(() => {
    if (wss.clients.size === 0) return;
    for (const room of store.rooms) {
      if (!room.isBotLive || !room.isLive) continue;
      const minV = Math.max(0, Math.floor(room.botViewersMin ?? 380));
      const maxV = Math.max(minV, Math.floor(room.botViewersMax ?? 570));
      const prev = Math.min(
        maxV,
        Math.max(minV, botLiveCurrentViewers.get(room.id) ?? room.botViewersCount ?? minV)
      );
      if (maxV === minV) {
        botLiveCurrentViewers.set(room.id, minV);
        continue;
      }
      const span = maxV - minV;
      const maxStep = Math.max(2, Math.min(24, Math.round(span * 0.08)));
      const midpoint = (minV + maxV) / 2;
      const pull = prev > midpoint ? -1 : 1;
      const randomMove = Math.floor(Math.random() * (maxStep * 2 + 1)) - maxStep;
      const bias = Math.random() < 0.25 ? pull * Math.ceil(maxStep * 0.35) : 0;
      let next = Math.min(maxV, Math.max(minV, prev + randomMove + bias));
      if (next === prev) {
        next = prev < maxV ? prev + 1 : prev - 1;
      }
      botLiveCurrentViewers.set(room.id, next);
      broadcastAll(wss, {
        type: 'room:viewers',
        roomId: room.id,
        viewersCount: Math.max(getLiveViewerCount(room.id), next),
      });
    }
  }, 3200);
  if (typeof botViewerTimer.unref === 'function') {
    botViewerTimer.unref();
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`KlipLive server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start KlipLive server:', err);
  process.exit(1);
});
