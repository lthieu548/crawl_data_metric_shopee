import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FileStorage, sanitizeHtml } from '../backend/storage/file-storage.js';
import { QueueManager, buildVariantKey } from '../backend/queue/queue-manager.js';
import { JsonExporter } from '../backend/exporter/json-exporter.js';
import type { ProductRecord } from '../backend/types/index.js';

test('QueueManager deduplicates products, persists state, and generates stable variant keys', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shopee-crawler-test-'));
  try {
    const storage = new FileStorage(tmpDir);
    await storage.init();
    await storage.initJobDirs('job_test_1');

    const queue = new QueueManager(storage, 'job_test_1');
    const added = await queue.addSearchResults([
      {
        product_id: '111',
        shop_id: '222',
        name: 'SP 1',
        url: 'https://shopee.vn/sp-1-i.222.111?x=1',
        normalized_url: 'https://shopee.vn/product/222/111',
        price: 50000,
        price_min: 50000,
        price_max: 50000,
        sold_display: '100',
        rating: 4.9,
        location: 'Hà Nội',
        shop_type: null,
        image_url: null,
        source: { keyword: 'test', page: 1, position: 1 },
      },
      {
        product_id: '111',
        shop_id: '222',
        name: 'SP 1 duplicate',
        url: 'https://shopee.vn/product/222/111',
        normalized_url: 'https://shopee.vn/product/222/111',
        price: 50000,
        price_min: 50000,
        price_max: 50000,
        sold_display: '100',
        rating: 4.9,
        location: 'Hà Nội',
        shop_type: null,
        image_url: null,
        source: { keyword: 'test', page: 1, position: 2 },
      },
    ]);

    assert.equal(added, 1);
    assert.equal(queue.getItems().length, 1);

    const k1 = buildVariantKey({ 'Màu sắc': 'Đen', 'Kích thước': 'M' });
    const k2 = buildVariantKey({ 'Kích thước': 'M', 'Màu sắc': 'Đen' });
    assert.equal(k1, k2);

    await queue.markVariantCompleted('222_111', k1);
    const reloaded = new QueueManager(storage, 'job_test_1');
    await reloaded.load();
    assert.deepEqual(reloaded.getItem('222_111')?.completed_variant_keys, [k1]);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('JsonExporter rebuilds products.json from individual product files and sanitizeHtml redacts tokens', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shopee-crawler-export-'));
  try {
    const storage = new FileStorage(tmpDir);
    await storage.init();
    await storage.initJobDirs('job_test_2');

    const record: ProductRecord = {
      schema_version: '1.0',
      job_id: 'job_test_2',
      product_id: '123',
      shop_id: '456',
      name: 'Sản phẩm test',
      url: 'https://shopee.vn/product/456/123',
      category: null,
      brand: null,
      currency: 'VND',
      price: 99000,
      price_before_voucher: 99000,
      price_after_voucher: null,
      original_price: null,
      product_discount: null,
      voucher_discount: null,
      price_min: 99000,
      price_max: 99000,
      discount_percent: null,
      sold_count: null,
      sold_display: null,
      rating: null,
      review_count: null,
      description: null,
      specifications: {},
      images: [],
      video_urls: [],
      stock: null,
      availability: null,
      shop: {
        shop_id: '456',
        name: null,
        url: null,
        location: null,
        rating: null,
        type: null,
      },
      variant_groups: [],
      variants: [],
      source: { keyword: 'test', page: 1, position: 1 },
      html_path: null,
      crawl_status: 'completed',
      errors: [],
      crawled_at: '2026-12-01T12:00:00+07:00',
    };

    await storage.saveProduct('job_test_2', '456_123', record);
    const exporter = new JsonExporter(storage);
    const { payload } = await exporter.exportJob('job_test_2');
    assert.equal(payload.total_products, 1);
    assert.equal(payload.products[0].product_id, '123');

    const sanitized = sanitizeHtml('<script>window.access_token="secret123";</script><div>OK</div>');
    assert.ok(!sanitized.includes('secret123'));
    assert.ok(sanitized.includes('<div>OK</div>'));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
