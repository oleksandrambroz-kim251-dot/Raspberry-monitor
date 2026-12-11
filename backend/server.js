
const express = require("express");
const cors = require("cors");
const si = require("systeminformation");

const fs = require("fs");
const path = require("path");

const { execFile } = require("child_process");
const { promisify } = require("util");

const { predictAdaptiveTemperature, predictHybridTemperature } = require("./forecast");
const { evaluateForecast } = require("./evaluateForecast");
const { compareAlgorithms } = require("./compareAlgorithms");

const execFileAsync = promisify(execFile);

const app = express();

const PORT = 3001;
const INTERVAL = 2000;

const DATA_DIR = path.join(__dirname, "data");
const CSV_FILE = path.join(DATA_DIR, "measurements.csv");

app.use(cors());
app.use(express.json());

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

if (!fs.existsSync(CSV_FILE)) {
  fs.writeFileSync(
    CSV_FILE,
    "timestamp,cpu,ram,temperature,platform\n",
    "utf8"
  );
}

const experiments = require("./experiments")(app, { dataDir: DATA_DIR, csvFile: CSV_FILE });

async function getTemperature() {
  if (process.platform === "linux") {
    try {
      const { stdout } = await execFileAsync(
        "vcgencmd",
        ["measure_temp"],
        { timeout: 3000 }
      );

      const match = stdout.match(/temp=([\d.]+)/);

      if (match) {
        const temperature = Number(match[1]);

        if (Number.isFinite(temperature) && temperature > 0) {
          return temperature;
        }
      }
    } catch (error) {
      console.warn(
        "vcgencmd недоступний, використовується резервний метод"
      );
    }
  }

  try {
    const temperatureData = await si.cpuTemperature();
    const value = temperatureData.main;

    if (Number.isFinite(value) && value > 0) {
      return Number(value.toFixed(2));
    }

    return null;
  } catch (error) {
    return null;
  }
}

async function getMetrics() {
  const [cpuData, memoryData, temperature] =
    await Promise.all([
      si.currentLoad(),
      si.mem(),
      getTemperature(),
    ]);

  return {
    timestamp: new Date().toISOString(),

    cpu: Number(cpuData.currentLoad.toFixed(2)),

    ram: Number(
      (
        (memoryData.used / memoryData.total) *
        100
      ).toFixed(2)
    ),

    temperature,
    platform: process.platform,
  };
}

function readHistory(limit = 100) {
  const content = fs.readFileSync(CSV_FILE, "utf8");

  const lines = content
    .trim()
    .split(/\r?\n/)
    .slice(1);

  return lines
    .filter(line => line.trim() !== "")
    .slice(-limit)
    .map(line => {
      const [
        timestamp,
        cpu,
        ram,
        temperature,
        platform,
      ] = line.split(",");

      return {
        timestamp,

        cpu: cpu === "" ? null : Number(cpu),

        ram: ram === "" ? null : Number(ram),

        temperature:
          temperature === ""
            ? null
            : Number(temperature),

        platform,
      };
    });
}

function recentRealTemperatures(history, count = 30) {
  const tail = [];

  for (let i = history.length - 1; i >= 0; i--) {
    const item = history[i];

    if (!Number.isFinite(item.temperature)) {
      break;
    }

    if (tail.length > 0) {
      const next = tail[0];

      const delta =
        Date.parse(next.timestamp) -
        Date.parse(item.timestamp);

      if (
        !Number.isFinite(delta) ||
        delta < 1000 ||
        delta > 4000
      ) {
        break;
      }
    }

    tail.unshift(item);

    if (tail.length >= count) {
      break;
    }
  }

  return tail.map(item => item.temperature);
}

function recentRealMetrics(history, count = 90) {
  const tail = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const item = history[i];
    if (!Number.isFinite(item.temperature) || !Number.isFinite(item.cpu)) break;
    if (tail.length) {
      const delta = Date.parse(tail[0].timestamp) - Date.parse(item.timestamp);
      if (!Number.isFinite(delta) || delta < 1000 || delta > 4000) break;
    }
    tail.unshift(item);
    if (tail.length >= count) break;
  }
  return tail;
}

