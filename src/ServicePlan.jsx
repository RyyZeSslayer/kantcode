import React,{useState} from 'react';
import {profiles,localInput,classify,nextStep} from './serviceTimes.js';
import {state,role,activeProblem,save,configurePlan,completeStep,formatDate,logEvent,updateDeadlines,importRecords} from './model.js';
import {Panel} from './ui.jsx';

const sources={
  standard:['Пункты 13 и 36 Правил № 416','https://sudact.ru/law/postanovlenie-pravitelstva-rf-ot-15052013-n-416/'],
  lift:['Правила № 1744','https://rags.ru/documents/dop_documents/0/gost_659/0/posta.html'],
  repairs:['Приложение 2 к Правилам № 170','https://www.consultant.ru/document/cons_doc_LAW_44772/7357adcd6bafe122003836568c247fe307e4decb/'],
  utilities:['Правила № 354','https://sudact.ru/law/postanovlenie-pravitelstva-rf-ot-06052011-n-354/']
};
const timingHints={
  inquiry:'До 10 рабочих дней на ответ. Календарь пятидневной недели РФ на 2026–2027 годы.',
  accident:'Локализация и уведомление жителя — за 30 минут. Устранение повреждения — за 3 суток от аварии. Восстановление подачи контролируется отдельно.',
  sewer:'Устранение — за 2 часа с регистрации.',
  chute:'Устранение — за 2 часа, работы с 08:00 до 23:00. В демо крайний срок за пределами окна переносится на ближайшие 08:00.',
  lift:'Освобождение пассажиров — за 30 минут с регистрации сообщения обслуживающей организацией. Ремонт учитывается отдельно.',
  roof:'Локальная протечка — 1 сутки с обнаружения или заявки.',
  drain:'Ремонт водостока — 5 суток с обнаружения или заявки.',
  quality:'Проверка — в пределах 2 часов, если с жителем не согласовано другое время.',
  bill:'Проверка при обращении. Если сразу провести её невозможно — согласовать время в пределах месяца. При отложенной проверке документы выдаются за 5 рабочих дней после неё.',
  lighting:'Укажите срок работ по освещению.',
  agreed:'Зафиксируйте срок, согласованный с жителем или установленный договором.'
};
const toISO=value=>value?new Date(value+':00+02:00').toISOString():undefined;

