# Đặc tả hệ thống thu thập dữ liệu sản phẩm Shopee

## 1. Mục tiêu

Xây dựng ứng dụng chạy local, sử dụng Playwright để thu thập dữ liệu sản phẩm từ giao diện website Shopee đã được render trên trình duyệt. Người dùng thực hiện đăng nhập, xác thực, nhập từ khóa và thiết lập bộ lọc thủ công. Sau khi người dùng nhấn Start, hệ thống tự động thực hiện toàn bộ các bước còn lại trong phạm vi truy cập được phép.

**Định dạng lưu trữ chính: JSON.** Không bắt buộc triển khai SQLite, Excel hoặc CSV trong MVP. HTML được lưu riêng để đối chiếu và phân tích lại.

## 2. Quy trình vận hành

### 2.1. Thao tác thủ công

- Hệ thống mở Chrome/Chromium ở chế độ headed thông qua Playwright Persistent Browser Context với profile riêng.
- Người dùng tự đăng nhập Shopee, thực hiện xác thực nếu cần, nhập từ khóa, chọn bộ lọc và sắp xếp kết quả.
- Người dùng nhấn Start khi đang ở trang kết quả tìm kiếm.
- Hệ thống tiếp quản chính phiên trình duyệt và tab hiện tại, giữ nguyên trạng thái đăng nhập và bộ lọc. Không lưu mật khẩu trong mã nguồn.

### 2.2. Thu thập danh sách sản phẩm

- Xác định vùng danh sách kết quả tìm kiếm và các thẻ sản phẩm.
- Cuộn trang theo từng đoạn, chờ DOM cập nhật và nội dung tải động xuất hiện.
- Trích xuất dữ liệu từ DOM sau từng lần cuộn, không chỉ lấy HTML một lần ở cuối trang vì danh sách có thể được render ảo.
- Lưu các bản HTML cần thiết và tích lũy danh sách sản phẩm theo ID hoặc URL chuẩn hóa.
- Dừng cuộn khi có dấu hiệu kết thúc danh sách hoặc đạt giới hạn cấu hình; nếu không thể xác nhận đã tải hết thì đánh dấu kết quả chưa đầy đủ.
- Chuyển trang bằng điều khiển phân trang hiện có nếu người dùng cho phép và chưa đạt giới hạn.
- Loại bỏ bản ghi trùng lặp và lưu danh sách URL vào hàng đợi JSON trước khi truy cập chi tiết.

### 2.3. Thu thập chi tiết sản phẩm

Với từng URL trong hàng đợi:

1. Mở tab chi tiết trong cùng browser context, giữ nguyên tab tìm kiếm.
2. Chờ các thành phần cần thiết xuất hiện và cuộn để tải nội dung liên quan.
3. Lưu HTML đã render và trích xuất thông tin sản phẩm, cửa hàng, mô tả, hình ảnh và thông số.
4. Xác định nhóm phân loại hàng và các lựa chọn hiển thị.
5. Thu thập dữ liệu cho từng tổ hợp phân loại hợp lệ theo mục 3.
6. Ghi kết quả vào file JSON riêng của sản phẩm, cập nhật tiến độ hàng đợi.
7. Đóng tab chi tiết và chuyển sang sản phẩm tiếp theo.

Không thêm vào giỏ hàng, đặt hàng, thanh toán hoặc thực hiện các thao tác làm thay đổi tài khoản.

## 3. Xử lý phân loại sản phẩm

Đây là yêu cầu bắt buộc vì giá bán, tồn kho và hình ảnh có thể thay đổi theo từng tổ hợp phân loại.

