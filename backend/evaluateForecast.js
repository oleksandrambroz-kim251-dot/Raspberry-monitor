
const { predictAdaptiveTemperature } = require("./forecast");

// Середня абсолютна похибка
function calculateMAE(actual, predicted) {
  if (
    !Array.isArray(actual) ||
    !Array.isArray(predicted) ||
    actual.length === 0 ||
    actual.length !== predicted.length ||
    !actual.every(Number.isFinite) ||
    !predicted.every(Number.isFinite)
  ) {
    throw new Error("Некоректні дані для MAE");
  }

  const sum = actual.reduce((total, value, i) => {
    return total + Math.abs(value - predicted[i]);
  }, 0);

  return sum / actual.length;
}

// Середньоквадратична похибка
function calculateRMSE(actual, predicted) {
  if (
    !Array.isArray(actual) ||
    !Array.isArray(predicted) ||
    actual.length === 0 ||
    actual.length !== predicted.length ||
    !actual.every(Number.isFinite) ||
    !predicted.every(Number.isFinite)
  ) {
    throw new Error("Некоректні дані для RMSE");
  }

  const sum = actual.reduce((total, value, i) => {
    return total + (value - predicted[i]) ** 2;
  }, 0);

  return Math.sqrt(sum / actual.length);
}

// Оцінювання прогнозу
function evaluateForecast(
  temperatures,
  testSize = 5,
  intervalSeconds = 2
) {
  if (
    !Array.isArray(temperatures) ||
    !Number.isInteger(testSize) ||
    testSize < 1 ||
    temperatures.length < testSize + 2 ||
    !temperatures.every(Number.isFinite)
  ) {
    throw new Error(
      "Недостатньо або некоректні температурні дані"
    );
  }

  // Навчальні вимірювання
  const train = temperatures.slice(0, -testSize);

  // Фактичні тестові вимірювання
  const actual = temperatures.slice(-testSize);

  // Прогноз тільки за навчальними вимірюваннями
  const { windowSize, predictions } = predictAdaptiveTemperature(
    train,
    testSize
  );
  const predicted = predictions.map(item => item.temperature);

  if (
    predicted.length !== actual.length ||
    !predicted.every(Number.isFinite)
  ) {
    throw new Error(
      "Алгоритм повернув некоректний прогноз"
    );
  }

  const comparison = actual.map((value, index) => ({
    step: index + 1,
    seconds: (index + 1) * intervalSeconds,
    actual: value,
    predicted: predicted[index],
    error: Number(
      Math.abs(value - predicted[index]).toFixed(4)
    ),
  }));

  return {
    trainSize: train.length,
    windowSize,
    testSize: actual.length,

    mae: Number(
      calculateMAE(actual, predicted).toFixed(4)
    ),

    rmse: Number(
      calculateRMSE(actual, predicted).toFixed(4)
    ),

    comparison,
  };
}

module.exports = {
  calculateMAE,
  calculateRMSE,
  evaluateForecast,
};
