// Local wall-clock values are interpreted in the item's timezone, not the receiving device's.
const zoneAliases={'China Standard Time':'Asia/Shanghai','AUS Eastern Standard Time':'Australia/Sydney','UTC':'UTC','GMT Standard Time':'Europe/London','Eastern Standard Time':'America/New_York','Pacific Standard Time':'America/Los_Angeles'};
export function zoneOf(i){let zone=zoneAliases[i.timeZoneId]||i.timeZoneId||Intl.DateTimeFormat().resolvedOptions().timeZone;try{new Intl.DateTimeFormat('en',{timeZone:zone});}catch{zone=Intl.DateTimeFormat().resolvedOptions().timeZone;}return zone;}
const formatters=new Map();
function parts(at,zone){if(!formatters.has(zone))formatters.set(zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));return Object.fromEntries(formatters.get(zone).formatToParts(new Date(at)).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));}
function text(p){return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;}
export function reminderLocal(i,at){return text(parts(at,zoneOf(i)));}
export function creationUtc(local,zone){if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local))return NaN;const target=Date.parse(local+'Z');if(!Number.isFinite(target))return NaN;let at=target;for(let n=0;n<4;n++){const wall=Date.parse(text(parts(at,zone))+'Z');const offset=target-wall;if(!offset)break;at+=offset;}if(text(parts(at,zone))!==local)return NaN;const alternatives=[at-3600000,at+3600000,at-1800000,at+1800000];if(alternatives.some(x=>text(parts(x,zone))===local))return NaN;return at;}
export function reminderOccurrences(i,now=Date.now(),futureDays=0){
 if(i.status==='done')return [];const zone=zoneOf(i),values=[i.remindAt,...(i.reminders||[])].filter(Boolean),generated=new Set(),base=text(parts(now,zone)).slice(0,10);
 const created=Number.isFinite(Date.parse(i.createdAt))?text(parts(Date.parse(i.createdAt),zone)).slice(0,10):'';
 if(i.dailyTarget>0)for(let n=-1;n<=futureDays;n++){const d=new Date(base+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);const date=d.toISOString().slice(0,10);if(i.planDate&&date<i.planDate||created&&date<created||i.repeatUntil&&date>i.repeatUntil)continue;for(const time of i.dailyReminderTimes||[]){values.push(date+'T'+time);generated.add(date+'T'+time);}}
 return [...new Set(values)].map(local=>({local,at:creationUtc(local,zone)})).filter(x=>Number.isFinite(x.at)&&(!generated.has(x.local)||!created||x.at>=Date.parse(i.createdAt)));
}

// ---------------------------------------------------------------------------
// SX phase-1 core (contract docs/SX-01-Contract.md v1.0-frozen), mirrored from
// the iPhone Duo Core. Pure functions over plain item/document objects; they
// never touch storage unless a storage object is passed in explicitly.
// The web workbench does not write schema4 yet: only the read/guard paths are
// wired into the app, so legacy libraries keep syncing exactly as before.
// ---------------------------------------------------------------------------
export const PHASE1_CAPABILITY='sx.phase1.v1';
export class Phase1Error extends Error{constructor(code,message,path=''){super(message);this.name='Phase1Error';this.code=code;this.path=path;}}
const fail=(code,message,path='',extra={})=>{throw Object.assign(new Phase1Error(code,message,path),extra);};
const copy=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));

// Synchronous SHA-256 (stable occurrence IDs and migration IDs must not need async crypto).
const SHA_K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
export function sha256Hex(input){
 const bytes=typeof input==='string'?new TextEncoder().encode(input):input,length=bytes.length,total=((length+9+63)>>6)<<6,data=new Uint8Array(total);data.set(bytes);data[length]=0x80;
 const view=new DataView(data.buffer);view.setUint32(total-8,Math.floor(length/0x20000000));view.setUint32(total-4,(length*8)>>>0);
 const h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19],w=new Uint32Array(64),rot=(x,n)=>(x>>>n)|(x<<(32-n));
 for(let o=0;o<total;o+=64){
  for(let i=0;i<16;i++)w[i]=view.getUint32(o+i*4);
  for(let i=16;i<64;i++){const a=w[i-15],b=w[i-2];w[i]=(w[i-16]+(rot(a,7)^rot(a,18)^(a>>>3))+w[i-7]+(rot(b,17)^rot(b,19)^(b>>>10)))>>>0;}
  let [a,b,c,d,e,f,g,k]=h;
  for(let i=0;i<64;i++){const t1=(k+(rot(e,6)^rot(e,11)^rot(e,25))+((e&f)^(~e&g))+SHA_K[i]+w[i])>>>0,t2=((rot(a,2)^rot(a,13)^rot(a,22))+((a&b)^(a&c)^(b&c)))>>>0;k=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}
  [a,b,c,d,e,f,g,k].forEach((v,i)=>h[i]=(h[i]+v)>>>0);
 }
 return h.map(v=>v.toString(16).padStart(8,'0')).join('');
}