- Hỗ trợ sản phẩm không có phân loại, có một nhóm hoặc nhiều nhóm phân loại.
- Đọc tên nhóm và danh sách lựa chọn từ giao diện thực tế, không cố định tên nhóm như màu sắc hoặc kích thước.
- Duyệt các tổ hợp theo từng nhóm. Sau mỗi lựa chọn, kiểm tra lại các lựa chọn khả dụng ở nhóm tiếp theo vì chúng có thể thay đổi.
- Chỉ click các lựa chọn được giao diện cho phép. Không ép click các nút bị vô hiệu hóa.
- Sau mỗi tổ hợp, xác nhận trạng thái lựa chọn và chờ dữ liệu tương ứng ổn định trước khi đọc giá, tồn kho và hình ảnh. Không yêu cầu giá phải thay đổi vì nhiều tổ hợp có thể cùng giá.
- Lưu từng tổ hợp thành một object riêng trong mảng `variants` của sản phẩm.
- Ghi nhận tổ hợp không khả dụng nếu xác định được từ giao diện; không mặc định không khả dụng đồng nghĩa hết hàng.
- Nếu không đọc được dữ liệu hoặc không xác nhận được trạng thái, lưu `null` và ghi nhận lỗi; không suy đoán.
- Lưu tiến độ sau từng tổ hợp để có thể tiếp tục nếu bị gián đoạn.
- Với sản phẩm không có phân loại, lưu `variants: []` và sử dụng giá/tồn kho ở cấp sản phẩm.

## 4. Dữ liệu cần thu thập

### 4.1. Sản phẩm

- ID sản phẩm, ID cửa hàng, tên, URL, danh mục, thương hiệu.
- Giá hiện tại, giá gốc, khoảng giá, phần trăm giảm giá, đơn vị tiền tệ.
- Số lượng đã bán, điểm đánh giá, số lượt đánh giá.
- Mô tả, thông số kỹ thuật, hình ảnh, video, trạng thái bán và tồn kho nếu hiển thị.
- Từ khóa, trang kết quả, vị trí xuất hiện, thời gian thu thập.
- Giữ giá trị hiển thị gốc đối với số liệu rút gọn như `1,2k` hoặc `10k+`; không chuyển thành số chính xác nếu không đủ căn cứ.

### 4.2. Cửa hàng

- ID, tên, URL, địa điểm, điểm đánh giá, loại cửa hàng (Mall, yêu thích hoặc thông thường nếu xác định được).

### 4.3. Phân loại

- ID phân loại nếu hiển thị, tên tổ hợp, các thuộc tính, giá hiện tại, giá gốc, tồn kho, trạng thái, hình ảnh và thời điểm thu thập.

## 5. Lưu trữ JSON

Mỗi phiên thu thập có một thư mục riêng. Mỗi sản phẩm có một file JSON riêng chứa thông tin sản phẩm, cửa hàng và toàn bộ phân loại. Đồng thời có file tổng hợp `products.json` để sử dụng cho các hệ thống khác. File tổng hợp có thể được tạo lại từ các file sản phẩm riêng.

```text
storage/
  browser-profile/
  jobs/
    <job_id>/
      job.json
      queue.json
      search-results.json
      products.json
      products/
        <shop_id>_<product_id>.json
      html/
        search/
          page-001-scroll-001.html
        products/
          <shop_id>_<product_id>/
            detail.html
            variant-001.html
      errors.json
      logs.jsonl
```

### 5.1. Ví dụ file JSON của một sản phẩm

Dữ liệu bên dưới chỉ là minh họa cấu trúc, không phải dữ liệu thực tế từ Shopee.

