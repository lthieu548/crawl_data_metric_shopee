import { useEffect, useState } from 'react';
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
} from 'lucide-react';
import type { CrawlConfig, JobState, LogEntry, StatusSnapshot } from './types';

const DEFAULT_CONFIG: CrawlConfig = {
  maxPages: 3,
  maxProducts: 50,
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
            <label>Số trang tối đa</label>
            <input
              type="number"
              min={1}
              max={50}
              value={config.maxPages}
              disabled={isRunning}
              onChange={(e) =>
                setConfig({ ...config, maxPages: Number(e.target.value) || 1 })
              }
            />
          </div>
          <div className="field">
            <label>Số sản phẩm tối đa</label>
            <input
              type="number"
              min={1}
              max={1000}
              value={config.maxProducts}
              disabled={isRunning}
              onChange={(e) =>
                setConfig({ ...config, maxProducts: Number(e.target.value) || 1 })
              }
            />
          </div>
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
              </tr>
            </thead>
            <tbody>
              {snapshot.queue.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', color: '#64748b' }}>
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
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