// --- Raw JSON safety: decide before JSON.parse can drop duplicate keys or round numbers.
export function rawJsonSafety(text){
 if(typeof text!=='string')fail('INVALID_PATCH','JSON 原文无效');
 if(new TextEncoder().encode(text).length>1_000_000)fail('INVALID_PATCH','JSON 超过 1MB，原文未改写');
 let i=0;const n=text.length,space=()=>{while(i<n&&' \t\r\n'.includes(text[i]))i++;};
 const string=()=>{const start=i;if(text[i]!=='"')fail('INVALID_PATCH','JSON 键无效');i++;while(i<n){if(text[i]==='\\'){i+=2;continue;}if(text[i]==='"'){i++;return JSON.parse(text.slice(start,i));}i++;}fail('INVALID_PATCH','JSON 文字不完整');};
 const value=depth=>{
  if(depth>128)fail('INVALID_PATCH','JSON 嵌套超过 128 层，原文保留为只读');
  space();if(i>=n)fail('INVALID_PATCH','JSON 不完整');const ch=text[i];
  if(ch==='"'){string();return;}
  if(ch==='{'){i++;space();const keys=new Set();if(text[i]==='}'){i++;return;}for(;;){space();const key=string();if(keys.has(key))fail('INVALID_PATCH','JSON 含重复键，原文保留为只读');keys.add(key);space();if(text[i]!==':')fail('INVALID_PATCH','JSON 缺冒号');i++;value(depth+1);space();if(text[i]==='}'){i++;return;}if(text[i]!==',')fail('INVALID_PATCH','JSON 对象无效');i++;}}
  if(ch==='['){i++;space();if(text[i]===']'){i++;return;}for(;;){value(depth+1);space();if(text[i]===']'){i++;return;}if(text[i]!==',')fail('INVALID_PATCH','JSON 列表无效');i++;}}
  const start=i;while(i<n&&!' \t\r\n,]}'.includes(text[i]))i++;const token=text.slice(start,i);
  if(['null','true','false'].includes(token))return;
  if(!/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(token))fail('INVALID_PATCH','JSON 数值无效');
  const mantissa=token.toLowerCase().split('e')[0].replace(/[^0-9]/g,'').replace(/^0+/,'').replace(/0+$/,'');
  const number=Number(token);
  if(mantissa.length>16||!Number.isFinite(number)||Number.isInteger(number)&&Math.abs(number)>9007199254740991||!sameDecimal(token,number))fail('UNSUPPORTED_NUMERIC_PRECISION','数值超出安全精度，原文保留为只读，请导出后升级处理');
 };
 value(0);space();if(i!==n)fail('INVALID_PATCH','JSON 尾部无效，原文保留');
 return true;
}
// The token is safe when the shortest round-trip form of its double denotes the same decimal value.
function sameDecimal(token,number){
 const norm=text=>{const [m,e='0']=text.toLowerCase().replace(/^-/,'').split('e'),[int,frac='']=m.split('.'),all=int+frac,lead=all.length-all.replace(/^0+/,'').length,digits=all.slice(lead).replace(/0+$/,'');return digits?digits+'e'+(int.length-lead+Number(e)):'0';};
 return norm(token)===norm(String(Math.abs(number)));
}
/// Safe read: unsafe numbers/duplicate keys/over-deep trees stay read-only with the original text retained.
export function readDocumentSafely(text){try{rawJsonSafety(text);}catch(error){return {readOnly:true,error:error.code||'INVALID_PATCH',message:error.message,raw:text};}return {readOnly:false,document:JSON.parse(text),raw:text};}

// --- Schema and capability gates (all writers; cloud writers additionally require schema < 4).
export function requireWritable(doc){
 const schema=doc?.schema??1;if(!Number.isInteger(schema)||schema<1||schema>4)fail('UNSUPPORTED_SCHEMA','资料版本较新，请更新拾序；原文未改动');
 const declared=doc.requiredCapabilities;if(declared!==undefined&&!Array.isArray(declared))fail('UNSUPPORTED_CAPABILITY','功能声明格式无效，已阻止写入');
 const required=declared||[];if(schema===4&&!required.includes(PHASE1_CAPABILITY))fail('UNSUPPORTED_CAPABILITY','第四版资料缺少功能声明，已阻止写入');
 if(!required.every(c=>c===PHASE1_CAPABILITY))fail('UNSUPPORTED_CAPABILITY','此资料包含当前版本无法编辑的功能；请导出原文或升级');
 return true;
}
export function requireLegacyCloudWritable(doc){requireWritable(doc);if((doc.schema??1)>=4)fail('PROTOCOL_UPGRADE_REQUIRED','本机资料已升级，仅本机保存，尚未上传');if(doc.requiredCapabilities!==undefined)fail('UNSUPPORTED_CAPABILITY','旧格式同步不能携带功能声明');return true;}
/// 'legacy-sync' | 'protocol-upgrade-required' | 'read-only' — UI must show 本机保存 unless legacy-sync.
export function cloudState(doc){try{requireLegacyCloudWritable(doc);return 'legacy-sync';}catch(e){return e.code==='PROTOCOL_UPGRADE_REQUIRED'?'protocol-upgrade-required':'read-only';}}

