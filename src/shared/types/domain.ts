export type ThemeMode = 'dark' | 'light';
export type UserRole = 'user' | 'admin';

export interface UserProfile {
  id: string;
  user_id: string;
  role: UserRole;
  preferred_theme: ThemeMode | null;
  display_name: string | null;
  avatar_url: string | null;
  created_at: string;
}

export type BrandMarkStyle = 'dot' | 'square' | 'ring' | 'monogram';

export interface AppBranding {
  app_name: string;
  welcome_title: string;
  welcome_subtitle: string;
  brand_mark_style: BrandMarkStyle;
  default_theme: ThemeMode;
  primary_color: string;
  secondary_text_color: string;
  accent_color: string;
  bg_color: string;
  surface_color: string;
  elevated_surface_color: string;
  border_color: string;
}

export interface AdminStats {
  total_users: number;
  active_users: number;
  suspended_users: number;
  total_conversations: number;
  total_messages: number;
  recent_registrations_7d: number;
  daily_registrations: Array<{ date: string; count: number }>;
}

export interface AdminUserRecord {
  id: string;
  user_id: string;
  display_name: string | null;
  role: UserRole;
  created_at: string;
  deleted_at: string | null;
}

export interface UserSearchResult {
  id: string;
  user_id: string;
  display_name: string | null;
  avatar_url: string | null;
}

export interface ConversationPreview {
  id: string;
  peer_id: string;
  peer_username: string;
  peer_display_name: string | null;
  peer_avatar_url: string | null;
  last_message_preview: string | null;
  last_message_at: string | null;
  unread_count: number;
  created_at: string;
}

export type MessageType = 'text' | 'attachment' | 'mixed';
export type MessageDeliveryStatus = 'sending' | 'sent' | 'delivered' | 'read' | 'failed';

export interface MessageReceipt {
  recipient_id: string;
  delivered_at: string | null;
  read_at: string | null;
}

export interface MessageAttachment {
  id: string;
  message_id: string;
  conversation_id: string;
  uploader_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  width: number | null;
  height: number | null;
  created_at: string;
  local_preview_url?: string;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  client_message_id: string;
  message_type: MessageType;
  body: string | null;
  has_attachments: boolean;
  created_at: string;
  deleted_at?: string | null;
  attachments?: MessageAttachment[];
  receipts?: MessageReceipt[];
  local_status?: MessageDeliveryStatus;
  upload_progress?: number;
  error_message?: string;
}

export interface PeerPresence {
  user_id: string;
  status: 'online' | 'offline';
  last_seen_at: string;
}
