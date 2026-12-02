# Shopee Crawler

Ứng dụng chạy local thu thập dữ liệu sản phẩm Shopee từ giao diện web đã render bằng Playwright, lưu trữ JSON + HTML đối chiếu và điều khiển qua dashboard React.

## Yêu cầu hệ thống

- Node.js >= 20
- pnpm (khuyến nghị >= 10)
- Trình duyệt Chrome hoặc Chromium (Playwright)

## Cài đặt

```bash
cd shopee-crawler
pnpm install
pnpm exec playwright install chromium
```

`pnpm install` cài dependencies cho cả backend và frontend (workspace `frontend`).

## Chạy ứng dụng (Development)

```bash
pnpm run dev
```

- Backend API & SSE: `http://localhost:3001`
- Frontend Dashboard: `http://localhost:5173`

## Quy trình sử dụng

1. Mở dashboard tại `http://localhost:5173`.
2. Nhấn **Open Browser** để mở Chrome/Chromium với profile riêng (`storage/browser-profile/`).
3. Tự đăng nhập Shopee, giải xác thực (nếu có), nhập từ khóa, chọn bộ lọc và sắp xếp.
4. Khi đang ở trang kết quả tìm kiếm (ví dụ URL có `keyword=...&page=0&sortBy=...`), cấu hình tuỳ chọn trên dashboard và nhấn **Start**.
5. Hệ thống sẽ tự cuộn xuống cuối trang tìm kiếm để tải hết card sản phẩm, lưu danh sách vào `queue.json`, sau đó tự chuyển sang trang kế tiếp (nếu bật "Tự động chuyển trang") và lặp lại cho đến khi hết trang. Tiếp theo hệ thống mở từng tab chi tiết sản phẩm, duyệt các tổ hợp phân loại hàng và lưu từng sản phẩm vào `storage/jobs/<job_id>/products/<shop_id>_<product_id>.json`.
6. Nhấn **Export JSON** để xuất file tổng hợp `products.json`.

## Kiểm thử & Build

```bash
pnpm test
pnpm run build
```
