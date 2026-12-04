import {AddressSearch} from './AddressSearch.jsx';
import React,{useState} from 'react';
import {stages,stageOf} from './supervision.js';
import {state,visibleProblems,address,normalize,formatDate} from './model.js';
import {Heading,Panel,Table,Link,Badge,Metrics} from './ui.jsx';
import {FilterPicker} from './FilterPicker.jsx';

export function InspectorHome(){
  const cases=visibleProblems();
  return <><Heading title="Главная" sub="Жилищный надзор · дела по этапам проверки"/><Metrics items={Object.entries(stages).map(([key,[label,note,tone]])=>[label,cases.filter(p=>stageOf(p,state.clock)===key).length,note,'supervision?status='+key,tone] )}/><Panel className="table-panel" title="Группы обращений"><Table cols={['№','Проблема и адрес','Обращения','Последнее','Статус']} rows={cases.filter(p=>p.status==='review').sort((a,b)=>b.messages[0].date.localeCompare(a.messages[0].date)).map(p=>[<Link to="problem" id={p.id}>{p.id}</Link>,<Link to="problem" id={p.id}>{p.title} · {address(p)}</Link>,p.messages.length,formatDate(p.messages[0].date),<Badge p={p}/>])}/></Panel></>;
}
export function Supervision({initialStatus}){
  const [filter,setFilter]=useState(stages[initialStatus]?initialStatus:''),[query,setQuery]=useState('');
  const stageCases=visibleProblems().filter(p=>{
    const stage=stageOf(p,state.clock);
    return (filter?stage===filter:!['archive','closed'].includes(stage));
  });
  const cases=stageCases.filter(p=>normalize([p.id,address(p),p.title,p.reason].join(' ')).includes(normalize(query.trim())));
  return <><Heading title="Дела жилищного надзора" sub="Откройте карточку, чтобы рассмотреть обращение, проверить отчёт или оформить результат осмотра."/>
    <Panel title="Фильтры" className="compact-filters"><div className="filters"><AddressSearch label="Поиск дела" placeholder="Номер, адрес или тема" value={query} onChange={setQuery} options={stageCases.map(address)}/><FilterPicker label="Этап надзора" value={filter} onChange={setFilter} options={ [['','Все открытые дела'],...Object.entries(stages).map(([k,[v]])=>[k,v])] }/></div></Panel>
    <Panel className="table-panel" title="Очередь инспектора"><Table cols={['Дело','Основание передачи','Этап надзора','Следующее действие']} rows={cases.map(p=>[<Link to="problem" id={p.id}>{p.id} · {p.title} · {address(p)}</Link>,p.reason,<Badge p={p}/>,stages[stageOf(p,state.clock)][1]])} empty="Дел по выбранным условиям нет."/></Panel></>;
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

export function CompanyGuide(){
  return <><Heading title="Справка УК" sub="Работа в демонстрационном кабинете управляющей компании."/>
    <Panel title="Разделы кабинета"><Table cols={['Раздел','Возможности']} rows={[
      ['Главная','Счётчики по статусам, ближайшие сроки и список обращений. Откройте карточку, чтобы принять задачу в работу и оформить отчёт.'],
      ['Статистика','Рост количества жалоб и сводка по домам. Используйте поиск по адресу и фильтр статуса.'],
      ['Дома','Введите часть адреса или выберите дом из списка, чтобы открыть его активные проблемы.'],
      ['Входящие письма','Запросы ЖКХ, вложения и ссылки на связанные обращения.'],
      ['История действий','Поиск событий по адресу или номеру карточки, типу события и датам.'],
      ['Архив решённых задач','Закрытые задачи старше трёх месяцев с фильтрами по сезону и году.'],
      ['Уведомления','Колокольчик открывает сообщения о новых проблемах и сроках. Нажмите на уведомление, чтобы перейти к карточке.']
    ]}/></Panel>
    <Panel title="Статусы обращений"><Table cols={['Статус','Что происходит дальше']} rows={[
      ['В ожидании','Откройте карточку и примите задачу в работу.'],
      ['В работе','Зафиксируйте выполненные работы и сохраните отчёт.'],
      ['В надзоре','Передайте письменный отчёт с фото или видео. Если ЖКХ вернёт отчёт, исправьте замечания и отправьте новый. После третьего возврата решение принимает инспектор по итогам выезда.'],
      ['Решено','Работы завершены. Через три календарных месяца карточка переходит в архив.']
    ]}/></Panel></>;
}
