import React,{useState} from 'react';
import {MonthGrid} from './Calendar.jsx';
import {appointmentNotice,address,formatDate,isInspector,logEvent,organization,save,state,updateDeadlines} from './model.js';
import {mediaStore} from './mediaStore.js';
import {visitError,visitTypes} from './visitPolicy.js';

const localDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Kaliningrad'});

export function VisitForm({p}){
  const today=localDay.format(new Date(state.clock));
  const [month,setMonth]=useState(today.slice(0,7)),[day,setDay]=useState('');
  const [kind,setKind]=useState(''),[warnUrgent,setWarnUrgent]=useState(false);
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  const notify=kind==='check'||(kind==='urgent'&&warnUrgent);

  async function schedule(event){
    event.preventDefault();
    if(busy||!isInspector()||p.status!=='review'||p.visitAt)return;
    const fields=new FormData(event.currentTarget);
    const time=Date.parse(day+'T'+fields.get('time')+'+02:00');
    const received=Date.parse(fields.get('received')+'+02:00');
    const reason=fields.get('reason')?.trim();
    const file=fields.get('decision');
    function validate(){
      updateDeadlines();
      return visitError({kind,time,received,reason,notify,hasDecision:!!file?.size,now:Date.parse(state.clock)});
    }
    const issue=validate();
    if(issue){setError(issue);return;}
    setBusy(true);setError('');
    try{
      const meta=notify?{key:crypto.randomUUID(),type:file.type,name:file.name}:null;
      if(meta)await mediaStore('readwrite',store=>store.put(file,meta.key));
      if(!isInspector()||p.visitAt||p.status!=='review'||!state.problems.includes(p))return;
      const updatedIssue=validate();
      if(updatedIssue){setError(updatedIssue);return;}
      p.visitPlannedAt ||= state.clock;
      p.visitAt=new Date(time).toISOString();
      p.visitKind=kind;
      p.visitNoticeSentAt=notify?state.clock:null;
      p.visitUrgency=kind==='urgent'?{receivedAt:new Date(received).toISOString(),reason}:null;
      if(notify){
        state.letters.unshift({id:p.id,role:'inspector',recipient:organization,time:state.clock,body:appointmentNotice(p)+' Копия решения приложена.',attachments:[meta],visitNoticeAt:p.visitAt});
        logEvent(p,'Письмо','Демоуведомление с копией решения доставлено в кабинет УК','Инспектор');
      }
      logEvent(p,'Назначение выезда',appointmentNotice(p),'Инспектор');
      save();
    }catch{setError('Сохранить назначение не удалось.');}
    finally{setBusy(false);}
  }
  return <form onSubmit={schedule}>
    <p>{address(p)} · Сейчас в демо {formatDate(state.clock,true)}</p>
    <label>Вид мероприятия<select required value={kind} onChange={e=>{setKind(e.target.value);setError('');}}>
      <option value="">Выберите мероприятие</option>
      {Object.entries(visitTypes).map(([id,{label}])=><option key={id} value={id}>{label}</option>)}
    </select></label>
    {kind&&<p className="hint">{visitTypes[kind].hint}</p>}
    {kind==='urgent'&&<>
      <label>Сведения поступили (Калининград)<input name="received" type="datetime-local" required/></label>
      <label>Основание для неотложных мер<textarea name="reason" required maxLength={2000}/></label>
      <label><input type="checkbox" style={{width:'auto'}} checked={warnUrgent} onChange={e=>setWarnUrgent(e.target.checked)}/> Уведомить УК заранее</label>
    </>}
    {notify&&<label>Копия решения для уведомления в демо<input name="decision" type="file" required/></label>}
    <MonthGrid {...{today,month,setMonth}} selected={day} onSelect={setDay} minDay={today}/>
    <label>Время (Калининград)<input name="time" type="text" placeholder="ЧЧ:ММ" pattern="([01][0-9]|2[0-3]):[0-5][0-9]" maxLength={5} required/></label>
    <button className="btn" disabled={busy||!day||!kind}>{notify?'Назначить и уведомить УК в демо':'Назначить выезд'}</button>
    {error&&<p role="alert">{error}</p>}
  </form>;
}
