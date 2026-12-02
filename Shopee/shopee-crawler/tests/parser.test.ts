import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSearchHtml } from '../backend/parser/search-parser.js';
import { parseProductHtml } from '../backend/parser/product-parser.js';
import { parseVariantStateFromHtml } from '../backend/parser/variant-parser.js';

test('parseSearchHtml extracts product cards and normalizes URLs without fabricating missing fields', () => {
  const html = `
    <ul class="shopee-search-item-result__items">
      <li class="shopee-search-item-result__item">
        <a data-sqe="link" href="/Ao-thun-nam-cotton-i.789012.123456?sp_atk=abc123">
          <img src="https://down-vn.img.susercontent.com/file/img1.jpg" />
          <div data-sqe="name">Áo thun nam cotton</div>
          <span>₫89.000 - ₫105.000</span>
          <div>Đã bán 1,2k</div>
          <div>4.8</div>
          <div data-sqe="location">TP. Hồ Chí Minh</div>
        </a>
      </li>
      <li class="shopee-search-item-result__item">
        <a data-sqe="link" href="/product/789012/123456">
          <div data-sqe="name">Áo thun nam cotton (trùng)</div>
        </a>
      </li>
    </ul>
  `;

  const items = parseSearchHtml(html, 'áo thun nam', 1);
  assert.equal(items.length, 1);
  assert.equal(items[0].shop_id, '789012');
  assert.equal(items[0].product_id, '123456');
  assert.equal(items[0].normalized_url, 'https://shopee.vn/product/789012/123456');
  assert.equal(items[0].name, 'Áo thun nam cotton');
  assert.equal(items[0].price, null);
  assert.equal(items[0].price_min, 89000);
  assert.equal(items[0].price_max, 105000);
  assert.equal(items[0].sold_display, '1,2k');
  assert.equal(items[0].sold_period, 'total');
  assert.equal(items[0].rating, 4.8);
  assert.equal(items[0].location, 'TP. Hồ Chí Minh');
});

test('parseProductHtml extracts product details, shop info, specs, and keeps abbreviated sold_count as null', () => {
  const html = `
    <main>
      <nav aria-label="breadcrumb">
        <a href="/">Shopee</a>
        <a href="/cat1">Thời Trang Nam</a>
        <a href="/cat2">Áo Thun</a>
      </nav>
      <div class="product-briefing">
        <h1>Áo thun nam cotton</h1>
        <div>4.8</div>
        <button>320 Đánh Giá</button>
        <div>1,2k Đã Bán</div>
        <div>₫89.000 - ₫105.000</div>
        <del>₫150.000</del>
        <span>41% GIẢM</span>
        <div>
          <label>Màu sắc</label>
          <button class="product-variation">Đen</button>
          <button class="product-variation">Trắng</button>
        </div>
        <img src="https://down-vn.img.susercontent.com/file/p1.jpg" />
      </div>
      <div class="page-product__shop">
        <a href="/shop/789012"><div class="shop-name">Shop minh họa</div></a>
        <span>Shop Yêu thích</span>
        <span>TP. Hồ Chí Minh</span>
      </div>
      <section>
        <div>CHI TIẾT SẢN PHẨM</div>
        <div>
          <div><div>Thương hiệu</div><div>Local Brand</div></div>
          <div><div>Chất liệu</div><div>Cotton</div></div>
        </div>
      </section>
      <section>
        <div>MÔ TẢ SẢN PHẨM</div>
        <div>Áo thun cotton thoáng mát 100%.</div>
      </section>
    </main>
  `;

  const record = parseProductHtml(html, {
    jobId: 'job_001',
    url: 'https://shopee.vn/product/789012/123456',
    productId: '123456',
    shopId: '789012',
    source: { keyword: 'áo thun nam', page: 1, position: 1 },
    htmlPath: 'html/products/789012_123456/detail.html',
  });

  assert.equal(record.name, 'Áo thun nam cotton');
  assert.equal(record.category, 'Thời Trang Nam > Áo Thun');
  assert.equal(record.brand, 'Local Brand');
  assert.equal(record.price, null);
  assert.equal(record.price_min, 89000);
  assert.equal(record.price_max, 105000);
  assert.equal(record.original_price, 150000);
  assert.equal(record.discount_percent, 41);
  assert.equal(record.sold_display, '1,2k');
  assert.equal(record.sold_count, null);
  assert.equal(record.rating, 4.8);
  assert.equal(record.review_count, 320);
  assert.equal(record.shop.name, 'Shop minh họa');
  assert.equal(record.shop.type, 'Yêu thích');
  assert.equal(record.variant_groups.length, 1);
  assert.deepEqual(record.variant_groups[0].options, ['Đen', 'Trắng']);
});