function getDataset(minCount) {
  const history = readHistory(200);

  const temperatures =
    recentRealTemperatures(history, 30);

  if (temperatures.length < minCount) {
    return {
      source: "real",
      ready: false,
      temperatures,
      required: minCount,
      available: temperatures.length,
    };
  }

  return {
    source: "real",
    ready: true,
    temperatures,
    required: minCount,
    available: temperatures.length,
  };
}

app.get("/api/metrics", async (req, res) => {
  try {
    const metrics = await getMetrics();

    res.json({
      source: "real",
      ...metrics,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      source: "real",
      error: "Не вдалося отримати реальні метрики",
    });
  }
});

app.get("/api/history", (req, res) => {
  try {
    res.json(readHistory(100));
  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Не вдалося прочитати історію",
    });
  }
});

app.get("/api/forecast", (req, res) => {
  try {
    const dataset = getDataset(10);

    if (!dataset.ready) {
      return res.status(200).json({
        source: "real",
        ready: false,
        message: "Очікування реальних температурних вимірювань",
        required: dataset.required,
        available: dataset.available,
        intervalSeconds: 2,
        temperatures: dataset.temperatures,
        predictions: [],
      });
    }

    const history = recentRealMetrics(readHistory(200), 90);
    const result = history.length >= 10
      ? predictHybridTemperature(history, 5)
      : { method: "adaptive-linear", ...predictAdaptiveTemperature(dataset.temperatures, 5) };
    const { windowSize, predictions, method, validation } = result;

    res.json({
      source: "real",
      ready: true,
      intervalSeconds: 2,
      temperatures: dataset.temperatures,
      predictions,
      windowSize,
      method,
      validation,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      source: "real",
      error: "Помилка прогнозування",
    });
  }
});

app.get("/api/evaluation", (req, res) => {
  try {
    const dataset = getDataset(20);

    if (!dataset.ready) {
      return res.status(200).json({
        source: "real",
        ready: false,
        message: "Недостатньо реальних даних для оцінювання",
        required: dataset.required,
        available: dataset.available,
        algorithm: "adaptive-linear-regression",
        intervalSeconds: 2,
        trainSize: 0,
        testSize: 0,
        mae: null,
        rmse: null,
        comparison: [],
      });
    }

    const result = evaluateForecast(
      dataset.temperatures,
      5,
      2
    );

    res.json({
      source: "real",
      ready: true,
      intervalSeconds: 2,
      algorithm: "adaptive-linear-regression",
      ...result,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      source: "real",
      error: "Помилка оцінювання",
    });
  }
});

app.get("/api/comparison", (req, res) => {
  try {
    const dataset = getDataset(20);

    if (!dataset.ready) {
      return res.status(200).json({
        source: "real",
        ready: false,
        message: "Недостатньо реальних даних для порівняння",
        required: dataset.required,
        available: dataset.available,
        methods: [],
        comparison: [],
      });
    }

    const result = compareAlgorithms(
      dataset.temperatures,
      5,
      2
    );

    res.json({
      source: "real",
      ready: true,
      ...result,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      source: "real",
      error: "Помилка порівняння алгоритмів",
    });
  }
});

app.get("/", (req, res) => {
  res.json({
    name: "Raspberry Monitor API",
    status: "running",
    dataSource: "real-only",
    endpoints: [
      "/api/metrics",
      "/api/history",
      "/api/forecast",
      "/api/evaluation",
      "/api/comparison",
    ],
  });
});

let collecting = false;

async function collectMetrics() {
  if (collecting) return;

  collecting = true;

  try {
    const metrics = await getMetrics();

    const row = [
      metrics.timestamp,
      metrics.cpu,
      metrics.ram,
      metrics.temperature ?? "",
      metrics.platform,
    ].join(",");

    fs.appendFileSync(
      CSV_FILE,
      row + "\n",
      "utf8"
    );
    experiments.onMetric(metrics);

    console.log(
      `CPU: ${metrics.cpu}% | ` +
      `RAM: ${metrics.ram}% | ` +
      `TEMP: ${metrics.temperature ?? "N/A"}°C`
    );
  } catch (error) {
    console.error("Collection error:", error);
  } finally {
    collecting = false;
  }
}

app.listen(PORT, "0.0.0.0", () => {
  console.log(
    `Raspberry Monitor API running on port ${PORT}`
  );


  collectMetrics();

  setInterval(collectMetrics, INTERVAL);
});
