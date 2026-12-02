export type QueueStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'partially_completed'
  | 'failed'
  | 'skipped'
  | 'waiting_for_user';

export type VariantAvailability = 'in_stock' | 'out_of_stock' | 'unavailable' | null;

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

export const DEFAULT_CRAWL_CONFIG: CrawlConfig = {
  delayMs: 3000,
  maxRetries: 2,
  crawlVariants: true,
  allowPagination: true,
  saveVariantHtml: true,
};

export interface SourceInfo {
  keyword: string | null;
  page: number;
  position: number;
}

export interface ShopInfo {
  shop_id: string | null;
  name: string | null;
  url: string | null;
  location: string | null;
  rating: number | null;
  type: string | null;
}

export interface VariantGroup {
  name: string;
  options: string[];
}

export interface ProductVariant {
  variant_id: string | null;
  variant_key: string;
  name: string;
  attributes: Record<string, string>;
  price: number | null;
  price_before_voucher: number | null;
  price_after_voucher: number | null;
  original_price: number | null;
  product_discount: number | null;
  voucher_discount: number | null;
  stock: number | null;
  availability: VariantAvailability;
  image_url: string | null;
  html_path: string | null;
  crawled_at: string;
}

export interface ProductRecord {
  schema_version: '1.0';
  job_id: string;
  product_id: string | null;
  shop_id: string | null;
  name: string | null;
  url: string;
  category: string | null;
  brand: string | null;
  currency: string;
  price: number | null;
  price_before_voucher: number | null;
  price_after_voucher: number | null;
  original_price: number | null;
  product_discount: number | null;
  voucher_discount: number | null;
  price_min: number | null;
  price_max: number | null;
  discount_percent: number | null;
  sold_count: number | null;
  sold_display: string | null;
  rating: number | null;
  review_count: number | null;
  description: string | null;
  specifications: Record<string, string>;
  images: string[];
  video_urls: string[];
  stock: number | null;
  availability: VariantAvailability;
  shop: ShopInfo;
  variant_groups: VariantGroup[];
  variants: ProductVariant[];
  source: SourceInfo;
  html_path: string | null;
  crawl_status: QueueStatus;
  needs_verification?: boolean;
  errors: string[];
  crawled_at: string;
}

export interface SearchProductSummary {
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
  source: SourceInfo;
}

export interface QueueItem {
  key: string;
  product_id: string | null;
  shop_id: string | null;
  url: string;
  normalized_url: string;
  name: string | null;
  source: SourceInfo;
  status: QueueStatus;
  attempts: number;
  completed_variant_keys: string[];
  needs_verification: boolean;
  last_error: string | null;
  updated_at: string;
  card?: SearchProductSummary;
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
  phase: 'search' | 'products' | 'completed';
  search_phase_completed: boolean;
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

export interface ErrorEntry {
  timestamp: string;
  stage: 'search' | 'product' | 'variant' | 'browser' | 'storage' | 'system';
  product_key: string | null;
  url: string | null;
  message: string;
  recoverable: boolean;
}

export interface LogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'debug';
  stage: string;
  message: string;
  meta?: Record<string, unknown>;
}

export interface ProductsExportFile {
  schema_version: '1.0';
  job_id: string;
  exported_at: string;
  keyword: string | null;
  total_products: number;
  products: ProductRecord[];
}
