import Experiments from "./Experiments";

import { useEffect, useState } from "react";

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  ReferenceLine,
} from "recharts";

import {
  Cpu,
  MemoryStick,
  Thermometer,
  Activity,
  Clock3,
  Database,
  TrendingUp,
} from "lucide-react";

import "./App.css";

const API = "http://192.168.0.108:3001";

const colors = {
  cpu: "#2563eb",
  ram: "#8b5cf6",
  temperature: "#f97316",
  linear: "#2563eb",
  movingAverage: "#16a34a",
  exponential: "#a855f7",
  actual: "#111827",
};

function formatNumber(value, digits = 2) {
  if (
    value === null ||
    value === undefined ||
    !Number.isFinite(Number(value))
  ) {
    return "—";
  }

  return Number(value).toFixed(digits);
}

function formatTime(timestamp) {
  if (!timestamp) return "—";

  return new Date(timestamp).toLocaleTimeString(
    "uk-UA"
  );
}

function MetricCard({
  title,
  value,
  unit,
  Icon,
  color,
}) {
  const numericValue =
    value === null || value === undefined
      ? null
      : Number(value);

  const percentage =
    numericValue === null ||
    !Number.isFinite(numericValue)
      ? 0
      : Math.max(
          0,
          Math.min(100, numericValue)
        );

  return (
    <div className="metric-card">
      <div className="metric-top">
        <span>{title}</span>

        <div
          className="metric-icon"
          style={{
            color,
            backgroundColor: `${color}15`,
          }}
        >
          <Icon size={20} />
        </div>
      </div>

      <div
        className="metric-value"
        style={{ color }}
      >
        {formatNumber(value, 1)}
        <span>{unit}</span>
      </div>

      <div className="metric-progress">
        <div
          className="metric-progress-fill"
          style={{
            width: `${percentage}%`,
            backgroundColor: color,
          }}
        />
      </div>
    </div>
  );
}

