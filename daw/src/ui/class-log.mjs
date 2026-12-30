// Only coarse learning outcomes. Never save source names, PCM, project IDs or waveform data.
const prefix='ms.studioClass.10.';
const slots=['1','2','3'];
let slot='1';
try {
  const saved=sessionStorage.getItem(prefix+'student')||localStorage.getItem(prefix+'student');
  if(slots.includes(saved))slot=saved;
} catch {}
const memory=new Map();
const coachIds=['coach-eq','coach-comp'];
const allowed=new Set(['mix14','mix15','mix16','mix17','mix18','ear','ear-comp',...coachIds,'vocal','metal','room','echo','pan','mix','fade','cut','intro','reverse','ride','low','mud','air','comp','sat','duck','width','margin','sweep','throw']);
const vocalKeys=['backing','send','start','end'];
const validVocal=x=>x.result==='compared'&&typeof x.solo==='boolean'&&[0,1,2].includes(x.choice)&&
  vocalKeys.every(k=>Number.isFinite(x[k]))&&x.backing>=-60&&x.backing<=6&&x.send>=0&&x.send<=100&&
  x.start>=0&&x.end>x.start&&x.end-x.start<=8.01;
const valid=x=>x&&allowed.has(x.id)&&['yes','no','unsure','compared'].includes(x.result)&&
  [0,1,2].includes(x.level)&&Number.isSafeInteger(x.time)&&x.time>=0&&x.time<8640000000000000&&
  (!coachIds.includes(x.id)||(x.result==='compared'&&[0,1,2].includes(x.choice)&&[0,1].includes(x.order)&&
    typeof x.solo==='boolean'&&typeof x.warn==='boolean'&&Number.isFinite(x.start)&&Number.isFinite(x.end)&&
    x.start>=0&&x.end>x.start&&x.end-x.start<=8.01&&['from','to'].every(k=>Number.isFinite(x[k])&&
      (x.id==='coach-eq'?x[k]>=-12&&x[k]<=12:x[k]>=-36&&x[k]<=0))))&&
  (!/^mix1[4-7]$/.test(x.id)||(x.result==='compared'&&[0,1,2].includes(x.choice)&&[0,1].includes(x.order)))&&
  (x.id!=='mix18'||(x.result==='compared'&&['SAFE','HEADROOM_WARN','OVERLOAD'].includes(x.verdict)))&&
  (x.id!=='ear'||([0,1,2].includes(x.band)&&[0,1,2].includes(x.pick)&&x.result===(x.band===x.pick?'yes':'no')))&&
  (x.id!=='ear-comp'||(x.result==='compared'&&[0,1,2].includes(x.choice)&&[0,1].includes(x.order)&&
    Number.isFinite(x.attack)&&x.attack>=1&&x.attack<=1000&&Number.isFinite(x.release)&&x.release>=1&&x.release<=1000))&&
  (x.id!=='vocal'||validVocal(x))&&
  (x.id!=='metal'||[x.from,x.to,x.start,x.end].every(Number.isFinite));
function read(){
  const key=prefix+slot;
  let data=memory.get(slot)||{keep:true,rows:[]};
  try{
    const raw=localStorage.getItem(key);
    if(raw===null)return {keep:true,rows:[]};
    const saved=JSON.parse(raw);
    if(saved?.keep===false)return {keep:false,rows:data.keep?[]:data.rows};
    if(Array.isArray(saved?.rows))return {keep:true,rows:saved.rows.filter(valid).slice(0,60)};
  }catch{}
  return {...data,temporary:true};
}
function save(keep,rows){
  const data={keep,rows:rows.slice(0,60)};
  memory.set(slot,data);
  try{
    localStorage.setItem(prefix+slot,JSON.stringify(keep?data:{keep:false}));
  }catch{
    // A quota failure must not discard an attempt from this tab.
    if(!keep)try{localStorage.removeItem(prefix+slot)}catch{}
    sessionOnly.add(slot);
  }
}
const sessionOnly=new Set();
function state(){
  return sessionOnly.has(slot)?{...memory.get(slot),temporary:true}:read();
}
export const journal={
  get slot(){return slot},
  get legacyKey(){return 'ms.studioClass.08.progress'+(slot==='1'?'':'.'+slot)},
  select(value){
    if(!slots.includes(value))return;
    slot=value;
    try{sessionStorage.setItem(prefix+'student',slot);localStorage.setItem(prefix+'student',slot)}catch{}
    document.dispatchEvent(new Event('ms-student-change'));
  },
  state,
  remember(keep){
    save(keep,state().rows);
    document.dispatchEvent(new Event('ms-progress-pref'));
  },
  clear(){save(state().keep,[])},
  record(id,level,result,details={}){
    const entry={id,level,result,time:Date.now()};
    if(/^mix1[4-7]$/.test(id)){entry.choice=details.choice;entry.order=details.order}
    if(id==='mix18')entry.verdict=details.verdict
    if(id==='ear'){entry.band=details.band;entry.pick=details.pick}
    if(id==='ear-comp')for(const k of ['attack','release','choice','order'])entry[k]=details[k];
    if(coachIds.includes(id)){
      for(const k of ['order','choice','solo','warn','start','end','from','to'])entry[k]=details[k];
    }
    if(id==='vocal'){
      entry.solo=details.solo;
      entry.choice=details.choice;
      for(const key of vocalKeys)if(Number.isFinite(details[key]))entry[key]=Math.round(details[key]*100)/100;
    }
    if(id==='metal'){
      for(const k of ['from','to','start','end']){
        const v=details[k];
        if(Number.isFinite(v)&&v>=0&&v<=(k==='from'||k==='to'?100:86400))entry[k]=Math.round(v*100)/100;
      }
    }
    if(!valid(entry))return;
    const {keep,rows}=state();
    save(keep,[entry,...rows]);
  }
};

// Repeat a missed listening task before suggesting a new control.
// A comparison is practice, never an inferred correct blind answer.
export function recommend(rows){
  const recent=rows[0];
  if(recent&&['no','unsure'].includes(recent.result))return recent.id;
  if(/^mix1[4-7]$/.test(recent?.id))return 'mix'+(Number(recent.id.slice(3))+1)
  if(recent?.id==='mix18')return recent.verdict!=='SAFE'?'mix17':(rows.find(x=>/^mix1[4-7]$/.test(x.id)&&x.choice!==x.order)?.id||'ear-solo')
  if(recent?.id==='ear')return 'ear-comp'
  if(recent?.id==='ear-comp')return rows.find(r=>r.id==='ear')?.result==='no'?'ear':'ear-solo'
  if(coachIds.includes(recent?.id)){
    if(recent.id==='coach-eq'&&recent.choice===recent.order&&!recent.warn)return 'coach-comp';
    return recent.id+'-solo';
  }
  if(recent?.id==='vocal'){
    if(recent.choice!==1)return 'mix';
    return recent.solo?'pan':'vocal-solo';
  }
  const order=['metal','room','echo','pan'];
  const untried=order.find(id=>!rows.some(r=>r.id===id));
  if(untried)return untried;
  return order.sort((a,b)=>rows.findIndex(r=>r.id===b)-rows.findIndex(r=>r.id===a))[0];
}
