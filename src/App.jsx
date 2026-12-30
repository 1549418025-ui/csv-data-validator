import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  History,
  Inbox,
  Loader2,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
  Users,
  X,
  XCircle,
} from 'lucide-react';

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'valid', label: '合格' },
  { key: 'invalid', label: '不合格' },
];

function formatTime(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

async function readJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || `请求失败（HTTP ${response.status}）`);
  }
  return data;
}

export default function App() {
  const [file, setFile] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploads, setUploads] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedUpload, setSelectedUpload] = useState(null);
  const [filter, setFilter] = useState('all');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dbHealth, setDbHealth] = useState(null);
  const fileInputRef = useRef(null);
  const resultSectionRef = useRef(null);
  const initialLoadDone = useRef(false);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const data = await readJson(await fetch('/api/uploads'));
      setUploads(data.items);
      return data.items;
    } catch (err) {
      setError(`加载历史记录失败：${err.message}`);
      return [];
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const openDetail = useCallback(async (id, { scroll = false } = {}) => {
    setDetailLoading(true);
    setError('');
    try {
      const detail = await readJson(await fetch(`/api/uploads/${id}`));
      setSelectedUpload(detail);
      setFilter('all');
      if (scroll) {
        requestAnimationFrame(() => {
          resultSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
      return detail;
    } catch (err) {
      setError(`打开历史详情失败：${err.message}`);
      return null;
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => readJson(res))
      .then(setDbHealth)
      .catch(() => setDbHealth({ database: 'unavailable' }));

    loadHistory().then((items) => {
      if (!initialLoadDone.current && items.length > 0) {
        initialLoadDone.current = true;
        openDetail(items[0].id);
      }
      initialLoadDone.current = true;
    });
  }, [loadHistory, openDetail]);

  function chooseFile(nextFile) {
    setError('');
    setNotice('');
    if (!nextFile) return;
    if (!nextFile.name.toLowerCase().endsWith('.csv')) {
      setFile(null);
      setError('请选择扩展名为 .csv 的文件。');
      return;
    }
    setFile(nextFile);
  }

  function handleDrop(event) {
    event.preventDefault();
    setDragging(false);
    if (uploading) return;
    chooseFile(event.dataTransfer.files?.[0]);
  }

  async function handleUpload(event) {
    event.preventDefault();
    if (!file || uploading) return;

    setUploading(true);
    setError('');
    setNotice('');
    const formData = new FormData();
    formData.append('file', file);

    try {
      const created = await readJson(
        await fetch('/api/uploads', { method: 'POST', body: formData }),
      );
      setSelectedUpload(created);
      setFilter('all');
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setNotice(
        `上传并校验成功：共 ${created.totalCount} 条，合格 ${created.validCount} 条，不合格 ${created.invalidCount} 条，已保存到历史记录。`,
      );
      await loadHistory();
      requestAnimationFrame(() => {
        resultSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } catch (err) {
      setError(err.message || '上传失败，请检查网络连接后重试。');
    } finally {
      setUploading(false);
    }
  }

  const records = selectedUpload?.records || [];
  const filteredRecords = records.filter((record) => {
    if (filter === 'valid') return record.valid;
    if (filter === 'invalid') return !record.valid;
    return true;
  });

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-icon">
              <FileSpreadsheet size={24} strokeWidth={2.2} />
            </div>
            <div>
              <div className="brand-title">CSV 数据校验台</div>
              <div className="brand-subtitle">人员名单上传、校验与历史追踪</div>
            </div>
          </div>
          <div className="db-status" title="后端数据库实时健康状态">
            <span className={`status-dot ${dbHealth?.database === 'sqlite' ? 'online' : ''}`} />
            <Database size={15} />
            <span>{dbHealth?.database === 'sqlite' ? `SQLite 已连接 · v${dbHealth.sqliteVersion}` : '数据库状态检查中'}</span>
          </div>
        </div>
      </header>

      <main className="container">
        <section className="hero-grid">
          <div className="card upload-card">
            <div className="section-heading">
              <div>
                <h1>上传 CSV 文件</h1>
                <p>文件由后端解析和校验，每次成功解析的结果都会持久化保存。</p>
              </div>
              <a className="text-link" href="/sample.csv" download="sample.csv">
                <Download size={15} />
                下载验收样例
              </a>
            </div>

            <form onSubmit={handleUpload}>
              <div
                className={`dropzone ${dragging ? 'dropzone-active' : ''} ${uploading ? 'dropzone-disabled' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!uploading) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                onClick={() => !uploading && fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (!uploading) fileInputRef.current?.click();
                  }
                }}
                aria-label="选择或拖拽 CSV 文件"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  hidden
                  disabled={uploading}
                  onChange={(e) => chooseFile(e.target.files?.[0])}
                />
                {file ? (
                  <>
                    <div className="file-selected-icon">
                      <FileText size={28} />
                    </div>
                    <div className="dropzone-title">{file.name}</div>
                    <div className="dropzone-hint">
                      {(file.size / 1024).toFixed(1)} KB · 点击可重新选择文件
                    </div>
                    <button
                      type="button"
                      className="clear-file-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      disabled={uploading}
                      aria-label="清除已选文件"
                    >
                      <X size={14} /> 移除
                    </button>
                  </>
                ) : (
                  <>
                    <div className="upload-icon-wrap">
                      <UploadCloud size={30} />
                    </div>
                    <div className="dropzone-title">点击选择或拖拽 CSV 文件到此处</div>
                    <div className="dropzone-hint">UTF-8 编码（支持 BOM）· 最大 5MB · 表头含 name、email、department</div>
                  </>
                )}
              </div>

              {error && (
                <div className="alert alert-error" role="alert">
                  <AlertCircle size={19} />
                  <div>
                    <strong>处理失败</strong>
                    <p>{error}</p>
                  </div>
                </div>
              )}

              {notice && (
                <div className="alert alert-success" role="status">
                  <CheckCircle2 size={19} />
                  <div>{notice}</div>
                </div>
              )}

              <div className="upload-actions">
                <div className="upload-state-note">
                  {uploading ? (
                    <span className="processing-text">
                      <Loader2 size={16} className="spin" /> 正在上传并由后端校验，请稍候…
                    </span>
                  ) : (
                    <span>支持列顺序调整；忽略空行，但不会忽略 <code>,,</code> 数据行</span>
                  )}
                </div>
                <button className="primary-btn" type="submit" disabled={!file || uploading}>
                  {uploading ? <Loader2 size={18} className="spin" /> : <ShieldCheck size={18} />}
                  {uploading ? '校验处理中…' : '开始上传并校验'}
                </button>
              </div>
            </form>
          </div>

          <aside className="card rules-card">
            <div className="rules-icon-title">
              <ShieldCheck size={20} />
              <h2>校验规则速览</h2>
            </div>
            <ul className="rules-list">
              <li>
                <span className="rule-index">1</span>
                <div><strong>字段清洗</strong><p>三列去首尾空白，忽略纯空白物理行；表头区分大小写。</p></div>
              </li>
              <li>
                <span className="rule-index">2</span>
                <div><strong>必填与格式</strong><p>姓名、邮箱必填；邮箱须符合基本格式，多问题同时展示。</p></div>
              </li>
              <li>
                <span className="rule-index">3</span>
                <div><strong>邮箱去重</strong><p>忽略大小写保留首条；此前不合格的记录不占用邮箱。</p></div>
              </li>
            </ul>
            <div className="export-note">
              <Download size={16} />
              <span>导出 <code>valid.csv</code> 与 <code>invalid.csv</code>，均保留表头</span>
            </div>
          </aside>
        </section>

        <section className="card results-card" ref={resultSectionRef} aria-label="校验结果">
          {detailLoading ? (
            <div className="loading-block">
              <Loader2 size={26} className="spin" />
              <p>正在加载记录详情…</p>
            </div>
          ) : !selectedUpload ? (
            <div className="empty-state large-empty">
              <Inbox size={40} />
              <h2>暂无当前校验结果</h2>
              <p>上传一份 CSV 文件，或从下方历史记录中选择一条查看详情。</p>
            </div>
          ) : (
            <>
              <div className="results-header">
                <div className="results-title-wrap">
                  <div className="file-badge">
                    <FileSpreadsheet size={22} />
                  </div>
                  <div>
                    <div className="eyebrow">当前查看 · 记录 #{selectedUpload.id}</div>
                    <h2>{selectedUpload.filename}</h2>
                    <div className="muted-line">
                      <Clock3 size={14} /> 上传时间：{formatTime(selectedUpload.createdAt)}
                    </div>
                  </div>
                </div>
                <div className="download-group">
                  <a
                    className="download-btn download-valid"
                    href={`/api/uploads/${selectedUpload.id}/download/valid`}
                    download="valid.csv"
                  >
                    <Download size={16} /> 下载 valid.csv
                  </a>
                  <a
                    className="download-btn download-invalid"
                    href={`/api/uploads/${selectedUpload.id}/download/invalid`}
                    download="invalid.csv"
                  >
                    <Download size={16} /> 下载 invalid.csv
                  </a>
                </div>
              </div>

              <div className="stats-grid">
                <div className="stat-card stat-total">
                  <div className="stat-icon"><Users size={21} /></div>
                  <div><div className="stat-label">总记录数</div><div className="stat-value">{selectedUpload.totalCount}</div></div>
                </div>
                <div className="stat-card stat-valid">
                  <div className="stat-icon"><CheckCircle2 size={21} /></div>
                  <div><div className="stat-label">合格数</div><div className="stat-value">{selectedUpload.validCount}</div></div>
                </div>
                <div className="stat-card stat-invalid">
                  <div className="stat-icon"><XCircle size={21} /></div>
                  <div><div className="stat-label">不合格数</div><div className="stat-value">{selectedUpload.invalidCount}</div></div>
                </div>
              </div>

              <div className="table-toolbar">
                <div className="filter-tabs" role="group" aria-label="筛选校验结果">
                  <Filter size={16} className="filter-icon" />
                  {FILTERS.map((item) => {
                    const count =
                      item.key === 'all'
                        ? selectedUpload.totalCount
                        : item.key === 'valid'
                          ? selectedUpload.validCount
                          : selectedUpload.invalidCount;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        className={`filter-tab ${filter === item.key ? 'active' : ''}`}
                        aria-pressed={filter === item.key}
                        onClick={() => setFilter(item.key)}
                      >
                        {item.label} <span className="tab-count">{count}</span>
                      </button>
                    );
                  })}
                </div>
                <span className="table-count-note">当前显示 {filteredRecords.length} 条记录</span>
              </div>

              <div className="table-wrapper">
                <table>
                  <thead>
                    <tr>
                      <th className="col-number">记录序号</th>
                      <th>姓名 (name)</th>
                      <th>邮箱 (email)</th>
                      <th>部门 (department)</th>
                      <th className="col-status">校验结果</th>
                      <th>错误原因</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRecords.length === 0 ? (
                      <tr>
                        <td colSpan={6}>
                          <div className="empty-state table-empty">
                            <Inbox size={28} />
                            <p>{selectedUpload.totalCount === 0 ? '该文件只有表头，没有数据记录。两类下载仍可用并包含表头。' : '当前筛选条件下没有记录。'}</p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredRecords.map((record) => (
                        <tr key={record.recordNumber} className={record.valid ? '' : 'row-invalid'}>
                          <td className="record-number">#{record.recordNumber}</td>
                          <td className="cell-main">{record.name || <span className="empty-value">空</span>}</td>
                          <td className="cell-email">{record.email || <span className="empty-value">空</span>}</td>
                          <td>{record.department || <span className="muted-dash">—</span>}</td>
                          <td>
                            <span className={`result-pill ${record.valid ? 'pill-valid' : 'pill-invalid'}`}>
                              {record.valid ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                              {record.valid ? '合格' : '不合格'}
                            </span>
                          </td>
                          <td className="error-cell">
                            {record.errors.length ? (
                              <div className="error-tags">
                                {record.errors.map((message, index) => (
                                  <span className="error-tag" key={`${record.recordNumber}-${index}`}>{message}</span>
                                ))}
                              </div>
                            ) : (
                              <span className="no-error">—</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        <section className="card history-card" aria-label="历史上传记录">
          <div className="history-header">
            <div className="history-title">
              <History size={20} />
              <div>
                <h2>历史上传记录</h2>
                <p>按上传时间倒序排列，共 {uploads.length} 次成功解析</p>
              </div>
            </div>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => loadHistory()}
              disabled={historyLoading}
            >
              <RefreshCw size={15} className={historyLoading ? 'spin' : ''} />
              刷新列表
            </button>
          </div>

          {historyLoading && uploads.length === 0 ? (
            <div className="empty-state table-empty"><Loader2 size={22} className="spin" /><p>正在读取历史记录…</p></div>
          ) : uploads.length === 0 ? (
            <div className="empty-state table-empty"><History size={28} /><p>暂无成功上传的历史记录。</p></div>
          ) : (
            <div className="history-list">
              {uploads.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={`history-item ${selectedUpload?.id === item.id ? 'history-item-active' : ''}`}
                  onClick={() => openDetail(item.id, { scroll: true })}
                >
                  <div className="history-file">
                    <FileText size={20} />
                    <div>
                      <div className="history-filename">{item.filename}</div>
                      <div className="history-time">{formatTime(item.createdAt)}</div>
                    </div>
                  </div>
                  <div className="history-stats">
                    <span className="history-count">共 {item.totalCount} 条</span>
                    <span className="mini-badge mini-valid">合格 {item.validCount}</span>
                    <span className="mini-badge mini-invalid">不合格 {item.invalidCount}</span>
                  </div>
                  <span className="history-action">
                    {selectedUpload?.id === item.id ? '当前查看' : '查看详情 →'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </main>

      <footer className="footer">CSV 数据校验台 · 本地单用户模式 · 数据持久化于 SQLite</footer>
    </div>
  );
}
