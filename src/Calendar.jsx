import React,{useState} from 'react';
import {Icon} from './Icon.jsx';
import {state,address,formatDate,visibleProblems} from './model.js';
import {byCasePriority,casePriorities,casePriorityOf,inspectorQueueOf} from './supervision.js';
import {Heading,Panel,PriorityBadge} from './ui.jsx';

const region='Europe/Kaliningrad';
const localDay=new Intl.DateTimeFormat('sv-SE',{timeZone:region});
const monthLabel=new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'});
const dayLabel=new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeZone:'UTC'});
const timeLabel=new Intl.DateTimeFormat('ru-RU',{timeZone:region,hour:'2-digit',minute:'2-digit'});
const weekdays=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];

export function MonthGrid({today,month,setMonth,selected,onSelect,visits=[],minDay}){
  const first=new Date(month+'-01T00:00:00Z');
  const start=(first.getUTCDay()+6)%7;
  const last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
  function moveMonth(delta){
    const target=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+delta,1));
    setMonth(target.toISOString().slice(0,7));
    onSelect('');
  }

  return <>
        <div className="calendar-toolbar">
          <button type="button" className="secondary" disabled={minDay&&month<=minDay.slice(0,7)} aria-label="Предыдущий месяц" onClick={()=>moveMonth(-1)}><Icon name="left"/></button>
          <h2>{monthLabel.format(first)}</h2>
          <button type="button" className="secondary" aria-label="Следующий месяц" onClick={()=>moveMonth(1)}><Icon name="right"/></button>
        </div>
        <div className="visit-calendar">
          {weekdays.map(day=><span className="calendar-weekday" key={day}>{day}</span>)}
          {Array.from({length:start},(_,i)=><span key={'gap-'+i}/>)}
          {Array.from({length:last},(_,i)=>{
            const day=month+'-'+String(i+1).padStart(2,'0');
            const dayVisits=visits.filter(v=>v.day===day);
            const count=dayVisits.length;
            const level=count?casePriorityOf(dayVisits[0].p):undefined;
            const label=dayLabel.format(new Date(day+'T00:00:00Z'));
            return <button type="button" key={day} data-priority={level}
              aria-label={label+(count?' · выездов: '+count+' · '+casePriorities[level].label:'')}
              aria-current={day===today?'date':undefined} aria-pressed={day===selected}
              disabled={minDay&&day<minDay} onClick={()=>onSelect(day===selected?'':day)}>
              {i+1}{count>0&&<small aria-hidden="true">{count}</small>}
            </button>;
          })}
        </div>
  </>;
}

export function VisitCalendar({demo=true}){
  const today=localDay.format(demo?new Date(state.clock):new Date());
  const [month,setMonth]=useState(today.slice(0,7));
  const [selected,setSelected]=useState('');
  const problems=demo?visibleProblems():[];
  const unscheduled=problems.filter(p=>inspectorQueueOf(p)==='schedule').sort(byCasePriority);
  const visits=problems.filter(p=>p.visitAt&&inspectorQueueOf(p)==='work')
    .map(p=>({p,day:localDay.format(new Date(p.visitAt))}))
    .filter(({day})=>day.startsWith(month))
    .sort((a,b)=>byCasePriority(a.p,b.p)||Date.parse(a.p.visitAt)-Date.parse(b.p.visitAt));
  const selectedVisits=selected?visits.filter(v=>v.day===selected):visits;

  return <><Heading title="Календарь выездов" sub="Время Калининграда"/>
    <div className="columns calendar-workspace">
      <section>
        <MonthGrid {...{today,month,setMonth,selected,visits}} onSelect={setSelected}/>
        <ul className="calendar-legend" aria-label="Приоритеты выездов">
          {Object.entries(casePriorities).map(([level,{label,tone}])=><li key={level}><span className={'badge '+tone}>{label}</span></li>)}
        </ul>
      </section>
      <div className="stack">
        <Panel title={selected?'Выезды · '+formatDate(selected):'Выезды за месяц'}>
          {selected&&<button type="button" className="secondary" onClick={()=>setSelected('')}>Показать весь месяц</button>}
          {selectedVisits.length?<ul className="case-list">{selectedVisits.map(({p})=>{
            const past=Date.parse(p.visitAt)<=Date.parse(state.clock);
            return <li key={p.id}><div>
              <strong>{formatDate(p.visitAt)} · {timeLabel.format(new Date(p.visitAt))}</strong>
              <span>{p.title} · {address(p)}</span>
              <PriorityBadge p={p}/>
            </div><a href={'#problem/'+p.id+'?action=work'}>{past?'Внести результат':'Открыть дело'}</a></li>;
          })}</ul>:<p className="hint">Выездов на выбранный период нет.</p>}
        </Panel>
        <Panel title="Требуется назначить выезд">
          {unscheduled.length?<ul className="case-list">{unscheduled.map(p=><li key={p.id}><div>
            <span>{p.title} · {address(p)}</span><PriorityBadge p={p}/></div>
            <a href={'#problem/'+p.id+'?action=work'}>Назначить</a></li>)}</ul>:<p className="hint">Нет дел без даты выезда.</p>}
        </Panel>
      </div>
    </div>
  </>;
}