```json
{
  "schema_version": "1.0",
  "job_id": "job_001",
  "product_id": "123456",
  "shop_id": "789012",
  "name": "Áo thun nam cotton",
  "url": "https://shopee.vn/product/789012/123456",
  "category": null,
  "brand": null,
  "currency": "VND",
  "price": null,
  "original_price": null,
  "price_min": 89000,
  "price_max": 105000,
  "discount_percent": null,
  "sold_count": null,
  "sold_display": "1,2k",
  "rating": 4.8,
  "review_count": 320,
  "description": null,
  "specifications": {},
  "images": [],
  "video_urls": [],
  "stock": null,
  "availability": null,
  "shop": {
    "shop_id": "789012",
    "name": "Shop minh họa",
    "url": null,
    "location": null,
    "rating": null,
    "type": null
  },
  "variant_groups": [
    {"name": "Màu sắc", "options": ["Đen", "Trắng"]},
    {"name": "Kích thước", "options": ["M"]}
  ],
  "variants": [
    {
      "variant_id": null,
      "variant_key": "v001",
      "name": "Đen - M",
      "attributes": {"Màu sắc": "Đen", "Kích thước": "M"},
      "price": 89000,
      "original_price": null,
      "stock": 15,
      "availability": "in_stock",
      "image_url": null,
      "html_path": "html/products/789012_123456/variant-001.html",
      "crawled_at": "2026-12-01T11:42:00+07:00"
    },
    {
      "variant_id": null,
      "variant_key": "v002",
      "name": "Trắng - M",
      "attributes": {"Màu sắc": "Trắng", "Kích thước": "M"},
      "price": 105000,
      "original_price": null,
      "stock": null,
      "availability": "in_stock",
      "image_url": null,
      "html_path": null,
      "crawled_at": "2026-12-01T11:43:00+07:00"
    }
  ],
  "source": {"keyword": "áo thun nam", "page": 1, "position": 1},
  "html_path": "html/products/789012_123456/detail.html",
  "crawl_status": "completed",
  "errors": [],
  "crawled_at": "2026-12-01T11:43:00+07:00"
}
```

`variant_key` là khóa nội bộ do ứng dụng tạo ổn định từ thuộc tính phân loại, không phải ID do Shopee cấp. Giá trị `availability` có thể là `in_stock`, `out_of_stock`, `unavailable` hoặc `null`.

### 5.2. Quy tắc ghi file

- JSON hợp lệ, UTF-8, hỗ trợ tiếng Việt, thời gian ISO 8601, giá tiền dạng số nguyên VND khi xác định chính xác.
- `null` cho trường chưa xác định; không dùng số 0 thay cho dữ liệu thiếu.
- Khóa sản phẩm: `shop_id + product_id`; nếu thiếu ID, lưu bản ghi tạm theo URL chuẩn hóa và đánh dấu cần xác minh.
- Ghi file tạm rồi đổi tên nguyên tử để tránh JSON hỏng khi ứng dụng bị tắt.
- Chỉ đánh dấu hoàn thành sau khi dữ liệu đã được ghi thành công.
- Mỗi lần thu thập tạo job mới để giữ lịch sử; không ghi đè dữ liệu phiên cũ.
- `products.json` chứa mảng sản phẩm và metadata của job; `queue.json` chứa URL, trạng thái, số lần thử và tiến độ từng sản phẩm.
- Không lưu cookie, token, mật khẩu hoặc thông tin tài khoản vào file kết quả.

## 6. HTML và trích xuất dữ liệu

- Sử dụng DOM đã render của Playwright, ví dụ `page.content()` để lưu HTML, locator hoặc Cheerio để phân tích.
- Lưu HTML theo từng trang/từng đoạn cuộn cần thiết, trang chi tiết và trạng thái phân loại. Có thể lưu đoạn DOM liên quan thay vì toàn bộ trang cho mỗi phân loại để giảm dung lượng.
- Tách selector và logic parser ra các module riêng để dễ sửa khi giao diện thay đổi.
- Ưu tiên locator dựa trên cấu trúc, ngữ nghĩa và nội dung ổn định; không giả định selector hiện tại khi chưa khảo sát thực tế.
- Lưu HTML đã loại bỏ dữ liệu nhạy cảm; bảo vệ thư mục profile trình duyệt và không đưa vào Git.

## 7. Điều khiển và xử lý lỗi