test('parseVariantStateFromHtml parses variant price, stock, and availability', () => {
  const inStockHtml = `
    <div class="product-briefing">
      <div>₫89.000</div>
      <del>₫120.000</del>
      <div>15 sản phẩm có sẵn</div>
      <img src="https://down-vn.img.susercontent.com/file/var1.jpg" />
    </div>
  `;
  const parsed = parseVariantStateFromHtml(inStockHtml);
  assert.equal(parsed.price, 89000);
  assert.equal(parsed.original_price, 120000);
  assert.equal(parsed.stock, 15);
  assert.equal(parsed.availability, 'in_stock');
  assert.equal(parsed.image_url, 'https://down-vn.img.susercontent.com/file/var1.jpg');

  const outOfStockHtml = `
    <div class="product-briefing">
      <div>₫105.000</div>
      <div>Hết hàng</div>
    </div>
  `;
  const parsedOos = parseVariantStateFromHtml(outOfStockHtml);
  assert.equal(parsedOos.price, 105000);
  assert.equal(parsedOos.stock, 0);
  assert.equal(parsedOos.availability, 'out_of_stock');
});

test('parseProductHtml and parseVariantStateFromHtml handle selection-box-* and After Voucher price tags', () => {
  const html = `
    <main>
      <h1>Đệm Lò Xo khách sạn</h1>
      <button>5.0</button>
      <button>34ratings</button>
      <section aria-live="polite">
        <div class="nt0EaI">
          <div class="pyzxvq">3.100.000₫</div>
        </div>
        <div class="nt0EaI">
          <div class="pyzxvq pw3J3G">2.817.000₫</div>
          <p class="RKwYtD">After Voucher</p>
        </div>
      </section>
      <section>
        <h2 class="UmZuAo">Kích Thước</h2>
        <div>
          <div class="flex items-center">
            <button class="selection-box-selected" aria-label="1,2m x1,9m x 23cm">1,2m x1,9m x 23cm</button>
            <button class="selection-box-unselected" aria-label="1,5m x 1,9m x 23cm">1,5m x 1,9m x 23cm</button>
          </div>
        </div>
      </section>
      <div>
        <div class="shopee-input-quantity"></div>
        <div>12 pieces available</div>
      </div>
    </main>
  `;

  const record = parseProductHtml(html, {
    jobId: 'job_real',
    url: 'https://shopee.vn/product/1225541389/27655844199',
    productId: '27655844199',
    shopId: '1225541389',
    source: { keyword: 'đệm lò xo', page: 1, position: 1 },
    htmlPath: null,
  });

  assert.equal(record.rating, 5.0);
  assert.equal(record.review_count, 34);
  assert.equal(record.price_before_voucher, 3100000);
  assert.equal(record.price_after_voucher, 2817000);
  assert.equal(record.variant_groups.length, 1);
  assert.equal(record.variant_groups[0].name, 'Kích Thước');
  assert.deepEqual(record.variant_groups[0].options, ['1,2m x1,9m x 23cm', '1,5m x 1,9m x 23cm']);

  const variantState = parseVariantStateFromHtml(html);
  assert.equal(variantState.price_before_voucher, 3100000);
  assert.equal(variantState.price_after_voucher, 2817000);
  assert.equal(variantState.stock, 12);
  assert.equal(variantState.availability, 'in_stock');

  const popoverText =
    'Price Breakdown Original Price 2.420.000₫ Product Discount -438.000₫ Platform Voucher Discount -150.000₫ Estimated Price: 1.832.000₫';
  const withPopover = parseVariantStateFromHtml(
    '<section aria-live="polite"><div class="pyzxvq">1.832.000₫</div><p>After Voucher</p></section>',
    popoverText,
  );
  assert.equal(withPopover.original_price, 2420000);
  assert.equal(withPopover.product_discount, 438000);
  assert.equal(withPopover.voucher_discount, 150000);
  assert.equal(withPopover.price_before_voucher, 1982000);
  assert.equal(withPopover.price_after_voucher, 1832000);
});