function PlanFields({initial,start,options={},autoKind}){
  const [manual,setKind]=useState(null);
  const kind=manual||autoKind||initial;
  return <><label>Вид заявки<select name="profile" value={kind} onChange={e=>setKind(e.target.value)}>{Object.entries(profiles).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
    <p className="hint">{timingHints[kind]}</p><label>{kind==='lift'?'Регистрация сообщения в лифтовой службе':'Регистрация заявки'} (Калининград)<input name="registeredAt" type="datetime-local" required defaultValue={localInput(start)}/></label>
    {kind==='accident'&&<label>Когда произошло повреждение<input name="damage" type="datetime-local" required defaultValue={options.damage&&localInput(options.damage)}/></label>}
    {['agreed','lighting','lift','accident','bill','quality'].includes(kind)&&<label key={kind}>{kind==='accident'?'Предельное время восстановления подачи по виду услуги':kind==='lift'?'Согласованный срок ремонта лифта':kind==='bill'?'Согласованное время отложенной проверки (при необходимости)':kind==='quality'?'Другое время проверки по согласованию с жителем':'Согласованный срок работ'}<input name="agreed" type="datetime-local" defaultValue={options.agreed&&localInput(options.agreed)}/></label>}</>;
}
function readPlan(form){
  const f=new FormData(form);
  return {profile:f.get('profile'),registeredAt:f.get('registeredAt')===localInput(state.clock)?state.clock:toISO(f.get('registeredAt')),damage:toISO(f.get('damage')),agreed:toISO(f.get('agreed'))};
}

export function RegisterAppeal(){
  const [error,setError]=useState('');
  const [subject,setSubject]=useState({title:'',text:''});
  function submit(e){
    e.preventDefault();
    try{
      const data=new FormData(e.currentTarget),plan=readPlan(e.currentTarget);
      const record={...plan,id:crypto.randomUUID(),source:'Приёмная УК',date:localInput(plan.registeredAt).slice(0,10)};
      for(const field of ['title','street','house','text'])record[field]=data.get(field).trim();
      importRecords([record],'Приёмная УК');
      const p=state.problems.find(p=>p.messages.some(m=>m.key===JSON.stringify([record.source,record.id])));
      location.hash='problem/'+p.id;
    }catch(err){setError(err.message);}
  }
  return <details className="register"><summary>Зарегистрировать обращение</summary><form onSubmit={submit}>
    {Object.entries({street:'Улица',house:'Дом',title:'Тема',text:'Сообщение жителя'}).map(([field,label])=><label key={field}>{label}<input required name={field} onChange={e=>{if(field==='title'||field==='text')setSubject({...subject,[field]:e.target.value});}}/></label>)}
    <PlanFields autoKind={subject.title||subject.text?classify(subject):undefined} initial="inquiry" start={state.clock}/><button className="btn">Зарегистрировать</button>{error&&<p role="alert">{error}</p>}</form></details>;
}

export function ServicePlan({p}){
  const [error,setError]=useState('');
  const editable=role()==='demo'&&activeProblem(p)&&!p.visitPlannedAt&&!p.awaitingReview;
  function configure(e){
    e.preventDefault();
    try{
      updateDeadlines();
      const {profile,registeredAt,...options}=readPlan(e.currentTarget);
      configurePlan(p,profile,registeredAt,options);
      logEvent(p,'Сроки обработки','Назначен маршрут: '+profiles[profile]);
      save();updateDeadlines();setError('');
    }catch(err){setError(err.message);}
  }
  const settings=<form onSubmit={configure}><PlanFields initial={p.profile||classify({title:p.title,text:p.messages[0]?.text||''})} start={p.registeredAt||state.clock} options={p.planOptions}/><button className="secondary">Сохранить этапы</button></form>;
  if(!p.steps){
    if(!editable||p.status==='pending')return null;
    return <details className="register"><summary>Настроить этапы и сроки</summary>{settings}{error&&<p role="alert">{error}</p>}</details>;
  }
  const step=p.profile==='bill'&&!p.steps[0]?.done?p.steps[0]:nextStep(p);
  const source=sources[({lift:'lift',roof:'repairs',drain:'repairs',quality:'utilities',bill:'utilities'})[p.profile]||'standard'];
  return <Panel title="Этапы обработки">
    {step?<><h3>{step.label}</h3><p>{step.due?'Срок · '+formatDate(step.due,true):'Срок требует уточнения'}</p>
      {editable&&<button className="btn" onClick={()=>completeStep(p,step,'Выполнение подтверждено УК')}>Отметить выполнение</button>}
      {editable&&!step.due&&<details><summary>Указать срок</summary><form onSubmit={e=>{
        e.preventDefault();const due=toISO(new FormData(e.currentTarget).get('due'));
        if(Date.parse(due)<Date.parse(p.registeredAt)){setError('Срок должен быть не раньше регистрации.');return;}
        setError('');step.due=due;logEvent(p,'Срок этапа',step.label+' · '+formatDate(due,true));save();updateDeadlines();
      }}><label>Срок (Калининград)<input type="datetime-local" name="due" required/></label><button className="secondary">Сохранить срок</button></form></details>}
    </>:<p>Все этапы выполнены.</p>}
    <details><summary>Все этапы и сроки</summary>
      {p.steps.map((s,i)=><div className="service-step" key={i}><strong>{s.label}</strong><p>{s.done?'Выполнено '+formatDate(s.done,true)+' · '+s.result:s.due?'Срок '+formatDate(s.due,true):'Срок требует уточнения'}{s.flagged?' · Срок нарушен':''}</p></div>)}
      <p>{timingHints[p.profile]}</p><p>Зарегистрировано {formatDate(p.registeredAt,true)} · <a href={source[1]} target="_blank" rel="noreferrer">{source[0]}</a></p>
      {editable&&!p.steps.some(s=>s.done||s.flagged)&&<details><summary>Изменить этапы и сроки</summary>{settings}</details>}
    </details>
    {error&&<p role="alert">{error}</p>}
  </Panel>;
}
