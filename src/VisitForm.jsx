import React,{useState} from 'react';
import {MonthGrid} from './Calendar.jsx';
import {appointmentNotice,address,formatDate,isInspector,logEvent,role,save,state,updateDeadlines} from './model.js';
import {visitTypes} from './visitPolicy.js';

const localDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Kaliningrad'});

export function VisitForm({p}){
  const today=localDay.format(new Date(state.clock));
  const [month,setMonth]=useState(today.slice(0,7)),[day,setDay]=useState('');
  const [kind,setKind]=useState(''),[error,setError]=useState('');
  function schedule(event){
    event.preventDefault();
    if(!isInspector()||p.status!=='review'||p.visitAt)return;
    const time=Date.parse(day+'T'+event.currentTarget.elements.time.value+'+02:00');
    updateDeadlines();
    if(!Number.isFinite(time)||time<=Date.parse(state.clock)){
      setError('Выберите будущее время по часам демостенда.');return;
    }
    if(!Object.hasOwn(visitTypes,kind))return;
    p.visitPlannedAt ||= state.clock;
    p.visitAt=new Date(time).toISOString();
    p.visitKind=kind;
    logEvent(p,'Назначение выезда',appointmentNotice(p),role()==='admin'?'Администратор':'Инспектор');
    save();
  }
  return <form onSubmit={schedule}>
    <p>{address(p)} · Сейчас в демо {formatDate(state.clock,true)}</p>
    <label>Вид мероприятия<select required value={kind} onChange={e=>{setKind(e.target.value);setError('');}}>
      <option value="">Выберите мероприятие</option>
      {Object.entries(visitTypes).map(([id,{label}])=><option key={id} value={id}>{label}</option>)}
    </select></label>
    <MonthGrid {...{today,month,setMonth}} selected={day} onSelect={setDay} minDay={today}/>
    <label>Время (Калининград)<input name="time" type="text" placeholder="ЧЧ:ММ" pattern="([01][0-9]|2[0-3]):[0-5][0-9]" maxLength={5} required/></label>
    <button className="btn" disabled={!day||!kind}>Назначить выезд</button>
    {error&&<p role="alert">{error}</p>}
  </form>;
}
