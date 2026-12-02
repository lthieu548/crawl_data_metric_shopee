export type QueueStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'partially_completed'
  | 'failed'
  | 'skipped'
  | 'waiting_for_user';

export type JobStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'waiting_for_user'
  | 'stopped'
  | 'completed'
  | 'error';

export interface CrawlConfig {
  delayMs: number;
  maxRetries: number;
  crawlVariants: boolean;
  allowPagination: boolean;
  saveVariantHtml: boolean;
}

export interface JobStats {
  discovered: number;
  pending: number;
  processing: number;
  completed: number;
  partially_completed: number;
  failed: number;
  skipped: number;
  waiting_for_user: number;
  total_variants: number;
}

export interface JobState {
  job_id: string;
  status: JobStatus;
  phase?: 'search' | 'products' | 'completed';
  search_phase_completed?: boolean;
  pause_reason: string | null;
  keyword: string | null;
  search_url: string | null;
  search_incomplete: boolean;
  config: CrawlConfig;
  created_at: string;
  updated_at: string;
  current_product_key: string | null;
  current_product_name: string | null;
  stats: JobStats;
}

export interface SearchCardSnapshot {
  product_id: string | null;
  shop_id: string | null;
  name: string | null;
  url: string;
  normalized_url: string;
  price: number | null;
  price_min: number | null;
  price_max: number | null;
  price_before_discount: number | null;
  price_after_discount: number | null;
  discount_percent: number | null;
  sold_count: number | null;
  sold_display: string | null;
  sold_period: 'month' | 'total' | null;
  rating: number | null;
  location: string | null;
  shipping_time: string | null;
  shop_type: string | null;
  badges: string[];
  image_url: string | null;
  source: { keyword: string | null; page: number; position: number };
}

export interface QueueItem {
  key: string;
  product_id: string | null;
  shop_id: string | null;
  url: string;
  normalized_url: string;
  name: string | null;
  source: { keyword: string | null; page: number; position: number };
  status: QueueStatus;
  attempts: number;
  completed_variant_keys: string[];
  needs_verification: boolean;
  last_error: string | null;
  updated_at: string;
  card?: SearchCardSnapshot;
}

export interface LogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'debug';
  stage: string;
  message: string;
  meta?: Record<string, unknown>;
}

export type ProductRecord = Record<string, unknown>;

export interface ProductDetailResponse {
  found: boolean;
  product: ProductRecord | null;
  detail?: ProductRecord | null;
  card?: SearchCardSnapshot | null;
  meta?: {
    has_detail_file: boolean;
    has_card_snapshot: boolean;
    queue_status: QueueStatus | null;
  };
}

export interface StatusSnapshot {
  browserOpen: boolean;
  job: JobState | null;
  queue: QueueItem[];
}
