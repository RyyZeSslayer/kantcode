import {addDemoCases} from './demoCases.js';
const organization = 'УК «Северный квартал»';
const storageKey = 'pulse.demo.v1';
const initialDate = '2026-12-03T11:00:00+02:00';
const statuses = {
  pending: 'В ожидании', work: 'В работе', review: 'В надзоре',
  reported: 'Решено', closed: 'Решено'
};
function makeProblem(id, street, house, title, status, messages, deadline, reason = '') {
  return { id, street, house, title, status, messages, deadline, reason };
}
function message(day, text, source = 'Канал А') {
  return {date: '2026-' + day, text, source};
}
const seeds = [
  makeProblem('P-024','Лесная','12','Протечка кровли','review',[
    message('12-03','После дождя снова течёт с потолка в подъезде 2.'),
    message('12-01','На лестничной площадке мокрая стена.','Канал Б'),
    message('11-30','С верхнего этажа течёт вода после дождя.')],null,'Повтор после ремонта'),
  makeProblem('P-021','Садовая','7','Отопление','review',[message('12-02','Батареи на первом этаже холодные.'),message('11-29','В подъезде нет отопления.')],null,'Просрочен ответ УК'),
  makeProblem('P-019','Лесная','18','Лифт','work',[message('12-01','Лифт останавливается между этажами.'),message('11-30','Лифт отключён.')],'2026-12-04T12:00:00+02:00'),
  makeProblem('P-018','Лесная','12','Мусоропровод','pending',[message('12-01','В подъезде 1 засор мусоропровода на третьем этаже.')],'2026-12-04T18:00:00+02:00'),
  makeProblem('P-016','Садовая','7','Горячая вода','closed',[message('11-30','Вода снова горячая.'),message('11-28','Вода едва тёплая.'),message('11-27','Нет горячей воды.')],null)
];
const seedEvents = [
  ['2026-12-03T10:16','Система','Эскалация','Передано в надзор: повтор после ремонта'],
  ['2026-12-03T10:15','Система','Новое обращение','Добавлено третье обращение о протечке'],
  ['2026-12-02T14:30',organization,'Отчёт о работах','УК сообщила о завершении работ'],
  ['2026-12-01T09:00',organization,'Принято в работу','Проблема взята в работу'],
  ['2026-11-30T10:20','Система','Доставка карточки','Обезличенная карточка доставлена в УК']
].map(([time,actor,type,description]) => ({time: time+':00+02:00',actor,type,description,id:'P-024'}));
function loadDemo() {
  const saved = localStorage.getItem(storageKey);
  const db=saved?JSON.parse(saved):{problems:seeds,events:seedEvents,imports:[],drafts:{},letters:[],rules:{accept:3,work:5,repeat:3},role:'uk',clock:initialDate};
  if(db.demoCasesVersion!==1){
    const elapsed=db.startedAt?Math.max(0,Date.now()-db.startedAt):0;
    addDemoCases(db,Date.parse(initialDate)+elapsed,archiveTime);
    localStorage.setItem(storageKey,JSON.stringify(db));
  }
  if (!Array.isArray(db.inbox)) {
    const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Kaliningrad'}).format(new Date(db.clock));
    db.inbox=[
      ['Освещение подъезда','В подъезде погас свет на трёх этажах.'],
      ['Входная дверь','Дверь подъезда не закрывается.'],
      ['Уборка подъезда','После ремонта на лестнице остался строительный мусор.']
    ].map(([title,text],i)=>({id:'МРК-'+(i+1),source:'Демо-приёмная',street:'Портовая',house:'14',date,title,text}));
    localStorage.setItem(storageKey,JSON.stringify(db));
  }
  return db;
}
const state = loadDemo();
export const sessionKey = 'pulse.demo.session';
export function role(){return sessionStorage.getItem(sessionKey);}
export function isInspector() {
  return sessionStorage.getItem(sessionKey) === 'inspector';
}
export function visibleProblems() {
  if(role()==='oms')return state.problems.filter(p=>state.inbox.some(r=>r.problemId===p.id));
  return isInspector() ? state.problems.filter(p => p.status === 'review' || p.escalatedAt) : state.problems;
}
export function activeProblem(p) {
  return p.status !== 'reported' && p.status !== 'closed';
}
export function recentWindow() {
  const end = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Kaliningrad'}).format(new Date(state.clock));
  const start = new Date(Date.parse(end)-29*86400000).toISOString().slice(0,10);
  return {start,end};
}
export function recentProblem(p) {
  const {start,end}=recentWindow();
  return p.messages.some(m=>m.date>=start && m.date<=end);
}
export function byDeadline(a,b) {
  return (Date.parse(a.deadline)||Infinity)-(Date.parse(b.deadline)||Infinity) || a.id.localeCompare(b.id);
}
export function visibleEvents() {
  if(role()==='mrk')return state.events;
  if(role()==='oms')return state.events.filter(e=>visibleProblems().some(p=>p.id===e.id));
  if (!isInspector()) return state.events.filter(e => e.id && e.type !== 'Письмо' && (e.actor !== 'Инспектор' || ['Доработка','Подтверждение','Результат выезда','Назначение выезда'].includes(e.type)));
  const ids = new Set(visibleProblems().map(p => p.id));
  return state.events.filter(e => (!e.id || ids.has(e.id)) && (e.type !== 'Отчёт о работах' || e.forwarded));
}
function escalate(p, reason) {
  if(p.deadline && Date.parse(p.deadline)<=Date.parse(state.clock))p.missedDeadline=p.deadline;
  p.status = 'review';
  p.awaitingReview=false;
  delete p.resolvedAt;
  p.escalatedAt = state.clock;
  p.reason = reason;
  p.deadline = null;
  logEvent(p, 'Эскалация', reason, 'Система');
}
let revision = 0;
const listeners = new Set();
function notify() {
  revision++;
  for (const listener of listeners) listener();
}
export const snapshot = () => revision;
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function save() {
  localStorage.setItem(storageKey, JSON.stringify(state));
  notify();
}
window.addEventListener('storage', event => {
  if (event.key === storageKey) { Object.assign(state, loadDemo()); notify(); }
});
function address(p) { return 'ул. ' + p.street + ', ' + p.house; }
function formatDate(value, time=false) {
  if(!value) return '—';
  return new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Kaliningrad',day:'2-digit',month:'short',...(time?{hour:'2-digit',minute:'2-digit'}:{})}).format(new Date(value)).replaceAll('.','');
}
export function appointmentNotice(p) {
  const when=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Kaliningrad',dateStyle:'long',timeStyle:'short'}).format(new Date(p.visitAt));
  return 'Выезд ЖКХ: '+when+' (Калининград), '+address(p)+'.';
}
function logEvent(p,type,description,actor=organization) {
  state.events.unshift({time:state.clock,actor,type,description,id:p?.id || ''});
}
function afterDays(days) { return new Date(Date.parse(state.clock)+days*86400000).toISOString(); }
function normalize(value) { return value.toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim(); }

