import {VisitForm} from './VisitForm.jsx';
import {visitTypes} from './visitPolicy.js';
import React,{useState} from 'react';
import {appointmentNotice,state,role,isInspector,save,updateDeadlines,logEvent,formatDate} from './model.js';
import {Panel} from './ui.jsx';

const inspectionTemplates={
  open:[
    ['Нарушение сохраняется','При осмотре установлено, что нарушение сохраняется. Требуется устранение и повторная проверка.'],
    ['Устранено частично','При осмотре подтверждено частичное устранение нарушения. Оставшиеся недостатки требуют устранения.']
  ],
  fixed:[
    ['Работы выполнены','При осмотре подтверждено, что работы выполнены и нарушение устранено.'],
    ['Работоспособность восстановлена','При проверке на месте подтверждено, что работоспособность восстановлена. Нарушение устранено.']
  ]
};
function Inspection({p}){
  const [outcome,setOutcome]=useState(''),[drafts,setDrafts]=useState({});
  const [error,setError]=useState('');
  const notes=drafts[outcome]||'';
  const choices=inspectionTemplates[outcome]||[];
  const [firstParagraph,...details]=notes.split('\n\n');
  const customNotes=choices.some(([,text])=>firstParagraph===text)?details.join('\n\n'):notes;
  const withTemplate=text=>[text,customNotes].filter(part=>part.trim()).join('\n\n');
  function setNotes(value){
    setDrafts(previous=>({...previous,[outcome]:value}));
  }
  function record(e){
    e.preventDefault();
    if(!isInspector()||p.status!=='review'||!p.visitPlannedAt||!notes.trim()||!['fixed','open'].includes(outcome))return;
    updateDeadlines();
    if(!p.visitAt||Date.parse(p.visitAt)>Date.parse(state.clock)){setError('Результат можно внести после назначенного времени.');return;}
    setError('');
    const fixed=outcome==='fixed';
    p.inspections=[...(p.inspections||[]),{time:state.clock,scheduledAt:p.visitAt,kind:p.visitKind,noticeSentAt:p.visitNoticeSentAt,urgency:p.visitUrgency,fixed,notes:notes.trim()}];
    p.awaitingReview=false;
    if(!fixed){
      delete p.visitAt;
      delete p.visitKind;
      delete p.visitNoticeSentAt;
      delete p.visitUrgency;
    }
    if(fixed){
      p.status='closed';
      p.resolvedAt=state.clock;
      p.deadline=null;
    }
    logEvent(p,fixed?'Подтверждение':'Результат выезда',fixed?'Инспектор подтвердил устранение при выезде и закрыл задачу':'После выезда проблема остаётся в надзоре',role()==='admin'?'Администратор':'Инспектор');
    if(fixed){
      p.archivedAt=state.clock;
      logEvent(p,'Архивация','Решённая проблема перенесена в архив','Система');
    }
    setOutcome('');setDrafts({});save();
    if(fixed)location.hash='home?status=archive';
  }
  return <div><h3>{visitTypes[p.visitKind]?.label||'Выездная проверка'}</h3>
    {p.inspections?.map((v,i)=><article key={i}><strong>{formatDate(v.time,true)} · {v.fixed?'Устранение подтверждено':'Проблема сохраняется'}</strong><p>{v.notes}</p><a href={'#letters/'+p.id+'?inspection='+i}>{v.fixed?'Шаблон письма об устранении':'Шаблон письма о сохранившейся проблеме'}</a></article>)}
    {p.visitAt&&p.status==='review'&&<p className="notice" role="status">{appointmentNotice(p)}</p>}
    {p.visitAt&&p.visitUrgency&&p.status==='review'&&<p>Срок извещения прокуратуры · {formatDate(new Date(Date.parse(p.visitUrgency.receivedAt)+86400000),true)}</p>}
    {!p.visitAt&&p.status==='review'&&<VisitForm p={p}/>}
    {isInspector()&&p.status==='review'&&p.visitAt&&<form onSubmit={record}>
      <fieldset><legend>Итог осмотра на месте</legend>{[['open','Проблема сохраняется'],['fixed','Устранение подтверждено']].map(([value,label])=><label key={value} style={{display:'flex',alignItems:'center'}}><input type="radio" name="inspection" style={{width:'auto'}} required checked={outcome===value} onChange={()=>setOutcome(value)}/>{label}</label>)}</fieldset>
      {choices.length>0&&<div className="actions" role="group" aria-label="Шаблоны результата выезда">
        {choices.map(([label,text])=><button type="button" className="secondary" key={label}
          disabled={withTemplate(text).length>2000}
          onClick={()=>setNotes(withTemplate(text))}>{label}</button>)}
      </div>}
      <label>Результат выездной проверки<textarea required maxLength={2000} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Опишите, что установили на месте"/></label>
      {Date.parse(p.visitAt)>Date.parse(state.clock)&&!error&&<p className="hint">Результат можно сохранить после назначенного времени выезда.</p>}
      {error&&<p role="alert">{error}</p>}
      <button className="btn" disabled={!outcome||!notes.trim()}>{outcome==='fixed'?'Зафиксировать результат и закрыть задачу':'Сохранить результат выезда'}</button>
    </form>}</div>;
}
export function WorkReport({p}){
  if(!isInspector())return null;
  if(p.visitPlannedAt||p.inspections?.length)return <Panel title="Выезды и результаты"><Inspection p={p}/></Panel>;
  if(p.status!=='review')return null;
  return <Panel title="Контрольное мероприятие"><details><summary>Назначить выезд</summary><VisitForm p={p}/></details></Panel>;
}
