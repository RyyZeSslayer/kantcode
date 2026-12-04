import {AddressSearch} from './AddressSearch.jsx';
import {QuickMessage} from './Operations.jsx';
import {stageOf} from './supervision.js';
import {ServicePlan} from './ServicePlan.jsx';
import {WorkReport} from './WorkReport.jsx';
import {FilterPicker} from './FilterPicker.jsx';
import React,{useState} from 'react';
import {deadlineLevel,state,save,logEvent,role,resolutionTime,activeProblem,recentWindow,byDeadline,address,formatDate,normalize,visibleProblems,visibleEvents,isInspector,statuses} from './model.js';
import {Heading,Panel,Link,Table,Badge,Timeline} from './ui.jsx';

const housingCategories=['Протечка кровли','Отопление','Лифт','Мусоропровод','Горячая вода','Холодное водоснабжение','Водоотведение и канализация','Электроснабжение','Освещение подъезда','Вентиляция','Сырость и плесень','Подтопление подвала','Межпанельные швы','Фасад и балконы','Окна и двери подъезда','Лестницы и перила','Домофон','Доступная среда','Уборка подъезда','Вывоз ТКО','Контейнерная площадка','Дворовое освещение','Уборка снега и наледи','Детская площадка','Благоустройство двора','Начисления за ЖКУ'];

