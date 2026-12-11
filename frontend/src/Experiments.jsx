import { useEffect, useMemo, useState } from 'react';

import {
  LineChart,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ReferenceLine
} from 'recharts';

import './Experiments.css';

const API = 'http://localhost:3001';

const fmt = t => new Date(t).toLocaleString('uk-UA');

const localValue = d => {
  const z = new Date(
    d.getTime() - d.getTimezoneOffset() * 60000
  );

  return z.toISOString().slice(0, 16);
};

const n = (x, d = 2) =>
  Number.isFinite(x) ? x.toFixed(d) : '—';

function download(filename, content, type) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(
    new Blob([content], { type })
  );

  a.href = url;
  a.download = filename;
  a.click();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(v) {
  const s = String(v ?? '');
  return `"${s.replaceAll('"', '""')}"`;
}

export default function Experiments({ onBack }) {

  const [tab, setTab] = useState('sessions');
  const [sessions, setSessions] = useState([]);
  const [running, setRunning] = useState(false);
  const [configured, setConfigured] = useState(false);

  const [token, setToken] = useState('');
  const [type, setType] = useState('web');
  const [name, setName] = useState('Тест Vibenest');

  const [users, setUsers] = useState(25);
  const [cpuLoad, setCpuLoad] = useState(50);
  const [duration, setDuration] = useState('180');

  const [from, setFrom] = useState(
    localValue(new Date(Date.now() - 30 * 60000))
  );

  const [to, setTo] = useState(
    localValue(new Date())
  );

  const [selected, setSelected] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function request(url, options = {}) {
    const r = await fetch(`${API}${url}`, options);
    const j = await r.json();

    if (!r.ok) {
      throw Error(j.error || `HTTP ${r.status}`);
    }

    return j;
  }

  async function refresh() {
    try {
      const x = await request('/api/experiments');

      setSessions(x.sessions);
      setRunning(x.stressRunning);
      setConfigured(x.controlConfigured);

    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    refresh();

    const t = setInterval(refresh, 3000);

    return () => clearInterval(t);
  }, []);

  async function command(url, body) {
    setBusy(true);
    setError('');

    try {
      await request(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-monitor-token': token
        },
        body: JSON.stringify(body || {})
      });

      await refresh();

    } catch (e) {
      setError(e.message);

    } finally {
      setBusy(false);
    }
  }

  async function loadPeriod(a, b) {
    setError('');
    setBusy(true);

    try {
      const x = await request(
        `/api/experiments/history?from=${encodeURIComponent(
          new Date(a).toISOString()
        )}&to=${encodeURIComponent(
          new Date(b).toISOString()
        )}`
      );

      setData(x);

    } catch (e) {
      setError(e.message);

    } finally {
      setBusy(false);
    }
  }

  function selectSession(s) {
    setSelected(s.id);

    setFrom(localValue(new Date(s.startedAt)));

    setTo(
      localValue(new Date(s.endedAt || Date.now()))
    );

    loadPeriod(
      s.startedAt,
      s.endedAt || new Date().toISOString()
    );
  }

  const rows = useMemo(
    () =>
      data?.measurements.map(x => ({
        ...x,
        time: new Date(x.timestamp).toLocaleTimeString('uk-UA')
      })) || [],
    [data]
  );

  const predictions = useMemo(() => {
    const byTarget = new Map();

    for (const x of data?.observations || []) {

      if (
        Number(x.horizonSeconds) !== 10 ||
        x.actual == null ||
        x.predicted == null
      ) {
        continue;
      }

      const key = x.targetAt;

      if (!key) continue;

      const previous = byTarget.get(key);

      if (
        !previous ||
        String(x.issuedAt || '') >
        String(previous.issuedAt || '')
      ) {
        byTarget.set(key, x);
      }
    }

    return [...byTarget.values()]
      .sort((a, b) =>
        String(a.targetAt).localeCompare(String(b.targetAt))
      )
      .map(x => ({
        ...x,
        time: new Date(x.targetAt).toLocaleTimeString('uk-UA')
      }));

  }, [data]);

  const temps = rows
    .map(x => x.temperature)
    .filter(Number.isFinite);

  const cpus = rows
    .map(x => x.cpu)
    .filter(Number.isFinite);

  const stats = [
    ['Вимірювань', rows.length],

    [
      'T мін.',
      `${n(temps.length ? Math.min(...temps) : null)} °C`
    ],

    [
      'T середня',
      `${n(
        temps.length
          ? temps.reduce((a, b) => a + b, 0) / temps.length
          : null
      )} °C`
    ],

    [
      'T макс.',
      `${n(temps.length ? Math.max(...temps) : null)} °C`
    ],

    [
      'CPU середнє',
      `${n(
        cpus.length
          ? cpus.reduce((a, b) => a + b, 0) / cpus.length
          : null
      )} %`
    ],

    ['MAE', `${n(data?.statistics.mae, 3)} °C`],

    ['RMSE', `${n(data?.statistics.rmse, 3)} °C`],

    [
      'MAE прогнозу без змін',
      `${n(data?.statistics.baselineMae, 3)} °C`
    ],

    [
      'RMSE прогнозу без змін',
      `${n(data?.statistics.baselineRmse, 3)} °C`
    ],

    [
      'Покращення MAE',
      `${n(data?.statistics.skillPercent, 1)} %`
    ],

    [
      'Пар прогнозів',
      data?.statistics.matchedCount ?? '—'
    ]
  ];

  const methodNames = {
    baseline: 'Прогноз без змін температури',
    adaptive: 'Адаптивна регресія',
    arx: 'Теплова ARX',
    hybrid: 'Гібридна'
  };

  const methodColors = {
    baseline: '#16a34a',
    adaptive: '#2563eb',
    arx: '#9333ea',
    hybrid: '#f97316'
  };

  const comparison = data?.comparison;

  const comparisonChart = useMemo(() => {
    const byTime = new Map();

    for (const x of data?.comparison?.observations || []) {

      if (x.horizonSeconds !== 10) continue;

      const key = x.targetAt;

      if (!byTime.has(key)) {
        byTime.set(key, {
          time: new Date(key).toLocaleTimeString('uk-UA'),
          timestamp: key,
          actual: x.actual
        });
      }

      byTime.get(key)[x.method] = x.predicted;
    }

    return [...byTime.values()]
      .sort((a, b) =>
        a.timestamp.localeCompare(b.timestamp)
      );

  }, [data]);

  function exportMethodComparison() {
    if (!comparison) return;

    const lines = [
      [
        'issuedAt',
        'targetAt',
        'horizonSeconds',
        'method',
        'predicted',
        'actual'
      ].join(','),

      ...comparison.observations.map(x =>
        [
          x.issuedAt,
          x.targetAt,
          x.horizonSeconds,
          x.method,
          x.predicted,
          x.actual
        ]
          .map(csvCell)
          .join(',')
      )
    ];

    download(
      'raspberry_methods_comparison.csv',
      '\ufeff' + lines.join('\n'),
      'text/csv;charset=utf-8'
    );
  }

  const selectedSession = sessions.find(
    s => s.id === selected
  );

  const charts = [
    {
      title: 'Температура процесора',
      unit: '°C',
      series: [
        ['temperature', 'Температура', '#f97316']
      ],
      source: rows
    },
    {
      title: 'Завантаження CPU',
      unit: '%',
      series: [
        ['cpu', 'CPU', '#2563eb']
      ],
      source: rows
    },
    {
      title: 'Використання RAM',
      unit: '%',
      series: [
        ['ram', 'RAM', '#8b5cf6']
      ],
      source: rows
    },
    {
      title: 'Фактична і прогнозована температура (+10 с)',
      unit: '°C',
      series: [
        ['actual', 'Фактична температура', '#111827'],
        ['predicted', 'Прогноз', '#f97316']
      ],
      source: predictions
    }
  ];

  function exportCsv() {
    if (!data) return;

    const lines = [
      [
        'timestamp',
        'cpu_percent',
        'ram_percent',
        'temperature_celsius'
      ].join(','),

      ...rows.map(x =>
        [
          x.timestamp,
          x.cpu,
          x.ram,
          x.temperature
        ]
          .map(csvCell)
          .join(',')
      )
    ];

    download(
      'raspberry_measurements.csv',
      '\ufeff' + lines.join('\n'),
      'text/csv;charset=utf-8'
    );
  }

  function exportPredictions() {
    if (!data) return;

    const lines = [
      [
        'issuedAt',
        'targetAt',
        'horizonSeconds',
        'predicted',
        'baseline',
        'actual',
        'windowSize'
      ].join(','),

      ...data.observations.map(x =>
        [
          x.issuedAt,
          x.targetAt,
          x.horizonSeconds,
          x.predicted,
          x.baseline,
          x.actual,
          x.windowSize
        ]
          .map(csvCell)
          .join(',')
      )
    ];

    download(
      'raspberry_forecasts.csv',
      '\ufeff' + lines.join('\n'),
      'text/csv;charset=utf-8'
    );
  }

  function exportComparison() {
    if (!data) return;

    const lines = [
      [
        'horizon_seconds',
        'count',
        'adaptive_mae_c',
        'baseline_mae_c',
        'adaptive_rmse_c',
        'baseline_rmse_c'
      ].join(','),

      ...(data.statistics.horizons || []).map(x =>
        [
          x.seconds,
          x.count,
          x.adaptive.mae,
          x.baseline.mae,
          x.adaptive.rmse,
          x.baseline.rmse
        ]
          .map(csvCell)
          .join(',')
      )
    ];

    download(
      'raspberry_forecast_comparison.csv',
      '\ufeff' + lines.join('\n'),
      'text/csv;charset=utf-8'
    );
  }

  async function exportPng(id, title) {
    setError('');

    try {
      const isMethods = id === 'exp-chart-methods';

      const index = isMethods
        ? -1
        : Number(id.replace('exp-chart-', ''));

      const config = isMethods
        ? {
            source: comparisonChart,
            unit: '°C',
            series: [
              [
                'actual',
                'Фактична температура',
                '#111827'
              ],
              [
                'adaptive',
                'Адаптивна регресія',
                '#2563eb'
              ],
              [
                'hybrid',
                'Гібридна',
                '#f97316'
              ],
              [
                'baseline',
                'Прогноз без змін температури',
                '#16a34a'
              ],
              [
                'arx',
                'Теплова ARX',
                '#9333ea'
              ]
            ]
          }
        : charts[index];

      if (!config || !config.source?.length) {
        throw new Error(
          'Немає даних для експорту графіка.'
        );
      }

      const width = isMethods ? 1200 : 1050;
      const height = 630;
      const scale = 3;

      const canvas = document.createElement('canvas');

      canvas.width = width * scale;
      canvas.height = height * scale;

      const ctx = canvas.getContext('2d');

      if (!ctx) {
        throw new Error(
          'Не вдалося створити Canvas.'
        );
      }

      ctx.scale(scale, scale);

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = '#111827';
      ctx.font = 'bold 22px Arial';

      ctx.fillText(title, 28, 40);

      ctx.font = '14px Arial';

      ctx.fillText(
        `${from.replace('T', ' ')} — ${to.replace('T', ' ')} | Raspberry Pi 5`,
        28,
        67
      );

   
      const left = 78;
      const right = 30;
      const top = 100;
      const bottom = 135;

      const plotWidth = width - left - right;
      const plotHeight = height - top - bottom;

      const values = config.source.flatMap(row =>
        config.series
          .map(([key]) =>
            row[key] == null || row[key] === ''
              ? NaN
              : Number(row[key])
          )
          .filter(v => Number.isFinite(v))
      );

      if (!values.length) {
        throw new Error(
          'Немає числових значень графіка.'
        );
      }

      let min = Math.min(...values);
      let max = Math.max(...values);

      const padding = Math.max(
        (max - min) * 0.08,
        0.1
      );

      min -= padding;
      max += padding;

      const y = value =>
        top +
        (max - value) / (max - min) * plotHeight;

      const x = index =>
        left +
        index / Math.max(config.source.length - 1, 1) *
          plotWidth;

      ctx.font = '13px Arial';
      ctx.textBaseline = 'middle';

      for (let i = 0; i <= 5; i++) {
        const value = min + (max - min) * i / 5;
        const py = y(value);

        ctx.beginPath();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = '#d1d5db';

        ctx.moveTo(left, py);
        ctx.lineTo(width - right, py);

        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#475569';
        ctx.textAlign = 'right';

        ctx.fillText(
          `${value.toFixed(1)}${config.unit}`,
          left - 10,
          py
        );
      }

      ctx.strokeStyle = '#64748b';
      ctx.beginPath();

      ctx.moveTo(left, top);
      ctx.lineTo(left, top + plotHeight);
      ctx.lineTo(width - right, top + plotHeight);

      ctx.stroke();

      const tickCount = Math.min(
        7,
        config.source.length
      );

      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';

      for (let i = 0; i < tickCount; i++) {
        const index = Math.round(
          i * (config.source.length - 1) /
          Math.max(tickCount - 1, 1)
        );

        const px = x(index);

        ctx.fillStyle = '#475569';

        ctx.fillText(
          String(config.source[index].time ?? ''),
          px,
          top + plotHeight + 12
        );
      }

      config.series.forEach(([key, label, color]) => {
        ctx.beginPath();

        ctx.lineWidth =
          key === 'actual'
            ? 2
            : (isMethods ? 1.25 : 1.7);

        ctx.strokeStyle = color;

        let started = false;

        config.source.forEach((row, index) => {
          const raw = row[key];

          if (
            raw === null ||
            raw === undefined ||
            raw === ''
          ) {
            started = false;
            return;
          }

          const value = Number(raw);

          if (!Number.isFinite(value)) {
            started = false;
            return;
          }

          if (!started) {
            ctx.moveTo(x(index), y(value));
          } else {
            ctx.lineTo(x(index), y(value));
          }

          started = true;
        });

        ctx.stroke();
      });

      ctx.font = '14px Arial';

      const legendY = height - 72;
      const maxRowWidth = width - 60;

      const legendRows = [[]];

      let rowWidth = 0;

      config.series.forEach(([, label, color]) => {
        const itemWidth =
          ctx.measureText(label).width + 38;

        if (
          rowWidth + itemWidth > maxRowWidth &&
          legendRows.at(-1).length
        ) {
          legendRows.push([]);
          rowWidth = 0;
        }

        legendRows.at(-1).push({
          label,
          color,
          itemWidth
        });

        rowWidth += itemWidth;
      });

      legendRows.forEach((items, rowIndex) => {
        let cursor =
          (width -
            items.reduce(
              (sum, item) => sum + item.itemWidth,
              0
            )) / 2;

        const ly = legendY + rowIndex * 23;

        items.forEach(item => {
          ctx.strokeStyle = item.color;
          ctx.lineWidth = 3;

          ctx.beginPath();
          ctx.moveTo(cursor, ly + 6);
          ctx.lineTo(cursor + 20, ly + 6);
          ctx.stroke();

          ctx.fillStyle = item.color;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';

          ctx.fillText(
            item.label,
            cursor + 26,
            ly
          );

          cursor += item.itemWidth;
        });
      });

      const blob = await new Promise((resolve, reject) =>
        canvas.toBlob(
          value =>
            value
              ? resolve(value)
              : reject(
                  new Error('Не вдалося створити PNG.')
                ),
          'image/png'
        )
      );

      const url = URL.createObjectURL(blob);

      const link = document.createElement('a');

      link.href = url;
      link.download = `${id}.png`;

      document.body.appendChild(link);

      link.click();
      link.remove();

      setTimeout(
        () => URL.revokeObjectURL(url),
        1000
      );

    } catch (err) {
      console.error(
        'Помилка експорту PNG:',
        err
      );

      setError(
        `Експорт PNG: ${err.message || 'невідома помилка'}`
      );
    }
  }

    return (
    <div className="dashboard experiment-page">

      {}
      <header className="dashboard-header">
        <div>
          <h1>Історія та аналіз експериментів</h1>

          <p>
            Vibenest / stress-ng
          </p>
        </div>

        <button
          className="exp-btn secondary"
          onClick={onBack}
        >
          ← До моніторингу
        </button>
      </header>

      {}
      <div className="exp-tabs">
        <button
          className={tab === 'sessions' ? 'active' : ''}
          onClick={() => setTab('sessions')}
        >
          Експерименти
        </button>

        <button
          className={tab === 'manual' ? 'active' : ''}
          onClick={() => setTab('manual')}
        >
          Довільний період
        </button>
      </div>

      {}
      {error && (
        <div className="error-message">
          {error}
        </div>
      )}

      {}
      {tab === 'sessions' ? (
        <div className="exp-panel">

          <h2>Новий експеримент</h2>

          <div className="exp-grid">

            <label>
              Тип тесту

              <select
                value={type}
                onChange={e => {
                  setType(e.target.value);

                  setName(
                    e.target.value === 'web'
                      ? 'Тест Vibenest'
                      : 'Тест CPU'
                  );
                }}
              >
                <option value="web">
                  Vibenest + k6
                </option>

                <option value="cpu">
                  CPU — stress-ng
                </option>
              </select>
            </label>

            <label>
              Назва

              <input
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </label>

            <label>
              {type === 'web'
                ? 'Користувачі k6'
                : 'Навантаження CPU'}

              {type === 'web' ? (
                <select
                  value={users}
                  onChange={e =>
                    setUsers(Number(e.target.value))
                  }
                >
                  {[1, 10, 25, 50, 100].map(v => (
                    <option key={v}>
                      {v}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={cpuLoad}
                  onChange={e =>
                    setCpuLoad(Number(e.target.value))
                  }
                >
                  {[0, 25, 50, 75, 100].map(v => (
                    <option key={v} value={v}>
                      {v}%
                    </option>
                  ))}
                </select>
              )}
            </label>

            <label>
              Тривалість, секунд

              <input
                type="number"
                min="10"
                max="3600"
                value={duration}
                onChange={e =>
                  setDuration(e.target.value)
                }
              />
            </label>

          </div>

          {/* Токен керування */}
          <label className="exp-token">
            Токен 

            <input
              type="password"
              autoComplete="off"
              value={token}
              onChange={e => setToken(e.target.value)}
              placeholder="Токен із backend"
            />
          </label>

          {/* Кнопки керування */}
          <div className="exp-actions">

            <button
              className="exp-btn"
              disabled={
                busy ||
                sessions.some(s => !s.endedAt) ||
                !Number.isInteger(Number(duration)) ||
                Number(duration) < 10 ||
                Number(duration) > 3600
              }
              onClick={() =>
                command('/api/experiments/start', {
                  name,
                  type,
                  users,
                  cpuLoad,
                  durationSeconds: Number(duration)
                })
              }
            >
              ▶ Почати експеримент
            </button>

            {sessions
              .filter(s => !s.endedAt)
              .map(s => (
                <button
                  key={s.id}
                  className="exp-btn danger"
                  disabled={busy}
                  onClick={() =>
                    command(
                      `/api/experiments/${s.id}/stop`
                    )
                  }
                >
                  ■ Завершити: {s.name}
                </button>
              ))}

          </div>

          {/* Список експериментів */}
          <h3>Збережені експерименти</h3>

          <div className="exp-session-list">

            {sessions.length === 0 ? (
              <p>Поки немає записів.</p>
            ) : (
              sessions
                .slice()
                .reverse()
                .map(s => (
                  <button
                    key={s.id}
                    className={
                      selected === s.id ? 'chosen' : ''
                    }
                    onClick={() => selectSession(s)}
                  >
                    <strong>
                      {s.name}
                    </strong>

                    <span>
                      {s.type === 'web'
                        ? `${s.users} користувачів`
                        : `CPU ${s.cpuLoad}%`
                      }

                      {' · '}
                      {fmt(s.startedAt)}

                      {' · '}

                      {s.endedAt
                        ? fmt(s.endedAt)
                        : 'триває'
                      }

                      {' · '}
                      {s.status}
                    </span>
                  </button>
                ))
            )}

          </div>

        </div>
      ) : (


        <div className="exp-panel">

          <h2>Вибір довільного проміжку</h2>

          <p>
            Можна переглянути будь-який період
            із CSV-історії.
          </p>

          <div className="exp-grid">

            <label>
              Початок

              <input
                type="datetime-local"
                value={from}
                onChange={e => setFrom(e.target.value)}
              />
            </label>

            <label>
              Кінець

              <input
                type="datetime-local"
                value={to}
                onChange={e => setTo(e.target.value)}
              />
            </label>

          </div>

          <button
            className="exp-btn"
            disabled={busy}
            onClick={() => {
              setSelected('');
              loadPeriod(from, to);
            }}
          >
            Побудувати графіки
          </button>

        </div>
      )}

      {/* Результати експерименту */}
      {data && (
        <>

          <div className="exp-panel">

            <h2>
              Результати
              {selectedSession
                ? ` — ${selectedSession.name}`
                : ''
              }
            </h2>

            

            {/* Статистика */}
            <div className="exp-stats">

              {stats.map(([key, value]) => (
                <div key={key}>
                  <span>{key}</span>
                  <strong>{value}</strong>
                </div>
              ))}

            </div>

            {/* Експорт даних */}
            <div className="exp-actions">

              <button
                className="exp-btn secondary"
                onClick={exportCsv}
              >
                Експорт вимірювань CSV
              </button>

              <button
                className="exp-btn secondary"
                onClick={exportPredictions}
              >
                Експорт прогнозів CSV
              </button>

              <button
                className="exp-btn secondary"
                onClick={exportComparison}
              >
                Експорт порівняння CSV
              </button>

            </div>

            {/* Точність за горизонтом прогнозування */}
            {data.statistics.horizons?.length > 0 && (
              <div className="exp-horizon">

                <h3>
                  Точність за горизонтом прогнозування
                </h3>

                <div style={{ overflowX: 'auto' }}>

                  <table
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      borderCollapse: 'collapse'
                    }}
                  >
                    <thead>
                      <tr>
                        <th>Горизонт</th>
                        <th>Пар</th>
                        <th>MAE моделі</th>
                        <th>MAE базового</th>
                        <th>RMSE моделі</th>
                        <th>RMSE базового</th>
                      </tr>
                    </thead>

                    <tbody>
                      {data.statistics.horizons.map(h => (
                        <tr key={h.seconds}>
                          <td>+{h.seconds} с</td>
                          <td>{h.count}</td>
                          <td>
                            {n(h.adaptive.mae, 3)} °C
                          </td>
                          <td>
                            {n(h.baseline.mae, 3)} °C
                          </td>
                          <td>
                            {n(h.adaptive.rmse, 3)} °C
                          </td>
                          <td>
                            {n(h.baseline.rmse, 3)} °C
                          </td>
                        </tr>
                      ))}
                    </tbody>

                  </table>

                </div>
              </div>
            )}

          </div>

          {/* Порівняння чотирьох моделей */}
          <div className="exp-panel">

            <h3>
              Порівняння чотирьох моделей
            </h3>

            

            {comparison?.statistics?.matchedPoints > 0 ? (
              <>

                <p>
                  Спільних точок: {
                    comparison.statistics.matchedPoints
                  }.

                  Не включено неповних точок: {
                    comparison.statistics.excludedPoints
                  }.
                </p>

                <div style={{ overflowX: 'auto' }}>

                  <table
                    style={{
                      width: '100%',
                      textAlign: 'left'
                    }}
                  >
                    <thead>
                      <tr>
                        <th>Метод</th>
                        <th>Кількість</th>
                        <th>MAE, °C</th>
                        <th>RMSE, °C</th>
                      </tr>
                    </thead>

                    <tbody>
                      {Object.entries(methodNames).map(
                        ([key, name]) => (
                          <tr key={key}>
                            <td>{name}</td>

                            <td>
                              {comparison.statistics.overall[key]?.count ?? 0}
                            </td>

                            <td>
                              {n(
                                comparison.statistics.overall[key]?.mae,
                                3
                              )}
                            </td>

                            <td>
                              {n(
                                comparison.statistics.overall[key]?.rmse,
                                3
                              )}
                            </td>
                          </tr>
                        )
                      )}
                    </tbody>

                  </table>

                </div>

                <h3>
                  Точність за горизонтом прогнозування
                </h3>

                <div style={{ overflowX: 'auto' }}>

                  <table
                    style={{
                      width: '100%',
                      textAlign: 'left'
                    }}
                  >
                    <thead>
                      <tr>
                        <th>Горизонт</th>

                        {Object.values(methodNames).map(x => (
                          <th key={x}>
                            {x} MAE / RMSE, °C
                          </th>
                        ))}
                      </tr>
                    </thead>

                    <tbody>
                      {comparison.statistics.horizons.map(h => (
                        <tr key={h.seconds}>
                          <td>+{h.seconds} с</td>

                          {Object.keys(methodNames).map(k => (
                            <td key={k}>
                              {n(h.methods[k]?.mae, 3)}
                              {' / '}
                              {n(h.methods[k]?.rmse, 3)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>

                  </table>

                </div>

                <button
                  className="exp-btn secondary"
                  onClick={exportMethodComparison}
                >
                  Експорт чотирьох моделей CSV
                </button>

              </>
            ) : (
              <p>
               
              </p>
            )}

          </div>

          {/* Графік порівняння моделей */}
          {comparison?.statistics?.matchedPoints > 0 && (
            <section
              id="exp-chart-methods"
              className="exp-panel exp-method-chart"
              style={{
                display: 'block',
                width: '100%',
                boxSizing: 'border-box',
                marginTop: 32,
                marginBottom: 32,
                padding: 24,
                background: '#fff',
                border: '1px solid #dce3ec',
                borderRadius: 16,
                overflow: 'hidden',
                clear: 'both'
              }}
            >

              <div className="exp-chart-head">

                <h3>
                  Порівняння прогнозів температури (+10 с)
                </h3>

                <button
                  className="exp-btn secondary"
                  onClick={() =>
                    exportPng(
                      'exp-chart-methods',
                      'Порівняння моделей +10 с'
                    )
                  }
                >
                  PNG ×3
                </button>

              </div>

              <div
                className="exp-chart-scroll"
                style={{
                  display: 'flex',
                  justifyContent: 'center',
                  width: '100%',
                  overflowX: 'auto'
                }}
              >

                <LineChart
                  width={1050}
                  height={360}
                  data={comparisonChart}
                >
                  <CartesianGrid strokeDasharray="3 3" />

                  <XAxis
                    dataKey="time"
                    minTickGap={30}
                  />

                  <YAxis
                    unit="°C"
                    width={64}
                    domain={['auto', 'auto']}
                  />

                  <Tooltip />
                  <Legend />

                  <Line
                    type="monotone"
                    dataKey="actual"
                    name="Фактична температура"
                    stroke="#111827"
                    strokeWidth={1.8}
                    dot={false}
                    isAnimationActive={false}
                  />

                  {Object.entries(methodNames).map(
                    ([key, name]) => (
                      <Line
                        key={key}
                        type="monotone"
                        dataKey={key}
                        name={name}
                        stroke={methodColors[key]}
                        strokeWidth={1.3}
                        dot={false}
                        isAnimationActive={false}
                      />
                    )
                  )}

                </LineChart>

              </div>

            </section>
          )}

          {/* Основні графіки моніторингу */}
          <div className="exp-charts">

            {charts.map((c, i) => (
              <div
                className="exp-panel"
                key={c.title}
                id={`exp-chart-${i}`}
              >

                <div className="exp-chart-head">

                  <h3>{c.title}</h3>

                  <button
                    className="exp-btn secondary"
                    onClick={() =>
                      exportPng(`exp-chart-${i}`, c.title)
                    }
                  >
                    PNG ×3
                  </button>

                </div>

                {c.source.length ? (
                  <div className="exp-chart-scroll">

                    <LineChart
                      width={900}
                      height={320}
                      data={c.source}
                    >
                      <CartesianGrid strokeDasharray="3 3" />

                      <XAxis
                        dataKey="time"
                        minTickGap={30}
                      />

                      <YAxis
                        unit={c.unit}
                        width={64}
                        domain={['auto', 'auto']}
                      />

                      <Tooltip />
                      <Legend />

                      {selectedSession && (
                        <ReferenceLine
                          x={new Date(
                            selectedSession.startedAt
                          ).toLocaleTimeString('uk-UA')}
                          stroke="#16a34a"
                          label="Старт"
                        />
                      )}

                      {c.series.map(
                        ([key, label, color]) => (
                          <Line
                            key={key}
                            type="monotone"
                            dataKey={key}
                            name={label}
                            stroke={color}
                            strokeWidth={i === 3 ? 1.6 : 2}
                            dot={false}
                            isAnimationActive={false}
                            connectNulls={false}
                          />
                        )
                      )}

                    </LineChart>

                  </div>
                ) : (
                  <p>
                    За цей період даних немає.
                  </p>
                )}

              </div>
            ))}

          </div>

        </>
      )}

    </div>
  );
}