// --- Zones and wall clocks.
export const ZONE_ALIASES={'China Standard Time':'Asia/Shanghai','AUS Eastern Standard Time':'Australia/Sydney','Eastern Standard Time':'America/New_York','Pacific Standard Time':'America/Los_Angeles','GMT Standard Time':'Europe/London','UTC':'UTC'};
const wallFormats=new Map();
export function resolveZone(id){
 const zone=ZONE_ALIASES[id]||id;if(!zone)fail('UNKNOWN_ZONE','时区未知，请先选择有效时区；原时间保留','timeZoneId');
 if(!wallFormats.has(zone)){try{wallFormats.set(zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));}catch{fail('UNKNOWN_ZONE','时区未知，请先选择有效时区；原时间保留','timeZoneId');}}
 return zone;
}
export function wallText(at,zoneId){const zone=resolveZone(zoneId),p=Object.fromEntries(wallFormats.get(zone).formatToParts(new Date(at)).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}T${p.hour==='24'?'00':p.hour}:${p.minute}`;}
export const isoUtc=at=>new Date(at).toISOString().replace(/\.000Z$/,'Z');
export function validDay(day){if(!/^\d{4}-\d{2}-\d{2}$/.test(day||''))return false;const d=new Date(day+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===day;}
export function addDays(day,amount){if(!validDay(day))fail('INVALID_DATE','日期无效');const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+amount);return d.toISOString().slice(0,10);}
const LOCAL=/^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d$/;
/// Local wall clock → instant (ms). Gap and fold are explicit errors, never silently shifted.
export function resolveLocal(local,zoneId){
 const zone=resolveZone(zoneId),match=LOCAL.exec(local||'');if(!match||!validDay(match[1]))fail('INVALID_DATE','日期或时刻格式无效');
 const base=Date.parse(local+':00Z'),offsets=new Set([-36,-12,0,12,36].map(h=>{const at=base+h*3600000;return Date.parse(wallText(at,zone)+':00Z')-Math.floor(at/60000)*60000;}));
 const hits=[...new Set([...offsets].map(o=>base-o))].filter(at=>wallText(at,zone)===local).sort((a,b)=>a-b);
 if(!hits.length)fail('DST_GAP','此日期时间因夏令时不存在，请检查日期和时刻');
 if(hits.length>1)fail('DST_FOLD','此时刻因夏令时出现两次，请选择没有歧义的时刻','',{candidates:hits.map(isoUtc)});
 return hits[0];
}
export function changeZoneLocal(local,fromZone,toZone,policy){if(policy==='keepWallClock'){const at=resolveLocal(local,toZone);return {local,utc:isoUtc(at)};}const at=resolveLocal(local,fromZone),next=wallText(at,toZone);resolveLocal(next,toZone);return {local:next,utc:isoUtc(at)};}

// --- Events, deadlines and membership.
export const EVENT_MODES=['range','point','allDay'];
export function eventMode(i){return EVENT_MODES.includes(i.eventMode)?i.eventMode:i.pointEvent?'point':'range';}
function validateMode(i){if(i.type==='event'&&i.eventMode!==undefined&&!EVENT_MODES.includes(i.eventMode))fail('UNSUPPORTED_CAPABILITY','日程时间类型较新或格式无效，已保留原文');if(i.rangeEditPolicy!==undefined&&!['keepDuration','keepEnd'].includes(i.rangeEditPolicy))fail('INVALID_PATCH','时间联动方式无效，原输入保留');}
export function endpoints(i){
 const start=resolveLocal(i.planDate+'T'+i.startTime,i.timeZoneId);if(eventMode(i)==='point')return [start,start+60000];
 if(!i.endTime)fail('MISSING_EVENT_TIME','请选择日程结束时刻','endTime');
 const end=resolveLocal((i.endDate||i.planDate)+'T'+i.endTime,i.timeZoneId);if(end<=start)fail('END_NOT_AFTER_START','结束必须晚于开始','endTime');return [start,end];
}
export function normalizeEvent(i){
 if(i.type!=='event')return {...i};validateMode(i);const mode=eventMode(i),next={...i,eventMode:mode,pointEvent:mode==='point'};
 if(mode==='allDay')return {...next,startTime:'',endTime:'',duration:0};
 const [start,end]=endpoints(i);next.duration=mode==='point'?1:Math.floor((end-start)/60000);
 if(mode==='point'){const text=wallText(end,i.timeZoneId);next.endDate=text.slice(0,10);next.endTime=text.slice(11);}
 return next;
}
export function changeMode(i,mode){
 const old=eventMode(i),next={...i,eventMode:mode,pointEvent:mode==='point'};
 if(mode==='allDay'){if(old!=='allDay'&&i.planDate){const end=i.endDate||i.planDate,midnight=old==='range'&&i.endTime==='00:00'&&end>i.planDate;next.endDate=midnight?end:addDays(old==='point'?i.planDate:end,1);}next.startTime='';next.endTime='';next.duration=0;}
 if(old==='allDay'&&mode==='range')next.endDate=inclusiveEndDate(i);
 if(mode==='point'){next.endDate='';next.endTime='';next.duration=1;}
 return next;
}
export function inclusiveEndDate(i){try{return addDays(i.endDate,-1);}catch{return '';}}
/// Start edit: keepDuration keeps elapsed minutes (derived end must resolve), keepEnd locks the end.
export function changeStart(i,date,time,endLocked=i.rangeEditPolicy==='keepEnd'){
 const next={...i,planDate:date,startTime:time,rangeEditPolicy:endLocked?'keepEnd':'keepDuration'};
 if(next.recurrence&&typeof next.recurrence==='object'&&!next.recurrence.anchorDate)next.recurrence={...next.recurrence,anchorDate:date,anchorTime:time};
 if(eventMode(i)==='allDay'){next.startTime='';next.endTime='';if(!endLocked&&validDay(i.planDate)&&validDay(i.endDate)){const span=Math.round((Date.parse(i.endDate)-Date.parse(i.planDate))/86400000);next.endDate=addDays(date,span);}return next;}
 if(!date||!time)return next;
 const start=resolveLocal(date+'T'+time,i.timeZoneId);
 if(eventMode(i)==='point')return normalizeEvent(next);
 if(!i.planDate||!i.startTime||!i.endTime)return next;
 if(!endLocked){const [a,b]=endpoints(i),text=wallText(start+(b-a),i.timeZoneId);try{resolveLocal(text,i.timeZoneId);}catch(e){e.derivedEndLocal=text;throw e;}next.endDate=text.slice(0,10);next.endTime=text.slice(11);}
 return normalizeEvent(next);
}
export function changeEnd(i,date,time){const next={...i,endDate:date,endTime:time};if(eventMode(i)==='allDay')return {...next,endTime:''};if(!date||!time||!i.planDate||!i.startTime)return next;return normalizeEvent(next);}
export function changeZone(i,zoneId,policy){
 resolveZone(zoneId);if((i.dailyTargetHistory||[]).length&&i.timeZoneId!==zoneId)fail('INVALID_PATCH','已有每日历史的事项不能直接改变计日时区');
 const next={...i,timeZoneId:zoneId};
 if(policy==='keepInstant'&&!(i.type==='event'&&eventMode(i)==='allDay')){
  for(const [d,t] of [['planDate','startTime'],['endDate','endTime'],['dueDate','dueTime']])if(i[d]&&i[t]){const r=changeZoneLocal(i[d]+'T'+i[t],i.timeZoneId,zoneId,'keepInstant');next[d]=r.local.slice(0,10);next[t]=r.local.slice(11);}
  if(i.remindAt)next.remindAt=changeZoneLocal(i.remindAt,i.timeZoneId,zoneId,'keepInstant').local;
  next.reminders=(i.reminders||[]).map(v=>{if(typeof v!=='string')fail('UNSUPPORTED_CAPABILITY','提醒格式较新，原样保留，请升级后改变时区');return v?changeZoneLocal(v,i.timeZoneId,zoneId,'keepInstant').local:'';});
 }else for(const [d,t] of [[next.planDate,next.startTime],[next.endDate||next.planDate,next.endTime],[next.dueDate,next.dueTime]])if(d&&t)resolveLocal(d+'T'+t,zoneId);
 return next;
}
/// Date-only deadline is overdue from the true start of D+1 in the item's zone; exact deadline resolves dueTime.
export function deadline(i){
 if(!i.dueDate)return null;if(i.dueTime)return resolveLocal(i.dueDate+'T'+i.dueTime,i.timeZoneId);
 const next=addDays(i.dueDate,1),zone=resolveZone(i.timeZoneId),base=Date.parse(next+'T00:00:00Z');
 let lo=base-26*3600000,hi=base+26*3600000;while(hi-lo>60000){const mid=lo+Math.floor((hi-lo)/120000)*60000;if(wallText(mid,zone).slice(0,10)>=next)hi=mid;else lo=mid;}
 return hi;
}
export function isOverdue(i,now=Date.now()){if(i.type!=='task'||i.status==='done')return false;const at=deadline(i);return at!==null&&now>=at;}
export function occurs(i,day){
 if(!validDay(day))return false;if(i.type!=='event')return i.planDate===day||i.dueDate===day;
 const mode=eventMode(i);if(mode==='allDay')return i.planDate<=day&&day<i.endDate;if(mode==='point')return i.planDate===day;
 const end=i.endDate||i.planDate;return i.planDate<=day&&(day<end||day===end&&i.endTime!=='00:00');
}
export function googleProjection(i){if(i.type==='event'&&eventMode(i)==='allDay')return {start:{date:i.planDate},end:{date:i.endDate}};const [a,b]=endpoints(i);return {start:{dateTime:isoUtc(a),timeZone:resolveZone(i.timeZoneId)},end:{dateTime:isoUtc(b),timeZone:resolveZone(i.timeZoneId)}};}

// --- Validation, new items and type conversion.
export function displaySummary(body){const line=String(body||'').split(/\r?\n/).map(s=>s.trim()).find(Boolean)||'';return Array.from(line).slice(0,80).join('');}
export function validateItem(i,{formal=true}={}){
 validateMode(i);
 if(!String(i.title||'').trim()&&!String(i.body||'').trim())fail('INVALID_PATCH','标题和备注至少填写一项','title');
 if(i.dueTime){if(i.type!=='task'||!i.dueDate)fail('INVALID_DATE','截止时刻需要截止日期','dueTime');let known=true;try{resolveZone(i.timeZoneId);}catch{known=false;}if(known)resolveLocal(i.dueDate+'T'+i.dueTime,i.timeZoneId);}
 validateReminders(i);validateRecurrence(i);
 if(i.type!=='event'||!formal)return true;
 if(eventMode(i)==='allDay'){if(!validDay(i.planDate)||!validDay(i.endDate)||i.endDate<=i.planDate||i.startTime||i.endTime)fail('INVALID_DATE','全天日程需要开始与结束日期，至少一天，无需钟点');return true;}
 if(!i.planDate)fail('MISSING_EVENT_DATE','请选择日程开始日期；输入会保留为草稿','planDate');
 if(!i.startTime)fail('MISSING_EVENT_TIME','请选择日程开始时刻','startTime');
 if(eventMode(i)==='range'&&!i.endTime)fail('MISSING_EVENT_TIME','请选择日程结束时刻','endTime');
 try{resolveZone(i.timeZoneId);}catch{return true;}// Opaque imported schedule: content stays editable; timed mutations stay blocked.
 endpoints(i);return true;
}
export function validateReminders(i){
 const all=[i.remindAt,...(i.reminders||[])];
 if(all.some(v=>v!==undefined&&typeof v!=='string'))return 'opaque';
 const dated=all.filter(Boolean);if(dated.length>10)fail('REMINDER_LIMIT','提醒最多 10 个，未截断原值','reminders');if(new Set(dated).size!==dated.length)fail('INVALID_PATCH','提醒时间重复','reminders');
 const daily=i.dailyReminderTimes||[];if(daily.length>10)fail('REMINDER_LIMIT','每日提醒最多 10 个','dailyReminderTimes');if(daily.length&&!(i.dailyTarget>0))fail('INVALID_PATCH','每日提醒只用于每日计次','dailyReminderTimes');
 return dated.length;
}
/// Fixed reminders keep their exact local strings; nothing is re-inferred as relative.
export function reminderProvenance(i){return {kind:'fixed',inferRelative:false,values:[i.remindAt,...(i.reminders||[])].filter(v=>v!==''&&v!==undefined)};}
export function newItemFromEntry(entry={},{id,now=new Date().toISOString(),deviceZone=Intl.DateTimeFormat().resolvedOptions().timeZone}={}){
 const type=entry.type||'task',item={id,type,title:'',body:'',category:entry.category||'inbox',status:'todo',priority:'normal',planDate:'',dueDate:'',dueTime:'',startTime:'',endDate:'',endTime:'',duration:30,timeZoneId:entry.timeZoneId||deviceZone,repeat:'none',repeatInterval:1,repeatWeekdays:[],repeatUntil:'',repeatAnchor:0,remindAt:'',reminders:[],dailyReminderTimes:[],dailyTarget:0,pointEvent:false,subtasks:[],completions:[],createdAt:now,updatedAt:now};
 if(type==='event')item.eventMode='range';
 if(entry.planDate)item.planDate=entry.planDate;if(entry.startTime)item.startTime=entry.startTime;
 return item;
}
const EMPTYISH=(key,v)=>v===undefined||v===''||v===null||v===false||Array.isArray(v)&&!v.length||key==='repeat'&&v==='none'||key==='repeatInterval'&&v===1||['duration','dailyTarget','repeatAnchor'].includes(key)&&(v===0||v===30);
export function convertedType(i,type){
 if(type===i.type)return {...i};const next={...i,type,dailyTarget:0,repeat:'none',startTime:'',endDate:'',endTime:'',pointEvent:false};
 for(const key of ['repeatUntil','repeatInterval','repeatUnit','repeatWeekdays','dailyReminderTimes','recurrence','occurrenceOrdinal'])delete next[key];
 if(type==='note'){for(const key of ['planDate','dueDate','dueTime','remindAt','seriesId','nextInstanceId'])next[key]='';next.reminders=[];next.subtasks=[];next.status='todo';}
 if(type==='event'){next.eventMode='range';next.duration=30;}else delete next.eventMode;
 next.completions=i.completions;return next;
}
/// Field-level impact of a persisted type change; history (completions) is always preserved.
export function conversionImpact(i,type){
 if(type===i.type)return {fields:[],token:'',requiresConfirmation:false};const next=convertedType(i,type);
 const fields=Object.keys(i).filter(k=>!EMPTYISH(k,i[k])&&JSON.stringify(i[k])!==JSON.stringify(next[k])&&!['type','updatedAt'].includes(k)).sort();
 return {fields,token:'sha256:'+sha256Hex(JSON.stringify([i.id,i.updatedAt,i.type,type])),requiresConfirmation:fields.length>0};
}
const TIME_KEYS=['planDate','startTime','endDate','endTime','dueDate','dueTime','remindAt','reminders','dailyReminderTimes','timeZoneId','eventMode'];
/// PlanMutation for a single item: set/clear with explicit time policies. Never throws; returns a result.
export function planItemCommand(i,command={}){
 const set=command.set||{},clear=command.clear||[],blocked=(e)=>({status:e.code==='NEEDS_CONFIRMATION'?'needs-confirmation':'blocked',item:i,errors:[{code:e.code||'INVALID_PATCH',path:e.path||'',message:e.message}],...(e.derivedEndLocal?{derivedEndLocal:e.derivedEndLocal}:{}),...(e.impact?{impact:e.impact}:{})});
 try{
  for(const [k,v] of Object.entries(set))if(v===null)fail('INVALID_PATCH','null 不是清空写法',k);
  if(clear.some(k=>k in set))fail('INVALID_PATCH','同一字段不能同时设置和清空');
  let next={...i};
  if(set.type&&set.type!==i.type){const impact=conversionImpact(i,set.type);if(impact.requiresConfirmation&&command.confirmImpact!==impact.token)fail('NEEDS_CONFIRMATION','转换类型会调整部分字段，请确认','type',{impact});next=convertedType(i,set.type);}
  const touched=[...Object.keys(set),...clear].filter(k=>TIME_KEYS.includes(k));
  if(touched.some(k=>['remindAt','reminders','dailyReminderTimes'].includes(k))&&validateReminders(i)==='opaque')fail('UNSUPPORTED_CAPABILITY','提醒格式较新，原样保留，暂不能修改','reminders');
  const dateOnly=i.type==='event'&&eventMode(i)==='allDay'?['planDate','endDate']:i.type==='task'?['planDate','dueDate']:[];
  if(touched.some(k=>!dateOnly.includes(k)&&!(k==='timeZoneId'))&&!(touched.length===1&&touched[0]==='timeZoneId'))resolveZone(i.timeZoneId);
  for(const [k,v] of Object.entries(set))if(!['type','startTime','endTime','planDate','endDate','timeZoneId'].includes(k))next[k]=copy(v);
  for(const k of clear)next[k]=Array.isArray(i[k])?[]:typeof i[k]==='object'&&i[k]!==null?undefined:'';
  if(next.type==='event'&&('planDate' in set||'startTime' in set))next=changeStart(next,set.planDate??next.planDate,set.startTime??next.startTime,(set.rangeEditPolicy??next.rangeEditPolicy)==='keepEnd');
  else if('planDate' in set||'startTime' in set){next.planDate=set.planDate??next.planDate;next.startTime=set.startTime??next.startTime;}
  if(next.type==='event'&&('endDate' in set||'endTime' in set))next=changeEnd(next,set.endDate??next.endDate,set.endTime??next.endTime);
  else if('endDate' in set||'endTime' in set){next.endDate=set.endDate??next.endDate;next.endTime=set.endTime??next.endTime;}
  if('timeZoneId' in set)next=changeZone(next,set.timeZoneId,command.zoneChangePolicy||fail('INVALID_PATCH','改变时区需要选择保持钟点或保持时刻','zoneChangePolicy'));
  for(const k of Object.keys(next))if(next[k]===undefined)delete next[k];
  validateItem(next,{formal:i.type==='event'&&touched.length>0});
  return {status:'applied',item:next,errors:[]};
 }catch(e){if(!(e instanceof Phase1Error))throw e;return blocked(e);}
}

// --- Recurrence (four bases), stable identity, previews, exceptions and scopes.
export const RECURRENCE_BASES=['calendar-task','completion-interval','event-series','daily-count'];
export const occurrenceKey=(series,ordinal)=>series+':'+ordinal;
export const occurrenceId=(series,ordinal)=>'sxocc-'+sha256Hex(occurrenceKey(series,ordinal)).slice(0,32);
export const basisOf=i=>RECURRENCE_BASES.includes(i.recurrence?.basis)?i.recurrence.basis:null;
const seriesOf=i=>i.seriesId||i.id;
export function validateRecurrence(i){
 if(i.recurrence===undefined)return;const r=i.recurrence;if(!r||typeof r!=='object'||Array.isArray(r)||!RECURRENCE_BASES.includes(r.basis))fail('UNSUPPORTED_CAPABILITY','重复规则较新或格式无效，已保留原文','recurrence');
 if((r.basis==='event-series'?i.type!=='event':i.type!=='task')||!['day','week','month','year'].includes(r.unit)||!['clamp','skip','last-day'].includes(r.monthPolicy))fail('INVALID_PATCH','重复规则与类型或单位不匹配','recurrence');
 if(r.basis==='daily-count'){if(!(i.dailyTarget>0)||i.repeat!=='none')fail('INVALID_PATCH','每日计次与普通重复不能同时启用','recurrence');}
 else if(i.dailyTarget||!i.repeat||i.repeat==='none'||!validDay(r.anchorDate))fail('INVALID_DATE','重复方式需要有效锚点日期和规则','recurrence');
}
const dayIndex=day=>Math.round(Date.parse(day+'T00:00:00Z')/86400000);
const fromIndex=n=>new Date(n*86400000).toISOString().slice(0,10);
const isoWeekday=day=>((new Date(day+'T00:00:00Z').getUTCDay()+6)%7)+1;
export function dateForCandidate(i,index){
 const r=i.recurrence||{},anchor=r.anchorDate||i.planDate;if(!validDay(anchor))fail('INVALID_DATE','重复计划需要明确的锚点日期');
 const interval=Math.max(1,i.repeatInterval||1),unit=r.unit||'day',first=dayIndex(anchor);
 if(i.repeat==='weekdays'||(i.repeatWeekdays||[]).length){
  const weekdays=i.repeat==='weekdays'?[1,2,3,4,5]:i.repeatWeekdays,shift=isoWeekday(anchor)-1;let found=-1;
  for(let offset=0;offset<=366000;offset++){const day=fromIndex(first+offset),week=Math.floor((offset+shift)/7);if(weekdays.includes(isoWeekday(day))&&(i.repeat==='weekdays'||week%interval===0)){found++;if(found===index)return day;}}
  return null;
 }
 if(unit==='month'||unit==='year'||i.repeat==='monthly'){
  const [y,m,d]=anchor.split('-').map(Number),months=index*interval*(unit==='year'?12:1),year=y+Math.floor((m-1+months)/12),month=(m-1+months)%12,length=new Date(Date.UTC(year,month+1,0)).getUTCDate();
  const anchorDay=(i.repeatAnchor||0)>0?i.repeatAnchor:d,policy=r.monthPolicy||'clamp';
  if(policy==='skip'&&anchorDay>length)return null;
  const day=policy==='last-day'?length:Math.min(anchorDay,length);return `${String(year).padStart(4,'0')}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
 }
 return fromIndex(first+index*interval*(unit==='week'||i.repeat==='weekly'?7:1));
}
function scheduleFor(i,ordinal){const r=i.recurrence||{};if(ordinal>=(r.activeFromOrdinal||0))return i;for(const s of r.segments||[])if(ordinal>=(s.fromOrdinal||0)&&ordinal<=(s.toOrdinal??-1)&&s.schedule)return {...s.schedule,id:i.id,seriesId:i.seriesId};return i;}
const PROTECTED_OVERRIDE=['id','seriesId','occurrenceOrdinal','completions','recurrence'];
export function occurrenceRow(i,day,ordinal,series=seriesOf(i),exceptions=i.recurrence?.exceptions||[]){
 const delta=validDay(i.planDate)&&validDay(day)?dayIndex(day)-dayIndex(i.planDate):0;let occ={...i,planDate:day};if(i.endDate)occ.endDate=addDays(i.endDate,delta);
 const exception=exceptions.find(e=>e.ordinal===ordinal),skipped=exception?.state==='skipped';
 if(exception?.state==='override')for(const [k,v] of Object.entries(exception.override||{}))if(!PROTECTED_OVERRIDE.includes(k))occ[k]=v;
 const row={id:occurrenceId(series,ordinal),key:occurrenceKey(series,ordinal),ordinal,date:occ.planDate,startTime:occ.startTime||'',endDate:occ.endDate||'',endTime:occ.endTime||'',startUtc:null,endUtc:null,error:null,skipped,pendingAfterCompletion:false};
 if(occ.type==='event'&&eventMode(occ)==='allDay')return row;
 try{resolveZone(i.timeZoneId);if(occ.startTime){const start=resolveLocal(occ.planDate+'T'+occ.startTime,occ.timeZoneId);row.startUtc=isoUtc(start);if(occ.type==='event')row.endUtc=isoUtc(endpoints(occ)[1]);}}catch(e){if(!(e instanceof Phase1Error))throw e;row.error=e.code;}
 return row;
}
/// Up to `limit` emitted occurrences from `fromOrdinal`. Month-skip dates do not consume ordinals.
export function previewRecurrence(i,{fromOrdinal=0,limit=5,minimumDate=null,throughDate=null}={}){
 const kind=basisOf(i);if(!kind||kind==='daily-count')return [];const r=i.recurrence,count=r.endCount||0,series=seriesOf(i),max=Math.max(0,Math.min(limit,512)),result=[];
 if(kind==='completion-interval'){const own=i.occurrenceOrdinal||0;if(fromOrdinal<=own)result.push(occurrenceRow(i,i.planDate||r.anchorDate||'',own,series));if(max>result.length&&(count===0||own+1<count)&&r.stoppedFromOrdinal===undefined)result.push({id:series+':pending',ordinal:Math.max(own+1,fromOrdinal),date:'',pendingAfterCompletion:true});return result;}
 if(fromOrdinal<0||fromOrdinal>10000)fail('INVALID_PATCH','重复序号超出范围');
 const cursors=new Map();let emitted=0;
 for(let guard=0;guard<12000&&result.length<max;guard++){
  if(count>0&&emitted>=count)break;if(r.stoppedFromOrdinal!==undefined&&emitted>=r.stoppedFromOrdinal)break;
  const source=scheduleFor(i,emitted),segment=source.recurrence?.activeSegmentId||String(source.recurrence?.activeFromOrdinal||0),index=cursors.get(segment)||0;cursors.set(segment,index+1);
  const day=dateForCandidate(source,index);if(day===null)continue;
  if(source.repeatUntil&&day>source.repeatUntil)break;if(throughDate&&day>=throughDate)break;
  if(emitted>=fromOrdinal){const row=occurrenceRow(source,day,emitted,series,r.exceptions||[]);if((!minimumDate||row.date>=minimumDate)&&(!throughDate||row.date<throughDate))result.push(row);}
  emitted++;
 }
 return result;
}
/// Skip / override / restore one ordinal. Restore keeps an audit receipt and never mints a new identity.
export function settingException(i,ordinal,{skipped=false,override=null,now=new Date().toISOString()}={}){
 if(!(ordinal>=0)||!basisOf(i))fail('INVALID_PATCH','重复实例不存在');
 const r={...i.recurrence},rows=(r.exceptions||[]).filter(e=>e.ordinal!==ordinal),existing=(r.exceptions||[]).find(e=>e.ordinal===ordinal);
 if(skipped||override){const row={...(existing||{}),ordinal,state:skipped?'skipped':'override',updatedAt:now};if(override){row.override=Object.fromEntries(Object.entries(override).filter(([k])=>!PROTECTED_OVERRIDE.includes(k)));}else delete row.override;rows.push(row);}
 else if(existing)r.exceptionReceipts=[...(r.exceptionReceipts||[]),existing];
 r.exceptions=rows;return {...i,recurrence:r};
}
/// Scope edits. `following` archives the prior schedule up to ordinal−1 and starts a segment named by commandId.
export function applyScope(original,edited,scope,{ordinal=null,commandId}={}){
 if(!basisOf(original)||basisOf(original)==='daily-count')return edited;
 const RULE=['planDate','startTime','endDate','endTime','eventMode','timeZoneId','repeat','repeatInterval','repeatWeekdays','repeatUntil','repeatAnchor','recurrence','dailyTarget'];
 if(scope==='item'){if(RULE.some(k=>JSON.stringify(original[k])!==JSON.stringify(edited[k])))fail('INVALID_PATCH','修改重复时间或规则时，请选择本次、以后或全部未开始实例');return edited;}
 if(scope==='occurrence')return settingException(original,ordinal??0,{override:Object.fromEntries(Object.entries(edited).filter(([k,v])=>JSON.stringify(original[k])!==JSON.stringify(v)))});
 if(!commandId)fail('INVALID_PATCH','范围修改需要命令编号');
 const oldRaw=original.recurrence,raw={...(edited.recurrence||oldRaw),exceptions:oldRaw.exceptions||[]},historicRule={...oldRaw};delete historicRule.ruleHistory;delete historicRule.rootHistory;
 const historic={...original,recurrence:historicRule};raw.ruleHistory=[...(oldRaw.ruleHistory||[]),{schedule:historic}];
 if(original.status!=='todo'||(original.completions||[]).some(c=>!c.voided))raw.rootHistory=oldRaw.rootHistory||copy(original);
 if(scope==='following'){
  if(!(ordinal>=0))fail('INVALID_PATCH','请选择重复起始实例');
  const segments=(oldRaw.segments||[]).filter(s=>(s.fromOrdinal||0)<ordinal).map(s=>({...s,toOrdinal:Math.min(s.toOrdinal??ordinal-1,ordinal-1)})),from=oldRaw.activeFromOrdinal||0;
  if(ordinal>from){const rule={...historicRule};for(const k of ['segments','exceptions','exceptionReceipts'])delete rule[k];segments.push({segmentId:oldRaw.activeSegmentId||'segment_initial',fromOrdinal:from,toOrdinal:ordinal-1,schedule:{...historic,recurrence:rule}});}
  Object.assign(raw,{segments,activeFromOrdinal:ordinal,anchorDate:edited.planDate,anchorTime:edited.startTime||'',activeSegmentId:commandId});
 }else if(scope==='series')Object.assign(raw,{segments:[],activeFromOrdinal:0,anchorDate:edited.planDate,anchorTime:edited.startTime||'',activeSegmentId:commandId});
 raw.ruleVersion=(oldRaw.ruleVersion||0)+1;
 return {...edited,recurrence:raw,seriesId:seriesOf(original),completions:original.completions};
}
/// Completion-interval: the next instance exists only after an accepted completion, anchored on its local day.
export function nextAfterCompletion(i,completion,existingItems=[]){
 if(basisOf(i)!=='completion-interval')return null;const r=i.recurrence,ordinal=(i.occurrenceOrdinal||0)+1;
 if(r.stoppedFromOrdinal!==undefined&&ordinal>=r.stoppedFromOrdinal||r.endCount>0&&ordinal>=r.endCount)return null;
 const series=seriesOf(i),id=occurrenceId(series,ordinal),existing=existingItems.find(x=>x.id===id);
 if(existing){if(existing.triggerCompletionId!==completion.id)fail('UNKNOWN_DATA_CONFLICT','此实例已有不同完成锚点，请核对两份记录');return existing;}
 const at=Date.parse(completion.at);if(!Number.isFinite(at))fail('INVALID_DATE','完成时间无效');
 const completedDay=wallText(at,i.timeZoneId).slice(0,10),nextDay=dateForCandidate({...i,recurrence:{...r,anchorDate:completedDay}},1);
 if(!nextDay||i.repeatUntil&&nextDay>i.repeatUntil)return null;
 return {...copy(i),id,seriesId:series,occurrenceOrdinal:ordinal,triggerCompletionId:completion.id,originalStartLocal:nextDay+(i.startTime?'T'+i.startTime:''),fixedReminderSourceId:i.fixedReminderSourceId||i.id,planDate:nextDay,status:'todo',completedAt:'',completions:[],nextInstanceId:'',recurrence:{...copy(r),anchorDate:nextDay}};
}
/// Daily count: completion instants grouped by the item's own zone; voided rows excluded.
export function dailyCount(i,day,through=Date.now()){let zone;try{zone=resolveZone(i.timeZoneId);}catch{return null;}return (i.completions||[]).filter(c=>!c.voided&&Number.isFinite(Date.parse(c.at))&&Date.parse(c.at)<=through&&wallText(Date.parse(c.at),zone).slice(0,10)===day).length;}
export function dailyTargetOn(i,day){const rows=(i.dailyTargetHistory||[]).filter(r=>r.effectiveDate<=day).sort((a,b)=>a.effectiveDate.localeCompare(b.effectiveDate));return rows.length?rows.at(-1).target:i.dailyTarget;}
export function changeDailyTarget(i,target,effectiveDate){
 if(!(Number.isInteger(target)&&target>=1&&target<=100)||!validDay(effectiveDate))fail('INVALID_PATCH','每日目标或生效日期无效');
 const history=[...(i.dailyTargetHistory||[])],latest=history.at(-1)?.effectiveDate;if(latest&&effectiveDate<latest)fail('INVALID_PATCH','不能重新解释较早的每日目标历史');
 const same=history.find(r=>r.effectiveDate===effectiveDate)||{};return {...i,dailyTarget:target,dailyTargetHistory:[...history.filter(r=>r.effectiveDate!==effectiveDate),{...same,effectiveDate,target,timeZoneId:i.timeZoneId}]};
}

