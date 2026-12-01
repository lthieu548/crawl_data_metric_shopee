"""
Metric.vn eReport Exporter
--------------------------
Paste a Metric web link (e.g. https://metric.vn/ereport/dem-lo-xo-tui-cuon)
or API URL, extract the `detail_v2?slug=...` Request URL, fetch the JSON data,
and export all 12 sheets matching the sample Excel format (`mayhutsua-metric-2025.xlsx`).
"""

import argparse
import json
import sys
import webbrowser
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlencode, urlparse

import pandas as pd
import requests

from metric_dashboard import export_dashboard

API_BASE = "https://api-ereport.metric.vn/api/report/detail_v2"
DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/plain, */*",
    "Origin": "https://metric.vn",
    "Referer": "https://metric.vn/",
}

PRICE_RANGE_BASE_COLS = ["begin", "end", "ratio_revenue", "revenue"]

SHEET_SCHEMAS: dict[str, list[str]] = {
    "All_MonthlyRevenue": ["begin", "end", "begin_ts", "revenue", "end_ts", "score"],
    "All_Marketplace": ["platform_id", "name", "ratio_revenue", "ratio_sale"],
    "All_BrandSale": ["platform_id", "brand", "total"],
    "All_BrandNoOrder": ["platform_id", "brand", "total"],
    "All_ShopRevenue": ["platform_id", "shop_base_id", "shop_name", "total"],
    "All_ShopNoOrder": ["platform_id", "shop_base_id", "shop_name", "total"],
    "All_PriceRange": PRICE_RANGE_BASE_COLS,
    "All_PriceRange_lst_platform": PRICE_RANGE_BASE_COLS
    + [
        "lst_platform_platform_id",
        "lst_platform_name",
        "lst_platform_ratio_revenue",
        "lst_platform_ratio_sale",
    ],
    "All_PriceRange_lst_top_brand_re": PRICE_RANGE_BASE_COLS
    + [
        "lst_top_brand_revenue_name",
        "lst_top_brand_revenue_shop",
        "lst_top_brand_revenue_product",
        "lst_top_brand_revenue_brand",
        "lst_top_brand_revenue_ratio_revenue",
        "lst_top_brand_revenue_ratio_sale",
        "lst_top_brand_revenue_lst_price_range",
    ],
    "All_PriceRange_lst_top_brand_or": PRICE_RANGE_BASE_COLS
    + [
        "lst_top_brand_order_name",
        "lst_top_brand_order_shop",
        "lst_top_brand_order_product",
        "lst_top_brand_order_brand",
        "lst_top_brand_order_ratio_revenue",
        "lst_top_brand_order_ratio_sale",
        "lst_top_brand_order_lst_price_range",
    ],
    "All_PriceRange_lst_top_shop_rev": PRICE_RANGE_BASE_COLS
    + [
        "lst_top_shop_revenue_name",
        "lst_top_shop_revenue_platform_id",
        "lst_top_shop_revenue_shop_base_id",
        "lst_top_shop_revenue_url_image",
        "lst_top_shop_revenue_url_shop",
        "lst_top_shop_revenue_official_type",
        "lst_top_shop_revenue_shop",
        "lst_top_shop_revenue_product",
        "lst_top_shop_revenue_sale",
        "lst_top_shop_revenue_ratio_revenue",
        "lst_top_shop_revenue_lst_price_range",
    ],
    "All_PriceRange_lst_top_shop_ord": PRICE_RANGE_BASE_COLS
    + [
        "lst_top_shop_order_name",
        "lst_top_shop_order_platform_id",
        "lst_top_shop_order_shop_base_id",
        "lst_top_shop_order_url_image",
        "lst_top_shop_order_url_shop",
        "lst_top_shop_order_official_type",
        "lst_top_shop_order_shop",
        "lst_top_shop_order_product",
        "lst_top_shop_order_sale",
        "lst_top_shop_order_ratio_revenue",
        "lst_top_shop_order_lst_price_range",
    ],
}


COMMON_SLUG_PREFIXES = (
    "xu-huong-",
    "bao-cao-",
    "thi-truong-",
    "phan-tich-",
    "nganh-hang-",
)


def build_detail_v2_url(slug: str) -> str:
    """Build the detail_v2 Request URL from a report slug."""
    params = {
        "slug": slug,
        "remaining_quota_metric": 0,
        "roles": "undefined",
        "is_preview_only": "true",
    }
    return f"{API_BASE}?{urlencode(params)}"


def _candidate_slugs(raw_slug: str) -> list[str]:
    """Return candidate API slugs, stripping common Metric web route prefixes if present."""
    candidates = [raw_slug]
    for prefix in COMMON_SLUG_PREFIXES:
        if raw_slug.startswith(prefix):
            stripped = raw_slug[len(prefix) :]
            if stripped and stripped not in candidates:
                candidates.append(stripped)
    return candidates


def extract_request_url_via_browser(web_url: str, timeout_ms: int = 20000) -> str | None:
    """
    Optional: Open the web URL in headless Chromium (Playwright) and intercept
    the Fetch/XHR request containing `detail_v2?slug=`.
    """
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return None

    captured_url: str | None = None
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page()

        def handle_request(request):
            nonlocal captured_url
            if "detail_v2?slug=" in request.url and captured_url is None:
                captured_url = request.url

        page.on("request", handle_request)
        try:
            page.goto(web_url, wait_until="networkidle", timeout=timeout_ms)
        except Exception:
            pass
        finally:
            browser.close()

    return captured_url


def resolve_and_fetch(
    user_input: str, use_browser: bool = False, cookie: str | None = None
) -> tuple[str, str, dict[str, Any]]:
    """
    Resolve a Metric web link, API URL, or raw slug into `(request_url, slug, payload)`.
    If the initial candidate slug returns an HTTP error (e.g. 500 on `xu-huong-...` web routes),
    automatically tries stripped slug candidates and/or browser XHR interception.
    """
    raw = user_input.strip()
    if not raw:
        raise ValueError("Input URL/slug cannot be empty.")

    # Case 1: User already pasted the API Request URL
    if "api-ereport.metric.vn/api/report/detail_v2" in raw:
        parsed = urlparse(raw)
        qs = parse_qs(parsed.query)
        slug = qs.get("slug", ["report"])[0]
        return raw, slug, fetch_report(raw, cookie=cookie)

    # Case 2: Raw slug (no scheme / slash)
    if "://" not in raw and "/" not in raw:
        candidates = _candidate_slugs(raw)
        last_exc: Exception | None = None
        for cand in candidates:
            req_url = build_detail_v2_url(cand)
            try:
                return req_url, cand, fetch_report(req_url, cookie=cookie)
            except requests.RequestException as exc:
                last_exc = exc
        raise last_exc  # type: ignore[misc]

    # Case 3: Web URL (e.g. https://metric.vn/ereport/xu-huong-dem-lo-xo-tui-cuon?srsltid=...)
    if use_browser:
        captured = extract_request_url_via_browser(raw)
        if captured:
            qs = parse_qs(urlparse(captured).query)
            slug = qs.get("slug", ["report"])[0]
            return captured, slug, fetch_report(captured, cookie=cookie)

    parsed = urlparse(raw)
    qs = parse_qs(parsed.query)
    if "slug" in qs and qs["slug"]:
        slug = qs["slug"][0]
        req_url = build_detail_v2_url(slug)
        return req_url, slug, fetch_report(req_url, cookie=cookie)

    path_parts = [p for p in parsed.path.split("/") if p]
    if not path_parts:
        raise ValueError(f"Could not extract slug from URL: {raw}")

    raw_slug = path_parts[-1]
    last_exc = None
    for cand in _candidate_slugs(raw_slug):
        req_url = build_detail_v2_url(cand)
        try:
            return req_url, cand, fetch_report(req_url, cookie=cookie)
        except requests.RequestException as exc:
            last_exc = exc

    # Fallback: try Playwright XHR interception if installed
    captured = extract_request_url_via_browser(raw)
    if captured:
        qs = parse_qs(urlparse(captured).query)
        slug = qs.get("slug", ["report"])[0]
        return captured, slug, fetch_report(captured, cookie=cookie)

    raise last_exc  # type: ignore[misc]


def _normalize_cell(val: Any) -> Any:
    """Convert non-scalar values (dict/list) so openpyxl can write them cleanly."""
    if isinstance(val, (dict, list)):
        return json.dumps(val, ensure_ascii=False) if val else None
    return val


def _records_to_df(records: list[dict[str, Any]] | None, columns: list[str]) -> pd.DataFrame:
    """Build a DataFrame with exact column order, even when records are empty."""
    if not records:
        return pd.DataFrame(columns=columns)
    rows = [{col: _normalize_cell(item.get(col)) for col in columns} for item in records]
    return pd.DataFrame(rows, columns=columns)


def _explode_price_range(
    price_ranges: list[dict[str, Any]] | None,
    nested_key: str,
    prefix: str,
    columns: list[str],
) -> pd.DataFrame:
    """Explode a nested list inside each price_range item into flat rows."""
    if not price_ranges:
        return pd.DataFrame(columns=columns)

    rows: list[dict[str, Any]] = []
    for pr in price_ranges:
        base_vals = {col: pr.get(col) for col in PRICE_RANGE_BASE_COLS}
        nested_items = pr.get(nested_key) or []
        for item in nested_items:
            row = dict(base_vals)
            for k, v in item.items():
                row[f"{prefix}{k}"] = _normalize_cell(v)
            rows.append({col: row.get(col) for col in columns})

    if not rows:
        return pd.DataFrame(columns=columns)
    return pd.DataFrame(rows, columns=columns)


def build_sheets(payload: dict[str, Any]) -> dict[str, pd.DataFrame]:
    """Transform `detail_v2` JSON response into the 12 DataFrames matching the sample xlsx."""
    da = payload.get("data_analytic") or {}
    by_overview = da.get("by_overview") or {}
    by_marketplace = da.get("by_marketplace") or {}
    by_price_range = da.get("by_price_range") or {}
    price_ranges = by_price_range.get("lst_price_range") or []

    return {
        "All_MonthlyRevenue": _records_to_df(
            by_overview.get("lst_revenue_sale_monthly"),
            SHEET_SCHEMAS["All_MonthlyRevenue"],
        ),
        "All_Marketplace": _records_to_df(
            by_marketplace.get("lst_marketplace"),
            SHEET_SCHEMAS["All_Marketplace"],
        ),
        "All_BrandSale": _records_to_df(
            by_marketplace.get("lst_top_brand_revenue_by_platform"),
            SHEET_SCHEMAS["All_BrandSale"],
        ),
        "All_BrandNoOrder": _records_to_df(
            by_marketplace.get("lst_top_brand_order_by_platform"),
            SHEET_SCHEMAS["All_BrandNoOrder"],
        ),
        "All_ShopRevenue": _records_to_df(
            by_marketplace.get("lst_top_shop_revenue_by_platform"),
            SHEET_SCHEMAS["All_ShopRevenue"],
        ),
        "All_ShopNoOrder": _records_to_df(
            by_marketplace.get("lst_top_shop_order_by_platform"),
            SHEET_SCHEMAS["All_ShopNoOrder"],
        ),
        "All_PriceRange": _records_to_df(
            price_ranges,
            SHEET_SCHEMAS["All_PriceRange"],
        ),
        "All_PriceRange_lst_platform": _explode_price_range(
            price_ranges,
            "lst_platform",
            "lst_platform_",
            SHEET_SCHEMAS["All_PriceRange_lst_platform"],
        ),
        "All_PriceRange_lst_top_brand_re": _explode_price_range(
            price_ranges,
            "lst_top_brand_revenue",
            "lst_top_brand_revenue_",
            SHEET_SCHEMAS["All_PriceRange_lst_top_brand_re"],
        ),
        "All_PriceRange_lst_top_brand_or": _explode_price_range(
            price_ranges,
            "lst_top_brand_order",
            "lst_top_brand_order_",
            SHEET_SCHEMAS["All_PriceRange_lst_top_brand_or"],
        ),
        "All_PriceRange_lst_top_shop_rev": _explode_price_range(
            price_ranges,
            "lst_top_shop_revenue",
            "lst_top_shop_revenue_",
            SHEET_SCHEMAS["All_PriceRange_lst_top_shop_rev"],
        ),
        "All_PriceRange_lst_top_shop_ord": _explode_price_range(
            price_ranges,
            "lst_top_shop_order",
            "lst_top_shop_order_",
            SHEET_SCHEMAS["All_PriceRange_lst_top_shop_ord"],
        ),
    }


def fetch_report(request_url: str, cookie: str | None = None) -> dict[str, Any]:
    """Fetch JSON payload from the `detail_v2` Request URL."""
    headers = dict(DEFAULT_HEADERS)
    if cookie:
        headers["Cookie"] = cookie
    resp = requests.get(request_url, headers=headers, timeout=30)
    resp.raise_for_status()
    return resp.json()


def export_excel(sheets: dict[str, pd.DataFrame], output_path: Path) -> None:
    """Write all sheets to an `.xlsx` file."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with pd.ExcelWriter(output_path, engine="openpyxl") as writer:
        for sheet_name, df in sheets.items():
            df.to_excel(writer, sheet_name=sheet_name, index=False)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Extract Metric detail_v2 Request URL from a web link and export to Excel."
    )
    parser.add_argument(
        "url",
        nargs="?",
        help="Metric web URL (e.g. https://metric.vn/ereport/dem-lo-xo-tui-cuon), API URL, or slug",
    )
    parser.add_argument("-o", "--output", help="Output .xlsx file path")
    parser.add_argument(
        "--dashboard-out",
        help="Output .html dashboard file path (default: <slug>-dashboard.html)",
    )
    parser.add_argument(
        "--no-dashboard",
        action="store_true",
        help="Skip generating the interactive HTML dashboard",
    )
    parser.add_argument(
        "--open",
        action="store_true",
        help="Automatically open the generated dashboard in the default web browser",
    )
    parser.add_argument(
        "--browser",
        action="store_true",
        help="Use Playwright headless browser to intercept Fetch/XHR detail_v2?slug= request",
    )
    parser.add_argument("--cookie", help="Optional Cookie header for authenticated requests")
    args = parser.parse_args()

    user_input = args.url or input("Paste Metric web link (hoặc slug): ").strip()
    try:
        request_url, slug, payload = resolve_and_fetch(
            user_input, use_browser=args.browser, cookie=args.cookie
        )
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    except requests.RequestException as exc:
        print(f"Failed to fetch API data: {exc}", file=sys.stderr)
        return 1

    print(f"Extracted Request URL:\n{request_url}\n")

    if not payload.get("data_analytic"):
        print("Warning: `data_analytic` is empty or missing in API response.", file=sys.stderr)

    sheets = build_sheets(payload)
    if args.output:
        output_path = Path(args.output)
        run_dir = output_path.parent
    else:
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        run_dir = Path("output") / f"{slug}_{timestamp}"
        run_dir.mkdir(parents=True, exist_ok=True)
        output_path = run_dir / f"{slug}-metric.xlsx"

    export_excel(sheets, output_path)

    print(f"Exported Excel: {output_path.resolve()}")
    for name, df in sheets.items():
        print(f"  - {name}: {len(df)} rows")

    if not args.no_dashboard:
        dash_path = (
            Path(args.dashboard_out)
            if args.dashboard_out
            else run_dir / f"{slug}-dashboard.html"
        )
        dash_path.parent.mkdir(parents=True, exist_ok=True)
        export_dashboard(payload, dash_path, slug=slug)
        print(f"\nExported Dashboard: {dash_path.resolve()}")
        if args.open:
            webbrowser.open(dash_path.resolve().as_uri())

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
