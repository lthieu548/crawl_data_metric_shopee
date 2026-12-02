import { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Download,
  Terminal,
  Globe,
  RefreshCw,
  Trash2,
  Eye,
  X,
} from 'lucide-react';
import type {
  CrawlConfig,
  JobState,
  LogEntry,
  ProductDetailResponse,
  ProductRecord,
  QueueItem,
  SearchCardSnapshot,
  StatusSnapshot,
} from './types';

const DEFAULT_CONFIG: CrawlConfig = {
  delayMs: 3000,
  maxRetries: 2,
  crawlVariants: true,
  allowPagination: true,
  saveVariantHtml: true,
};

async function apiPost<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Yêu cầu thất bại');
  }
  return data as T;
}

export default function App() {
  const [snapshot, setSnapshot] = useState<StatusSnapshot>({
    browserOpen: false,
    job: null,
    queue: [],
  });
  const [jobs, setJobs] = useState<JobState[]>([]);
  const [config, setConfig] = useState<CrawlConfig>(DEFAULT_CONFIG);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [profileDir, setProfileDir] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<QueueItem | null>(null);
  const [detailProduct, setDetailProduct] = useState<ProductRecord | null>(null);
  const [detailCard, setDetailCard] = useState<SearchCardSnapshot | null>(null);
  const [detailFound, setDetailFound] = useState<boolean | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailReqId = useRef(0);

  const loadJobs = async () => {
    try {
      const res = await fetch('/api/jobs');
      const data = await res.json();
      setJobs(data.jobs ?? []);
    } catch {
      // Ignore transient load error
    }
  };

  const loadLogs = async (jobId: string) => {
    try {
      const res = await fetch(`/api/jobs/${jobId}/logs?limit=250`);
      const data = await res.json();
      setLogs(data.logs ?? []);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    fetch('/api/status')
      .then((r) => r.json())
      .then((data: StatusSnapshot) => {
        setSnapshot(data);
        if (data.job) {
          setConfig(data.job.config);
          loadLogs(data.job.job_id);
        }
      })
      .catch(() => {});

    loadJobs();

    const es = new EventSource('/api/events');
    es.addEventListener('state', (ev) => {
      const data = JSON.parse((ev as MessageEvent).data) as StatusSnapshot;
      setSnapshot(data);
      loadJobs();
    });
    es.addEventListener('log', (ev) => {
      const payload = JSON.parse((ev as MessageEvent).data) as {
        jobId: string;
        entry: LogEntry;
      };
      setLogs((prev) => [...prev.slice(-249), payload.entry]);
    });

    return () => {
      es.close();
    };
  }, []);

  const handleAction = async (fn: () => Promise<unknown>) => {
    setErrorMsg(null);
    setBusy(true);
    try {
      await fn();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const job = snapshot.job;
  const isRunning = job?.status === 'running';
  const isPaused = job?.status === 'paused' || job?.status === 'waiting_for_user';

  const handleExport = () => {
    if (!job) return;
    window.open(`/api/jobs/${job.job_id}/export`, '_blank');
  };

  const handleSelectJob = async (jobId: string) => {
    if (!jobId) return;
    try {
      const res = await fetch(`/api/jobs/${jobId}`);
      const data = await res.json();
      if (data.job) {
        setSnapshot((prev) => ({
          ...prev,
          job: data.job,
          queue: data.queue ?? [],
        }));
        loadLogs(jobId);
      }
    } catch {
      // Ignore
    }
  };

  const closeDetail = () => {
    detailReqId.current += 1;
    setDetailOpen(false);
    setDetailItem(null);
    setDetailProduct(null);
    setDetailCard(null);
    setDetailFound(null);
    setDetailError(null);
    setDetailLoading(false);
  };

  const openDetail = async (item: QueueItem) => {
    if (!job) return;
    const reqId = ++detailReqId.current;
    setDetailOpen(true);
    setDetailItem(item);
    setDetailProduct(null);
    setDetailCard(item.card ?? null);
    setDetailFound(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const res = await fetch(
        `/api/jobs/${encodeURIComponent(job.job_id)}/products/${encodeURIComponent(item.key)}`,
      );
      const data = (await res.json()) as ProductDetailResponse & { error?: string };
      if (reqId !== detailReqId.current) return;
      if (!res.ok) {
        throw new Error(data.error || 'Không thể tải dữ liệu sản phẩm');
      }
      setDetailFound(Boolean(data.found));
      setDetailProduct(data.detail ?? data.product ?? null);
      setDetailCard(data.card ?? item.card ?? null);
    } catch (err: unknown) {
      if (reqId !== detailReqId.current) return;
      setDetailError(err instanceof Error ? err.message : String(err));
    } finally {
      if (reqId === detailReqId.current) {
        setDetailLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!detailOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDetail();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailOpen]);

  const fmt = (v: unknown) => {
    if (v === null || v === undefined || v === '') return '—';
    if (Array.isArray(v)) return v.length ? v.join(', ') : '—';
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v);
  };
  const fmtPrice = (v: unknown) => (typeof v === 'number' ? `${v.toLocaleString('vi-VN')}₫` : fmt(v));

  const renderCardSection = (card: SearchCardSnapshot | null) => {
    if (!card) {
      return <div className="alert warning">Chưa có dữ liệu ngoài card (search snapshot) cho sản phẩm này.</div>;
    }
    return (
      <div className="detail-section">
        <div className="detail-grid">
          <div className="detail-kv"><span className="k">Tên</span><span className="v">{fmt(card.name)}</span></div>
          <div className="detail-kv"><span className="k">Badge shop</span><span className="v">{fmt(card.shop_type)}</span></div>
          <div className="detail-kv"><span className="k">Giá hiển thị</span><span className="v">{fmtPrice(card.price_after_discount ?? card.price)}</span></div>
          <div className="detail-kv"><span className="k">Giá trước giảm</span><span className="v">{fmtPrice(card.price_before_discount)}</span></div>
          <div className="detail-kv"><span className="k">Giảm %</span><span className="v">{card.discount_percent != null ? `${card.discount_percent}%` : '—'}</span></div>
          <div className="detail-kv"><span className="k">Khoảng giá</span><span className="v">{card.price_min != null || card.price_max != null ? `${fmtPrice(card.price_min)} - ${fmtPrice(card.price_max)}` : '—'}</span></div>
          <div className="detail-kv"><span className="k">Rating</span><span className="v">{fmt(card.rating)}</span></div>
          <div className="detail-kv"><span className="k">Đã bán</span><span className="v">{fmt(card.sold_display)}{card.sold_period ? ` (${card.sold_period})` : ''}</span></div>
          <div className="detail-kv"><span className="k">Vị trí</span><span className="v">{fmt(card.location)}</span></div>
          <div className="detail-kv"><span className="k">Thời gian/ship</span><span className="v">{fmt(card.shipping_time)}</span></div>
          <div className="detail-kv"><span className="k">Tags/badges</span><span className="v">{fmt(card.badges)}</span></div>
          <div className="detail-kv"><span className="k">Nguồn</span><span className="v">page {card.source.page}, pos {card.source.position}</span></div>
        </div>
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: 'pointer', color: '#475569', fontSize: 13 }}>JSON ngoài card</summary>
          <pre className="json-view" style={{ marginTop: 8 }}>{JSON.stringify(card, null, 2)}</pre>
        </details>
      </div>
    );
  };

  return (
    <div className="container">
      <div className="header">
        <h1>
          Shopee Crawler
          <span className={`badge ${snapshot.browserOpen ? 'completed' : ''}`}>
            {snapshot.browserOpen ? 'Browser: Đang mở' : 'Browser: Đã đóng'}
          </span>
          {job && <span className={`badge ${job.status}`}>Job: {job.status}</span>}
          {job?.phase && (
            <span className="badge">
              {job.phase === 'search'
                ? 'Giai đoạn 1: Quét trang tìm kiếm'
                : job.phase === 'products'
                  ? 'Giai đoạn 2: Crawl chi tiết'
                  : 'Hoàn tất'}
            </span>
          )}
        </h1>

        <div className="controls-row">
          {jobs.length > 0 && (
            <>
              <select
                value={job?.job_id ?? ''}
                onChange={(e) => handleSelectJob(e.target.value)}
                disabled={isRunning}
                style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #e2e8f0' }}
              >
                {jobs.map((j) => (
                  <option key={j.job_id} value={j.job_id}>
                    {j.job_id} ({j.keyword ?? 'Chưa rõ từ khóa'}) - {j.status}
                  </option>
                ))}
              </select>
              {job && (
                <button
                  onClick={() => {
                    if (!window.confirm(`Xóa toàn bộ dữ liệu của ${job.job_id}?`)) return;
                    handleAction(async () => {
                      const res = await fetch(`/api/jobs/${job.job_id}`, { method: 'DELETE' });
                      const data = await res.json();
                      if (!res.ok) throw new Error(data.error || 'Xóa job thất bại');
                      await loadJobs();
                    });
                  }}
                  disabled={busy || isRunning}
                  title="Xóa job đang chọn"
                >
                  <Trash2 size={15} /> Xóa Job
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {errorMsg && <div className="alert error">{errorMsg}</div>}

      {job?.pause_reason && (
        <div className="alert warning">
          <strong>Thông báo trạng thái:</strong> {job.pause_reason}
        </div>
      )}

      {job?.search_incomplete && (
        <div className="alert warning">
          <strong>Lưu ý:</strong> Danh sách tìm kiếm có thể chưa tải hết toàn bộ kết quả.
        </div>
      )}

      <div className="card">
        <h2>Điều khiển</h2>
        <div className="controls-row">
          <button
            onClick={() =>
              handleAction(() =>
                apiPost('/api/browser/open', profileDir ? { profileDir } : undefined),
              )
            }
            disabled={busy}
          >
            <Globe size={15} /> Open Browser
          </button>

          <button
            className="primary"
            onClick={() => handleAction(() => apiPost('/api/crawl/start', { config }))}
            disabled={busy || isRunning}
          >
            <Play size={15} /> Start
          </button>

          <button
            onClick={() => handleAction(() => apiPost('/api/crawl/pause'))}
            disabled={busy || !isRunning}
          >
            <Pause size={15} /> Pause
          </button>

          <button
            className="warning"
            onClick={() =>
              handleAction(() => apiPost('/api/crawl/resume', { jobId: job?.job_id }))
            }
            disabled={busy || isRunning || !job || (!isPaused && job.status !== 'stopped' && job.status !== 'error')}
          >
            <RefreshCw size={15} /> Resume
          </button>

          <button
            className="danger"
            onClick={() => handleAction(() => apiPost('/api/crawl/stop'))}
            disabled={busy || (!isRunning && !isPaused)}
          >
            <Square size={15} /> Stop
          </button>

          <button
            onClick={() =>
              handleAction(() =>
                apiPost('/api/crawl/retry-failed', { jobId: job?.job_id }),
              )
            }
            disabled={busy || isRunning || !job}
          >
            <RotateCcw size={15} /> Retry Failed
          </button>

          <button onClick={handleExport} disabled={!job}>
            <Download size={15} /> Export JSON
          </button>

          <button onClick={() => setShowLogs((v) => !v)}>
            <Terminal size={15} /> {showLogs ? 'Hide Logs' : 'View Logs'}
          </button>
        </div>
      </div>

      <div className="card">
        <h2>Cấu hình thu thập</h2>
        <div className="config-grid">
          <div className="field">
            <label>Thời gian chờ (ms)</label>
            <input
              type="number"
              min={300}
              max={15000}
              step={100}
              value={config.delayMs}
              disabled={isRunning}
              onChange={(e) =>
                setConfig({ ...config, delayMs: Number(e.target.value) || 1000 })
              }
            />
          </div>
          <div className="field">
            <label>Số lần thử lại</label>
            <input
              type="number"
              min={0}
              max={5}
              value={config.maxRetries}
              disabled={isRunning}
              onChange={(e) =>
                setConfig({ ...config, maxRetries: Number(e.target.value) || 0 })
              }
            />
          </div>
          <div className="field" style={{ gridColumn: 'span 2' }}>
            <label>Thư mục Profile Chrome (tùy chọn, mặc định: storage/browser-profile)</label>
            <input
              type="text"
              placeholder="Ví dụ: D:\MyChromeProfile (để trống dùng mặc định)"
              value={profileDir}
              disabled={isRunning}
              onChange={(e) => setProfileDir(e.target.value)}
              style={{ padding: '7px 10px', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13 }}
            />
          </div>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={config.crawlVariants}
              disabled={isRunning}
              onChange={(e) =>
                setConfig({ ...config, crawlVariants: e.target.checked })
              }
            />
            Thu thập phân loại hàng
          </label>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={config.allowPagination}
              disabled={isRunning}
              onChange={(e) =>
                setConfig({ ...config, allowPagination: e.target.checked })
              }
            />
            Tự động chuyển trang
          </label>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={config.saveVariantHtml}
              disabled={isRunning}
              onChange={(e) =>
                setConfig({ ...config, saveVariantHtml: e.target.checked })
              }
            />
            Lưu HTML từng phân loại
          </label>
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-box">
          <div className="label">Phát hiện</div>
          <div className="value">{job?.stats.discovered ?? 0}</div>
        </div>
        <div className="stat-box">
          <div className="label">Đang chờ</div>
          <div className="value">{job?.stats.pending ?? 0}</div>
        </div>
        <div className="stat-box">
          <div className="label">Thành công</div>
          <div className="value" style={{ color: '#16a34a' }}>
            {job?.stats.completed ?? 0}
          </div>
        </div>
        <div className="stat-box">
          <div className="label">Chưa đầy đủ</div>
          <div className="value" style={{ color: '#d97706' }}>
            {job?.stats.partially_completed ?? 0}
          </div>
        </div>
        <div className="stat-box">
          <div className="label">Lỗi</div>
          <div className="value" style={{ color: '#dc2626' }}>
            {job?.stats.failed ?? 0}
          </div>
        </div>
        <div className="stat-box">
          <div className="label">Tổng phân loại</div>
          <div className="value">{job?.stats.total_variants ?? 0}</div>
        </div>
      </div>

      {job?.current_product_name && (
        <div className="card">
          <strong>Đang xử lý:</strong> {job.current_product_name} ({job.current_product_key})
        </div>
      )}

      {showLogs && (
        <div className="card">
          <h2>Nhật ký hoạt động (Logs)</h2>
          <div className="logs-box">
            {logs.length === 0 ? (
              <div>Chưa có nhật ký.</div>
            ) : (
              logs.map((l, idx) => (
                <div key={idx} className={`log-line ${l.level}`}>
                  <span className="time">{l.timestamp}</span>
                  <span className="lvl">[{l.level.toUpperCase()}][{l.stage}]</span>{' '}
                  <span>{l.message}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <div className="card">
        <h2>Hàng đợi sản phẩm ({snapshot.queue.length})</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Sản phẩm</th>
                <th>Trạng thái</th>
                <th>Thử lại</th>
                <th>Phân loại đã lưu</th>
                <th>Lỗi gần nhất</th>
                <th>Dữ liệu</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.queue.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: '#64748b' }}>
                    Nhấn Open Browser → đăng nhập &amp; tìm kiếm trên Shopee → nhấn Start.
                  </td>
                </tr>
              ) : (
                snapshot.queue.map((item, idx) => (
                  <tr key={item.key}>
                    <td>{idx + 1}</td>
                    <td className="truncate" title={item.name ?? item.url}>
                      <a href={item.url} target="_blank" rel="noreferrer">
                        {item.name ?? item.key}
                      </a>
                    </td>
                    <td>
                      <span className={`badge ${item.status}`}>{item.status}</span>
                    </td>
                    <td>{item.attempts}</td>
                    <td>{item.completed_variant_keys.length}</td>
                    <td className="truncate" title={item.last_error ?? ''}>
                      {item.last_error ?? '—'}
                    </td>
                    <td>
                      <button
                        onClick={() => openDetail(item)}
                        disabled={!job}
                        title="Xem dữ liệu đã crawl"
                        style={{ padding: '4px 10px', fontSize: 12 }}
                      >
                        <Eye size={14} /> Xem
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {detailOpen && (
        <div className="modal-overlay" onClick={closeDetail}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0, fontSize: 16 }}>Dữ liệu sản phẩm đã crawl</h3>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
                  {detailItem?.name ?? detailItem?.key}
                  {detailItem?.key ? ` (${detailItem.key})` : ''}
                </div>
              </div>
              <button onClick={closeDetail} title="Đóng" style={{ padding: '6px 8px' }}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              {detailLoading && <div>Đang tải dữ liệu...</div>}
              {!detailLoading && detailError && <div className="alert error">{detailError}</div>}
              {!detailLoading && !detailError && detailFound === false && !detailCard && (
                <div className="alert warning">
                  Sản phẩm này chưa có dữ liệu crawl đã lưu (chưa có snapshot ngoài card và chưa có file chi tiết).
                </div>
              )}
              {!detailLoading && !detailError && (detailFound || detailCard) && (
                <div className="detail-sections">
                  <section>
                    <h4 className="detail-title">Ngoài card (Search card)</h4>
                    {renderCardSection(detailCard)}
                  </section>
                  <section>
                    <h4 className="detail-title">Trong card (Chi tiết sản phẩm)</h4>
                    {detailProduct ? (
                      <details open>
                        <summary style={{ cursor: 'pointer', color: '#475569', fontSize: 13, marginBottom: 8 }}>
                          JSON chi tiết sản phẩm
                        </summary>
                        <pre className="json-view">{JSON.stringify(detailProduct, null, 2)}</pre>
                      </details>
                    ) : (
                      <div className="alert warning">
                        Chưa crawl chi tiết sản phẩm. Hiện chỉ có/hoặc chưa có dữ liệu ngoài card; chi tiết sẽ xuất hiện sau giai đoạn 2.
                      </div>
                    )}
                  </section>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