// --- Schema4 migration (pure candidate) and a storage-backed journal with backups.
export const migrationId=sourceText=>'sx.phase1.v1:'+sha256Hex(sourceText);
export function configureRecurrence(i,{basis,rule='daily',interval=1,unit='day',weekdays=[],monthPolicy='clamp',endDate='',endCount=0,dailyTarget=1}){
 const raw={...(i.recurrence||{}),basis,unit,monthPolicy,endCount},anchor=i.planDate||i.dueDate||String(i.remindAt||'').slice(0,10);
 for(const [k,v] of [['anchorDate',anchor],['anchorTime',i.startTime||''],['activeFromOrdinal',0],['ruleVersion',1],['activeSegmentId','segment_initial'],['segments',[]],['exceptions',[]]])if(raw[k]===undefined)raw[k]=v;
 let next={...i,recurrence:raw,repeat:basis==='daily-count'?'none':rule,repeatInterval:interval,repeatWeekdays:[...weekdays].sort((a,b)=>a-b),repeatUntil:endDate,dailyTarget:basis==='daily-count'?(i.dailyTargetHistory?.at(-1)?.target??dailyTarget):0};
 if(!next.seriesId)next.seriesId=next.id;
 if(basis==='daily-count'&&!(next.dailyTargetHistory||[]).length){const created=Number.isFinite(Date.parse(next.createdAt))?wallText(Date.parse(next.createdAt),next.timeZoneId).slice(0,10):'';next=changeDailyTarget(next,dailyTarget,[created,next.planDate].filter(Boolean).sort().at(-1));}
 return next;
}
export function migrationCandidate(doc){
 requireWritable(doc);if((doc.schema??1)>=4)return copy(doc);
 const next=copy(doc),ordinals=new Map();next.schema=4;next.requiredCapabilities=[PHASE1_CAPABILITY];
 for(const root of doc.items.filter(x=>!x.seriesId&&x.nextInstanceId)){
  let current=root,ordinal=0;const visited=new Set();
  for(;;){if(visited.has(current.id)||ordinals.has(current.id))fail('INVALID_PATCH','旧重复链存在循环或分叉，原文未改，请先核对');visited.add(current.id);ordinals.set(current.id,[root.id,ordinal]);if(!current.nextInstanceId)break;const child=doc.items.find(x=>x.id===current.nextInstanceId);if(!child||child.seriesId!==root.id)fail('INVALID_PATCH','旧重复链缺少或不匹配实例，未重写历史');current=child;ordinal++;}
 }
 next.items=next.items.map(item=>{
  let i={...item};if(i.dueTime===undefined)i.dueTime='';if(i.type==='event')i.eventMode=eventMode(i);
  const repeated=i.dailyTarget>0;
  if(i.recurrence===undefined&&(repeated||i.repeat&&i.repeat!=='none')){
   const mapping=ordinals.get(i.id);
   if(mapping&&mapping[1]>0)i={...i,seriesId:mapping[0],occurrenceOrdinal:mapping[1],repeat:'none'};
   else{if(i.seriesId&&i.seriesId!==i.id)fail('INVALID_PATCH','旧重复实例缺少可核对的来源链，原文未改');i=configureRecurrence(i,{basis:repeated?'daily-count':i.type==='event'?'event-series':'calendar-task',rule:i.repeat||'none',interval:Math.max(1,i.repeatInterval||1),unit:i.repeat==='monthly'?'month':i.repeat==='weekly'?'week':'day',weekdays:i.repeatWeekdays||[],endDate:i.repeatUntil||'',dailyTarget:Math.max(1,i.dailyTarget||1)});}
  }
  return i;
 });
 return next;
}
/// Storage-backed migration with immutable backup, candidate and journal (localStorage-compatible API).
export function createMigrationStore(storage,activeKey){
 const base=hash=>activeKey+'.sx4-'+hash,put=(key,value)=>{const old=storage.getItem(key);if(old!==null&&old!==value)fail('MIGRATION_INTERRUPTED','升级暂存与原记录不同，未覆盖');if(old===null)storage.setItem(key,value);};
 return {
  prepare(sourceText,candidateText){rawJsonSafety(sourceText);rawJsonSafety(candidateText);const id=sha256Hex(sourceText),candidateHash=sha256Hex(candidateText),b=base(id);
   put(b+'.original',sourceText);put(b+'.candidate-'+candidateHash,candidateText);
   const journal={migrationId:'sx.phase1.v1:'+id,sourceHash:id,targetSchema:4,state:'prepared',backupPath:b+'.original',candidatePath:b+'.candidate-'+candidateHash,candidateHash};
   const existing=storage.getItem(b+'.journal');if(existing){const old=JSON.parse(existing);if(old.candidateHash!==candidateHash)fail('MIGRATION_INTERRUPTED','已有不同的升级候选，原记录未改');return old;}
   storage.setItem(b+'.journal',JSON.stringify(journal));return journal;},
  commit(journal){const candidate=storage.getItem(journal.candidatePath),active=storage.getItem(activeKey);if(candidate===null||sha256Hex(candidate)!==journal.candidateHash)fail('MIGRATION_INTERRUPTED','升级候选校验失败');
   if(active!==null&&sha256Hex(active)!==journal.sourceHash&&sha256Hex(active)!==journal.candidateHash)fail('STALE_REVISION','当前记录已变化，未用旧候选覆盖');
   storage.setItem(activeKey,candidate);const done={...journal,state:'committed',committedRevision:journal.candidateHash};storage.setItem(base(journal.sourceHash)+'.journal',JSON.stringify(done));return done;},
  recover(){const active=storage.getItem(activeKey),hash=active===null?'':sha256Hex(active),out=[];
   for(let n=0;n<storage.length;n++){const key=storage.key(n);if(!key?.startsWith(activeKey+'.sx4-')||!key.endsWith('.journal'))continue;const journal=JSON.parse(storage.getItem(key));if(journal.state!=='prepared')continue;
    if(journal.candidateHash===hash){const done={...journal,state:'committed',committedRevision:hash};storage.setItem(key,JSON.stringify(done));out.push(done);}else if(journal.sourceHash!==hash)fail('STALE_REVISION','升级暂存与当前新版记录不同，未恢复旧候选');else out.push(journal);}
   return out;},
  restoreBackup(journal,expectedCurrentHash){const current=storage.getItem(activeKey);if(current===null||sha256Hex(current)!==expectedCurrentHash)fail('STALE_REVISION','升级后已有新编辑，旧备份不能覆盖');const old=storage.getItem(journal.backupPath);rawJsonSafety(old);
   put(activeKey+'.before-rollback-'+sha256Hex(current),current);storage.setItem(activeKey,old);return true;}
 };
}