// Demo dates start at the moment shown in Figma and advance with elapsed wall time.
export function resolutionTime(p) {
  return p.resolvedAt || state.events.find(e=>e.id===p.id && e.type==='Подтверждение')?.time || p.reportedAt || p.messages[0]?.date;
}
// Calendar arithmetic in the demo region (UTC+02), clamping to month end.
export function archiveTime(value) {
  const offset=2*3600000;
  const local=new Date(Date.parse(value)+offset);
  const day=local.getUTCDate();
  local.setUTCDate(1);
  local.setUTCMonth(local.getUTCMonth()+3);
  const last=new Date(Date.UTC(local.getUTCFullYear(),local.getUTCMonth()+1,0)).getUTCDate();
  local.setUTCDate(Math.min(day,last));
  return local.getTime()-offset;
}
function updateDeadlines() {
  const now=Date.now();
  if (!state.startedAt) {
    state.startedAt=now;
    save();
  }
  state.clock=new Date(Date.parse(initialDate)+Math.max(0,now-state.startedAt)).toISOString();
  let changed=false;
  for(const p of state.problems) {
    if (p.archivedAt) continue;
    if (p.status === 'closed') {
      const due=archiveTime(resolutionTime(p));
      if (Date.parse(state.clock)>=due) {
        p.archivedAt=new Date(due).toISOString();
        logEvent(p,'Архивация','Решённая проблема перенесена в архив','Система');
        changed=true;
      }
    }
    if (p.status === 'reported' && !p.deadline && p.reportedAt) {
      const accepted = state.events.find(e => e.id === p.id && e.type === 'Принято в работу');
      p.deadline = new Date(Date.parse(accepted?.time || p.reportedAt) + state.rules.work * 86400000).toISOString();
      changed = true;
    }
    const overdueReasons = {
      pending: 'Просрочен ответ УК',
      work: 'Истёк срок выполнения работ',
      reported: 'К сроку выполнения работ нет подтверждения устранения'
    };
    if (!overdueReasons[p.status] || !p.deadline || Date.parse(p.deadline) > Date.parse(state.clock)) continue;
    escalate(p, overdueReasons[p.status]);
    changed=true;
  }
  if(changed)save();
}

