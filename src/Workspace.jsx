import {ComplaintChart} from './ComplaintChart.jsx';
import {Icon} from './Icon.jsx';
import {AddressSearch} from './AddressSearch.jsx';
import {Problems} from './Problems.jsx';
import {FilterPicker} from './FilterPicker.jsx';
import {SystemicStatistics} from './SystemicStatistics.jsx';
import React,{useState} from 'react';
import {deadlineLevel,deadlineLabels,state,complaintSpikes,activeProblem,recentProblem,byDeadline,isInspector,visibleProblems,visibleEvents,updateDeadlines,organization,address,addressKey,formatDate,normalize,logEvent,save,afterDays} from './model.js';
import {Heading,Panel,Link,Metrics,Table,Badge,Timeline} from './ui.jsx';

export function Statistics({demo=true}) {
  const available=Boolean(import.meta.env.VITE_SYSTEMIC_API_URL)||!location.hostname.endsWith('.github.io');
  const [tab,setTab]=useState(available?'systemic':'general');
  return <>
    <div className="dashboard-controls">
      <div role="group" aria-label="Разделы статистики">
        <button type="button" aria-pressed={tab==='systemic'} onClick={()=>setTab('systemic')}>
          Системные проблемы
        </button>
        <button type="button" aria-pressed={tab==='general'} onClick={()=>setTab('general')}>
          Общая статистика
        </button>
      </div>
    </div>
    {tab==='systemic' ? (available?<SystemicStatistics/>:<Panel title="Карта системных проблем"><p>Для карты нужен подключённый сервер аналитики. Данные этого кабинета доступны в общей статистике.</p><button className="secondary" onClick={()=>setTab('general')}>Открыть общую статистику</button></Panel>) : <GeneralStatistics demo={demo}/>}
  </>;
}

function GeneralStatistics({demo=true}){
  const [query,setQuery]=useState(''),[scope,setScope]=useState('');
  if(!demo)return <><Heading title="Статистика"/><ComplaintChart register/></>;
  const problems=visibleProblems();
  const matching=problems.filter(p=>normalize(address(p)).includes(normalize(query.trim())));
  const cases=matching.filter(p=>activeProblem(p)&&(!scope||p.status===scope));
  return <><Heading title="Статистика"/>
  <Panel title="Фильтры" className="compact-filters"><div className="filters">
    <AddressSearch label="Поиск по адресу" value={query} onChange={setQuery} options={problems.map(address)}/>
    {(query||scope)&&<button className="secondary" onClick={()=>{setQuery('');setScope('');}}>Сбросить фильтры</button>}
  </div></Panel>
  <ComplaintChart key={query} problems={matching}/>
  <Panel title="Дома с резким ростом жалоб" sub="От трёх жалоб за последние семь дней при росте вдвое относительно среднего за неделю в предыдущие 28 дней."><Table cols={['Адрес','За 7 дней','Среднее за неделю ранее']} rows={complaintSpikes(matching).map(h=>[<Link to="houses" id={h.problemId}>{h.label}</Link>,h.recent,(h.previous/4).toLocaleString('ru-RU')])} empty="Домов с таким ростом жалоб нет."/></Panel>
  <Panel className="table-panel" title="Обращения по домам"><div className="filters"><FilterPicker label="Статус обращений по домам" value={scope} onChange={setScope} options={ [['','Все активные'],['pending','В ожидании'],['work','В работе']] }/></div><Table cols={['Адрес','Проблемы','Обращения','В надзоре']} rows={[...new Set(cases.map(address))].map(a=>{const group=cases.filter(p=>address(p)===a);return [<Link to="houses" id={group[0].id}>{a}</Link>,group.length,group.reduce((n,p)=>n+p.messages.length,0),group.filter(p=>p.status==='review').length]})} empty="По выбранным фильтрам обращений нет."/></Panel>
</>;
}
export function Houses({p}) {
  const [query,setQuery]=useState('');
  const problems=visibleProblems();
  const houses=[...new Map(problems.map(c=>[addressKey(c),c])).values()];
  const related=problems.filter(c=>addressKey(c)===addressKey(p));
  const appeals=related.flatMap(problem=>problem.messages.map(message=>({problem,message})))
    .sort((a,b)=>b.message.date.localeCompare(a.message.date));
  return <><Heading title="Дома" sub="Каталог объектов, активные проблемы и история по адресу."/><div className="columns side-first">
  <Panel title="Поиск дома"><div className="filters">
    <AddressSearch label="Поиск дома" placeholder={address(p)} value={query} onChange={setQuery} options={houses.map(address)}
      onSelect={selected=>{setQuery('');location.hash='houses/'+houses.find(c=>address(c)===selected).id;}}/>
  </div></Panel>
  <div className="stack"><Panel title={address(p)}><p>Калининград · {organization}</p><b>{appeals.length} обращений по дому</b></Panel>
  <Panel title="Активные проблемы"><Table cols={['Проблема','Обращения','Статус']} rows={related.filter(activeProblem).map(c=>[<Link to="problem" id={c.id}>{c.title}</Link>,c.messages.length,<Badge p={c}/>])}/></Panel>
  <Panel title="Все обращения по адресу"><Table cols={['Дата','Обращение','Карточка','Статус']} rows={appeals.map(({problem,message})=>[
    formatDate(message.date),message.text,<Link to="problem" id={problem.id}>{problem.id} · {problem.title}</Link>,<Badge p={problem}/>
  ])}/></Panel>
  {isInspector()&&<Panel title="История надзора" sub="Результаты выездов из карточек дел по этому адресу."><Table cols={['Дата','Дело','Тема','Результат']} rows={related.flatMap(c=>(c.inspections||[]).map(v=>[formatDate(v.time,true),<Link to="problem" id={c.id}>{c.id}</Link>,c.title,v.notes]))} empty="По этому дому пока нет результатов выездных проверок."/></Panel>}</div></div></>;
}
export function Journal() {
  const [query,setQuery]=useState(''),[type,setType]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('');
  const calendar=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Kaliningrad'});
  const history=visibleEvents();
  const events=history.filter(e=>{
    const p=state.problems.find(c=>c.id===e.id);
    const key=normalize(p?p.id+' '+address(p):'');
    const day=from||to?calendar.format(Date.parse(e.time)):'';
    return (!from||day>=from)&&(!to||day<=to)&&(!type||e.type===type)&&normalize(query).split(/\s+/).every(word=>key.includes(word));
  });
  return <><Heading title="История" sub="История обращений и действий сотрудников МРК."/><Panel className="table-panel" title="События"><div className="filters">
  <input type="search" aria-label="Поиск по номеру карточки или адресу" placeholder="Поиск по номеру или адресу" value={query} onChange={e=>setQuery(e.target.value)}/>
  <FilterPicker label="Тип события" value={type} onChange={setType} options={ [['','Все типы событий'],...[...new Set(history.map(e=>e.type))].map(t=>[t,t])] }/>
  <label className="date-filter">С <input type="date" aria-label="Дата начала" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/></label>
  <label className="date-filter">По <input type="date" aria-label="Дата окончания" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/></label>
  </div>
  <Table cols={['Дата и время','Кто','Карточка','Событие']} rows={events.map(e=>[formatDate(e.time,true),e.actor,e.id&&<Link to="problem" id={e.id}>{e.id}</Link>,e.description])} empty="Событий не найдено"/>
  {(query||type||from||to)&&<button className="secondary" onClick={()=>{setType('');setQuery('');setFrom('');setTo('');}}>Сбросить фильтры</button>}</Panel></>;
}
