export function localDay(date=new Date()){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;}
export function occursOn(item,date){if(item.type==='event'&&item.eventMode==='allDay')return !!item.planDate&&item.planDate<=date&&date<item.endDate;if(item.type==='event'&&item.eventMode==='range'&&item.endTime==='00:00'&&item.endDate===date&&item.planDate<date)return false;return item.planDate===date||item.dueDate===date||item.type==='event'&&!!item.planDate&&!!item.endDate&&item.planDate<=date&&date<=item.endDate;}
export function monthDates(anchor){const d=new Date(anchor.slice(0,7)+'-01T12:00:00');d.setDate(d.getDate()-((d.getDay()+6)%7));return Array.from({length:42},(_,n)=>{const value=new Date(d);value.setDate(d.getDate()+n);return localDay(value);});}
export function dashboardGroups(items,date,category='',kind='all'){
 const scope=items.filter(i=>(!category||i.category===category)&&(kind==='all'||i.type===kind));
 const end=new Date(date+'T12:00:00');end.setDate(end.getDate()+7);const until=localDay(end);
 return {tasks:scope.filter(i=>i.type==='task'&&!i.dailyTarget&&i.status!=='done'&&(i.planDate===date||i.dueDate===date||!i.planDate&&!i.dueDate)),events:scope.filter(i=>i.type==='event'&&occursOn(i,date)).sort((a,b)=>(a.startTime||'').localeCompare(b.startTime||'')),important:scope.filter(i=>i.type==='task'&&!i.dailyTarget&&i.status!=='done'&&i.priority==='high'),trackers:scope.filter(i=>i.dailyTarget>0),overdue:scope.filter(i=>i.type==='task'&&i.status!=='done'&&i.dueDate&&i.dueDate<date),upcoming:scope.filter(i=>i.status!=='done'&&i.dueDate&&i.dueDate>=date&&i.dueDate<=until).sort((a,b)=>a.dueDate.localeCompare(b.dueDate)),done:scope.filter(i=>i.type==='task'&&i.status==='done')};
}

// Pure presentation rules mirrored from the iPhone Duo redesign (Core/Duo*Projection, DuoNickname,
// DuoBannerFraming). Read-only over items: nothing here writes to the document or the sync payload.
export const ITEM_KINDS=['all','task','event','note'];
export const ITEM_SORTS={created:'按创建时间',due:'按截止时间',priority:'按优先级'};
const done=i=>i.status==='done';
const rank=i=>i.priority==='high'?0:i.priority==='low'?2:1;
const text=(i,q)=>!q||[i.title,i.body,...(i.subtasks||[]).map(s=>s.text)].some(t=>String(t||'').toLocaleLowerCase().includes(q));
// Web inbox keeps its existing meaning: open tasks without plan or due date.
export const INBOX='@inbox';
export const isInbox=i=>i.type==='task'&&!i.planDate&&!i.dueDate&&!done(i);

