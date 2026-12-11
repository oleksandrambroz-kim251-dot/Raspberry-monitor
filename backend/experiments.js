const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { randomUUID, timingSafeEqual } = require('crypto');
const { predictHybridTemperature } = require('./forecast');
const {createComparison} = require('./forecastComparison');

module.exports = function installExperiments(app, { dataDir, csvFile }) {
  const comparison = createComparison(dataDir);
  const sessionsFile = path.join(dataDir, 'experiments.json');
  const forecastFile = path.join(dataDir, 'forecast_observations.csv');
  const controlToken = process.env.MONITOR_CONTROL_TOKEN || '';
  const MAX_ROWS = 200000;
  const MAX_TEMP = Number(process.env.MONITOR_MAX_TEMP || 80);
  let sessions = [];
  try { sessions = JSON.parse(fs.readFileSync(sessionsFile, 'utf8')); } catch { sessions = []; }
  if (!fs.existsSync(forecastFile)) fs.writeFileSync(forecastFile, 'issuedAt,targetAt,predicted,actual,windowSize\n');
  const pending = [];
  const recent = [];
  let child = null;
  let activeId = null;
  let lastStatus = '';
  function save() { fs.writeFileSync(sessionsFile, JSON.stringify(sessions, null, 2)); }
  function fail(res, status, message) { return res.status(status).json({ error: message }); }
  function authorized(req, res, next) {
    if (!controlToken) return fail(res, 503, 'Для керування експериментами задайте MONITOR_CONTROL_TOKEN на backend');
    const supplied = req.get('x-monitor-token') || '';
    const a = Buffer.from(supplied); const b = Buffer.from(controlToken);
    if (a.length !== b.length || !timingSafeEqual(a,b)) return fail(res, 403, 'Невірний токен керування');
    next();
  }
  function parseCsv(file, from, to, maxRows = MAX_ROWS) {
    if (!fs.existsSync(file)) return [];
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    const result = [];
    for (let i=1;i<lines.length;i++) {
      if (!lines[i]) continue;
      const c = lines[i].split(',');
      const t = Date.parse(c[0]);
      if (!Number.isFinite(t) || t < from || t > to) continue;
      if (file === csvFile) result.push({timestamp:c[0],cpu:valid(c[1]),ram:valid(c[2]),temperature:valid(c[3])});
      else result.push({issuedAt:c[0],targetAt:c[1],predicted:valid(c[2]),actual:valid(c[3]),windowSize:valid(c[4])});
      if (result.length > maxRows) throw new Error('Завеликий період: оберіть коротший проміжок');
    }
    return result;
  }
  function valid(s) { return s === '' || s === undefined ? null : (Number.isFinite(Number(s)) ? Number(s) : null); }
  function finish(id, reason) {
    const s = sessions.find(x=>x.id===id);
    if (s && !s.endedAt) { s.endedAt = new Date().toISOString(); s.status = reason; save(); }
  }
  function stopStress(reason='stopped') {
    if (child) {
      const running = child;
      child = null;
      try { running.kill('SIGTERM'); } catch {}
    }
    if (activeId) { finish(activeId, reason); activeId = null; }
    lastStatus = reason;
  }
  function onMetric(m) {
    try { comparison.onMetric(m); } catch(e) { console.warn('Comparison logging:',e.message); }
    const time = Date.parse(m.timestamp);
    if (!Number.isFinite(time)) return;
    for (let i=pending.length-1;i>=0;i--) {
      const p=pending[i];
      if (time >= p.targetAt) {
        fs.appendFileSync(forecastFile, `${p.issuedAt},${new Date(p.targetAt).toISOString()},${p.predicted},${m.temperature ?? ''},${p.windowSize}\n`);
        pending.splice(i,1);
      }
    }
    if (Number.isFinite(m.temperature)) {
      recent.push({temperature:m.temperature,cpu:m.cpu}); if (recent.length>90) recent.shift();
      if (recent.length>=10) {
        try {
          const p=predictHybridTemperature(recent,5);
          if (p && Array.isArray(p.predictions)) {
            p.predictions.forEach((value,i)=> {
              if (Number.isFinite(value?.temperature)) pending.push({issuedAt:m.timestamp,targetAt:time+(i+1)*2000,predicted:value.temperature,windowSize:p.windowSize});
            });
          }
        } catch(e) { console.warn('Forecast logging:',e.message); }
      }
    }
    if (child && (!Number.isFinite(m.temperature) || m.temperature >= MAX_TEMP)) stopStress('safety-stop');
  }
  app.get('/api/experiments', (req,res)=>res.json({sessions,stressRunning:!!child,stressStatus:lastStatus,controlConfigured:!!controlToken}));
  app.get('/api/experiments/history', (req,res)=>{
    const from=Date.parse(req.query.from), to=Date.parse(req.query.to);
    if (!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>7*86400000) return fail(res,400,'Вкажіть коректний період до 7 діб');
    try {
      const measurements=parseCsv(csvFile,from,to);
      const observations=parseCsv(forecastFile,from,to);
      const allMeasurements=parseCsv(csvFile,Math.max(0,from-60000),to);
      const source=allMeasurements.filter(x=>Number.isFinite(x.temperature));
      const indexed=new Map(source.map(x=>[Date.parse(x.timestamp),x.temperature]));
      const matched=observations.map(x=>{
        const issued=Date.parse(x.issuedAt), target=Date.parse(x.targetAt);
        const horizonSeconds=(target-issued)/1000;
        const baseline=indexed.get(issued);
        return {...x,baseline:Number.isFinite(baseline)?baseline:null,horizonSeconds};
      });
      const pairs=matched.filter(x=>Number.isFinite(x.actual)&&Number.isFinite(x.predicted)&&Number.isFinite(x.baseline)&&Number.isFinite(x.horizonSeconds)&&x.horizonSeconds>0);
      const score=(items,key)=>items.length?{
        mae:items.reduce((s,x)=>s+Math.abs(x.actual-x[key]),0)/items.length,
        rmse:Math.sqrt(items.reduce((s,x)=>s+(x.actual-x[key])**2,0)/items.length)
      }:{mae:null,rmse:null};
      const adaptive=score(pairs,'predicted'), baseline=score(pairs,'baseline');
      const horizons=[...new Set(pairs.map(x=>x.horizonSeconds))].sort((a,b)=>a-b).map(seconds=>{
        const group=pairs.filter(x=>x.horizonSeconds===seconds);
        return {seconds,count:group.length,adaptive:score(group,'predicted'),baseline:score(group,'baseline')};
      });
      const skill=baseline.mae>0?100*(1-adaptive.mae/baseline.mae):null;
      const detailed = comparison.history(from,to);
      res.json({measurements,observations:matched,comparison:detailed,statistics:{count:measurements.length,mae:adaptive.mae,rmse:adaptive.rmse,predictionCount:pairs.length,baselineMae:baseline.mae,baselineRmse:baseline.rmse,skillPercent:skill,horizons,matchedCount:pairs.length,unmatchedCount:matched.length-pairs.length}});
    } catch(e) { fail(res,400,e.message); }
  });
  app.post('/api/experiments/start',authorized,(req,res)=>{
    if (sessions.some(x=>!x.endedAt)) return fail(res,409,'Спочатку завершіть поточний експеримент');
    const {name,type,users,cpuLoad,durationSeconds} = req.body||{};
    if (!['web','cpu'].includes(type)) return fail(res,400,'Невірний тип експерименту');
    const duration=Number(durationSeconds);
    if (!Number.isInteger(duration)||duration<10||duration>3600) return fail(res,400,'Тривалість 10–3600 секунд');
    if (type==='web' && (!Number.isInteger(Number(users))||Number(users)<1||Number(users)>1000)) return fail(res,400,'Некоректна кількість користувачів');
    if (type==='cpu' && ![0,25,50,75,100].includes(Number(cpuLoad))) return fail(res,400,'Навантаження 0/25/50/75/100%');
    const s={id:randomUUID(),name:String(name||'Експеримент').slice(0,100),type,users:type==='web'?Number(users):null,cpuLoad:type==='cpu'?Number(cpuLoad):null,durationSeconds:duration,startedAt:new Date().toISOString(),endedAt:null,status:'running'};
    sessions.push(s); save();
    if (type==='cpu' && Number(cpuLoad)>0) {
      try { execFileSync('which',['stress-ng'],{timeout:2000}); } catch { sessions.pop();save();return fail(res,503,'Встановіть stress-ng: sudo apt install stress-ng'); }
      try {
        child=spawn('stress-ng',['--cpu','4','--cpu-load',String(cpuLoad),'--timeout',`${duration}s`],{stdio:'ignore'});
        activeId=s.id;
        child.on('error',()=>stopStress('failed'));
        child.on('exit',()=>{if(activeId===s.id){child=null;activeId=null;finish(s.id,'completed');lastStatus='completed';}});
      } catch(e) { sessions.pop();save();return fail(res,500,e.message); }
    }
    res.json(s);
  });
  app.post('/api/experiments/:id/stop',authorized,(req,res)=>{
    const s=sessions.find(x=>x.id===req.params.id);
    if (!s||s.endedAt) return fail(res,404,'Активний експеримент не знайдено');
    if (activeId===s.id) stopStress('stopped'); else finish(s.id,'completed');
    res.json(s);
  });
  setInterval(()=>{
    const now=Date.now();
    for(const s of sessions.filter(x=>!x.endedAt)) {
      if(now-Date.parse(s.startedAt)>=s.durationSeconds*1000+5000) {
        if(activeId===s.id) stopStress('completed'); else finish(s.id,'completed');
      }
    }
  },2000).unref();
  return {onMetric};
};