const exampleImport = [{id:'demo-121',street:'Лесная',house:'12',title:'Мусоропровод',text:'Засор в первом подъезде сохраняется.',date:'2026-12-03',source:'Демо-выгрузка'}];
function validateRecords(records) {
  const keys=['id','street','house','title','text','source','date'];
  if(!Array.isArray(records)||!records.length||records.length>5000) throw Error('Файл должен содержать от 1 до 5000 записей.');
  records.forEach((r,i)=>{
    if(!r || keys.some(k=>typeof r[k]!=='string'||!r[k].trim()||r[k].length>3000) ||
       !/^\d{4}-\d{2}-\d{2}$/.test(r.date)||!Number.isFinite(Date.parse(r.date))||
       new Date(r.date).toISOString().slice(0,10)!==r.date) throw Error('Проверьте поля и дату в строке '+(i+1)+'.');
  });
  return keys;
}
function importRecords(records,filename,assignment=false) {
  const keys=validateRecords(records);
  updateDeadlines();
  const known=new Set(state.problems.flatMap(p=>p.messages.map(m=>m.key).filter(Boolean)));
  let added=0, duplicates=0, unmatched=0;
  let nextId=Math.max(0,...state.problems.map(p=>Number(p.id.slice(2))).filter(Number.isFinite))+1;
  for(const record of records) {
    const r=Object.fromEntries(keys.map(k=>[k,record[k].trim()]));
    const key=JSON.stringify([r.source,r.id]);
    if(known.has(key)){duplicates++;continue;}
    const sameIssue = c => [c.street,c.house,c.title].every((v,i)=>normalize(v)===normalize([r.street,r.house,r.title][i]));
    const inRepeatWindow = c => {
      if (!c.reportedAt) return false;
      const day = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Kaliningrad'}).format(new Date(c.reportedAt));
      const elapsed = Date.parse(r.date) - Date.parse(day);
      return elapsed >= 0 && elapsed <= state.rules.repeat * 86400000;
    };
    let p=state.problems.find(c=>!c.archivedAt && sameIssue(c) && (c.status!=='closed' || inRepeatWindow(c)));
    if (record.outcome === 'confirmed' && (p?.status !== 'reported' || r.date < new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Kaliningrad'}).format(new Date(p.reportedAt)))) {unmatched++;continue;}
    known.add(key);
    if(!p){
      p=makeProblem('P-'+String(nextId++).padStart(3,'0'),r.street,r.house,r.title,'pending',[],afterDays(state.rules.accept));
      state.problems.unshift(p);
      logEvent(p,'Доставка карточки','Обезличенная карточка доставлена в УК','Система');
    }
    p.messages.unshift({date:r.date,text:r.text,source:r.source,key,...(record.outcome==='confirmed'?{outcome:'confirmed'}:{})});
    p.messages.sort((a,b)=>b.date.localeCompare(a.date));
    logEvent(p,'Новое обращение','Добавлено обращение из выгрузки','Система');
    if (record.outcome === 'confirmed') {
      p.status = 'closed';
      p.resolvedAt = state.clock;
      p.deadline = null;
      logEvent(p, 'Подтверждение', 'Источник подтвердил устранение проблемы', 'Система');
    } else if (['reported','closed'].includes(p.status) && inRepeatWindow(p)) {
      escalate(p, 'Повтор после ремонта');
    }
    added++;
  }
  if(assignment)return {added,unmatched};
  state.imports.unshift({name:filename,time:state.clock,added,skipped:duplicates,unmatched});
  save();
  return 'Принято: '+added+'. Дубли: '+duplicates+'. Без подходящего отчёта: '+unmatched+'.';
}

export { state, save, updateDeadlines, logEvent, organization, statuses, normalize, address, afterDays, formatDate, importRecords, exampleImport };

function receiptKey(record){return JSON.stringify([record.source,record.id]);}
export function receiveRecords(records,filename){
  if(role()!=='mrk')throw Error('Приём доступен координатору МРК.');
  const keys=validateRecords(records);
  const known=new Set([...state.inbox.map(receiptKey),...state.problems.flatMap(p=>p.messages.map(m=>m.key))]);
  let added=0;
  for(const record of records){
    const row=Object.fromEntries(keys.map(k=>[k,record[k].trim()]));
    const key=receiptKey(row);
    if(known.has(key))continue;
    if(record.outcome==='confirmed')row.outcome='confirmed';
    state.inbox.unshift(row);known.add(key);added++;
  }
  state.imports.unshift({name:filename,time:state.clock,added,skipped:records.length-added});
  save();
  return 'Во входящих МРК: '+added+'. Дубли: '+(records.length-added)+'.';
}
export function dispatchReceipt(row){
  if(role()!=='mrk'||!state.inbox.includes(row)||row.problemId)return;
  const result=importRecords([row],null,true);
  if(result.unmatched)throw Error('Для подтверждения пока нет подходящего отчёта.');
  const p=state.problems.find(p=>p.messages.some(m=>m.key===receiptKey(row)));
  if(!p)throw Error('Не удалось связать поручение с карточкой.');
  row.problemId=p.id;row.sentAt=state.clock;
  logEvent(p,'Поручение МРК','Обращение направлено в ОМС и '+organization,'Координатор МРК');
  save();
}
export function coordinatorSignals(){
  const active=state.problems.filter(p=>!p.archivedAt&&p.status!=='closed');
  const overdue=active.filter(p=>p.status==='review'&&(/просроч|срок/i.test(p.reason)||p.missedDeadline));
  const repeats=active.filter(p=>/повтор после ремонта/i.test(p.reason));
  const houses=new Map();
  const today=Date.parse(recentWindow().end);
  function count(p,date){
    const age=(today-Date.parse(date.slice(0,10)))/86400000;
    if(age<0||age>=35)return;
    const label=address(p), key=normalize(label);
    const house=houses.get(key)||{label,recent:0,previous:0};
    house[age<7?'recent':'previous']++;
    houses.set(key,house);
  }
  for(const p of state.problems)for(const m of p.messages)if(m.outcome!=='confirmed')count(p,m.date);
  for(const r of state.inbox)if(!r.problemId&&r.outcome!=='confirmed')count(r,r.date);
  const spikes=[...houses.values()].filter(h=>h.recent>=3&&h.recent>=2*h.previous/4).sort((a,b)=>b.recent-a.recent);
  return {overdue,repeats,spikes};
}
