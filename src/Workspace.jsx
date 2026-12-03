import {Detail} from './Problems.jsx';
import {FilterPicker} from './FilterPicker.jsx';
import React,{useState} from 'react';
import {state,activeProblem,recentProblem,byDeadline,isInspector,visibleProblems,visibleEvents,updateDeadlines,organization,address,formatDate,normalize,logEvent,save,afterDays} from './model.js';
import {Heading,Panel,Link,Metrics,Table,Badge,Timeline} from './ui.jsx';

export function Overview() {
  const cases=visibleProblems().filter(activeProblem), queue=cases.filter(p=>p.status==='review'), working=cases.filter(p=>p.status==='work');
  const target=isInspector()?'supervision':'problems';
  const deadlines=cases.filter(p=>p.deadline && recentProblem(p)).sort(byDeadline).slice(0,10);
  return <><Heading title="Обзор обращений" sub={cases.length+' проблем · '+cases.reduce((n,p)=>n+p.messages.length,0)+' обращений · домов: '+new Set(cases.map(address)).size}/>
  <Metrics items={[
    ['В ожидании',cases.filter(p=>p.status==='pending').length,'УК ещё не приняла задачу','problems'],
    ['В работе',working.length,'УК устраняет проблему','problems'],
    ['Активные дома',new Set(cases.map(address)).size,'Есть открытая проблема','houses'],
    ['В надзоре',queue.length,'Передано в ЖКХ',target]]}/>
  <div className="columns"><Panel title="Ближайшие сроки"><Table cols={['Задача','Срок','Статус']} rows={deadlines.map(p=>[<Link to="problem" id={p.id}>{p.title} · {address(p)}</Link>,formatDate(p.deadline,true),<Badge p={p}/>])}/><Link to="deadlines">Смотреть больше</Link></Panel>
  <Panel title="Передано в надзор"><Table cols={['Проблема','Причина передачи']} rows={queue.map(p=>[<Link to="problem" id={p.id}>{p.title} · {address(p)}</Link>,p.reason])}/></Panel></div>
  <Panel title="Обращения по домам"><Table cols={['Адрес','Проблемы','Обращения','В надзоре']} rows={[...new Set(cases.map(address))].map(a=>{const group=cases.filter(p=>address(p)===a);return [<Link to="houses" id={group[0].id}>{a}</Link>,group.length,group.reduce((n,p)=>n+p.messages.length,0),group.filter(p=>p.status==='review').length]})}/></Panel>
  <Panel title="Последние действия"><Timeline events={visibleEvents().filter(e=>!e.id||cases.some(c=>c.id===e.id)).slice(0,8)}/></Panel></>;
}
export function Company({p}) {
  if(location.hash.includes('/')) return <Detail p={p}/>;
  return <><Heading title="Задачи управляющей компании" sub={organization}/><Panel title="Очередь задач"><Table cols={['Проблема','Адрес','Срок','Статус']} rows={visibleProblems().filter(activeProblem).map(c=>[<Link to="problem" id={c.id}>{c.title}</Link>,address(c),formatDate(c.deadline,true),<Badge p={c}/>])}/></Panel></>;
}
export function Houses({p}) {
  const [query,setQuery]=useState('');
  const houses=[...new Map(visibleProblems().filter(activeProblem).map(c=>[address(c),c])).values()];
  const related=visibleProblems().filter(c=>activeProblem(c)&&address(c)===address(p));
  return <><Heading title="Дома" sub="Каталог объектов, активные проблемы и история по адресу."/><div className="columns side-first">
  <Panel title="Улицы и дома"><div className="filters"><input aria-label="Поиск дома" placeholder="Поиск по адресу" value={query} onChange={e=>setQuery(e.target.value)}/></div><div className="house-list">{houses.filter(c=>normalize(address(c)).includes(normalize(query))).map(c=><a key={c.id} className={address(c)===address(p)?'chosen':''} href={'#houses/'+c.id}>{address(c)}</a>)}</div></Panel>
  <div className="stack"><Panel title={address(p)}><p>Калининград · {organization}</p><b>{related.reduce((n,c)=>n+c.messages.length,0)} обращений по дому</b></Panel>
  <Panel title="Активные проблемы"><Table cols={['Проблема','Обращения','Статус']} rows={related.filter(c=>c.status!=='closed').map(c=>[<Link to="problem" id={c.id}>{c.title}</Link>,c.messages.length,<Badge p={c}/>])}/></Panel>
  {isInspector()&&<Panel title="История надзора" sub="Протоколы сопоставлены с домом по адресу."><Table cols={['Дата','Протокол','Тема','Результат']} rows={address(p)==='ул. Лесная, 12'?[['14 окт','Демо № 018','Лифтовое оборудование','Решение внесено']]:[]}/></Panel>}</div></div></>;
}
export function Journal() {
  const [query,setQuery]=useState(''),[type,setType]=useState('');
  const history=visibleEvents().filter(e=>!e.id||visibleProblems().some(p=>p.id===e.id && activeProblem(p)));
  const events=history.filter(e=>{
    const p=state.problems.find(c=>c.id===e.id);
    const key=normalize(p?p.id+' '+address(p):'');
    return (!type||e.type===type)&&normalize(query).split(/\s+/).every(word=>key.includes(word));
  });
  return <><Heading title="Журнал действий" sub="История обращений, действий УК и передачи карточек в надзор."/><Panel title="События"><div className="filters">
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