/// Unlike the old list filter, a kind keeps its completed rows so they can be grouped.
export function itemMatches(i,{search='',kind='all',category=''}={}){
 const q=String(search).trim().toLocaleLowerCase();
 if(!text(i,q))return false;
 if(category===INBOX)return isInbox(i)&&(kind==='all'||i.type===kind);
 return (kind==='all'||i.type===kind)&&(!category||i.category===category);
}
export function itemGroups(items,options={}){const rows=sortItems(items.filter(i=>itemMatches(i,options)),options.sort||'created');return {open:rows.filter(i=>!done(i)),done:rows.filter(done)};}
/// Category column counts: the kind menu and search apply, completion state does not.
/// '' is the 全部 total, INBOX the open inbox total (distinct from the 'inbox' 未分类 category id).
export function columnCounts(items,{search='',kind='all'}={}){
 const result={'':0,[INBOX]:0};
 for(const i of items){if(itemMatches(i,{search,kind,category:INBOX}))result[INBOX]++;if(!itemMatches(i,{search,kind}))continue;result['']++;result[i.category]=(result[i.category]||0)+1;}
 return result;
}
const created=(a,b)=>(b.createdAt||'').localeCompare(a.createdAt||'')||String(a.id).localeCompare(String(b.id));
/// Wall-clock key in the item's own fields: deadline first, then plan date/start.
export function dueKey(i){if(i.dueDate)return i.dueDate+'T'+(i.dueTime||'99:99');if(i.planDate)return i.planDate+'T'+(i.startTime||'99:99');return '';}
export function sortItems(items,sort='created'){
 const list=[...items];
 if(sort==='due')return list.sort((a,b)=>{const x=dueKey(a),y=dueKey(b);if(!x!==!y)return x?-1:1;return x!==y?(x<y?-1:1):created(a,b);});
 if(sort==='priority')return list.sort((a,b)=>rank(a)-rank(b)||created(a,b));
 return list.sort(created);
}
/// 今天 / 明天 / 10月26日 / 2027年1月3日 from a yyyy-MM-dd key; unknown shapes pass through.
export function dayLabel(date,today,tomorrow){
 if(date===today)return '今天';if(date===tomorrow)return '明天';
 const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(date||'');if(!m)return date||'';
 return (m[1]===String(today).slice(0,4)?'':m[1]+'年')+Number(m[2])+'月'+Number(m[3])+'日';
}

/// Up to `limit` distinct category colours for a day's rows, in row order; uncategorized → ''.
export function dotColors(rows,categories,limit=3){
 const result=[];
 for(const i of rows){const color=i.category==='inbox'?'':categories.find(c=>c.id===i.category)?.color||'';if(!result.includes(color))result.push(color);if(result.length>=limit)break;}
 return result;
}
const dayFormats=new Map();
/// yyyy-MM-dd of an ISO timestamp in `timeZone` (default: the user's zone); '' when malformed.
export function dayInZone(stamp,timeZone){
 const at=Date.parse(stamp||'');if(!Number.isFinite(at))return '';
 const key=timeZone||'';let f=dayFormats.get(key);
 if(!f){f=new Intl.DateTimeFormat('en-CA',{timeZone:timeZone||undefined,year:'numeric',month:'2-digit',day:'2-digit'});dayFormats.set(key,f);}
 const p=Object.fromEntries(f.formatToParts(at).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;
}
/// 相关便签 / 今日便签: notes created or updated on `day` in `timeZone`, newest update first.
export function relatedNotes(items,day,timeZone){
 return items.filter(i=>i.type==='note'&&(dayInZone(i.createdAt,timeZone)===day||dayInZone(i.updatedAt,timeZone)===day))
  .sort((a,b)=>(b.updatedAt||'').localeCompare(a.updatedAt||'')||String(a.id).localeCompare(String(b.id)));
}
/// 10月24日 星期六
export function dateHeading(date){const d=new Date(date+'T12:00:00');return (d.getMonth()+1)+'月'+d.getDate()+'日 '+['星期日','星期一','星期二','星期三','星期四','星期五','星期六'][d.getDay()];}

// Item fields are local wall-clock time on the web; parse them in the browser's zone.
const local=(date,time)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(date||'')||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time||''))return null;const at=new Date(date+'T'+time);return Number.isFinite(at.getTime())?at:null;};
/// Next upcoming event, else the first important task, else the first task. Never expands the caller's scope.
export function todayFocus({events=[],important=[],tasks=[]},now=new Date()){
 let next=null,start=Infinity;
 for(const i of events){if(done(i))continue;const at=local(i.planDate,i.startTime)?.getTime();if(at==null||at<now.getTime())continue;if(at<start||at===start&&String(i.id)<String(next.id)){next=i;start=at;}}
 return next||important.find(i=>!done(i))||tasks.find(i=>!done(i))||null;
}
/// 现在要做 with 今日焦点 merged in: the focus row first, then the remaining tasks.
export function nowList(focus,tasks){return focus?[focus,...tasks.filter(i=>i.id!==focus.id)]:tasks;}
/// "39 分钟后" / "4 小时后" within 24h, "进行中" for a running event; otherwise ''.
export function countdown(i,now=new Date()){
 if(done(i))return '';
 const start=i.type==='task'&&i.dueDate&&i.dueTime?local(i.dueDate,i.dueTime):i.planDate&&i.startTime?local(i.planDate,i.startTime):null;
 if(!start)return '';
 const diff=start.getTime()-now.getTime();
 if(diff>0){const minutes=Math.ceil(diff/60000);if(minutes<60)return minutes+' 分钟后';if(minutes<1440)return Math.floor(minutes/60)+' 小时后';return '';}
 if(i.type==='event'&&i.endTime&&!i.pointEvent){const end=local(i.endDate||i.planDate,i.endTime);if(end&&now<end)return '进行中';}
 return '';
}
export function greeting(hour,name){
 const s=hour>=5&&hour<11?'早上好':hour>=11&&hour<13?'中午好':hour>=13&&hour<18?'下午好':hour>=18&&hour<23?'晚上好':'夜深了';
 const n=String(name||'').trim();return n?s+'，'+n:s;
}