function ChartCard({
  title,
  subtitle,
  data,
  dataKey,
  color,
  unit,
  full = false,
}) {
  return (
    <div
      className={`chart-card ${
        full ? "full" : ""
      }`}
    >
      <div className="chart-heading">
        <h3>{title}</h3>
        <p>{subtitle}</p>
      </div>

      <ResponsiveContainer
        width="100%"
        height={300}
      >
        <LineChart data={data}>
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="#e5e7eb"
          />

          <XAxis
            dataKey="time"
            tick={{ fontSize: 11 }}
            minTickGap={25}
          />

          <YAxis
            domain={["auto", "auto"]}
            width={60}
            unit={unit}
            tick={{ fontSize: 11 }}
          />

          <Tooltip
            formatter={value =>
              `${formatNumber(value)} ${unit}`
            }
          />

          <Line
            type="monotone"
            dataKey={dataKey}
            name={title}
            stroke={color}
            strokeWidth={2.5}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function ForecastChart({ forecast }) {
  if (
    !forecast ||
    !forecast.temperatures ||
    forecast.temperatures.length === 0
  ) {
    return null;
  }

  const {
    temperatures,
    predictions = [],
    intervalSeconds = 2,
  } = forecast;

  const chartData = temperatures.map(
    (temperature, index) => ({
      seconds:
        (index - temperatures.length + 1) *
        intervalSeconds,

      actual: temperature,
      predicted: null,
    })
  );

  chartData[
    chartData.length - 1
  ].predicted = temperatures[temperatures.length - 1];

  predictions.forEach(item => {
    chartData.push({
      seconds: item.step * intervalSeconds,
      actual: null,
      predicted: item.temperature,
    });
  });

  return (
    <div className="chart-card full">
      <div className="chart-heading heading-row">
        <div>
          <h3>
            Прогнозування температури CPU
          </h3>

          <p>
            Історія та прогноз на{" "}
            {predictions.length * intervalSeconds}{" "}
            секунд
          </p>
        </div>
      </div>

      <ResponsiveContainer
        width="100%"
        height={340}
      >
        <LineChart data={chartData}>
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="#e5e7eb"
          />

          <XAxis
            dataKey="seconds"
            tickFormatter={value =>
              `${value} с`
            }
          />

          <YAxis
            domain={["auto", "auto"]}
            unit="°C"
            width={65}
          />

          <Tooltip
            labelFormatter={value =>
              `Час: ${value} с`
            }
            formatter={value =>
              `${formatNumber(value)} °C`
            }
          />

          <Legend itemSorter={(item) => item.dataKey === "actual" ? 0 : item.dataKey === "predicted" ? 1 : 2} />

          <ReferenceLine
            x={0}
            stroke="#9ca3af"
            strokeDasharray="4 4"
          />

          <Line
            type="monotone"
            dataKey="actual"
            name="Фактична температура"
            stroke={colors.linear}
            strokeWidth={3}
            dot={{ r: 2 }}
            isAnimationActive={false}
          />

          <Line
            type="monotone"
            dataKey="predicted"
            name="Прогноз"
            stroke={colors.temperature}
            strokeWidth={3}
            strokeDasharray="7 4"
            dot={{ r: 4 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function EvaluationSection({ evaluation }) {
  if (!evaluation) return null;

  const comparison =
    evaluation.comparison || [];

  return (
    <section className="section-card">
      <div className="heading-row">
        <div>
          <h2>
            Оцінювання точності прогнозування
          </h2>

        </div>
      </div>

      <div className="result-cards">
        <div className="result-card">
          <span>MAE</span>

          <strong>
            {formatNumber(evaluation.mae, 4)} °C
          </strong>

          <small>
            Середня абсолютна похибка
          </small>
        </div>

        <div className="result-card">
          <span>RMSE</span>

          <strong>
            {formatNumber(evaluation.rmse, 4)} °C
          </strong>

          <small>
            Середньоквадратична похибка
          </small>
        </div>

        <div className="result-card">
          <span>
            Навчальні / тестові
          </span>

          <strong>
            {evaluation.trainSize} /{" "}
            {evaluation.testSize}
          </strong>

          <small>
            Кількість вимірювань
          </small>
        </div>
      </div>

      <h3>
        Фактична та прогнозована температура
      </h3>

      <ResponsiveContainer
        width="100%"
        height={320}
      >
        <LineChart data={comparison}>
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="#e5e7eb"
          />

          <XAxis
            dataKey="seconds"
            tickFormatter={value =>
              `${value} с`
            }
          />

          <YAxis
            domain={["auto", "auto"]}
            unit="°C"
            width={65}
          />

          <Tooltip
            formatter={value =>
              `${formatNumber(value)} °C`
            }
          />

          <Legend itemSorter={(item) => item.dataKey === "actual" ? 0 : item.dataKey === "predicted" ? 1 : 2} />

          <Line
            type="monotone"
            dataKey="actual"
            name="Фактична"
            stroke={colors.linear}
            strokeWidth={3}
            dot={{ r: 4 }}
            isAnimationActive={false}
          />

          <Line
            type="monotone"
            dataKey="predicted"
            name="Прогнозована"
            stroke={colors.temperature}
            strokeWidth={3}
            strokeDasharray="6 4"
            dot={{ r: 4 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Час</th>
              <th>Фактична, °C</th>
              <th>Прогноз, °C</th>
              <th>Похибка, °C</th>
            </tr>
          </thead>

          <tbody>
            {comparison.map(item => (
              <tr key={item.step}>
                <td>{item.seconds} с</td>

                <td>
                  {formatNumber(item.actual)}
                </td>

                <td>
                  {formatNumber(item.predicted)}
                </td>

                <td>
                  {formatNumber(item.error)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ComparisonSection({ comparison }) {
  if (!comparison) return null;

  const methods = comparison.methods || [];

  const best = methods.find(
    method =>
      method.id === comparison.bestMethodId
  );

  return (
    <section className="section-card">
      <div className="heading-row">
        <div>
          <h2>
            Порівняння алгоритмів прогнозування
          </h2>
        </div>
      </div>

      <p className="best-method">
        Найменша MAE на цьому наборі:{" "}
        <strong>
          {best?.name || "—"}
        </strong>{" "}
        ({formatNumber(best?.mae, 4)} °C)
      </p>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Алгоритм</th>
              <th>MAE, °C</th>
              <th>RMSE, °C</th>
            </tr>
          </thead>

          <tbody>
            {methods.map(method => (
              <tr
                key={method.id}
                className={
                  method.id ===
                  comparison.bestMethodId
                    ? "best-row"
                    : ""
                }
              >
                <td>
                  {method.name}

                  {method.id ===
                  comparison.bestMethodId
                    ? " ★"
                    : ""}
                </td>

                <td>
                  {formatNumber(method.mae, 4)}
                </td>

                <td>
                  {formatNumber(method.rmse, 4)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>
        Фактичні та прогнозовані температури
      </h3>

      <ResponsiveContainer
        width="100%"
        height={360}
      >
        <LineChart
          data={comparison.comparison || []}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="#e5e7eb"
          />

          <XAxis
            dataKey="seconds"
            tickFormatter={value =>
              `${value} с`
            }
          />

          <YAxis
            domain={["auto", "auto"]}
            unit="°C"
            width={65}
          />

          <Tooltip
            formatter={value =>
              `${formatNumber(value)} °C`
            }
          />

          <Legend />

          <Line
            type="monotone"
            dataKey="actual"
            name="Фактична"
            stroke={colors.actual}
            strokeWidth={3}
            dot={{ r: 4 }}
            isAnimationActive={false}
          />

          <Line
            type="monotone"
            dataKey="linear"
            name="Лінійна регресія"
            stroke={colors.linear}
            strokeWidth={2.5}
            dot={{ r: 3 }}
            isAnimationActive={false}
          />

          <Line
            type="monotone"
            dataKey="movingAverage"
            name="Ковзне середнє"
            stroke={colors.movingAverage}
            strokeWidth={2.5}
            strokeDasharray="6 3"
            dot={{ r: 3 }}
            isAnimationActive={false}
          />

          <Line
            type="monotone"
            dataKey="exponential"
            name="Експоненційне згладжування"
            stroke={colors.exponential}
            strokeWidth={2.5}
            strokeDasharray="3 3"
            dot={{ r: 3 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </section>
  );
}


export default function App() {
  const [showExperiments, setShowExperiments] = useState(false);
  const [metrics, setMetrics] = useState(null);
  const [history, setHistory] = useState([]);
  const [forecast, setForecast] = useState(null);

  const [
    evaluation,
    setEvaluation,
  ] = useState(null);

  const [
    comparison,
    setComparison,
  ] = useState(null);

  const [error, setError] = useState("");
  const [updated, setUpdated] = useState(null);

  useEffect(() => {
    let active = true;
    let loading = false;

    async function loadData() {
      if (loading) return;

      loading = true;

      try {
        const endpoints = [
          "/api/metrics",
          "/api/history",
          "/api/forecast",
          "/api/evaluation",
          "/api/comparison",
        ];

        const responses = await Promise.all(
          endpoints.map(endpoint =>
            fetch(`${API}${endpoint}`)
          )
        );

        if (
          responses.some(
            response => !response.ok
          )
        ) {
          throw new Error("API error");
        }

        const [
          metricsData,
          historyData,
          forecastData,
          evaluationData,
          comparisonData,
        ] = await Promise.all(
          responses.map(response =>
            response.json()
          )
        );

        if (!active) return;

        setMetrics(metricsData);
        setHistory(historyData);
        setForecast(forecastData);
        setEvaluation(evaluationData);
        setComparison(comparisonData);

        setUpdated(new Date());
        setError("");
      } catch (error) {
        if (active) {
          setError(
            "Не вдалося отримати дані. " +
            "Перевір backend на порту 3001."
          );
        }
      } finally {
        loading = false;
      }
    }

    loadData();

    const timer = setInterval(
      loadData,
      2000
    );

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const chartData = history.map(item => ({
    time: formatTime(item.timestamp),
    cpu: item.cpu,
    ram: item.ram,
    temperature: item.temperature,
  }));

  if (showExperiments) return <Experiments onBack={() => setShowExperiments(false)} />;

  return (
    <div className="dashboard">
      <header className="dashboard-header">
        <div className="header-brand">
          <div className="brand-icon">
            <Activity size={25} />
          </div>

          <div>
            <h1>Raspberry Monitor</h1>

            <p>
              Моніторинг та прогнозування
              температурних режимів
            </p>
          </div>
        </div>

        <div className="header-status">
          <button onClick={() => setShowExperiments(true)} style={{marginRight:16,padding:"10px 16px",borderRadius:10,border:"1px solid #2563eb",background:"#2563eb",color:"white",cursor:"pointer"}}>Історія та аналіз</button>
          <span
            className={`status-dot ${
              error ? "offline" : ""
            }`}
          />

          <span>
            {error
              ? "Немає з'єднання"
              : "Моніторинг активний"}
          </span>
        </div>
      </header>

      {error && (
        <div className="error-message">
          {error}
        </div>
      )}

      <div className="info-bar">
        <span>
          <Clock3 size={15} />

          Оновлено: {formatTime(updated)}
        </span>

        <span>
          <Database size={15} />

          Записів на графіках: {history.length}
        </span>

        <span>
          <TrendingUp size={15} />

          Інтервал: 2 секунди
        </span>
      </div>

      <div className="metrics">
        <MetricCard
          title="CPU"
          value={metrics?.cpu}
          unit="%"
          Icon={Cpu}
          color={colors.cpu}
        />

        <MetricCard
          title="RAM"
          value={metrics?.ram}
          unit="%"
          Icon={MemoryStick}
          color={colors.ram}
        />

        <MetricCard
          title="CPU TEMP"
          value={metrics?.temperature}
          unit="°C"
          Icon={Thermometer}
          color={colors.temperature}
        />
      </div>

      <div className="charts">
        <ChartCard
          title="Завантаження процесора"
          subtitle="Історія використання CPU"
          data={chartData}
          dataKey="cpu"
          color={colors.cpu}
          unit="%"
        />

        <ChartCard
          title="Використання оперативної пам'яті"
          subtitle="Історія використання RAM"
          data={chartData}
          dataKey="ram"
          color={colors.ram}
          unit="%"
        />

        <ChartCard
          title="Температура процесора"
          subtitle="Історія температурних вимірювань"
          data={chartData}
          dataKey="temperature"
          color={colors.temperature}
          unit="°C"
          full
        />

        <ForecastChart forecast={forecast} />
      </div>

      <EvaluationSection
        evaluation={evaluation}
      />

      <ComparisonSection
        comparison={comparison}
      />

      <footer className="dashboard-footer">
        Raspberry Monitor
      </footer>
    </div>
  );
}
