import {test} from 'node:test';
import assert from 'node:assert/strict';

test('Импорт, сроки УК, повтор после ремонта и доступ к истории',async()=>{
  globalThis.window={addEventListener(){}};
  globalThis.localStorage={getItem:()=>null,setItem(){}};
  globalThis.sessionStorage={getItem:()=> 'demo'};
  const {state,updateDeadlines,importRecords,visibleEvents,archiveTime}=await import('../src/model.js');
  const record={id:'a',profile:'inquiry',source:'Канал Б',street:'Тестовая',house:'1',title:'Протечка',date:'2026-12-03',text:'Течёт потолок'};
  importRecords([record,record,{...record,id:'b',outcome:'confirmed'}],'test');
  const p=state.problems[0];
  assert.equal(p.status,'pending');
  assert.equal(p.messages.length,1);
  assert.equal(state.imports[0].skipped,1);
  assert.equal(state.imports[0].unmatched,1);
  state.startedAt-=18*86400000+10;
  updateDeadlines();
  assert.match(p.reason,/Ответить жителю/);
  const repair=state.problems.find(c=>c.id==='P-019');
  assert.equal(repair.reason,'Истёк срок выполнения работ');
  state.events.unshift({id:p.id,type:'Подтверждение',actor:'Инспектор'});
  assert.equal(visibleEvents()[0].type,'Подтверждение');
  const row={...record,id:'c',house:'2',date:'2026-12-21'};
  importRecords([row],'next');
  const resolved=state.problems[0];
  resolved.status='reported';
  resolved.reportedAt=state.clock;
  importRecords([{...row,id:'d',outcome:'confirmed'}],'confirmed');
  assert.equal(resolved.status,'closed');
  importRecords([{...row,id:'e'}],'repeat');
  assert.equal(resolved.reason,'Повтор после ремонта');
  assert.equal(archiveTime('2026-11-30T12:00:00+02:00'),Date.parse('2027-02-28T12:00:00+02:00'));
});

test('Демонабор дополняет прежнюю базу один раз и сохраняет старые карточки',async()=>{
  const {addDemoCases}=await import('../src/demoCases.js');
  const {archiveTime}=await import('../src/model.js');
  const old={id:'P-105',status:'work',report:'Собственные данные'};
  const db={problems:[old],events:[],imports:[],letters:[],rules:{accept:3,work:5}};
  const now=Date.parse('2026-12-03T11:00:00+02:00');
  addDemoCases(db,now,archiveTime);
  const added=db.problems.slice(1);
  assert.equal(new Set(added.map(p=>p.messages[0].text)).size,30);
  assert.equal(new Set(db.problems.map(p=>p.id)).size,31);
  assert.equal(added.filter(p=>p.archivedAt).length,8);
  assert(added.some(p=>Date.parse(p.visitAt)<now));
  assert(added.some(p=>Date.parse(p.visitAt)>now));
  assert(added.some(p=>p.awaitingReview&&p.reports[0].files.length));
  const once=JSON.stringify(db);
  addDemoCases(db,now,archiveTime);
  assert.equal(JSON.stringify(db),once);
  assert.equal(db.problems[0],old);
});

test('Пять жалоб на лифт одного дома объединяются без потери сообщений',async()=>{
  const {state,importRecords}=await import('../src/model.js');
  const titles=['Лифт','Поломка лифта','Не работает лифт в подъезде','Лифт остановился','Неисправность лифтового оборудования'];
  const records=titles.map((title,i)=>({title,street:i?'ул. Тестовая':'Тестовая',house:i?'д. 77':'77',source:'Приёмная',id:'lift-'+i,text:'Сообщение '+i,date:'2026-12-06'}));
  importRecords(records,'Лифт');
  importRecords(records,'Повторная загрузка');
  const cases=state.problems.filter(p=>p.house==='77');
  assert.equal(cases.length,1);
  assert.equal(cases[0].messages.length,5);
});

test('Сроки этапов в Калининграде и рабочий календарь',async()=>{
  const {makeSteps,workingDue,monthLimit}=await import('../src/serviceTimes.js');
  const start='2026-12-03T11:00:00+02:00';
  const elapsed=(kind,i,options)=>Date.parse(makeSteps(kind,start,options)[i].due)-Date.parse(start);
  assert.equal(elapsed('accident',0),30*60000);
  assert.equal(elapsed('accident',3,{damage:'2026-12-03T10:00:00+02:00'}),71*3600000);
  assert.equal(elapsed('sewer',0),7200000);
  assert.equal(elapsed('roof',0),86400000);
  assert.equal(elapsed('drain',0),5*86400000);
  assert.equal(elapsed('quality',0),7200000);
  assert.equal(makeSteps('chute','2026-12-03T23:10:00+02:00')[0].due,'2026-12-04T06:00:00.000Z');
  assert.match(workingDue('2026-12-30T09:00:00Z',1),/^2027-01-11/);
  assert.match(monthLimit('2027-01-31T12:00:00Z'),/^2027-02-28/);
});

