
const { predictTemperature } = require("./forecast");

const {
  testTemperatures,
  calculateMAE,
  calculateRMSE,
} = require("./evaluateForecast");

// Ковзне середнє
function movingAverage(
  values,
  steps = 5,
  windowSize = 5
) {
  if (!values.length || steps < 1) return [];

  const recentValues = values.slice(-windowSize);

  const average =
    recentValues.reduce((sum, value) => {
      return sum + value;
    }, 0) / recentValues.length;

  return Array.from({ length: steps }, (_, i) => ({
    step: i + 1,
    temperature: Number(average.toFixed(2)),
  }));
}

// Просте експоненційне згладжування
function exponentialSmoothing(
  values,
  steps = 5,
  alpha = 0.5
) {
  if (
    !values.length ||
    steps < 1 ||
    alpha <= 0 ||
    alpha > 1
  ) {
    return [];
  }

  let level = values[0];

  for (let i = 1; i < values.length; i++) {
    level =
      alpha * values[i] +
      (1 - alpha) * level;
  }

  return Array.from({ length: steps }, (_, i) => ({
    step: i + 1,
    temperature: Number(level.toFixed(2)),
  }));
}

const METHODS = [
  {
    id: "linear",
    name: "Лінійна регресія",
    predict: (train, steps) =>
      predictTemperature(train, steps),
  },
  {
    id: "moving-average",
    name: "Ковзне середнє (5)",
    predict: (train, steps) =>
      movingAverage(train, steps, 5),
  },
  {
    id: "exponential",
    name: "Експоненційне згладжування (α=0,5)",
    predict: (train, steps) =>
      exponentialSmoothing(train, steps, 0.5),
  },
];

function compareAlgorithms(
  temperatures = testTemperatures,
  testSize = 5,
  intervalSeconds = 2
) {
  if (
    !Array.isArray(temperatures) ||
    !Number.isInteger(testSize) ||
    testSize < 1 ||
    temperatures.length < testSize + 2 ||
    !temperatures.every(
      value =>
        typeof value === "number" &&
        Number.isFinite(value)
    )
  ) {
    throw new Error(
      "Недостатньо або некоректні температурні дані"
    );
  }

  // Хронологічне розділення даних
  const train = temperatures.slice(0, -testSize);
  const actual = temperatures.slice(-testSize);

  // Оцінювання кожного алгоритму
  const methods = METHODS.map(method => {
    const forecast = method.predict(
      train,
      testSize
    );

    const predicted = forecast.map(
      item => item.temperature
    );

    const mae = calculateMAE(
      actual,
      predicted
    );

    const rmse = calculateRMSE(
      actual,
      predicted
    );

    return {
      id: method.id,
      name: method.name,
      mae: Number(mae.toFixed(4)),
      rmse: Number(rmse.toFixed(4)),
      predicted,
    };
  });

  // Вибір найточнішого за MAE
  const sortedMethods = [...methods].sort(
    (a, b) =>
      a.mae - b.mae ||
      a.rmse - b.rmse
  );

  const winner = sortedMethods[0];

  // Дані для графіка React
  const comparison = actual.map(
    (temperature, index) => ({
      step: index + 1,
      seconds: (index + 1) * intervalSeconds,
      actual: temperature,
      linear: methods[0].predicted[index],
      movingAverage: methods[1].predicted[index],
      exponential: methods[2].predicted[index],
    })
  );

  return {
    trainSize: train.length,
    testSize: actual.length,
    intervalSeconds,
    methods,
    bestMethodId: winner.id,
    bestMethodName: winner.name,
    comparison,
  };
}

if (require.main === module) {
  const result = compareAlgorithms();

  console.log(
    "\nПОРІВНЯННЯ АЛГОРИТМІВ ПРОГНОЗУВАННЯ\n"
  );

  console.log(
    "Навчальних вимірювань:",
    result.trainSize
  );

  console.log(
    "Тестових вимірювань:",
    result.testSize
  );

  result.methods.forEach(method => {
    console.log(`\n${method.name}`);
    console.log(`MAE: ${method.mae} °C`);
    console.log(`RMSE: ${method.rmse} °C`);
  });

  console.log(
    "\nНайточніший алгоритм за MAE:",
    result.bestMethodName
  );
}

module.exports = {
  movingAverage,
  exponentialSmoothing,
  compareAlgorithms,
};
