import {WorkReport} from './WorkReport.jsx';
import {FilterPicker} from './FilterPicker.jsx';
import React,{useState} from 'react';
import {address,formatDate,normalize,visibleProblems,visibleEvents,isInspector,statuses} from './model.js';
import {Heading,Panel,Link,Table,Badge,Timeline} from './ui.jsx';

const housingCategories=['Протечка кровли','Отопление','Лифт','Мусоропровод','Горячая вода','Холодное водоснабжение','Водоотведение и канализация','Электроснабжение','Освещение подъезда','Вентиляция','Сырость и плесень','Подтопление подвала','Межпанельные швы','Фасад и балконы','Окна и двери подъезда','Лестницы и перила','Домофон','Доступная среда','Уборка подъезда','Вывоз ТКО','Контейнерная площадка','Дворовое освещение','Уборка снега и наледи','Детская площадка','Благоустройство двора','Начисления за ЖКУ'];

export function Problems() {
  const [query,setQuery]=useState(''),[status,setStatus]=useState(''),[category,setCategory]=useState('');
  const cases=visibleProblems();
  const categories=[...new Set([...housingCategories,...cases.map(p=>p.title)])];
  const matches=cases.filter(p=>normalize([p.id,p.title,address(p)].join(' ')).includes(normalize(query))&&(!status||statuses[status]===statuses[p.status])&&(!category||category===p.title));
  return <><Heading title="Проблемы" sub="Сгруппированные обращения жителей по домам."/>
    <Panel title="Фильтры"><div className="filters"><input type="search" aria-label="Адрес или тема" placeholder="Поиск по адресу или теме" value={query} onChange={e=>setQuery(e.target.value)}/>
    <FilterPicker label="Статус" value={status} onChange={setStatus} options={ [['','Все статусы'],...Object.entries(statuses).filter(([k])=>k!=='reported')] }/>
    <FilterPicker label="Категория" value={category} onChange={setCategory} options={ [['','Все категории'],...categories.map(c=>[c,c])] }/></div></Panel>
    <Panel title="Группы обращений" sub="Одна строка на проблему. Исходные сообщения доступны в карточке."><Table cols={['№','Проблема и адрес','Обращения','Последнее','Статус','Срок']} rows={matches.map(p=>[<Link to="problem" id={p.id}>{p.id}</Link>,<Link to="problem" id={p.id}>{p.title} · {address(p)}</Link>,p.messages.length,formatDate(p.messages[0].date),<Badge p={p}/>,formatDate(p.deadline)])} empty="По выбранным фильтрам обращений нет."/>
    {!matches.length&&<button className="secondary" onClick={()=>{setCategory('');setQuery('');setStatus('');}}>Сбросить фильтры</button>}</Panel></>;
}
export function Detail({p}) {
  return <><Heading title={p.title} sub={p.id+' · Калининград, '+address(p)}>{isInspector()&&<Link to="letters" id={p.id} button>Подготовить письмо</Link>}</Heading>
  <div className={'notice '+(p.status==='review'?'alert':'')}><div><b>{p.reason||statuses[p.status]}</b><p>{p.messages[0].text}</p></div></div>
  <div className="columns"><Panel title="Связанные обращения"><Table cols={['Дата','Обезличенный текст','Источник']} rows={p.messages.map(m=>[formatDate(m.date),m.text,m.source])}/></Panel>
  <Panel title="Объект и обработка"><p>УК «Северный квартал»</p><p><Link to="houses" id={p.id}>{address(p)}</Link></p><Badge p={p}/><p>Срок: {formatDate(p.deadline,true)}</p></Panel></div>
  <WorkReport p={p}/><Panel title="Хронология"><Timeline events={visibleEvents().filter(e=>e.id===p.id)}/></Panel></>;
}