// --- Draft archive v2: independent draft IDs, window IDs, account epoch and CAS revision.
export function createDraftArchiveV2(storage,{newId=()=>sha256Hex(String(Math.random())+Date.now()).slice(0,32),now=()=>new Date().toISOString()}={}){
 const key=(owner,draftId)=>'shixu-draft2:'+owner+':'+draftId,read=(owner,draftId)=>{const raw=storage.getItem(key(owner,draftId));return raw?JSON.parse(raw):null;};
 const fork=(draft,windowId,accountEpoch)=>({...copy(draft),draftId:newId(),windowId,accountEpoch,draftRevision:0,updatedAt:now()});
 return {
  load:read,fork,
  // Unreadable entries are skipped and left byte-for-byte in place.
  list(owner){const out=[];for(let n=0;n<storage.length;n++){const k=storage.key(n);if(!k?.startsWith('shixu-draft2:'+owner+':'))continue;try{const d=JSON.parse(storage.getItem(k));if(d&&d.draftId&&d.item)out.push(d);}catch{}}return out.sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)));},
  /// Resume a draft in this window: bumps its revision so a stale writer elsewhere forks instead of overwriting.
  adopt(owner,draftId,windowId,accountEpoch){const current=read(owner,draftId);if(!current)fail('DRAFT_CONFLICT','草稿已不存在');if(current.accountEpoch&&current.accountEpoch!==accountEpoch)fail('OWNER_CHANGED','账户会话已变化，原草稿已保留');const next={...current,windowId,accountEpoch,draftRevision:(current.draftRevision||0)+1,updatedAt:now()};storage.setItem(key(owner,draftId),JSON.stringify(next));return next;},
  persist(draft,expectedRevision,accountEpoch){
   if(!draft.draftId||!draft.windowId||!accountEpoch||draft.accountEpoch!==accountEpoch)fail('OWNER_CHANGED','账户会话已变化，原草稿已保留');
   const current=read(draft.owner,draft.draftId);
   if((current?.draftRevision||0)!==expectedRevision||current&&current.windowId!==draft.windowId){const preserved={...fork(draft,draft.windowId,accountEpoch),draftRevision:1};storage.setItem(key(preserved.owner,preserved.draftId),JSON.stringify(preserved));fail('DRAFT_CONFLICT','另一窗口已保存此草稿；两份输入均保留','',{preservedDraftId:preserved.draftId});}
   const next={...copy(draft),draftRevision:expectedRevision+1,updatedAt:now()};storage.setItem(key(draft.owner,draft.draftId),JSON.stringify(next));return next;},
  /// Legacy owner+new/item archive: copied once under a deterministic ID; the old bytes stay untouched.
  importLegacy(owner,legacyKey,rawText){const draftId='legacy-'+sha256Hex(rawText).slice(0,32);if(!read(owner,draftId)){const legacy=JSON.parse(rawText);storage.setItem(key(owner,draftId),JSON.stringify({...legacy,owner,draftId,windowId:'legacy',accountEpoch:legacy.accountEpoch||'',legacyKey,draftRevision:1,updatedAt:now()}));}return read(owner,draftId);},
  clear(owner,draftId){storage.removeItem(key(owner,draftId));}
 };
}
/// Formal save of a draft against the current item: a changed item revision is a conflict, never an overwrite.
export function checkItemRevision(draft,currentItem){if(draft.targetItemId&&(!currentItem||currentItem.updatedAt!==draft.itemRevision))fail('STALE_REVISION','此事项已在外部更新或删除；草稿已保留，请核对');return true;}
/// Draft-only type switching keeps every type's form reversibly.
export function switchDraftType(draft,type){const forms={...(draft.typeForms||{}),[draft.item.type]:copy(draft.item)},next=forms[type]?{...forms[type],id:draft.item.id}:convertedType(draft.item,type);return {...draft,typeForms:forms,item:next};}
