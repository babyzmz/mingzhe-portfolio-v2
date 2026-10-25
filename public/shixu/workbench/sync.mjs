const enc = new TextEncoder(); const dec = new TextDecoder();
export const authToken=async token=>encode(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode('shixu:auth:'+token))));
export const encode = bytes => { let text='';for(const b of bytes)text+=String.fromCharCode(b);return btoa(text).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,''); };
export const decode = text => Uint8Array.from(atob(text.replaceAll('-','+').replaceAll('_','/')),x=>x.charCodeAt(0));
const key = async token => {if(decode(token).length!==32)throw Error('配对码不正确');return crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',enc.encode('shixu:encryption:'+token)), 'AES-GCM',false,['encrypt','decrypt']);};
// Document envelopes (contract §9): v1/v2 use empty AAD; v3 binds its version label through the AAD.
// schema4 travels only as v3, schema ≤3 only as v1/v2 — never relabelled either way.
export const ENVELOPE_V3_AAD='shixu:document-envelope:3';
const updateRequired=message=>Object.assign(Error(message),{code:'UPDATE_REQUIRED'});
export function envelopeVersion(document){return (document.schema||1)>=4?3:(document.schema||1)>=3?2:1;}
export async function encrypt(document, token) {
 const plain=enc.encode(JSON.stringify(document));if(plain.length>1_000_000)throw Error('同步空间超过1MB，请先导出备份并清理过长正文');
 const version=envelopeVersion(document),iv=crypto.getRandomValues(new Uint8Array(12));
 const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,...(version===3?{additionalData:enc.encode(ENVELOPE_V3_AAD)}:{})},await key(token),plain);
 return {version,iv:encode(iv),ciphertext:encode(new Uint8Array(data))};
}
export async function decrypt(envelope, token) {
 if(![1,2,3].includes(envelope?.version))throw updateRequired('同步格式较新，请更新拾序；本机记录保留');
 if(typeof envelope.ciphertext!=='string'||envelope.ciphertext.length>1_400_000||decode(envelope.iv).length!==12)throw Error('同步格式不正确，请更新应用');
 const document=JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(envelope.iv),...(envelope.version===3?{additionalData:enc.encode(ENVELOPE_V3_AAD)}:{})},await key(token),decode(envelope.ciphertext))));
 if(envelopeVersion(document)===3!==(envelope.version===3))throw updateRequired('云端信封与资料版本不一致，已停止同步；本机记录保留');
 return document;
}
export const canonical = value => JSON.stringify(value, (k,v)=>k==='kindLabel'?undefined:v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
export function merge(before, ours, theirs) {
 const rows=kind=>{const b=new Map((before[kind]||[]).map(x=>[x.id,x])),l=new Map((ours[kind]||[]).map(x=>[x.id,x])),r=new Map((theirs[kind]||[]).map(x=>[x.id,x]));const values=[];
 for(const id of new Set([...b.keys(),...l.keys(),...r.keys()])){const bv=canonical(b.get(id)),lv=canonical(l.get(id)),rv=canonical(r.get(id));if(lv!==bv&&rv!==bv&&lv!==rv){
  const old=b.get(id),left=l.get(id),right=r.get(id);
  const content=v=>canonical({...v,dailyTarget:v.dailyTarget||0,pointEvent:!!v.pointEvent,completions:[],updatedAt:''});
  if(kind==='items'&&old&&left&&right&&content(old)===content(left)&&content(old)===content(right)){
   const maps=[old,left,right].map(v=>new Map((v.completions||[]).map(e=>[e.id,e]))),completionRows=[];
   for(const key of new Set(maps.flatMap(m=>[...m.keys()]))){const [base,local,remote]=maps.map(m=>m.get(key));if(canonical(local)!==canonical(base)&&canonical(remote)!==canonical(base)&&canonical(local)!==canonical(remote)){const e=Error('同一次完成记录被两端修改，请处理同步冲突');e.conflict=true;throw e;}const entry=canonical(local)!==canonical(base)?local:remote;if(entry)completionRows.push(entry);}
   values.push({...left,completions:completionRows,updatedAt:[left.updatedAt,right.updatedAt].sort().at(-1)});continue;
  }
  const e=Error('同一记录被两端修改或一端删除。原记录保留，请处理同步冲突');e.conflict=true;throw e;}const value=lv!==bv?l.get(id):r.get(id);if(value)values.push(value);}return values;};
 const result={schema:Math.max(before.schema||1,ours.schema||1,theirs.schema||1),items:rows('items'),categories:rows('categories'),templates:rows('templates')};
 for(const k of new Set([before,ours,theirs].flatMap(v=>Object.keys(v||{}))))if(!['schema','items','categories','templates'].includes(k)){const [bv,lv,rv]=[before,ours,theirs].map(v=>canonical(v?.[k]));if(lv!==bv&&rv!==bv&&lv!==rv){const e=Error('资料设置被两端同时修改，请保留两端备份后处理');e.conflict=true;throw e;}const value=lv!==bv?ours[k]:theirs[k];if(value!==undefined)result[k]=value;}
 if(result.templates?.some(t=>!result.categories.some(c=>c.id===t.item.category))){const e=Error('模板分类有并发冲突，请保留两端备份');e.conflict=true;throw e;}
 if(result.items.some(x=>!result.categories.some(c=>c.id===x.category))) {const e=Error('分类与事项有并发冲突，请保留两端备份后处理');e.conflict=true;throw e;}return result;
}
export const empty = () => ({schema:1,items:[],categories:[],templates:[]});
export function parsePair(code) {
 if(!code.startsWith('shixu1.'))throw Error('请粘贴完整配对码');
 const pair=JSON.parse(dec.decode(decode(code.slice(7))));const url=new URL(pair.endpoint);
 if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||!/^[A-Za-z0-9_-]{43}$/.test(pair.token))throw Error('配对码格式不正确');
 return {endpoint:url.origin,token:pair.token};
}