export const NICKNAME_MAX=20;
/// Trimmed, whitespace runs collapsed, Cc controls removed (ZWJ emoji kept), at most 20 characters.
export function normalizeNickname(raw){
 const spaced=String(raw??'').split(/\s+/u).filter(Boolean).join(' ');
 const clean=spaced.replace(/\p{Cc}/gu,'');
 const limited=Array.from(clean).slice(0,NICKNAME_MAX).join('');
 return limited||null;
}
/// Nickname first, then the login username; null means a local device user.
export function displayName(nickname,username){return normalizeNickname(nickname)||String(username||'').trim()||null;}
/// Device-only, per account owner. Never sent to the server, synced or included in backups.
export function nicknameStore(storage){
 const key=owner=>'shixu-nickname:'+(owner||'local');
 return {
  load(owner){try{return normalizeNickname(storage.getItem(key(owner)));}catch{return null;}},
  save(raw,owner){const value=normalizeNickname(raw);if(value)storage.setItem(key(owner),value);else storage.removeItem(key(owner));return value;}
 };
}

/// Which part of a banner photo shows: focus point (unit image coordinates) and zoom over aspect-fill.
export const ZOOM_MIN=1,ZOOM_MAX=3;
export function framing(value={}){
 const unit=v=>Number.isFinite(v)?Math.min(1,Math.max(0,v)):.5;
 return {focusX:unit(value.focusX),focusY:unit(value.focusY),zoom:Number.isFinite(value.zoom)?Math.min(ZOOM_MAX,Math.max(ZOOM_MIN,value.zoom)):1};
}
/// Rectangle that always covers the container, with the focus point as central as the edges allow.
export function drawRect(f,image,container){
 const {focusX,focusY,zoom}=framing(f);
 if(!(image.width>0&&image.height>0&&container.width>0&&container.height>0))return {x:0,y:0,width:container.width||0,height:container.height||0};
 const scale=Math.max(container.width/image.width,container.height/image.height)*zoom,width=image.width*scale,height=image.height*scale;
 const origin=(length,drawn,focus)=>Math.min(0,Math.max(length-drawn,length/2-focus*drawn));
 return {x:origin(container.width,width,focusX),y:origin(container.height,height,focusY),width,height};
}
/// Dragging the picture by (dx,dy) pixels, given the rect it was drawn in when the drag began.
export function dragged(f,dx,dy,drawn){const v=framing(f);if(!(drawn.width>0&&drawn.height>0))return v;return framing({focusX:v.focusX-dx/drawn.width,focusY:v.focusY-dy/drawn.height,zoom:v.zoom});}
