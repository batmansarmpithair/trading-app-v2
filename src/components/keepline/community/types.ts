import type {
  CommunityCategory,
  CommunityRulesConfig,
  UserRole,
} from '../../../server/types';

export const COMMUNITY_CATEGORIES: CommunityCategory[] = [
  'Market Analysis',
  'Trade Ideas',
  'Chart Reviews',
  'Risk Management',
  'Education',
  'General Discussion',
];

export interface LiveChatWsEvent {
  seq: number;
  type: string;
  payload: any;
}

export interface FeedMediaItem {
  id: string;
  url: string;
  mimeType: string;
  originalName: string;
  sizeBytes: number;
}

export interface HydratedComment {
  id: string;
  postId: string;
  parentCommentId?: string;
  userId: string;
  authorHandle: string;
  authorDisplayName: string;
  authorAvatarUrl?: string;
  authorVerified: boolean;
  authorRole: UserRole;
  authorLevel: number;
  body: string;
  hidden: boolean;
  editedAt?: string;
  createdAt: string;
}

export interface FeedPost {
  id: string;
  channelId: string;
  userId: string;
  title: string;
  body: string;
  content: string;
  setupTag: string;
  category: CommunityCategory;
  symbol?: string;
  tags: string[];
  mediaIds: string[];
  media: FeedMediaItem[];
  likesUserIds: string[];
  repostUserIds: string[];
  bookmarkUserIds: string[];
  reactions: Record<string, string[]>;
  pinned: boolean;
  hidden: boolean;
  editedAt?: string;
  createdAt: string;
  updatedAt?: string;
  authorHandle: string;
  authorLevel: number;
  author: {
    id: string;
    displayName: string;
    handle: string;
    avatarUrl?: string;
    verified: boolean;
    role: UserRole;
    level: number;
  };
  likeCount: number;
  commentCount: number;
  repostCount: number;
  bookmarkCount: number;
  likedByMe: boolean;
  repostedByMe: boolean;
  bookmarkedByMe: boolean;
  followingAuthor: boolean;
  comments: HydratedComment[];
}

export interface TraderProfileResponse {
  profile: {
    userId: string;
    displayName: string;
    handle: string;
    avatarUrl?: string;
    bio: string;
    experienceLevel: string;
    level: number;
    verified: boolean;
    role: UserRole;
    joinedAt: string;
    profileVisibility: string;
    isPrivate: boolean;
    isSelf: boolean;
    isFollowing: boolean;
    followerCount: number;
    followingCount: number;
    postCount: number;
    statsHiddenByPrivacy: boolean;
    tradingStats: {
      closedTrades: number;
      winRate: number;
      realizedPnl: number;
      returnPct: number;
      slDisciplinePct: number;
    } | null;
  };
  posts: FeedPost[];
}

export type CommunityRules = CommunityRulesConfig;
