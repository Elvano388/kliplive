export type StreamCategory =
  | 'Semua'
  | 'Musik'
  | 'Kuliner'
  | 'Gaming'
  | 'Seni'
  | 'Obrolan'
  | 'Live Video'
  | 'VIP';

export interface UserSettings {
  privateAccount: boolean;
  allowComments: 'everyone' | 'followers' | 'none';
  showOnlineStatus: boolean;
  allowLiveGifts: boolean;
  notifications: {
    likes: boolean;
    comments: boolean;
    newFollowers: boolean;
    gifts: boolean;
    liveAlerts: boolean;
  };
  language: 'id' | 'en';
  videoQuality: 'auto' | 'saver' | 'high';
}

export interface CoinTransaction {
  id: string;
  userId: string;
  type: 'topup' | 'gift_sent' | 'gift_received' | 'withdraw' | 'withdraw_refund';
  coins: number;
  label: string;
  createdAt: number;
}

export type TopUpStatus = 'pending' | 'approved' | 'rejected';

export interface TopUpRequest {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  avatarColor: string;
  packageId: string;
  coins: number;
  priceLabel: string;
  paymentMethod: string;
  paymentNote: string;
  status: TopUpStatus;
  adminNote?: string;
  reviewedBy?: string;
  reviewedAt?: number;
  createdAt: number;
}

export interface QrisSettings {
  imageUrl: string | null;
  merchantName: string;
  instructions: string;
  updatedAt: number;
}

export interface EventMission {
  id: 'watch_video' | 'invite_15' | 'upload_video' | 'go_live';
  title: string;
  description: string;
  rewardSaldo: number;
  completed: boolean;
  claimed: boolean;
  progress?: number;
  target?: number;
}

export interface EventState {
  saldoBalance: number;
  todayKey: string;
  checkInStreak: number;
  checkedInToday: boolean;
  checkInRewards: number[];
  nextCheckInDay: number;
  nextCheckInReward: number;
  missions: EventMission[];
  referralCode: string;
  referralsCount: number;
  referredBy: string | null;
  referralRewardSaldo: number;
}

export type WithdrawalStatus = 'pending' | 'approved' | 'rejected';

export interface WithdrawalRequest {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  amount: number;
  method: string;
  accountName: string;
  accountNumber: string;
  status: WithdrawalStatus;
  source?: 'event' | 'coin';
  coins?: number;
  createdAt: number;
  adminNote?: string;
  reviewedBy?: string;
  reviewedAt?: number;
}

export interface PayoutAccount {
  method: 'PayPal' | 'DANA' | 'Bank' | 'GoPay' | 'OVO' | 'ShopeePay' | 'Transfer Bank';
  bankName?: string;
  accountName: string;
  accountNumber: string;
  updatedAt?: number;
}

export interface MonetizationAccess {
  video: boolean;
  ads: boolean;
  subscription: boolean;
  live: boolean;
  allContent: boolean;
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  avatarColor: string;
  avatarUrl?: string | null;
  bio: string;
  followersCount: number;
  followingIds: string[];
  createdAt: number;
  settings?: UserSettings;
  coinBalance?: number;
  approvedTopUpCoins?: number;
  eventSaldo?: number;
  giftEarningsCoins?: number;
  isVerified?: boolean;
  isVip?: boolean;
  liveApproved?: boolean;
  canGoLive?: boolean;
  monetization?: MonetizationAccess;
  payoutAccount?: PayoutAccount | null;
  isBlocked?: boolean;
  blockedReason?: string | null;
  blockedAt?: number | null;
  warningMessage?: string | null;
  warningCount?: number;
  warnedAt?: number | null;
}

export const MIN_FOLLOWERS_FOR_LIVE = 100;
export const MIN_FOLLOWERS_FOR_VIDEO_MONETIZATION = 1000;
export const MIN_APPROVED_TOPUP_COINS = 100;

export interface LiveComment {
  id: string;
  roomId: string;
  userId: string;
  username: string;
  displayName: string;
  avatarColor: string;
  text: string;
  kind: 'comment' | 'gift' | 'join';
  giftName?: string;
  giftCoins?: number;
  isHost?: boolean;
  createdAt: number;
}

export interface LiveRoom {
  id: string;
  kind?: 'live' | 'video' | 'photo';
  videoUrl?: string;
  imageUrl?: string;
  isPrivate?: boolean;
  hostId: string;
  hostUsername: string;
  hostDisplayName: string;
  hostAvatarColor: string;
  hostAvatarUrl?: string | null;
  hostVerified: boolean;
  title: string;
  category: Exclude<StreamCategory, 'Semua'>;
  coverImage: string;
  imageFocusClass?: string;
  viewersCount: number;
  viewsCount?: number;
  commentsCount?: number;
  fypScore?: number;
  likesCount: number;
  giftsCoins: number;
  startedAt: number;
  isLive: boolean;
  isBroadcasterLocal?: boolean;
  lockPriceCoins?: number;
  isUnlocked?: boolean;
  isBotLive?: boolean;
  botSlot?: number;
  botViewersCount?: number;
  botViewersMin?: number;
  botViewersMax?: number;
}

export interface BotLiveSlot {
  slot: number;
  roomId: string;
  active: boolean;
  displayName: string;
  username: string;
  avatarColor: string;
  avatarUrl: string | null;
  coverImage: string;
  title: string;
  lockPriceCoins: number;
  viewersCount: number;
  viewersMin?: number;
  viewersMax?: number;
  videoUrl: string | null;
  updatedAt: number;
}

export interface GiftItem {
  id: 'rose' | 'coffee' | 'crown' | 'fireworks';
  name: string;
  coins: number;
  accent: string;
}

export const GIFT_CATALOG: GiftItem[] = [
  { id: 'rose', name: 'Mawar', coins: 1, accent: '#FF3358' },
  { id: 'coffee', name: 'Kopi Susu', coins: 10, accent: '#F59E0B' },
  { id: 'crown', name: 'Mahkota', coins: 99, accent: '#EAB308' },
  { id: 'fireworks', name: 'Kembang Api', coins: 299, accent: '#38BDF8' },
];

export interface ChatPeer {
  id: string;
  username: string;
  displayName: string;
  avatarColor: string;
  avatarUrl?: string | null;
  isVerified?: boolean;
  isOnline?: boolean;
}

export interface DirectMessage {
  id: string;
  threadId: string;
  senderId: string;
  recipientId: string;
  text: string;
  createdAt: number;
  readByRecipient: boolean;
}

export interface DirectThreadSummary {
  threadId: string;
  peer: ChatPeer;
  lastMessage: DirectMessage;
  unreadCount: number;
}