export function Deadlines(){return <Problems deadlines/>}
export function Archive(){
  const [year,setYear]=useState(''),[season,setSeason]=useState('');
  const seasons=['Зима','Весна','Лето','Осень'];
  const records=visibleProblems().filter(p=>p.archivedAt).map(p=>{
    const resolved=resolutionTime(p);
    const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Kaliningrad'}).format(new Date(resolved));
    return {p,resolved,year:date.slice(0,4),season:seasons[Math.floor(Number(date.slice(5,7))%12/3)]};
  }).sort((a,b)=>Date.parse(b.resolved)-Date.parse(a.resolved));
  const years=[...new Set(records.map(r=>r.year))];
  const matches=records.filter(r=>(!year||r.year===year)&&(!season||r.season===season));
  return <><Heading title="Архив решённых задач" sub="Через три календарных месяца после закрытия задача переходит в архив."/>
    <Panel title="Период решения"><div className="filters"><FilterPicker label="Год" value={year} onChange={setYear} options={ [['','Все годы'],...years.map(y=>[y,y])] }/><FilterPicker label="Сезон" value={season} onChange={setSeason} options={ [['','Все сезоны'],...seasons.map(s=>[s,s])] }/></div></Panel>
    <Panel className="table-panel" title="Архивные задачи"><Table cols={['Проблема','Адрес','Решено','В архиве с']} rows={matches.map(({p,resolved})=>[<Link to="problem" id={p.id}>{p.id} · {p.title}</Link>,address(p),formatDate(resolved),formatDate(p.archivedAt)])} empty="За выбранный период задач нет."/></Panel></>;
}
export function Problems({deadlines=false,initialStatus='',embedded=false}) {
  const [sort,setSort]=useState(deadlines?'deadline':'new');
  const [from,setFrom]=useState(''),[to,setTo]=useState('');
  const window=recentWindow();
  const start=deadlines && from<window.start?window.start:from;
  const end=deadlines && (!to || to>window.end)?window.end:to;
  const [query,setQuery]=useState(''),[status,setStatus]=useState(Object.hasOwn(statuses,initialStatus)?initialStatus:''),[category,setCategory]=useState('');
  const cases=visibleProblems().filter(p=>!p.archivedAt);
  const categories=[...new Set([...housingCategories,...cases.map(p=>p.title)])];
  const matches=cases.flatMap(p=>{
    if(status ? statuses[status]!==statuses[p.status] : (!activeProblem(p)||p.status==='review'))return [];
    if(category && category!==p.title)return [];
    if(!normalize([p.id,p.title,address(p)].join(' ')).includes(normalize(query)))return [];
    const messages=p.messages.filter(m=>(!start||m.date>=start)&&(!end||m.date<=end));
    return messages.length?[{...p,messages}]:[];
  }).sort((a,b)=>sort==='deadline'?byDeadline(a,b):(sort==='new'?-1:1)*a.messages[0].date.localeCompare(b.messages[0].date)||a.id.localeCompare(b.id));
  return <>{!embedded&&<Heading title={deadlines?'Ближайшие сроки':'Проблемы'} sub={deadlines?'Обращения за последние 30 дней · '+formatDate(window.start)+' — '+formatDate(window.end):'Сгруппированные обращения жителей по домам.'}/>}
    <Panel title="Фильтры" className="compact-filters"><div className="filters"><AddressSearch label="Поиск по адресу" value={query} onChange={setQuery} options={cases.map(address)}/>
    <FilterPicker label="Статус" value={status} onChange={setStatus} options={ [['','В ожидании и в работе'],...Object.entries(statuses).filter(([k])=>k!=='reported')] }/>
    <FilterPicker label="Категория" value={category} onChange={setCategory} options={ [['','Все категории'],...categories.map(c=>[c,c])] }/>
    <FilterPicker label="Сортировка" value={sort} onChange={setSort} options={[...(deadlines?[['deadline','По ближайшему сроку']]:[]),['new','Сначала новые'],['old','Сначала старые']]}/>
    <label className="date-filter">С<input type="date" value={from} min={deadlines?window.start:undefined} max={to|| (deadlines?window.end:undefined)} onChange={e=>setFrom(e.target.value)}/></label>
    <label className="date-filter">По<input type="date" value={to} min={from|| (deadlines?window.start:undefined)} max={deadlines?window.end:undefined} onChange={e=>setTo(e.target.value)}/></label></div></Panel>
    <Panel className="table-panel" title="Группы обращений" sub="Одна строка на проблему. Исходные сообщения доступны в карточке."><Table rowClasses={deadlines?matches.map(p=>deadlineLevel(p)):[]} cols={['№','Проблема и адрес','Обращения','Последнее','Статус','Срок']} rows={matches.map(p=>[<Link to="problem" id={p.id}>{p.id}</Link>,<Link to="problem" id={p.id}>{p.title} · {address(p)}</Link>,p.messages.length,formatDate(p.messages[0].date),<Badge p={p}/>,formatDate(p.deadline)])} empty="По выбранным фильтрам обращений нет."/>
    {!matches.length&&<button className="secondary" onClick={()=>{setCategory('');setQuery('');setStatus('');setFrom('');setTo('');setSort(deadlines?'deadline':'new');}}>Сбросить фильтры</button>}</Panel></>;
}
export function Detail({p}) {
  return <><Heading id="problem-heading" title={p.title} sub={p.id+' · Калининград, '+address(p)}>{isInspector()&&p.status==='review'&&stageOf(p,state.clock)==='received'&&
    <button id="problem-accept" className="btn" onClick={()=>{p.inspectorStartedAt=state.clock;logEvent(p,'Рассмотрение','Дело принято на рассмотрение','Инспектор');save();}}>Принять на рассмотрение</button>}</Heading>
  <div className={'notice '+(p.status==='review'?'alert':'')}><div><b>{p.reason||statuses[p.status]}</b><p>{p.messages[0].text}</p></div></div>
  {isInspector()&&p.status==='review'&&<QuickMessage p={p}/>}
  {['demo','inspector'].includes(role())&&<div id="problem-work" tabIndex={-1}><WorkReport p={p}/><ServicePlan p={p}/></div>}
  <div className="columns"><Panel title="Связанные обращения" sub={p.messages.length+' в этой карточке'}><Table cols={['Дата','Обезличенный текст','Источник']} rows={p.messages.map(m=>[formatDate(m.date),m.text,m.source])}/></Panel>
  <Panel title="Объект и обработка"><p>УК «Северный квартал»</p><p><Link to="houses" id={p.id}>{address(p)}</Link></p><Badge p={p}/><p>Срок: {formatDate(p.deadline,true)}</p></Panel></div>
<Panel title="Хронология"><Timeline events={visibleEvents().filter(e=>e.id===p.id)}/></Panel></>;
}
