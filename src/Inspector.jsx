import {Icon} from './Icon.jsx';
import {AddressSearch} from './AddressSearch.jsx';
import React,{useState} from 'react';
import {compareInspectorCases,inspectorQueues,inspectorQueueOf,stageOf} from './supervision.js';
import {state,visibleProblems,repeatedIssues,address,normalize} from './model.js';
import {Heading,Panel,Table,Link,PriorityBadge} from './ui.jsx';
import {FilterPicker} from './FilterPicker.jsx';
import {RegisterList,registerCount} from './SupervisionRegister.jsx';

const actionLabels={
  received:'Рассмотреть дело',
  investigating:'Открыть дело',
  report:'Проверить отчёт',
  revision:'Посмотреть замечания',
  schedule:'Назначить выезд',
  followup:'Назначить выезд',
  scheduled:'Посмотреть выезд',
  result:'Внести результат',
  closed:'Открыть карточку',
  archive:'Открыть карточку'
};

function CaseQueue({cases,title='Очередь дел'}){
  return <Panel className="table-panel" title={title}><Table cols={['Дело и адрес','Приоритет','Следующее действие']}
    rows={cases.map(p=>[
      <Link to="problem" id={p.id}>{p.title} · {address(p)}</Link>,
      <PriorityBadge p={p}/>,
      <a href={'#problem/'+p.id+'?action=work'}>{actionLabels[stageOf(p,state.clock)]}</a>
    ])} empty="В этой очереди пока нет дел."/></Panel>;
}

function EarlySignals({cases}){
  const signals=repeatedIssues(state.problems);
  const visible=new Set(cases.map(p=>p.id));
  return <Panel className="table-panel" title="Повторные жалобы за 7 дней" sub="Два и более обращения по одной проблеме в одном доме, включая обращения, которые ещё обрабатывает УК.">
    <Table cols={['Дом','Проблема','Обращения','В надзоре']} rows={signals.map(g=>[
      g.label,g.title,g.dates.length,g.ids.some(id=>visible.has(id))?g.ids.filter(id=>visible.has(id)).map(id=><Link key={id} to="problem" id={id}>{id} </Link>):'Дело не передано'
    ])} empty="Повторных жалоб за неделю нет."/>
  </Panel>;
}

export function InspectorHome({demo,initialStatus}){
  const [queue,setQueue]=useState(demo&&Object.hasOwn(inspectorQueues,initialStatus)?initialStatus:demo?'work':'archive');
  const cases=demo?visibleProblems():[];
  const selected=cases.filter(p=>inspectorQueueOf(p)===queue).sort((a,b)=>queue==='archive'
    ? Date.parse(b.archivedAt)-Date.parse(a.archivedAt)
    : compareInspectorCases(a,b,state.clock));
  return <><Heading title="Главная" sub={demo?'Жилищный надзор · демо':'Калининградская область · кабинет инспектора'}/>
    <div className="inspector-console"><div id="inspector-queue-list">
      {!demo&&queue==='archive'?<RegisterList/>:<CaseQueue cases={selected} title={inspectorQueues[queue][0]}/>}
    </div><div className="queue-rail"><h2>Очереди инспектора</h2>
    <div className="metrics inspector-queues" role="group" aria-label="Очереди дел">
      {Object.entries(inspectorQueues).map(([key,[label,tone]])=>{
        const count=!demo&&key==='archive'?registerCount:cases.filter(p=>inspectorQueueOf(p)===key).length;
        return <button key={key} type="button" className="queue-button" aria-pressed={key===queue}
          aria-controls="inspector-queue-list" onClick={()=>setQueue(key)}>
          <span className={'badge '+tone}>{label}</span><Icon name={{schedule:"calendar",work:"supervision",archive:"archive"}[key]}/><b>{count.toLocaleString('ru-RU')}</b>
        </button>;
      })}
    </div>
    </div></div>
    {demo&&<EarlySignals cases={cases}/>}
  </>;
}

export function Supervision({initialStatus}){
  const [filter,setFilter]=useState(Object.hasOwn(inspectorQueues,initialStatus)?initialStatus:initialStatus==='followup'?'schedule':initialStatus==='closed'?'archive':'work');
  const [query,setQuery]=useState('');
  const stageCases=visibleProblems().filter(p=>inspectorQueueOf(p)===filter);
  const cases=stageCases.filter(p=>normalize([p.id,address(p),p.title,p.reason||''].join(' ')).includes(normalize(query)))
    .sort((a,b)=>compareInspectorCases(a,b,state.clock));
  return <><Heading title="Дела жилищного надзора"/>
    <Panel title="Фильтры" className="compact-filters"><div className="filters">
      <AddressSearch label="Поиск дела" placeholder="Номер, адрес или тема" value={query} onChange={setQuery} options={stageCases.map(address)}/>
      <FilterPicker label="Очередь" value={filter} onChange={setFilter} options={Object.entries(inspectorQueues).map(([key,[label]])=>[key,label])}/>
    </div></Panel>
    <CaseQueue cases={cases}/>
  </>;
}

export function InspectorGuide(){
  return <><Heading title="Справка инспектора"/><Panel title="Разделы кабинета"><Table cols={['Раздел','Возможности']} rows={[
    ['Главная','Выберите очередь дел. В деморежиме ниже показаны дома, где за неделю повторилась одна и та же жалоба.'],
    ['Надзор','Критические дела идут первыми. Далее идут дела, где нужно внести результат выезда или проверить отчёт, и остальные.'],
    ['Календарь','Красным отмечены критические выезды, жёлтым — повышенный приоритет, зелёным — обычный. Если на день назначено несколько выездов, дата получает цвет высшего приоритета.'],
    ['Письма','Отправка запросов и вложений в кабинет УК. Готовое сообщение доступно прямо в карточке.'],
    ['История','Поиск событий, решений и комментариев по доступным делам.'],
    ['В архиве','Закрытые дела старше трёх месяцев с фильтрами по сезону и году.']
  ]}/></Panel></>;
}
export function CompanyGuide(){
  return <><Heading title="Справка УК" sub="Работа в демонстрационном кабинете управляющей компании."/>
    <Panel title="Разделы кабинета"><Table cols={['Раздел','Возможности']} rows={[
      ['Главная','Счётчики по статусам, ближайшие сроки и список обращений. Откройте карточку, чтобы принять задачу в работу и оформить отчёт.'],
      ['Статистика','Рост количества жалоб и сводка по домам. Используйте поиск по адресу и фильтр статуса.'],
      ['Дома','Введите часть адреса или выберите дом из списка, чтобы открыть его активные проблемы.'],
      ['Входящие письма','Запросы ЖКХ, вложения и ссылки на связанные обращения.'],
      ['История','Поиск событий по адресу или номеру карточки, типу события и датам.'],
      ['Архив решённых задач','Закрытые задачи старше трёх месяцев с фильтрами по сезону и году.'],
      ['Уведомления','Колокольчик открывает сообщения о новых проблемах и сроках. Нажмите на уведомление, чтобы перейти к карточке.']
    ]}/></Panel>
    <Panel title="Статусы обращений"><Table cols={['Статус','Что происходит дальше']} rows={[
      ['В ожидании','Откройте карточку и примите задачу в работу.'],
      ['В работе','Зафиксируйте выполненные работы и сохраните отчёт.'],
      ['В надзоре','Передайте письменный отчёт с фото или видео. Если ЖКХ вернёт отчёт, исправьте замечания и отправьте новый. После третьего возврата дальнейшие действия выбирает инспектор.'],
      ['Решено','Работы завершены. Через три календарных месяца карточка переходит в архив.']
    ]}/></Panel></>;
}