- Giao diện local có các chức năng Open Browser, Start, Pause, Resume, Stop, Retry Failed, Export JSON, View Logs.
- Cho phép cấu hình số trang, số sản phẩm, thời gian chờ, số lần thử lại và bật/tắt thu thập phân loại.
- Mặc định xử lý tuần tự, giới hạn tốc độ phù hợp với phạm vi truy cập được phép.
- Hiển thị số sản phẩm phát hiện, đang chờ, thành công, chưa đầy đủ, lỗi, số phân loại và sản phẩm đang xử lý.
- Khi gặp CAPTCHA, hết hạn đăng nhập, thông báo giới hạn hoặc chặn truy cập: dừng, lưu tiến độ, báo người dùng; chỉ tiếp tục khi website cho phép và người dùng xác nhận.
- Không vượt CAPTCHA, giả mạo fingerprint, xoay proxy để né giới hạn hoặc vô hiệu hóa cơ chế bảo vệ. Tuân thủ điều khoản và quyền truy cập dữ liệu của Shopee.
- Retry có giới hạn đối với lỗi mạng hoặc lỗi tải trang thông thường; không retry liên tục khi bị chặn.
- Trạng thái hàng đợi: `pending`, `processing`, `completed`, `partially_completed`, `failed`, `skipped`, `waiting_for_user`.
- Sau khi khởi động lại, khôi phục hàng đợi và các tổ hợp đã lưu; không thu thập lại dữ liệu đã hoàn thành trừ khi người dùng yêu cầu.

## 8. Công nghệ và cấu trúc mã nguồn đề xuất

- Node.js + TypeScript, Playwright SDK, Cheerio.
- React + TypeScript cho dashboard local; API backend và SSE/WebSocket cho cập nhật tiến độ nếu cần.
- File JSON cho dữ liệu, hàng đợi và checkpoint; JSONL cho nhật ký nối tiếp.
- Không bắt buộc API nội bộ Shopee, database hoặc dịch vụ AI trong quá trình vận hành.

```text
shopee-crawler/
  frontend/
  backend/
    browser/
      browser-manager.ts
      session-manager.ts
    crawler/
      search-crawler.ts
      scroll-handler.ts
      product-crawler.ts
      variant-crawler.ts
    parser/
      search-parser.ts
      product-parser.ts
      variant-parser.ts
    selectors/
      shopee-selectors.ts
    queue/
    storage/
    exporter/
    api/
  storage/
  tests/
  .gitignore
  package.json
  README.md
```

## 9. Thứ tự triển khai cho Coding Agent

1. Khởi tạo project và browser manager; kiểm chứng việc tiếp quản tab sau đăng nhập và tìm kiếm thủ công.
2. Khảo sát DOM thực tế trong phiên được phép; xây dựng scroll, parser danh sách và phân trang.
3. Xây dựng hàng đợi JSON, product crawler và parser chi tiết.
4. Xây dựng variant crawler, kiểm thử sản phẩm không phân loại, một nhóm, nhiều nhóm và tổ hợp không khả dụng.
5. Hoàn thiện lưu JSON, HTML, checkpoint, xử lý lỗi và khôi phục tiến trình.
6. Xây dựng dashboard điều khiển và xuất file tổng hợp JSON.
7. Viết kiểm thử parser bằng HTML mẫu đã lưu; kiểm thử tích hợp trong phạm vi được phép và tài liệu hướng dẫn chạy local.

## 10. Tiêu chí nghiệm thu

- Người dùng chỉ cần đăng nhập, tìm kiếm, thiết lập bộ lọc và nhấn Start.
- Hệ thống giữ nguyên phiên đăng nhập, tự cuộn, trích xuất DOM, chuyển trang và truy cập chi tiết sản phẩm trong phạm vi cấu hình.
- Thu thập đúng tổ hợp phân loại và giá tương ứng; dữ liệu không hiển thị được ghi null, không bịa đặt.
- Có file JSON riêng cho từng sản phẩm, JSON tổng hợp, hàng đợi và HTML đối chiếu.
- Không trùng sản phẩm; không mất tiến độ khi dừng hoặc khởi động lại.
- Có khả năng tạm dừng, tiếp tục, xử lý lại lỗi và xuất JSON hợp lệ.
- Dừng đúng khi có yêu cầu xác thực hoặc giới hạn truy cập.

## 11. Lưu ý triển khai

Đây là đặc tả yêu cầu, chưa phải hệ thống đã triển khai. Selector, cấu trúc phân loại, khả năng đọc tồn kho và hành vi tải động phải được kiểm chứng trên giao diện thực tế. Không cam kết thu thập được mọi trường dữ liệu nếu website không hiển thị hoặc không cho phép truy cập.
