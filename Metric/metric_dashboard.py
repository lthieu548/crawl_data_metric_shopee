"""
Metric.vn Interactive HTML Dashboard Generator
--------------------------------------------
Generates a self-contained, modern, interactive HTML dashboard from a Metric
`detail_v2` JSON payload (used by `metric_exporter.py` or standalone).
"""

import json
from pathlib import Path
from typing import Any

PLATFORM_NAMES = {
    1: "Shopee",
    2: "Lazada",
    3: "Tiki",
    8: "TikTok",
}


def _safe_json_for_html(obj: Any) -> str:
    """Serialize Python object to JSON safe for embedding inside <script>."""
    return json.dumps(obj, ensure_ascii=False).replace("</", "<\\/")


def generate_dashboard_html(payload: dict[str, Any], slug: str = "report") -> str:
    """Build a standalone interactive HTML dashboard from `detail_v2` payload."""
    da = payload.get("data_analytic") or {}
    report_name = payload.get("name") or slug
    start_date = payload.get("start_date") or ""
    end_date = payload.get("end_date") or ""

    dashboard_data = {
        "meta": {
            "name": report_name,
            "slug": payload.get("slug") or slug,
            "start_date": start_date,
            "end_date": end_date,
        },
        "overview": da.get("by_overview") or {},
        "marketplace": da.get("by_marketplace") or {},
        "price_range": da.get("by_price_range") or {},
        "brand": da.get("by_brand") or {},
        "shop": da.get("by_shop") or {},
        "product": da.get("by_product") or {},
        "product_growth": da.get("by_product_growth") or {},
        "platform_names": PLATFORM_NAMES,
    }

    data_json = _safe_json_for_html(dashboard_data)

    return f"""<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Metric Dashboard — {report_name}</title>
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/chartjs-plugin-datalabels@2.2.0/dist/chartjs-plugin-datalabels.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js"></script>
  <style>
    :root {{
      --bg: #f4f6fb;
      --surface: #ffffff;
      --surface-alt: #f8fafc;
      --text: #0f172a;
      --text-muted: #64748b;
      --border: #e2e8f0;
      --primary: #4f46e5;
      --primary-soft: rgba(79, 70, 229, 0.1);
      --accent: #10b981;
      --warn: #f59e0b;
      --danger: #ef4444;
      --shadow: 0 1px 3px rgba(15, 23, 42, 0.06), 0 4px 16px rgba(15, 23, 42, 0.04);
      --radius: 14px;
    }}
    * {{ box-sizing: border-box; margin: 0; padding: 0; }}
    body {{
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
      padding: 24px;
      transition: background 0.2s, color 0.2s;
    }}
    .container {{ max-width: 1440px; margin: 0 auto; }}
    .header {{
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      margin-bottom: 24px;
      padding: 20px 24px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      box-shadow: var(--shadow);
    }}
    .header-title h1 {{
      font-size: 1.5rem;
      font-weight: 700;
      letter-spacing: -0.02em;
    }}
    .header-meta {{
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 6px;
      font-size: 0.85rem;
      color: var(--text-muted);
    }}
    .badge {{
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      background: var(--primary-soft);
      color: var(--primary);
      font-weight: 600;
      font-size: 0.8rem;
    }}
    .btn {{
      cursor: pointer;
      border: 1px solid var(--border);
      background: var(--surface-alt);
      color: var(--text);
      padding: 8px 14px;
      border-radius: 10px;
      font-size: 0.85rem;
      font-weight: 600;
      transition: all 0.15s;
    }}
    .btn:hover {{ border-color: var(--primary); color: var(--primary); }}
    .btn.active {{
      background: var(--primary);
      color: #fff;
      border-color: var(--primary);
    }}
    .kpi-grid {{
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 16px;
      margin-bottom: 24px;
    }}
    .kpi-card {{
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 18px 20px;
      box-shadow: var(--shadow);
    }}
    .kpi-label {{
      font-size: 0.82rem;
      color: var(--text-muted);
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }}
    .kpi-value {{
      font-size: 1.65rem;
      font-weight: 800;
      margin-top: 6px;
      color: var(--text);
    }}
    .kpi-sub {{
      font-size: 0.82rem;
      color: var(--text-muted);
      margin-top: 4px;
    }}
    .grid-2 {{
      display: grid;
      grid-template-columns: repeat(12, 1fr);
      gap: 20px;
      margin-bottom: 20px;
    }}
    .col-12 {{ grid-column: span 12; }}
    .col-8 {{ grid-column: span 8; }}
    .col-6 {{ grid-column: span 6; }}
    .col-4 {{ grid-column: span 4; }}
    @media (max-width: 1024px) {{
      .col-8, .col-6, .col-4 {{ grid-column: span 12; }}
    }}
    .card {{
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 20px 22px;
      box-shadow: var(--shadow);
      display: flex;
      flex-direction: column;
    }}
    .card-header {{
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
    }}
    .card-title {{
      font-size: 1.05rem;
      font-weight: 700;
    }}
    .card-subtitle {{
      font-size: 0.82rem;
      color: var(--text-muted);
    }}
    .controls {{
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }}
    .select, .input {{
      background: var(--surface-alt);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 9px;
      padding: 6px 12px;
      font-size: 0.84rem;
      outline: none;
    }}
    .select:focus, .input:focus {{ border-color: var(--primary); }}
    .chart-box {{
      position: relative;
      height: 320px;
      width: 100%;
    }}
    .chart-box.tall {{ height: 380px; }}
    .dual-donut-grid {{
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 24px;
    }}
    @media (max-width: 900px) {{
      .dual-donut-grid {{ grid-template-columns: 1fr; }}
    }}
    .subchart-title {{
      text-align: center;
      font-size: 0.95rem;
      font-weight: 700;
      margin-bottom: 8px;
      color: var(--text);
    }}
    .table-wrap {{
      overflow-x: auto;
      max-height: 460px;
      border: 1px solid var(--border);
      border-radius: 10px;
    }}
    table {{
      width: 100%;
      border-collapse: collapse;
      font-size: 0.86rem;
    }}
    th, td {{
      padding: 11px 12px;
      text-align: left;
      border-bottom: 1px solid var(--border);
      vertical-align: middle;
    }}
    th {{
      background: var(--surface-alt);
      color: var(--text-muted);
      font-weight: 700;
      font-size: 0.78rem;
      text-transform: uppercase;
      position: sticky;
      top: 0;
      z-index: 1;
    }}
    tr:hover td {{ background: var(--primary-soft); }}
    .prod-cell {{
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 260px;
    }}
    .prod-thumb {{
      width: 44px;
      height: 44px;
      border-radius: 8px;
      object-fit: cover;
      border: 1px solid var(--border);
      flex-shrink: 0;
      background: var(--surface-alt);
    }}
    .prod-name {{
      font-weight: 600;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }}
    .num {{ text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }}
    .growth-pos {{ color: var(--accent); font-weight: 700; }}
    .growth-neg {{ color: var(--danger); font-weight: 700; }}
    .pill {{
      display: inline-block;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 0.75rem;
      font-weight: 600;
      background: var(--surface-alt);
      border: 1px solid var(--border);
    }}
    @media print {{
      @page {{ size: A4 landscape; margin: 10mm; }}
      body {{
        background: #ffffff !important;
        color: #0f172a !important;
        padding: 0 !important;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }}
      .no-print {{ display: none !important; }}
      .card, .kpi-card, .header {{
        box-shadow: none !important;
        break-inside: avoid;
        page-break-inside: avoid;
      }}
      .table-wrap {{ max-height: none !important; overflow: visible !important; }}
      .chart-box {{ height: 260px !important; }}
      .chart-box.tall {{ height: 320px !important; }}
    }}
  </style>
</head>
<body>
  <div class="container">
    <header class="header">
      <div class="header-title">
        <h1 id="reportTitle">Metric Market Dashboard</h1>
        <div class="header-meta">
          <span class="badge" id="slugBadge"></span>
          <span id="periodText"></span>
        </div>
      </div>
      <div class="controls no-print">
        <button class="btn active" id="downloadPdfBtn">Tải PDF</button>
      </div>
    </header>

    <!-- KPI Cards -->
    <section class="kpi-grid" id="kpiGrid"></section>

    <!-- Monthly Revenue & Marketplace Share -->
    <section class="grid-2">
      <div class="card col-8">
        <div class="card-header">
          <div>
            <div class="card-title">Doanh số theo tháng / năm</div>
            <div class="card-subtitle">Biến động doanh thu qua các tháng trong kỳ báo cáo</div>
          </div>
        </div>
        <div class="chart-box">
          <canvas id="monthlyRevenueChart"></canvas>
        </div>
      </div>

      <div class="card col-4">
        <div class="card-header">
          <div>
            <div class="card-title">Tỉ trọng doanh số & sản lượng các sàn</div>
            <div class="card-subtitle">So sánh thị phần giữa các sàn TMĐT</div>
          </div>
          <div class="controls">
            <button class="btn active" data-mkt-mode="both">So sánh</button>
            <button class="btn" data-mkt-mode="pie">Tỉ trọng</button>
          </div>
        </div>
        <div class="chart-box">
          <canvas id="marketplaceChart"></canvas>
        </div>
      </div>
    </section>

    <!-- Price Range & Shop Type Pie -->
    <section class="grid-2">
      <div class="card col-8">
        <div class="card-header">
          <div>
            <div class="card-title">Phân khúc giá</div>
            <div class="card-subtitle">Doanh số phân bổ theo từng khoảng giá bán</div>
          </div>
        </div>
        <div class="chart-box">
          <canvas id="priceRangeChart"></canvas>
        </div>
      </div>

      <div class="card col-4">
        <div class="card-header">
          <div>
            <div class="card-title">Cơ cấu Loại Shop</div>
            <div class="card-subtitle" id="shopTypeSubtitle">Tỉ trọng doanh số Shop Mall vs Shop thường</div>
          </div>
        </div>
        <div class="chart-box">
          <canvas id="shopTypeChart"></canvas>
        </div>
      </div>
    </section>

    <!-- Brand Structure: Top 10 Revenue & Volume Doughnuts -->
    <section class="grid-2">
      <div class="card col-12">
        <div class="card-header">
          <div>
            <div class="card-title">Cơ cấu Thương hiệu (Top 10)</div>
            <div class="card-subtitle">Tỉ trọng thị phần của Top 10 thương hiệu theo doanh số và sản lượng</div>
          </div>
        </div>
        <div class="dual-donut-grid">
          <div>
            <div class="subchart-title">Top 10 thương hiệu theo doanh số</div>
            <div class="chart-box tall">
              <canvas id="brandRevPieChart"></canvas>
            </div>
          </div>
          <div>
            <div class="subchart-title">Top 10 thương hiệu theo sản lượng</div>
            <div class="chart-box tall">
              <canvas id="brandSalePieChart"></canvas>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- Top Brands & Top Shops -->
    <section class="grid-2">
      <div class="card col-6">
        <div class="card-header">
          <div>
            <div class="card-title">Top Thương hiệu nổi bật</div>
            <div class="card-subtitle">Xếp hạng theo doanh số hoặc sản lượng</div>
          </div>
          <div class="controls">
            <select class="select" id="brandPlatformFilter">
              <option value="all">Tất cả sàn</option>
            </select>
            <button class="btn active" data-brand-metric="revenue">Doanh số</button>
            <button class="btn" data-brand-metric="order">Sản lượng</button>
          </div>
        </div>
        <div class="chart-box tall">
          <canvas id="topBrandChart"></canvas>
        </div>
      </div>

      <div class="card col-6">
        <div class="card-header">
          <div>
            <div class="card-title">Top Shop nổi bật</div>
            <div class="card-subtitle">Xếp hạng theo doanh số hoặc sản lượng</div>
          </div>
          <div class="controls">
            <select class="select" id="shopPlatformFilter">
              <option value="all">Tất cả sàn</option>
            </select>
            <button class="btn active" data-shop-metric="revenue">Doanh số</button>
            <button class="btn" data-shop-metric="order">Sản lượng</button>
          </div>
        </div>
        <div class="chart-box tall">
          <canvas id="topShopChart"></canvas>
        </div>
      </div>
    </section>

    <!-- Product Growth / Trend -->
    <section class="grid-2">
      <div class="card col-12">
        <div class="card-header">
          <div>
            <div class="card-title">Xu hướng & Tăng trưởng sản phẩm (90 ngày)</div>
            <div class="card-subtitle">Các sản phẩm có tốc độ tăng trưởng doanh thu nổi bật</div>
          </div>
          <div class="controls" id="growthTabs">
            <button class="btn active" data-growth-key="by_revenue">Theo Doanh số</button>
            <button class="btn" data-growth-key="by_price_range">Theo Phân khúc giá</button>
            <button class="btn" data-growth-key="by_shop">Theo Shop</button>
            <button class="btn" data-growth-key="by_brand">Theo Thương hiệu</button>
          </div>
        </div>
        <div class="chart-box" style="margin-bottom: 18px;">
          <canvas id="growthChart"></canvas>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Sản phẩm</th>
                <th>Thương hiệu</th>
                <th>Shop</th>
                <th class="num">Giá bán</th>
                <th class="num">Doanh số</th>
                <th class="num">Lượt bán</th>
                <th class="num">Tăng trưởng 90d</th>
              </tr>
            </thead>
            <tbody id="growthTableBody"></tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- Top Selling Products -->
    <section class="grid-2">
      <div class="card col-12">
        <div class="card-header">
          <div>
            <div class="card-title">Sản phẩm bán chạy (30 ngày gần nhất)</div>
            <div class="card-subtitle">Danh sách sản phẩm dẫn đầu doanh số</div>
          </div>
          <div class="controls">
            <input type="text" class="input" id="productSearch" placeholder="Tìm tên sản phẩm, shop, brand..." />
            <select class="select" id="productSort">
              <option value="revenue">Sắp xếp: Doanh số cao nhất</option>
              <option value="order_count">Sắp xếp: Lượt bán cao nhất</option>
              <option value="price_desc">Sắp xếp: Giá cao đến thấp</option>
              <option value="price_asc">Sắp xếp: Giá thấp đến cao</option>
            </select>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Sản phẩm</th>
                <th>Thương hiệu</th>
                <th>Shop</th>
                <th class="num">Giá bán</th>
                <th class="num">Doanh số</th>
                <th class="num">Lượt bán</th>
                <th class="num">Đánh giá</th>
              </tr>
            </thead>
            <tbody id="productTableBody"></tbody>
          </table>
        </div>
      </div>
    </section>
  </div>

  <script>
    const DATA = {data_json};
    if (window.ChartDataLabels) {{
      Chart.register(ChartDataLabels);
    }}

    const COLORS = ['#4f46e5', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#8b5cf6', '#f97316', '#64748b'];
    const PLATFORM_COLORS = {{
      'Shopee': '#ee4d2d',
      'Tiktok': '#111827',
      'TikTok': '#111827',
      'Lazada': '#0f146d',
      'Tiki': '#1a94ff'
    }};

    function fmtVND(val) {{
      if (val == null || isNaN(val)) return '—';
      const abs = Math.abs(val);
      if (abs >= 1e9) return (val / 1e9).toFixed(2).replace(/\\.00$/, '') + ' tỷ';
      if (abs >= 1e6) return (val / 1e6).toFixed(1).replace(/\\.0$/, '') + ' tr';
      if (abs >= 1e3) return (val / 1e3).toFixed(0) + 'k';
      return val.toLocaleString('vi-VN') + ' đ';
    }}

    function fmtNum(val) {{
      if (val == null || isNaN(val)) return '—';
      return Number(val).toLocaleString('vi-VN');
    }}

    function fmtPct(val) {{
      if (val == null || isNaN(val)) return '—';
      return (val * 100).toFixed(1) + '%';
    }}

    function fmtDateRange(s, e) {{
      const f = d => d && d.length === 8 ? `${{d.slice(6,8)}}/${{d.slice(4,6)}}/${{d.slice(0,4)}}` : d;
      return (s || e) ? `Kỳ dữ liệu: ${{f(s)}} — ${{f(e)}}` : '';
    }}

    function platformName(pid) {{
      return DATA.platform_names[String(pid)] || DATA.platform_names[pid] || `Sàn #${{pid}}`;
    }}

    // Header & Meta
    document.getElementById('reportTitle').textContent = DATA.meta.name || 'Metric Market Dashboard';
    document.getElementById('slugBadge').textContent = DATA.meta.slug;
    document.getElementById('periodText').textContent = fmtDateRange(DATA.meta.start_date, DATA.meta.end_date);

    // KPI Cards
    const ov = DATA.overview || {{}};
    const monthly = ov.lst_revenue_sale_monthly || [];
    const totalMonthlyRev = monthly.reduce((acc, m) => acc + (m.revenue || 0), 0);
    const kpis = [
      {{ label: 'Tổng doanh số (12T)', value: totalMonthlyRev ? fmtVND(totalMonthlyRev) : (ov.revenue || '—'), sub: `Tổng quan: ${{ov.revenue || '—'}}` }},
      {{ label: 'Sản lượng ước tính', value: ov.sale ?? '—', sub: 'Tổng đơn vị bán ra' }},
      {{ label: 'Số lượng Shop', value: fmtNum(ov.shop), sub: `Mall: ${{(DATA.shop.ratio?.mall?.shop ?? 0)}} | Thường: ${{(DATA.shop.ratio?.normal?.shop ?? 0)}}` }},
      {{ label: 'Số Thương hiệu', value: fmtNum(ov.brand), sub: `Tỉ lệ có Brand: ${{fmtPct(DATA.brand.ratio?.brand?.ratio_revenue)}}` }},
      {{ label: 'Số Sản phẩm', value: ov.product ?? '—', sub: `Top 30d: ${{(DATA.product.lst_product_revenue_30d || []).length}} SP` }},
    ];
    document.getElementById('kpiGrid').innerHTML = kpis.map(k => `
      <div class="kpi-card">
        <div class="kpi-label">${{k.label}}</div>
        <div class="kpi-value">${{k.value}}</div>
        <div class="kpi-sub">${{k.sub}}</div>
      </div>
    `).join('');

    const charts = {{}};

    // 1. Monthly Revenue Chart
    function renderMonthlyChart() {{
      const labels = monthly.map(m => m.begin ? m.begin.slice(0, 7) : '');
      const values = monthly.map(m => m.revenue || 0);
      charts.monthly = new Chart(document.getElementById('monthlyRevenueChart'), {{
        type: 'bar',
        data: {{
          labels,
          datasets: [
            {{
              type: 'line',
              label: 'Xu hướng doanh số',
              data: values,
              borderColor: '#10b981',
              backgroundColor: '#10b981',
              borderWidth: 2.5,
              tension: 0.35,
              pointRadius: 3,
              datalabels: {{ display: false }},
            }},
            {{
              type: 'bar',
              label: 'Doanh số tháng',
              data: values,
              backgroundColor: 'rgba(79, 70, 229, 0.78)',
              borderRadius: 6,
              datalabels: {{
                anchor: 'end',
                align: 'top',
                offset: 2,
                font: {{ size: 10, weight: '600' }},
                formatter: v => fmtVND(v),
              }},
            }}
          ]
        }},
        options: {{
          responsive: true,
          maintainAspectRatio: false,
          layout: {{ padding: {{ top: 22 }} }},
          plugins: {{
            tooltip: {{
              callbacks: {{ label: ctx => `${{ctx.dataset.label}}: ${{fmtVND(ctx.raw)}}` }}
            }}
          }},
          scales: {{
            y: {{ ticks: {{ callback: v => fmtVND(v) }} }}
          }}
        }}
      }});
    }}

    // 2. Marketplace Share Chart
    let mktMode = 'both';
    function renderMarketplaceChart() {{
      if (charts.mkt) charts.mkt.destroy();
      const mkts = DATA.marketplace.lst_marketplace || [];
      const labels = mkts.map(m => m.name);
      const revPct = mkts.map(m => +((m.ratio_revenue || 0) * 100).toFixed(2));
      const salePct = mkts.map(m => +((m.ratio_sale || 0) * 100).toFixed(2));

      if (mktMode === 'pie') {{
        charts.mkt = new Chart(document.getElementById('marketplaceChart'), {{
          type: 'doughnut',
          data: {{
            labels,
            datasets: [{{
              label: 'Tỉ trọng doanh số (%)',
              data: revPct,
              backgroundColor: labels.map((l, i) => PLATFORM_COLORS[l] || COLORS[i % COLORS.length]),
            }}]
          }},
          options: {{
            responsive: true,
            maintainAspectRatio: false,
            plugins: {{
              datalabels: {{
                color: '#fff',
                font: {{ size: 11, weight: '700' }},
                display: ctx => ctx.dataset.data[ctx.dataIndex] >= 3,
                formatter: v => v + '%',
              }},
              tooltip: {{ callbacks: {{ label: ctx => `${{ctx.label}}: ${{ctx.raw}}%` }} }}
            }}
          }}
        }});
      }} else {{
        charts.mkt = new Chart(document.getElementById('marketplaceChart'), {{
          type: 'bar',
          data: {{
            labels,
            datasets: [
              {{ label: 'Tỉ trọng Doanh số (%)', data: revPct, backgroundColor: '#4f46e5', borderRadius: 6 }},
              {{ label: 'Tỉ trọng Sản lượng (%)', data: salePct, backgroundColor: '#10b981', borderRadius: 6 }}
            ]
          }},
          options: {{
            responsive: true,
            maintainAspectRatio: false,
            layout: {{ padding: {{ top: 20 }} }},
            scales: {{ y: {{ max: 110, ticks: {{ callback: v => v <= 100 ? v + '%' : '' }} }} }},
            plugins: {{
              datalabels: {{
                anchor: 'end',
                align: 'top',
                font: {{ size: 10, weight: '600' }},
                formatter: v => v + '%',
              }},
              tooltip: {{ callbacks: {{ label: ctx => `${{ctx.dataset.label}}: ${{ctx.raw}}%` }} }}
            }}
          }}
        }});
      }}
    }}

    document.querySelectorAll('[data-mkt-mode]').forEach(btn => {{
      btn.addEventListener('click', () => {{
        document.querySelectorAll('[data-mkt-mode]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        mktMode = btn.dataset.mktMode;
        renderMarketplaceChart();
      }});
    }});

    // 3. Price Range Chart
    function renderPriceRangeChart() {{
      const prs = DATA.price_range.lst_price_range || [];
      const labels = prs.map(p => {{
        if (p.begin == null && p.end != null) return `< ${{fmtVND(p.end)}}`;
        if (p.begin != null && p.end == null) return `> ${{fmtVND(p.begin)}}`;
        return `${{fmtVND(p.begin)}} - ${{fmtVND(p.end)}}`;
      }});
      const values = prs.map(p => p.revenue || 0);
      charts.priceRange = new Chart(document.getElementById('priceRangeChart'), {{
        type: 'bar',
        data: {{
          labels,
          datasets: [{{
            label: 'Doanh số theo phân khúc',
            data: values,
            backgroundColor: '#f59e0b',
            borderRadius: 6,
          }}]
        }},
        options: {{
          responsive: true,
          maintainAspectRatio: false,
          layout: {{ padding: {{ top: 22 }} }},
          plugins: {{
            datalabels: {{
              anchor: 'end',
              align: 'top',
              font: {{ size: 11, weight: '600' }},
              formatter: v => fmtVND(v),
            }},
            tooltip: {{ callbacks: {{ label: ctx => `Doanh số: ${{fmtVND(ctx.raw)}}` }} }}
          }},
          scales: {{ y: {{ ticks: {{ callback: v => fmtVND(v) }} }} }}
        }}
      }});
    }}

    // 4. Shop Type Doughnut Chart (Mall vs Shop thường)
    function renderShopTypeChart() {{
      const sr = DATA.shop.ratio || {{}};
      const mallPct = +(((sr.mall?.ratio_revenue || 0) * 100).toFixed(1));
      const normalPct = +(((sr.normal?.ratio_revenue || 0) * 100).toFixed(1));
      const mallCount = sr.mall?.shop ?? 0;
      const normalCount = sr.normal?.shop ?? 0;
      document.getElementById('shopTypeSubtitle').textContent =
        `Shop Mall (${{mallCount}} shop) vs Shop thường (${{normalCount}} shop)`;

      charts.shopType = new Chart(document.getElementById('shopTypeChart'), {{
        type: 'doughnut',
        data: {{
          labels: ['Shop Mall', 'Shop thường'],
          datasets: [{{
            data: [mallPct, normalPct],
            backgroundColor: ['#4f46e5', '#94a3b8'],
            borderColor: '#ffffff',
            borderWidth: 2,
          }}]
        }},
        options: {{
          responsive: true,
          maintainAspectRatio: false,
          cutout: '55%',
          plugins: {{
            legend: {{ position: 'bottom' }},
            datalabels: {{
              color: '#ffffff',
              font: {{ size: 12, weight: '700' }},
              display: ctx => ctx.dataset.data[ctx.dataIndex] >= 3,
              formatter: v => v.toString().replace('.', ',') + '%',
            }},
            tooltip: {{
              callbacks: {{
                label: ctx => `${{ctx.label}}: ${{ctx.raw.toString().replace('.', ',')}}%`
              }}
            }}
          }}
        }}
      }});
    }}

    // 4b. Top 10 Brand Structure Doughnut Charts with Callout Leader Lines
    const BRAND_PIE_COLORS = [
      '#8b5cf6', '#f97316', '#ef4444', '#3b82f6', '#1e1b4b',
      '#ea580c', '#0284c7', '#14b8a6', '#a3c47c', '#facc15'
    ];

    const calloutLabelsPlugin = {{
      id: 'calloutLabels',
      afterDatasetsDraw(chart) {{
        if (!chart.config.options.plugins?.calloutLabels?.enabled) return;
        const {{ ctx, chartArea }} = chart;
        const meta = chart.getDatasetMeta(0);
        if (!meta || !meta.data || !meta.data.length) return;

        const dataset = chart.data.datasets[0];
        const labels = chart.data.labels || [];
        const colors = dataset.backgroundColor || [];
        const items = [];

        meta.data.forEach((arc, idx) => {{
          const val = dataset.data[idx];
          if (val == null || val <= 0) return;
          const angle = (arc.startAngle + arc.endAngle) / 2;
          const isRight = Math.cos(angle) >= 0;
          const r = arc.outerRadius;
          const sx = arc.x + Math.cos(angle) * r;
          const sy = arc.y + Math.sin(angle) * r;
          const mx = arc.x + Math.cos(angle) * (r + 16);
          const my = arc.y + Math.sin(angle) * (r + 16);
          items.push({{
            idx,
            label: labels[idx] || '',
            pctText: val.toFixed(1).replace('.', ',') + '%',
            color: colors[idx] || '#4f46e5',
            isRight,
            sx, sy, mx, my,
            y: my,
            arcX: arc.x,
            r,
          }});
        }});

        // Resolve vertical overlaps separately for left & right sides
        const minGap = 16;
        ['right', 'left'].forEach(side => {{
          const group = items
            .filter(it => (side === 'right' ? it.isRight : !it.isRight))
            .sort((a, b) => a.y - b.y);
          for (let i = 1; i < group.length; i++) {{
            if (group[i].y - group[i - 1].y < minGap) {{
              group[i].y = group[i - 1].y + minGap;
            }}
          }}
          const maxBottom = chartArea.bottom - 6;
          if (group.length && group[group.length - 1].y > maxBottom) {{
            group[group.length - 1].y = maxBottom;
            for (let i = group.length - 2; i >= 0; i--) {{
              if (group[i + 1].y - group[i].y < minGap) {{
                group[i].y = group[i + 1].y - minGap;
              }}
            }}
          }}
        }});

        ctx.save();
        ctx.font = '600 11.5px Inter, Segoe UI, sans-serif';
        ctx.textBaseline = 'middle';

        items.forEach(it => {{
          const ex = it.isRight ? it.arcX + it.r + 34 : it.arcX - it.r - 34;
          const ey = it.y;

          // Leader line
          ctx.beginPath();
          ctx.moveTo(it.sx, it.sy);
          ctx.lineTo(it.mx, ey);
          ctx.lineTo(ex, ey);
          ctx.strokeStyle = it.color;
          ctx.lineWidth = 1.2;
          ctx.stroke();

          // Text: "<brand>: <pct>%"
          const namePart = `${{it.label}}: `;
          const pctPart = it.pctText;
          const textX = it.isRight ? ex + 5 : ex - 5;

          if (it.isRight) {{
            ctx.textAlign = 'left';
            ctx.fillStyle = '#0f172a';
            ctx.fillText(namePart, textX, ey);
            const nameW = ctx.measureText(namePart).width;
            ctx.fillStyle = it.color;
            ctx.fillText(pctPart, textX + nameW, ey);
          }} else {{
            ctx.textAlign = 'right';
            ctx.fillStyle = it.color;
            ctx.fillText(pctPart, textX, ey);
            const pctW = ctx.measureText(pctPart).width;
            ctx.fillStyle = '#0f172a';
            ctx.fillText(namePart, textX - pctW, ey);
          }}
        }});
        ctx.restore();
      }}
    }};

    function renderBrandStructurePies() {{
      const revList = (DATA.brand.lst_top_brand_revenue || []).slice(0, 10);
      const saleList = (DATA.brand.lst_top_brand_sale || []).slice(0, 10);

      const makePie = (canvasId, items, ratioKey) => new Chart(document.getElementById(canvasId), {{
        type: 'doughnut',
        data: {{
          labels: items.map(b => b.name || 'No Brand'),
          datasets: [{{
            data: items.map(b => +(((b[ratioKey] || 0) * 100).toFixed(2))),
            backgroundColor: items.map((_, i) => BRAND_PIE_COLORS[i % BRAND_PIE_COLORS.length]),
            borderColor: '#ffffff',
            borderWidth: 2,
          }}]
        }},
        plugins: [calloutLabelsPlugin],
        options: {{
          responsive: true,
          maintainAspectRatio: false,
          cutout: '52%',
          layout: {{ padding: {{ top: 28, bottom: 28, left: 120, right: 120 }} }},
          plugins: {{
            legend: {{ display: false }},
            datalabels: {{ display: false }},
            calloutLabels: {{ enabled: true }},
            tooltip: {{
              callbacks: {{
                label: ctx => `${{ctx.label}}: ${{ctx.raw.toFixed(1).replace('.', ',')}}%`
              }}
            }}
          }}
        }}
      }});

      charts.brandRevPie = makePie('brandRevPieChart', revList, 'ratio_revenue');
      charts.brandSalePie = makePie('brandSalePieChart', saleList, 'ratio_sale');
    }}

    // Populate platform filters
    function populatePlatformSelect(selectEl, items) {{
      const pids = [...new Set((items || []).map(x => x.platform_id).filter(Boolean))];
      pids.forEach(pid => {{
        const opt = document.createElement('option');
        opt.value = String(pid);
        opt.textContent = platformName(pid);
        selectEl.appendChild(opt);
      }});
    }}

    // 5. Top Brands Chart
    let brandMetric = 'revenue';
    const brandFilter = document.getElementById('brandPlatformFilter');
    populatePlatformSelect(brandFilter, DATA.marketplace.lst_top_brand_revenue_by_platform);

    function renderTopBrandChart() {{
      if (charts.brand) charts.brand.destroy();
      const raw = brandMetric === 'revenue'
        ? (DATA.marketplace.lst_top_brand_revenue_by_platform || [])
        : (DATA.marketplace.lst_top_brand_order_by_platform || []);
      const pf = brandFilter.value;
      const filtered = raw.filter(x => pf === 'all' || String(x.platform_id) === pf).slice(0, 12);
      const labels = filtered.map(x => `${{x.brand || 'No Brand'}} (${{platformName(x.platform_id)}})`);
      const values = filtered.map(x => x.total || 0);

      charts.brand = new Chart(document.getElementById('topBrandChart'), {{
        type: 'bar',
        data: {{
          labels,
          datasets: [{{
            label: brandMetric === 'revenue' ? 'Doanh số' : 'Sản lượng',
            data: values,
            backgroundColor: '#4f46e5',
            borderRadius: 5,
          }}]
        }},
        options: {{
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          layout: {{ padding: {{ right: 64 }} }},
          plugins: {{
            legend: {{ display: false }},
            datalabels: {{
              anchor: 'end',
              align: 'right',
              offset: 4,
              font: {{ size: 10, weight: '600' }},
              formatter: v => brandMetric === 'revenue' ? fmtVND(v) : fmtNum(v),
            }},
            tooltip: {{
              callbacks: {{
                label: ctx => brandMetric === 'revenue' ? fmtVND(ctx.raw) : `${{fmtNum(ctx.raw)}} sp`
              }}
            }}
          }},
          scales: {{
            x: {{ ticks: {{ callback: v => brandMetric === 'revenue' ? fmtVND(v) : fmtNum(v) }} }}
          }}
        }}
      }});
    }}

    brandFilter.addEventListener('change', renderTopBrandChart);
    document.querySelectorAll('[data-brand-metric]').forEach(btn => {{
      btn.addEventListener('click', () => {{
        document.querySelectorAll('[data-brand-metric]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        brandMetric = btn.dataset.brandMetric;
        renderTopBrandChart();
      }});
    }});

    // 6. Top Shops Chart
    let shopMetric = 'revenue';
    const shopFilter = document.getElementById('shopPlatformFilter');
    populatePlatformSelect(shopFilter, DATA.marketplace.lst_top_shop_revenue_by_platform);

    function renderTopShopChart() {{
      if (charts.shop) charts.shop.destroy();
      const raw = shopMetric === 'revenue'
        ? (DATA.marketplace.lst_top_shop_revenue_by_platform || [])
        : (DATA.marketplace.lst_top_shop_order_by_platform || []);
      const pf = shopFilter.value;
      const filtered = raw.filter(x => pf === 'all' || String(x.platform_id) === pf).slice(0, 12);
      const labels = filtered.map(x => `${{x.shop_name || 'Shop'}} (${{platformName(x.platform_id)}})`);
      const values = filtered.map(x => x.total || 0);

      charts.shop = new Chart(document.getElementById('topShopChart'), {{
        type: 'bar',
        data: {{
          labels,
          datasets: [{{
            label: shopMetric === 'revenue' ? 'Doanh số' : 'Sản lượng',
            data: values,
            backgroundColor: '#10b981',
            borderRadius: 5,
          }}]
        }},
        options: {{
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          layout: {{ padding: {{ right: 64 }} }},
          plugins: {{
            legend: {{ display: false }},
            datalabels: {{
              anchor: 'end',
              align: 'right',
              offset: 4,
              font: {{ size: 10, weight: '600' }},
              formatter: v => shopMetric === 'revenue' ? fmtVND(v) : fmtNum(v),
            }},
            tooltip: {{
              callbacks: {{
                label: ctx => shopMetric === 'revenue' ? fmtVND(ctx.raw) : `${{fmtNum(ctx.raw)}} sp`
              }}
            }}
          }},
          scales: {{
            x: {{ ticks: {{ callback: v => shopMetric === 'revenue' ? fmtVND(v) : fmtNum(v) }} }}
          }}
        }}
      }});
    }}

    shopFilter.addEventListener('change', renderTopShopChart);
    document.querySelectorAll('[data-shop-metric]').forEach(btn => {{
      btn.addEventListener('click', () => {{
        document.querySelectorAll('[data-shop-metric]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        shopMetric = btn.dataset.shopMetric;
        renderTopShopChart();
      }});
    }});

    // 7. Growth / Trend Section
    let growthKey = 'by_revenue';
    function renderGrowth() {{
      const items = (DATA.product_growth && DATA.product_growth[growthKey]) || [];
      if (charts.growth) charts.growth.destroy();

      const labels = items.map(p => (p.product_name || '').trim().slice(0, 32) + '...');
      const growthVals = items.map(p => p.revenue_growth_90d != null ? +(p.revenue_growth_90d * 100).toFixed(1) : 0);

      charts.growth = new Chart(document.getElementById('growthChart'), {{
        type: 'bar',
        data: {{
          labels,
          datasets: [{{
            label: 'Tăng trưởng doanh số 90 ngày (%)',
            data: growthVals,
            backgroundColor: growthVals.map(v => v >= 0 ? 'rgba(16, 185, 129, 0.85)' : 'rgba(239, 68, 68, 0.85)'),
            borderRadius: 6
          }}]
        }},
        options: {{
          responsive: true,
          maintainAspectRatio: false,
          layout: {{ padding: {{ top: 22, bottom: 16 }} }},
          plugins: {{
            datalabels: {{
              anchor: ctx => ctx.raw >= 0 ? 'end' : 'start',
              align: ctx => ctx.raw >= 0 ? 'top' : 'bottom',
              font: {{ size: 10, weight: '600' }},
              formatter: v => v + '%',
            }},
            tooltip: {{ callbacks: {{ label: ctx => `Tăng trưởng: ${{ctx.raw}}%` }} }}
          }},
          scales: {{
            y: {{ ticks: {{ callback: v => v + '%' }} }}
          }}
        }}
      }});

      document.getElementById('growthTableBody').innerHTML = items.map((p, idx) => {{
        const g = p.revenue_growth_90d;
        const gText = g != null ? `${{(g * 100).toFixed(1)}}%` : '—';
        const gClass = g == null ? '' : (g >= 0 ? 'growth-pos' : 'growth-neg');
        return `
          <tr>
            <td>${{idx + 1}}</td>
            <td>
              <div class="prod-cell">
                <img class="prod-thumb" src="${{p.url_thumbnail || ''}}" alt="" onerror="this.style.display='none'" />
                <div class="prod-name" title="${{(p.product_name || '').replace(/"/g, '&quot;')}}">${{p.product_name || '—'}}</div>
              </div>
            </td>
            <td><span class="pill">${{p.brand || 'No Brand'}}</span></td>
            <td>${{p.shop_platform_name || '—'}}</td>
            <td class="num">${{fmtVND(p.price)}}</td>
            <td class="num"><strong>${{fmtVND(p.revenue)}}</strong></td>
            <td class="num">${{fmtNum(p.order_count)}}</td>
            <td class="num ${{gClass}}">${{gText}}</td>
          </tr>
        `;
      }}).join('');
    }}

    document.querySelectorAll('#growthTabs [data-growth-key]').forEach(btn => {{
      btn.addEventListener('click', () => {{
        document.querySelectorAll('#growthTabs [data-growth-key]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        growthKey = btn.dataset.growthKey;
        renderGrowth();
      }});
    }});

    // 8. Top Selling Products Table
    const searchInput = document.getElementById('productSearch');
    const sortSelect = document.getElementById('productSort');

    function renderProductsTable() {{
      const q = (searchInput.value || '').trim().toLowerCase();
      const sortBy = sortSelect.value;
      let items = [...(DATA.product.lst_product_revenue_30d || [])];

      if (q) {{
        items = items.filter(p =>
          (p.product_name || '').toLowerCase().includes(q) ||
          (p.brand || '').toLowerCase().includes(q) ||
          (p.shop_platform_name || '').toLowerCase().includes(q)
        );
      }}

      items.sort((a, b) => {{
        if (sortBy === 'order_count') return (b.order_count || 0) - (a.order_count || 0);
        if (sortBy === 'price_desc') return (b.price || 0) - (a.price || 0);
        if (sortBy === 'price_asc') return (a.price || 0) - (b.price || 0);
        return (b.revenue || 0) - (a.revenue || 0);
      }});

      document.getElementById('productTableBody').innerHTML = items.map((p, idx) => `
        <tr>
          <td>${{idx + 1}}</td>
          <td>
            <div class="prod-cell">
              <img class="prod-thumb" src="${{p.url_thumbnail || ''}}" alt="" onerror="this.style.display='none'" />
              <div class="prod-name" title="${{(p.product_name || '').replace(/"/g, '&quot;')}}">${{p.product_name || '—'}}</div>
            </div>
          </td>
          <td><span class="pill">${{p.brand || 'No Brand'}}</span></td>
          <td>${{p.shop_platform_name || '—'}}</td>
          <td class="num">${{fmtVND(p.price)}}</td>
          <td class="num"><strong>${{fmtVND(p.revenue)}}</strong></td>
          <td class="num">${{fmtNum(p.order_count)}}</td>
          <td class="num">${{p.rating_avg ? p.rating_avg.toFixed(1) + ' ★ (' + (p.rating_count || 0) + ')' : '—'}}</td>
        </tr>
      `).join('');
    }}

    searchInput.addEventListener('input', renderProductsTable);
    sortSelect.addEventListener('change', renderProductsTable);

    // Single-page high-res PDF download
    document.getElementById('downloadPdfBtn').addEventListener('click', async () => {{
      const btn = document.getElementById('downloadPdfBtn');
      const originalText = btn.textContent;
      btn.textContent = 'Đang xuất PDF...';
      btn.disabled = true;

      const container = document.querySelector('.container');
      const hiddenEls = document.querySelectorAll('.no-print');
      const tableWraps = document.querySelectorAll('.table-wrap');
      const savedMaxHeights = [];

      try {{
        hiddenEls.forEach(el => {{ el.style.visibility = 'hidden'; }});
        tableWraps.forEach(tw => {{
          savedMaxHeights.push(tw.style.maxHeight);
          tw.style.maxHeight = 'none';
        }});

        const canvas = await html2canvas(container, {{
          scale: 2,
          useCORS: true,
          backgroundColor: '#f4f6fb',
          logging: false,
        }});

        const imgData = canvas.toDataURL('image/png');
        const {{ jsPDF }} = window.jspdf;
        const pdfWidth = canvas.width / 2;
        const pdfHeight = canvas.height / 2;

        const pdf = new jsPDF({{
          orientation: pdfWidth >= pdfHeight ? 'landscape' : 'portrait',
          unit: 'px',
          format: [pdfWidth, pdfHeight],
          compress: true,
        }});

        pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
        pdf.save(`${{DATA.meta.slug || 'metric'}}-dashboard.pdf`);
      }} catch (err) {{
        console.error('Export PDF failed:', err);
        alert('Không thể xuất PDF: ' + err.message);
      }} finally {{
        hiddenEls.forEach(el => {{ el.style.visibility = ''; }});
        tableWraps.forEach((tw, i) => {{ tw.style.maxHeight = savedMaxHeights[i]; }});
        btn.textContent = originalText;
        btn.disabled = false;
      }}
    }});

    // Initial render
    renderMonthlyChart();
    renderMarketplaceChart();
    renderPriceRangeChart();
    renderShopTypeChart();
    renderBrandStructurePies();
    renderTopBrandChart();
    renderTopShopChart();
    renderGrowth();
    renderProductsTable();
  </script>
</body>
</html>
"""


def export_dashboard(payload: dict[str, Any], output_path: Path, slug: str = "report") -> Path:
    """Write the interactive HTML dashboard to `output_path`."""
    html = generate_dashboard_html(payload, slug=slug)
    output_path.write_text(html, encoding="utf-8")
    return output_path
