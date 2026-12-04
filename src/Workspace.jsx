import {RegisterAppeal} from './ServicePlan.jsx';
import {Problems} from './Problems.jsx';
import {FilterPicker} from './FilterPicker.jsx';
import React,{useState} from 'react';
import {deadlineLevel,deadlineLabels,state,complaintSpikes,activeProblem,recentProblem,byDeadline,isInspector,visibleProblems,visibleEvents,updateDeadlines,organization,address,formatDate,normalize,logEvent,save,afterDays} from './model.js';
import {Heading,Panel,Link,Metrics,Table,Badge,Timeline} from './ui.jsx';

export function Overview({initialStatus,initialSlide=0}) {
  const [slide,setSlide]=useState(initialSlide);
  const [expanded,setExpanded]=useState(false);
  const panels=['Статусы','Ближайшие сроки'];
  const cases=visibleProblems().filter(activeProblem), queue=cases.filter(p=>p.status==='review'), working=cases.filter(p=>p.status==='work');
  const allDeadlines=cases.filter(p=>p.deadline && recentProblem(p)).sort(byDeadline);
  const deadlines=expanded?allDeadlines:allDeadlines.slice(0,10);
  return <><Heading title="Главная" sub={cases.length+' проблем · '+cases.reduce((n,p)=>n+p.messages.length,0)+' обращений · домов: '+new Set(cases.map(address)).size}/>
  <section className="dashboard"><div className="dashboard-controls"><div role="group" aria-label="Страницы дашборда">{panels.map((label,i)=><button type="button" aria-pressed={slide===i} key={label} onClick={()=>setSlide(i)}>{label}</button>)}</div><div><button type="button" aria-label="Предыдущая страница дашборда" onClick={()=>setSlide(1-slide)}>‹</button><button type="button" aria-label="Следующая страница дашборда" onClick={()=>setSlide(1-slide)}>›</button></div></div>
  {slide===0?<Metrics items={[
    ['В ожидании',cases.filter(p=>p.status==='pending').length,'УК ещё не приняла задачу','home?status=pending'],
    ['В работе',working.length,'Задачи, принятые УК','home?status=work'],
    ['Решено',visibleProblems().filter(p=>!activeProblem(p)&&!p.archivedAt).length,'До переноса в архив','home?status=closed'],
    ['В надзоре',queue.length,'Передано в ЖКХ','home?status=review']]}/>:
  <Panel title="Ближайшие сроки"><Table rowClasses={deadlines.map(p=>deadlineLevel(p))} cols={['Задача','Срок','Статус']} rows={deadlines.map(p=>[<Link to="problem" id={p.id}>{p.title} · {address(p)}</Link>,<>{formatDate(p.deadline,true)}<small className="time-note">{deadlineLabels[deadlineLevel(p)]}</small></>,<Badge p={p}/>])}/>{allDeadlines.length>10&&<button className="secondary" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'Свернуть':'Смотреть больше'}</button>}</Panel>
  }</section>
  {!isInspector()&&<RegisterAppeal/>}
  <Problems initialStatus={initialStatus} embedded/></>;
}
export function Statistics(){
  const cases=visibleProblems().filter(activeProblem);
  return <><Heading title="Статистика"/>
  <Panel title="Дома с резким ростом жалоб" sub="От трёх жалоб за последние семь дней при росте вдвое относительно среднего за неделю в предыдущие 28 дней."><Table cols={['Адрес','За 7 дней','Среднее за неделю ранее']} rows={complaintSpikes(visibleProblems()).map(h=>[h.label,h.recent,(h.previous/4).toLocaleString('ru-RU')])} empty="Домов с таким ростом жалоб нет."/></Panel>
  <Panel title="Обращения по домам"><Table cols={['Адрес','Проблемы','Обращения','В надзоре']} rows={[...new Set(cases.map(address))].map(a=>{const group=cases.filter(p=>address(p)===a);return [<Link to="houses" id={group[0].id}>{a}</Link>,group.length,group.reduce((n,p)=>n+p.messages.length,0),group.filter(p=>p.status==='review').length]})}/></Panel>
</>;
}
export function Houses({p}) {
  const [query,setQuery]=useState(''),[open,setOpen]=useState(false);
  const houses=[...new Map(visibleProblems().map(c=>[address(c),c])).values()];
  const related=visibleProblems().filter(c=>activeProblem(c)&&address(c)===address(p));
  return <><Heading title="Дома" sub="Каталог объектов, активные проблемы и история по адресу."/><div className="columns side-first">
  <Panel title="Поиск дома"><div className="house-search" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}} onKeyDown={e=>{if(e.key==='Escape')setOpen(false);}}>
    <input className="picker" type="search" aria-label="Поиск дома" aria-expanded={open} role="combobox" aria-controls="house-options" placeholder={address(p)} value={open?query:address(p)} onFocus={()=>{setQuery('');setOpen(true);}} onClick={()=>setOpen(true)} onChange={e=>{setQuery(e.target.value);setOpen(true);}} onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();setOpen(true);requestAnimationFrame(()=>document.querySelector('#house-options a')?.focus());}}}/>
    {open&&<div className="house-list" id="house-options" role="listbox" aria-label="Адреса">{houses.filter(c=>normalize(address(c)).includes(normalize(query))).map(c=><a role="option" aria-selected={address(c)===address(p)} key={c.id} href={'#houses/'+c.id} onClick={()=>setOpen(false)}>{address(c)}</a>)}{!houses.some(c=>normalize(address(c)).includes(normalize(query)))&&<p>Адресов не найдено.</p>}</div>}</div></Panel>
  <div className="stack"><Panel title={address(p)}><p>Калининград · {organization}</p><b>{related.reduce((n,c)=>n+c.messages.length,0)} обращений по дому</b></Panel>
  <Panel title="Активные проблемы"><Table cols={['Проблема','Обращения','Статус']} rows={related.filter(c=>c.status!=='closed').map(c=>[<Link to="problem" id={c.id}>{c.title}</Link>,c.messages.length,<Badge p={c}/>])}/></Panel>
  {isInspector()&&<Panel title="История надзора" sub="Протоколы сопоставлены с домом по адресу."><Table cols={['Дата','Протокол','Тема','Результат']} rows={address(p)==='ул. Лесная, 12'?[['14 окт','Демо № 018','Лифтовое оборудование','Решение внесено']]:[]}/></Panel>}</div></div></>;
}
export function Journal() {
  const [query,setQuery]=useState(''),[type,setType]=useState('');
  const history=visibleEvents();
  const events=history.filter(e=>{
    const p=state.problems.find(c=>c.id===e.id);
    const key=normalize(p?p.id+' '+address(p):'');
    return (!type||e.type===type)&&normalize(query).split(/\s+/).every(word=>key.includes(word));
  });
  return <><Heading title="История действий" sub="История обращений, действий УК и передачи карточек в надзор."/><Panel title="События"><div className="filters">
  <input type="search" aria-label="Поиск по номеру карточки или адресу" placeholder="Поиск по номеру или адресу" value={query} onChange={e=>setQuery(e.target.value)}/>
  <FilterPicker label="Тип события" value={type} onChange={setType} options={ [['','Все типы событий'],...[...new Set(history.map(e=>e.type))].map(t=>[t,t])] }/></div>
  <Table cols={['Дата и время','Кто','Карточка','Событие']} rows={events.map(e=>[formatDate(e.time,true),e.actor,e.id&&<Link to="problem" id={e.id}>{e.id}</Link>,e.description])} empty="Событий не найдено"/>
  {!events.length&&<button className="secondary" onClick={()=>{setType('');setQuery('');}}>Сбросить фильтры</button>}</Panel></>;
}
export function Supervision() {
  const cases=state.problems.filter(p=>p.status==='review');
  return <><Heading title="Очередь жилищного надзора" sub="Просроченные и повторные проблемы по домам."/><Metrics items={[
    ['Требуют рассмотрения',cases.length,'Карточки в очереди','supervision'],['Повторы после работ',cases.filter(p=>/повтор/i.test(p.reason)).length,'Повторные сообщения','supervision'],['Просрочки УК',cases.filter(p=>/срок|просроч/i.test(p.reason)).length,'Контроль сроков','supervision']]}/>
    <Panel title="Задачи надзора"><Table cols={['Карточка и адрес','Причина эскалации','Статус','Действие']} rows={cases.map(p=>[<Link to="problem" id={p.id}>{p.id} · {address(p)}</Link>,p.reason,<Badge p={p}/>,<Link to="letters" id={p.id}>Подготовить запрос →</Link>])}/></Panel></>;
}
