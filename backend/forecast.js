// Лінійна регресія
function linearRegression(values) {
  const n = values.length;
  if (n < 2 || !values.every(Number.isFinite)) return null;

  let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
  values.forEach((y, x) => {
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumXX += x * x;
  });

  const denominator = n * sumXX - sumX * sumX;
  if (denominator === 0) return null;

  const slope = (n * sumXY - sumX * sumY) / denominator;
  const intercept = (sumY - slope * sumX) / n;
  return { slope, intercept };
}

// Базова регресія
function predictTemperature(temperatures, steps = 5) {
  if (!Array.isArray(temperatures) ||
      !temperatures.every(value => typeof value === "number" && Number.isFinite(value)) ||
      !Number.isInteger(steps) || steps < 1) return [];

  const model = linearRegression(temperatures);
  if (!model) return [];

  return Array.from({ length: steps }, (_, i) => ({
    step: i + 1,
    temperature: Number((model.intercept + model.slope * (temperatures.length + i)).toFixed(2)),
  }));
}

function selectRegressionWindow(temperatures, horizon = 5) {
  const windows = [10, 15, 30].filter(size => size <= temperatures.length);
  if (!windows.length) return temperatures.length;

  let bestWindow = windows[windows.length - 1];
  let bestError = Infinity;

  for (const windowSize of windows) {
    let errorSum = 0;
    let comparisons = 0;

    for (let fold = 3; fold >= 1; fold--) {
      const trainEnd = temperatures.length - fold * horizon;
      if (trainEnd < windowSize) continue;

      const train = temperatures.slice(trainEnd - windowSize, trainEnd);
      const actual = temperatures.slice(trainEnd, trainEnd + horizon);
      const predicted = predictTemperature(train, horizon);
      if (predicted.length !== actual.length) continue;

      actual.forEach((value, i) => {
        errorSum += Math.abs(value - predicted[i].temperature);
        comparisons++;
      });
    }

    if (comparisons === 0) continue;
    const mae = errorSum / comparisons;
    if (mae < bestError - 1e-9 ||
        (Math.abs(mae - bestError) <= 1e-9 && windowSize > bestWindow)) {
      bestError = mae;
      bestWindow = windowSize;
    }
  }

  return bestWindow;
}

function predictAdaptiveTemperature(temperatures, steps = 5) {
  if (!Array.isArray(temperatures) || temperatures.length < 2 ||
      !temperatures.every(value => typeof value === "number" && Number.isFinite(value)) ||
      !Number.isInteger(steps) || steps < 1) {
    return { windowSize: null, predictions: [] };
  }

  const windowSize = selectRegressionWindow(temperatures, steps);
  return {
    windowSize,
    predictions: predictTemperature(temperatures.slice(-windowSize), steps),
  };
}

module.exports = {
  linearRegression,
  predictTemperature,
  selectRegressionWindow,
  predictAdaptiveTemperature,
};

// Гібридна модель
function fitThermalModel(history) {
  const rows = [];
  for (let i = 1; i < history.length; i++) {
    const a = history[i - 1], b = history[i];
    if (!Number.isFinite(a.temperature) || !Number.isFinite(b.temperature) ||
        !Number.isFinite(a.cpu)) continue;
    rows.push({ x: [1, (a.temperature - 50) / 10, (a.cpu - 50) / 50],
      y: b.temperature - a.temperature });
  }
  if (rows.length < 15) return null;
  const n = 3, A = Array.from({length:n},()=>Array(n).fill(0)), B=Array(n).fill(0);
  for (const {x,y} of rows) for (let i=0;i<n;i++) {
    B[i] += x[i]*y;
    for(let j=0;j<n;j++) A[i][j]+=x[i]*x[j];
  }
  [2,8,8].forEach((v,i)=>A[i][i]+=v);
  for(let i=0;i<n;i++) {
    let pivot=i;
    for(let k=i+1;k<n;k++) if(Math.abs(A[k][i])>Math.abs(A[pivot][i])) pivot=k;
    if(Math.abs(A[pivot][i])<1e-10) return null;
    [A[i],A[pivot]]=[A[pivot],A[i]]; [B[i],B[pivot]]=[B[pivot],B[i]];
    const d=A[i][i]; for(let j=i;j<n;j++) A[i][j]/=d; B[i]/=d;
    for(let k=0;k<n;k++) if(k!==i) {
      const f=A[k][i]; for(let j=i;j<n;j++) A[k][j]-=f*A[i][j]; B[k]-=f*B[i];
    }
  }
  return B;
}
function predictThermal(history, steps) {
  const coefficients=fitThermalModel(history);
  if (!coefficients) return [];
  let temperature=history[history.length-1].temperature;
  const cpu=history.slice(-5).reduce((s,x)=>s+x.cpu,0)/Math.min(5,history.length);
  if(!Number.isFinite(cpu)||!Number.isFinite(temperature)) return [];
  return Array.from({length:steps},(_,i)=>{
    const change=coefficients[0]+coefficients[1]*(temperature-50)/10+coefficients[2]*(cpu-50)/50;
    temperature += Math.max(-1.5,Math.min(1.5,change));
    return {step:i+1,temperature:Number(temperature.toFixed(2))};
  });
}
function predictHybridTemperature(history, steps=5) {
  if(!Array.isArray(history)||history.length<10||!Number.isInteger(steps)||steps<1||steps>30 ||
     !history.every(x=>Number.isFinite(x.temperature)&&Number.isFinite(x.cpu)))
    return {method:'unavailable',windowSize:null,predictions:[]};
  const temps=history.map(x=>x.temperature);
  const candidates=['persistence','adaptive-linear','thermal-arx'];
  const errors=Object.fromEntries(candidates.map(x=>[x,[]]));
  for(let fold=3;fold>=1;fold--) {
    const end=history.length-fold*steps;
    if(end<20) continue;
    const past=history.slice(0,end), actual=history.slice(end,end+steps);
    const options={
      persistence:Array.from({length:steps},()=>past[past.length-1].temperature),
      'adaptive-linear':predictAdaptiveTemperature(past.map(x=>x.temperature),steps).predictions.map(x=>x.temperature),
      'thermal-arx':predictThermal(past,steps).map(x=>x.temperature),
    };
    for(const method of candidates) if(options[method].length===actual.length)
      actual.forEach((x,i)=>errors[method].push(Math.abs(x.temperature-options[method][i])));
  }
  const means=candidates.map(method=>({method,mae:errors[method].length===0?Infinity:
    errors[method].reduce((a,b)=>a+b,0)/errors[method].length}));
  means.sort((a,b)=>a.mae-b.mae);
  let method=Number.isFinite(means[0].mae)?means[0].method:'persistence';
  const adaptive=predictAdaptiveTemperature(temps,steps);
  const thermal=predictThermal(history,steps);
  if(method==='thermal-arx'&&thermal.length!==steps) method='persistence';
  if(method==='adaptive-linear'&&adaptive.predictions.length!==steps) method='persistence';
  const predictions=method==='thermal-arx'?thermal:method==='adaptive-linear'?adaptive.predictions:
    Array.from({length:steps},(_,i)=>({step:i+1,temperature:Number(temps[temps.length-1].toFixed(2))}));
  return {method,windowSize:method==='adaptive-linear'?adaptive.windowSize:null,predictions,
    validation:means.map(x=>({method:x.method,mae:Number.isFinite(x.mae)?Number(x.mae.toFixed(4)):null}))};
}
module.exports.predictThermal=predictThermal;
module.exports.predictHybridTemperature=predictHybridTemperature;
