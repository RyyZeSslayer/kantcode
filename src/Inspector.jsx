import React,{useState} from 'react';
import {stages,stageOf} from './supervision.js';
import {state,visibleProblems,address,normalize,formatDate} from './model.js';
import {Heading,Panel,Table,Link,Badge,Metrics} from './ui.jsx';
import {FilterPicker} from './FilterPicker.jsx';

export function InspectorHome(){
  const cases=visibleProblems();
  return <><Heading title="Главная" sub="Жилищный надзор · дела по этапам проверки"/><Metrics items={Object.entries(stages).map(([key,[label,note]])=>[label,cases.filter(p=>stageOf(p,state.clock)===key).length,note,'supervision?status='+key] )}/><Panel title="Группы обращений"><Table cols={['№','Проблема и адрес','Обращения','Последнее','Статус']} rows={cases.filter(p=>p.status==='review').sort((a,b)=>b.messages[0].date.localeCompare(a.messages[0].date)).map(p=>[<Link to="problem" id={p.id}>{p.id}</Link>,<Link to="problem" id={p.id}>{p.title} · {address(p)}</Link>,p.messages.length,formatDate(p.messages[0].date),<Badge p={p}/>])}/></Panel></>;
}
export function Supervision({initialStatus}){
  const [filter,setFilter]=useState(stages[initialStatus]?initialStatus:''),[query,setQuery]=useState('');
  const cases=visibleProblems().filter(p=>{
    const stage=stageOf(p,state.clock);
    return (filter?stage===filter:!['archive','closed'].includes(stage))&&normalize([p.id,address(p),p.title,p.reason].join(' ')).includes(normalize(query));
  });
  return <><Heading title="Дела жилищного надзора" sub="Откройте карточку, чтобы рассмотреть обращение, проверить отчёт или оформить результат осмотра."/>
    <Panel title="Фильтры"><div className="filters"><input type="search" aria-label="Поиск дела" placeholder="Номер, адрес или тема" value={query} onChange={e=>setQuery(e.target.value)}/><FilterPicker label="Этап надзора" value={filter} onChange={setFilter} options={ [['','Все открытые дела'],...Object.entries(stages).map(([k,[v]])=>[k,v])] }/></div></Panel>
    <Panel title="Очередь инспектора"><Table cols={['Дело','Основание передачи','Этап надзора','Следующее действие']} rows={cases.map(p=>[<Link to="problem" id={p.id}>{p.id} · {p.title} · {address(p)}</Link>,p.reason,<Badge p={p}/>,stages[stageOf(p,state.clock)][1]])} empty="Дел по выбранным условиям нет."/></Panel></>;
}
export function InspectorGuide(){
  return <><Heading title="Справка инспектора" sub="Работа в демонстрационном кабинете жилищного надзора."/><Panel title="Разделы кабинета"><Table cols={['Раздел','Возможности']} rows={[
    ['Главная','Счётчики дел по этапам. Нажмите на показатель, чтобы открыть соответствующую очередь.'],
    ['Надзор','Поиск по номеру, адресу и теме. В карточке доступны обращения жителей, причина передачи, история, отчёты и действия по делу.'],
    ['Статистика','Рост количества жалоб по сравнению с четырьмя предыдущими неделями и сводка по домам.'],
    ['Дома','Выбор и поиск адреса, активные проблемы и сведения о проверках.'],
    ['Письма','Подготовка запроса, сохранение черновика и отправка текста и вложений в кабинет УК.'],
    ['История действий','Поиск событий, решений и комментариев по доступным делам.'],
    ['Архив решённых задач','Закрытые дела старше трёх месяцев с фильтрами по сезону и году.'],
    ['Уведомления','Колокольчик открывает сообщения о сроках. Назначение выездов и результаты проверок доступны в карточке.']
  ]}/></Panel><Panel title="Этапы надзора"><Table cols={['Статус','Что происходит дальше']} rows={Object.values(stages).map(([label,note])=>[label,note])}/></Panel></>;
}