// --- Sync engine (contract §2 of docs/SX-Cloud-V3-Activation.md). Transport, storage and the local
// library are injected so the same loop runs in the app and against a mock server in tests.
export const LOCAL_ONLY_STATUS='本机保存（云协议待升级）';
export function createSyncEngine({fetch:fetchImpl=globalThis.fetch,account,storage,local,apply,migrate,requireWritable,onUnauthorized=()=>{},timeout=20000}){
 let capability=null,stopped='';
 const signal=()=>AbortSignal.timeout(timeout);
 async function readJSON(response){const reader=response.body?.getReader?.();if(!reader)return response.json();let length=0;const chunks=[];for(;;){const {value,done}=await reader.read();if(done)break;length+=value.length;if(length>1_600_000){reader.cancel();throw Error('同步响应过大');}chunks.push(value);}const bytes=new Uint8Array(length);let p=0;for(const c of chunks){bytes.set(c,p);p+=c.length;}return JSON.parse(dec.decode(bytes));}
 async function request(method,body,revision){
  const response=await fetchImpl(account.endpoint+'/v2/account/data',{method,headers:{Authorization:'Bearer '+account.session,...(body?{'Content-Type':'application/json','If-Match':String(revision)}:{})},body:body?JSON.stringify(body):undefined,signal:signal(),redirect:'error'});
  const data=await readJSON(response);
  if(!response.ok&&!(method==='GET'&&response.status===404)){if(response.status===401)onUnauthorized();throw Object.assign(Error(data.error||'HTTP '+response.status),{status:response.status,code:data.code||''});}
  return data;
 }
 /// Once per load or sign-in: v3 uploads need an explicit server promise of v3 + atomic no-downgrade.
 async function health(){
  try{const response=await fetchImpl(account.endpoint+'/health',{signal:signal(),redirect:'error'}),data=await readJSON(response);capability={v3:response.ok&&Array.isArray(data.documentEnvelopes)&&data.documentEnvelopes.includes(3)&&data.noDowngrade===true};}
  catch{capability={v3:false};}
  return capability;
 }
 const stop=message=>{stopped=message;return {state:'stopped',message};};
 const writable=(doc,message)=>{try{requireWritable(doc);return true;}catch{return false;}};
 const keepLocal=(base,merged)=>{apply(merge(base,local(),merged));return {state:'local-only',message:LOCAL_ONLY_STATUS};};
 async function run(){
  if(stopped)return {state:'stopped',message:stopped};
  if(!capability)await health();
  if(!writable(local()))return stop('本机资料含当前版本无法同步的功能，已停止同步；本机记录保留');
  for(let attempt=0;attempt<3;attempt++){
   const before=JSON.parse(storage.getItem('shixu-sync-baseline')||JSON.stringify(empty()));
   const cloud=await request('GET');let remote;
   try{remote=cloud.envelope?await decrypt(cloud.envelope,account.token):empty();}catch(e){if(e.code==='UPDATE_REQUIRED')return stop(e.message);throw e;}
   if(!writable(remote))return stop('云端资料含当前版本无法处理的功能，请更新拾序；本机记录保留');
   let mine=local();
   // Cloud already schema4 while this library is legacy: migrate locally first (backup, candidate, journal, commit).
   if((remote.schema||1)>=4&&(mine.schema||1)<4)mine=await migrate();
   storage.setItem('shixu-sync-remote',JSON.stringify(remote));
   const merged=merge(before,mine,remote);
   if(!writable(merged))return stop('合并结果含当前版本无法同步的功能，已停止同步；本机记录保留');
   if((merged.schema||1)>=4&&!capability.v3)return keepLocal(mine,merged);
   if(!cloud.envelope||canonical(merged)!==canonical(remote)){
    const envelope=await encrypt(merged,account.token);
    // Re-check after the last await, right before transport.
    const fresh=local();
    if(!writable(merged)||!writable(fresh))return stop('本机资料已变化为无法同步的格式，已停止同步；本机记录保留');
    if((fresh.schema||1)>=4&&(merged.schema||1)<4)continue;
    if((merged.schema||1)>=4&&!capability.v3)return keepLocal(mine,merged);
    if(envelope.version!==envelopeVersion(merged))return stop('同步信封与资料版本不一致，已停止上传');
    try{await request('PUT',envelope,cloud.revision);}
    catch(e){
     // 拾序 Pro is required for uploads once billing is enforced; downloading and local data are unaffected.
     if(e.status===402)return stop('Fairy 云同步需要拾序 Pro，可在 iPhone 版订阅后继续同步；本机记录已保存，可随时导出');
     if(e.status!==409)throw e;
     if(!e.code||e.code==='STALE_REVISION')continue;
     if(e.code==='WRITER_UPGRADE_REQUIRED')return stop('云端资料已升级，请更新拾序后再同步；本机记录保留');
     if(e.code==='STORED_ENVELOPE_INVALID')return stop('云端记录格式异常，已停止同步；本机记录保留');
     return stop(e.message||'云端拒绝写入，已停止同步；本机记录保留');
    }
   }
   storage.setItem('shixu-sync-remote',JSON.stringify(merged));apply(merge(mine,local(),merged));storage.setItem('shixu-sync-baseline',JSON.stringify(merged));
   return {state:'synced',uploaded:!cloud.envelope||canonical(merged)!==canonical(remote),envelope:envelopeVersion(merged)};
  }
  throw Error('多次重试仍与其他设备的新修改冲突，请稍后再同步');
 }
 return {run,health,get capability(){return capability;},get stopped(){return stopped;},reset(){capability=null;stopped='';}};
}
