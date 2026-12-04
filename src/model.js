import {addInspectorPractice} from './inspectorPractice.js';
import {addInspectorCases} from './supervision.js';
import {profiles,classify,makeSteps,nextStep,workingDue,monthLimit} from './serviceTimes.js';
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
  if(addInspectorCases(db))localStorage.setItem(storageKey,JSON.stringify(db));
  if(!db.additionalDemoCasesVersion){
    const elapsed=db.startedAt?Math.max(0,Date.now()-db.startedAt):0;
    addDemoCases(db,Date.parse(initialDate)+elapsed,archiveTime,true);
    localStorage.setItem(storageKey,JSON.stringify(db));
  }
  const demoNow=Date.parse(initialDate)+(db.startedAt?Math.max(0,Date.now()-db.startedAt):0);
  if(addInspectorPractice(db,demoNow))localStorage.setItem(storageKey,JSON.stringify(db));
  for(const p of db.problems){
    if(p.visitPlannedAt&&!p.visitAt&&!p.inspections?.length&&p.reports?.filter(r=>r.revision).length>=3){
      delete p.visitPlannedAt;
      p.reportsLocked=true;
    }
  }
  return db;
}
const state = loadDemo();
export const sessionKey = 'pulse.demo.session';
export function role(){return sessionStorage.getItem(sessionKey);}
export function isInspector() {
  return ['inspector','admin'].includes(role());
}
export function visibleProblems() {
  return role()==='inspector' ? state.problems.filter(p => p.status === 'review' || p.escalatedAt || p.inspections?.length) : state.problems;
}
export function assignToInspector(p){
  if(role()!=='admin'||!state.problems.includes(p)||!activeProblem(p)||p.status==='review')return false;
  p.status='review';
  p.escalatedAt=state.clock;
  p.deadline=null;
  p.reason='Администратор передал дело инспектору';
  logEvent(p,'Передача инспектору',p.reason,'Администратор');
  save();
  return true;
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
  if(isInspector()){
    const ids=new Set(visibleProblems().map(p=>p.id));
    return state.events.filter(e=>(!e.id||ids.has(e.id))&&!e.actor?.includes('УК')&&!/УК/.test(e.description||'')&&!['Письмо','Доработка','Отчёт о работах'].includes(e.type));
  }
  if (!isInspector()) return state.events.filter(e => e.id && !['Письмо','Выездная проверка','Назначение выезда'].includes(e.type) && (e.actor !== 'Инспектор' || ['Доработка','Подтверждение','Результат выезда','Назначение выезда'].includes(e.type)));
  const ids = new Set(visibleProblems().map(p => p.id));
  return state.events.filter(e => (!e.id || ids.has(e.id)) && (e.type !== 'Отчёт о работах' || e.forwarded));
}
export function referUnresolved(p){
  if(isInspector()||!state.problems.includes(p)||!['pending','work'].includes(p.status))return;
  escalate(p,'УК сообщила, что проблема не решена');
  save();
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
function address(p) {
  const street=p.street.trim().replace(/^(?:(?:улица|ул)\s+|ул\.\s*)/iu,'');
  const house=p.house.trim().replace(/^(?:(?:дом|д)\s+|д\.\s*)/iu,'');
  return 'ул. '+street+', '+house;
}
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

export function addressKey(record){
  return normalize(address(record));
}

const liftBreakdownTitles=new Set(['лифт','поломка лифта','неисправность лифта','лифт не работает','сломался лифт','лифт сломан']);
function issueKey(record){
  const title=normalize(record.title);
  const lift=liftBreakdownTitles.has(title)||(/лифт/u.test(title)&&
    /не работает|неработающ|поломк|неисправн|сломал|застрял|остановил/u.test(title));
  return JSON.stringify([addressKey(record),lift?'лифт':title]);
}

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
export function configurePlan(p,kind,start,options={}){
  if(!Object.hasOwn(profiles,kind)||!Number.isFinite(Date.parse(start)))throw Error('Проверьте вид заявки и время регистрации.');
  if(Date.parse(start)>Date.parse(state.clock)+60000)throw Error('Регистрация не может быть в будущем.');
  if(options.damage&&Date.parse(options.damage)>Date.parse(start))throw Error('Повреждение должно предшествовать регистрации.');
  if(options.agreed&&Date.parse(options.agreed)<Date.parse(start))throw Error('Проверьте согласованное время.');
  if(kind==='bill'&&options.agreed&&Date.parse(options.agreed)>Date.parse(monthLimit(start)))throw Error('Согласованный срок проверки — не более месяца.');
  if(p.steps?.some(s=>s.done||s.flagged))throw Error('По этапам уже есть история.');
  p.profile=kind;p.registeredAt=start;p.planOptions=options;
  const rescue=p.steps?.find(s=>s.extraRescue);
  p.steps=makeSteps(kind,start,options);
  if(rescue){p.steps=p.steps.filter(s=>s.label!==rescue.label);p.steps.unshift(rescue);}
  p.deadline=nextStep(p)?.due||null;
}
export function completeStep(p,step,result){
  updateDeadlines();
  if(role()!=='demo'||!state.problems.includes(p)||!activeProblem(p)||p.visitPlannedAt||!p.steps.includes(step)||step.done||!result.trim())return;
  if(p.profile==='bill'&&step===p.steps[1]&&!p.steps[0].done)return;
  step.done=state.clock;step.result=result.trim();
  if(p.profile==='bill'&&p.steps[0]===step)p.steps[1].due=p.planOptions?.agreed?workingDue(state.clock,5):state.clock;
  if(p.status==='pending'){p.status='work';logEvent(p,'Принято в работу','УК приступила к выполнению этапов');}
  p.deadline=nextStep(p)?.due||null;
  logEvent(p,'Этап выполнен',step.label+' — '+step.result);save();
}

function updateDeadlines() {
  const now=Date.now();
  if (!state.startedAt) {
    state.startedAt=now;
    save();
  }
  state.clock=new Date(Date.parse(initialDate)+Math.max(0,now-state.startedAt)).toISOString();
  if(isInspector()){notify();return;}
  let changed=false;
  for(const p of state.problems) {
    if (p.archivedAt) continue;
    const report=p.status==='reported'&&!p.escalatedAt?p.reports?.at(-1):null;
    if(report?.forwarded===false&&report.time){
      p.status='closed';
      p.resolvedAt=p.resolvedAt||report.time;
      p.deadline=null;
      changed=true;
    }
    if (p.status === 'closed') {
      const due=archiveTime(resolutionTime(p));
      if (Date.parse(state.clock)>=due) {
        p.archivedAt=new Date(due).toISOString();
        logEvent(p,'Архивация','Решённая проблема перенесена в архив','Система');
        changed=true;
      }
    }
    if(p.steps){
      if(activeProblem(p)){
        for(const step of p.steps){
          if(step.done||step.flagged||!step.due||Date.parse(step.due)>=Date.parse(state.clock))continue;
          step.flagged=state.clock;
          const reason='Истёк срок этапа «'+step.label+'»';
          if(p.status!=='review')escalate(p,reason);
          else logEvent(p,'Просрочка этапа',reason,'Система');
          p.missedDeadline=step.due;
          changed=true;
        }
        p.deadline=nextStep(p)?.due||null;
      }
      continue;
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
  else notify();
}

const exampleImport = [{id:'demo-121',street:'Лесная',house:'12',title:'Мусоропровод',text:'Засор в первом подъезде сохраняется.',date:'2026-12-03',source:'Демо-выгрузка'}];
function validateRecords(records) {
  const keys=['id','street','house','title','text','source','date'];
  if(!Array.isArray(records)||!records.length||records.length>5000) throw Error('Файл должен содержать от 1 до 5000 записей.');
  records.forEach((r,i)=>{
    if(r?.profile&&!Object.hasOwn(profiles,r.profile))throw Error('Неизвестный вид заявки в строке '+(i+1));
    for(const k of ['registeredAt','damage','agreed'])if(r?.[k]&&(!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(r[k])||!Number.isFinite(Date.parse(r[k]))))throw Error('В строке '+(i+1)+' требуется время с часовым поясом.');
    
    if(!r || keys.some(k=>typeof r[k]!=='string'||!r[k].trim()||r[k].length>3000) ||
       !/^\d{4}-\d{2}-\d{2}$/.test(r.date)||!Number.isFinite(Date.parse(r.date))||
       new Date(r.date).toISOString().slice(0,10)!==r.date) throw Error('Проверьте поля и дату в строке '+(i+1)+'.');
    if(r.profile||r.registeredAt||r.damage||r.agreed)configurePlan({},r.profile||classify(r),r.registeredAt||state.clock,{damage:r.damage,agreed:r.agreed});
  });
  return keys;
}
function importRecords(records,filename) {
  updateDeadlines();
  const keys=validateRecords(records);
  const known=new Set(state.problems.flatMap(p=>p.messages.map(m=>m.key).filter(Boolean)));
  let added=0, duplicates=0, unmatched=0;
  let nextId=Math.max(0,...state.problems.map(p=>Number(p.id.slice(2))).filter(Number.isFinite))+1;
  for(const record of records) {
    const r=Object.fromEntries(keys.map(k=>[k,record[k].trim()]));
    const key=JSON.stringify([r.source,r.id]);
    if(known.has(key)){duplicates++;continue;}
    const keyForIssue=issueKey(r);
    const inRepeatWindow = c => {
      if (!c.reportedAt) return false;
      const day = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Kaliningrad'}).format(new Date(c.reportedAt));
      const elapsed = Date.parse(r.date) - Date.parse(day);
      return elapsed >= 0 && elapsed <= state.rules.repeat * 86400000;
    };
    let p=state.problems.find(c=>!c.archivedAt && issueKey(c)===keyForIssue && (c.status!=='closed' || inRepeatWindow(c)));
    if (record.outcome === 'confirmed' && (p?.status !== 'reported' || r.date < new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Kaliningrad'}).format(new Date(p.reportedAt)))) {unmatched++;continue;}
    known.add(key);
    if(!p){
      p=makeProblem('P-'+String(nextId++).padStart(3,'0'),r.street,r.house,r.title,'pending',[],afterDays(state.rules.accept));
      configurePlan(p,record.profile||classify(r),record.registeredAt||state.clock,{damage:record.damage,agreed:record.agreed});
      state.problems.unshift(p);
      logEvent(p,'Доставка карточки','Обезличенная карточка доставлена в УК','Система');
    }
    if(record.outcome!=='confirmed'&&(record.profile==='lift'||classify(r)==='lift')&&!p.steps?.some(s=>s.label==='Освободить пассажиров'&&!s.done)){
      if(!p.steps){p.steps=makeSteps('agreed',state.clock,{agreed:p.deadline});p.registeredAt=state.clock;p.profile='agreed';}
      p.steps.unshift({...makeSteps('lift',record.registeredAt||state.clock)[0],extraRescue:true});
      p.deadline=nextStep(p)?.due||null;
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
  updateDeadlines();
  state.imports.unshift({name:filename,time:state.clock,added,skipped:duplicates,unmatched});
  save();
  return 'Принято: '+added+'. Дубли: '+duplicates+'. Без подходящего отчёта: '+unmatched+'.';
}

export { state, save, updateDeadlines, logEvent, organization, statuses, normalize, address, afterDays, formatDate, importRecords, exampleImport };

// Fold undelivered receipts from older demos into the normal UK import path once.
if(Array.isArray(state.inbox)){
  const pending=state.inbox.filter(row=>!row.problemId);
  for(let i=0;i<pending.length;i+=5000){
    importRecords(pending.slice(i,i+5000),'Перенос входящих');
  }
  delete state.inbox;
  save();
}

export function repeatedIssues(problems){
  const end=Date.parse(recentWindow().end),groups=new Map();
  for(const p of problems){
    const dates=p.messages.filter(m=>{
      const age=end-Date.parse(m.date.slice(0,10));
      return m.outcome!=='confirmed'&&age>=0&&age<7*86400000;
    }).map(m=>m.date.slice(0,10));
    if(!dates.length)continue;
    const key=issueKey(p);
    const group=groups.get(key)||{label:address(p),title:p.title,dates:[],ids:[]};
    group.dates.push(...dates);group.ids.push(p.id);groups.set(key,group);
  }
  return [...groups.values()].filter(g=>g.dates.length>=2)
    .sort((a,b)=>b.dates.length-a.dates.length||a.label.localeCompare(b.label,'ru'));
}

export function complaintSpikes(problems){
  const houses=new Map();
  const today=Date.parse(recentWindow().end);
  function count(p,date){
    const age=(today-Date.parse(date.slice(0,10)))/86400000;
    if(age<0||age>=35)return;
    const label=address(p), key=addressKey(p);
    const house=houses.get(key)||{label,problemId:p.id,recent:0,previous:0};
    house[age<7?'recent':'previous']++;
    houses.set(key,house);
  }
  for(const p of problems)for(const m of p.messages)if(m.outcome!=='confirmed')count(p,m.date);
  return [...houses.values()].filter(h=>h.recent>=3&&h.recent>=2*h.previous/4).sort((a,b)=>b.recent-a.recent);
}

export function deadlineLevel(p, now=state.clock){
  if(!activeProblem(p)||p.archivedAt)return '';
  if(p.status==='review'&&(p.missedDeadline||/просроч|срок/i.test(p.reason)))return 'overdue';
  const left=Date.parse(p.deadline)-Date.parse(now);
  if(left<=0)return 'overdue';
  if(left<2*86400000)return 'urgent';
  if(left<=4*86400000)return 'soon';
  return '';
}
export const deadlineLabels={overdue:'Просрочено',urgent:'Меньше 2 суток',soon:'До 4 суток',pending:'Новая проблема'};