test('Срочное уточнение дополняет общую карточку лифта и уходит в надзор один раз',async()=>{
  const {state,importRecords,updateDeadlines}=await import('../src/model.js');
  const row={title:'Лифт',street:'Проверочная',house:'8',source:'Приёмная',id:'urgent-test',text:'Не работает',date:'2026-12-21'};
  importRecords([row],'test');
  const p=state.problems[0],registered=p.registeredAt;
  importRecords([{...row,id:'urgent-followup',text:'Пассажиры застряли в лифте'}],'test');
  assert.equal(p.registeredAt,registered);
  assert.equal(p.messages.length,2);
  assert.equal(p.steps[0].label,'Освободить пассажиров');
  state.startedAt-=31*60000;
  updateDeadlines();updateDeadlines();
  assert.equal(p.status,'review');
  assert.match(p.reason,/Освободить пассажиров/);
  assert.equal(state.events.filter(e=>e.id===p.id&&e.type==='Эскалация').length,1);
});

test('Дополнительные демодела дают разные сроки УК и очереди инспектора',async()=>{
  const {addDemoCases}=await import('../src/demoCases.js');
  const {stageOf}=await import('../src/supervision.js');
  const clock='2026-12-03T11:00:00+02:00', now=Date.parse(clock);
  const old={id:'P-231',title:'Сохранённое дело'};
  const db={problems:[old],events:[],imports:[],letters:[],rules:{accept:3,work:5},demoCasesVersion:1};
  addDemoCases(db,now,null,true);
  addDemoCases(db,now+3600000,null,true);
  assert.equal(db.problems.length,13);
  assert.equal(db.problems[0],old);
  assert.equal(new Set(db.problems.map(p=>p.id)).size,13);
  const hours=db.problems.filter(p=>p.deadline).map(p=>(Date.parse(p.deadline)-now)/3600000);
  assert.deepEqual(hours,[72,3,6,60,120]);
  assert.deepEqual(db.problems.filter(p=>p.status==='review').map(p=>stageOf(p,clock)),
    ['received','received','received','scheduled','result']);
});

test('Инспектор видит этапы рассмотрения, выезда и повторного осмотра',async()=>{
  const {addInspectorPractice}=await import('../src/inspectorPractice.js');
  const {stageOf,inspectorQueueOf}=await import('../src/supervision.js');
  const db={problems:[],events:[]},clock='2026-12-03T09:00:00Z';
  assert.equal(addInspectorPractice(db,Date.parse(clock)),true);
  assert.equal(addInspectorPractice(db,Date.parse(clock)),false);
  assert.deepEqual(db.problems.map(p=>stageOf(p,clock)),['received','received','investigating','investigating','investigating','investigating','schedule','schedule','scheduled','result','result','followup',...Array(8).fill('schedule')]);
  assert.equal(db.problems.filter(p=>inspectorQueueOf(p)==='schedule').length,11);
  assert.equal(db.problems.find(p=>p.title==='Перебои горячей воды').messages.length,3);
});

test('Уведомления о выезде зависят от вида мероприятия и срока',async()=>{
  const {visitError}=await import('../src/visitPolicy.js');
  const now=Date.parse('2026-12-03T09:00:00Z'), day=86400000;
  const check={kind:'check',now,time:now+day,notify:true,hasDecision:true};
  assert.equal(visitError(check),'');
  assert.match(visitError({...check,time:check.time-1}),/24 часов/);
  assert.match(visitError({...check,notify:false}),/требуется уведомление/);
  assert.match(visitError({...check,hasDecision:false}),/копию решения/);
  for(const kind of ['inspection','survey']){
    assert.equal(visitError({...check,kind,notify:false}),'');
    assert.match(visitError({...check,kind}),/недоступно/);
  }
  const urgent={kind:'urgent',now,time:now+3600000,received:now-3600000,reason:'Неотложные меры',notify:false};
  assert.equal(visitError(urgent),'');
  assert.equal(visitError({...urgent,notify:true,hasDecision:true}),'');
  assert.match(visitError({...urgent,time:now+day}),/24 часов/);
  assert.match(visitError({...urgent,reason:''}),/основание/);
});

test('Обновление добавляет только новые примеры назначения выезда',async()=>{
  const {addInspectorPractice}=await import('../src/inspectorPractice.js');
  const {inspectorQueueOf}=await import('../src/supervision.js');
  const saved={id:'P-152',status:'closed'};
  const db={inspectorPracticeVersion:1,problems:[saved],events:[]};
  const now=Date.parse('2026-12-03T09:00:00Z');
  assert.equal(addInspectorPractice(db,now),true);
  assert.equal(db.problems[0],saved);
  assert.equal(db.problems.filter(p=>inspectorQueueOf(p)==='schedule').length,8);
  assert.equal(addInspectorPractice(db,now),false);
});

test('Новое обращение видно администратору и появляется у инспектора после передачи',async()=>{
  const {state,visibleProblems,assignToInspector}=await import('../src/model.js');
  const previousStorage=globalThis.sessionStorage;
  const entry={id:'P-MRK-TEST',status:'pending'};
  state.problems.push(entry);
  try{
    globalThis.sessionStorage={getItem:()=> 'inspector'};
    assert.equal(visibleProblems().includes(entry),false);
    assert.equal(assignToInspector(entry),false);
    globalThis.sessionStorage={getItem:()=> 'admin'};
    assert.equal(visibleProblems().includes(entry),true);
    assert.equal(assignToInspector(entry),true);
    assert.equal(assignToInspector(entry),false);
    globalThis.sessionStorage={getItem:()=> 'inspector'};
    assert.equal(visibleProblems().includes(entry),true);
  }finally{
    state.problems.pop();
    globalThis.sessionStorage=previousStorage;
  }
});
