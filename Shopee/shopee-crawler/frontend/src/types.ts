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
  maxPages: number;
  maxProducts: number;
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
}

export interface LogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'debug';
  stage: string;
  message: string;
  meta?: Record<string, unknown>;
}

export interface StatusSnapshot {
  browserOpen: boolean;
  job: JobState | null;
  queue: QueueItem[];
}
