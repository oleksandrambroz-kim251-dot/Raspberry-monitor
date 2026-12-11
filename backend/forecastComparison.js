'use strict';
const fs = require('fs');
const path = require('path');
const {predictAdaptiveTemperature, predictThermal, predictHybridTemperature} = require('./forecast');
const METHODS = ['baseline','adaptive','arx','hybrid'];
const HORIZONS = [2,4,6,8,10];
const HEADER = 'issuedAt,targetAt,horizonSeconds,method,predicted,actual\n';
const isNum = Number.isFinite;
const round = x => Math.round(x * 10000) / 10000;
const score = values => values.length ? {count:values.length,mae:round(values.reduce((s,v)=>s+Math.abs(v.actual-v.predicted),0)/values.length),rmse:round(Math.sqrt(values.reduce((s,v)=>s+(v.actual-v.predicted)**2,0)/values.length))} : {count:0,mae:null,rmse:null};
function createComparison(dataDir) {
  const file = path.join(dataDir,'forecast_comparison.csv');
  if (!fs.existsSync(file)) fs.writeFileSync(file,HEADER);
  const recent = [], pending = [];
  function onMetric(m) {
    const t=Date.parse(m.timestamp);
    if(!isNum(t)||!isNum(m.temperature)||!isNum(m.cpu)) return;
    const completed=[];
    for(let i=pending.length-1;i>=0;i--) {
      const p=pending[i];
      if(t>=p.targetAt) {
        if(Math.abs(t-p.targetAt)<=1250) completed.push(`${p.issuedAt},${new Date(p.targetAt).toISOString()},${p.horizonSeconds},${p.method},${p.predicted},${m.temperature}`);
        pending.splice(i,1);
      }
    }
    if(completed.length) fs.appendFileSync(file,completed.reverse().join('\n')+'\n');
    recent.push({temperature:m.temperature,cpu:m.cpu});
    if(recent.length>90) recent.shift();
    if(recent.length<30) return;
    const temps=recent.map(x=>x.temperature), last=m.temperature;
    const adaptive=predictAdaptiveTemperature(temps,5).predictions;
    const arx=predictThermal(recent,5);
    const hybrid=predictHybridTemperature(recent,5).predictions;
    const predictions={baseline:Array(5).fill(last),adaptive:adaptive.map(x=>x.temperature),arx:arx.map(x=>x.temperature),hybrid:hybrid.map(x=>x.temperature)};
    for(const method of METHODS) {
      if(predictions[method].length!==5) continue;
      predictions[method].forEach((predicted,i)=>{
        if(isNum(predicted)) pending.push({issuedAt:m.timestamp,targetAt:t+HORIZONS[i]*1000,horizonSeconds:HORIZONS[i],method,predicted});
      });
    }
    if(pending.length>500) pending.splice(0,pending.length-500);
  }
  function history(from,to) {
    const lines=fs.readFileSync(file,'utf8').trim().split(/\r?\n/);
    const observations=[];
    for(const line of lines.slice(1)) {
      const c=line.split(',');if(c.length!==6)continue;
      const issued=Date.parse(c[0]), target=Date.parse(c[1]);
      if(!isNum(issued)||!isNum(target)||issued<from||issued>to||!METHODS.includes(c[3]))continue;
      const horizonSeconds=Number(c[2]),predicted=Number(c[4]),actual=Number(c[5]);
      if(!HORIZONS.includes(horizonSeconds)||![predicted,actual].every(isNum))continue;
      observations.push({issuedAt:c[0],targetAt:c[1],horizonSeconds,method:c[3],predicted,actual});
      if(observations.length>100000)throw Error('Завеликий період для порівняння');
    }
    const groups=new Map();
    for(const x of observations){const key=`${x.issuedAt}|${x.horizonSeconds}`;if(!groups.has(key))groups.set(key,new Map());groups.get(key).set(x.method,x);}
    const complete=[...groups.values()].filter(g=>METHODS.every(method=>g.has(method)));
    const pairs=complete.flatMap(g=>METHODS.map(method=>g.get(method)));
    const overall=Object.fromEntries(METHODS.map(method=>[method,score(pairs.filter(x=>x.method===method))]));
    const horizons=HORIZONS.map(seconds=>({seconds,methods:Object.fromEntries(METHODS.map(method=>[method,score(pairs.filter(x=>x.method===method&&x.horizonSeconds===seconds))]))}));
    return {observations:pairs,statistics:{overall,horizons,matchedPoints:complete.length,excludedPoints:groups.size-complete.length}};
  }
  return {onMetric,history};
}
module.exports={createComparison,METHODS,HORIZONS};
