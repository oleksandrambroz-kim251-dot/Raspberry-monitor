
const { predictTemperature } = require("./forecast");


const temperatures = [
  42.1,
  42.5,
  43.0,
  43.4,
  44.1,
  44.5,
  45.2,
  45.8,
  46.3,
  47.0,
];

console.log("Тестові температури:");
console.log(temperatures);

const predictions = predictTemperature(
  temperatures,
  5
);

console.log("\nПрогноз температури:");

predictions.forEach((item) => {
  console.log(
    `Через ${item.step * 2} с: ${item.temperature}°C`
  );
});
