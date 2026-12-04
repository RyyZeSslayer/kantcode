import {mediaStore} from './mediaStore.js';
import {VisitForm} from './VisitForm.jsx';
import {visitTypes} from './visitPolicy.js';
import React,{useEffect,useState} from 'react';
import {referUnresolved,configurePlan,appointmentNotice,address,state,isInspector,save,updateDeadlines,afterDays,logEvent,formatDate} from './model.js';
import {classify} from './serviceTimes.js';
import {Panel} from './ui.jsx';

const templates=[
  ['Устранение нарушения','По указанному адресу выполнены необходимые работы по устранению выявленной проблемы. Причина возникновения нарушения устранена. Работы завершены в полном объёме.'],
  ['Ремонт оборудования','Выполнен ремонт оборудования. После ремонта проведена проверка работоспособности.'],
  ['Проверка результата','Управляющая компания сообщает о выполнении работ и направляет заявку на подтверждение фактического устранения проблемы.']
];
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
export function Attachment({file,local=false}){
  const [url,setUrl]=useState('');
  useEffect(()=>{
    if(local){const link=URL.createObjectURL(file);setUrl(link);return ()=>URL.revokeObjectURL(link);}
    if(file.demoSheet){
      const canvas=document.createElement('canvas');
      canvas.width=600;canvas.height=170;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#e2f2ef';ctx.fillRect(0,0,600,170);
      ctx.fillStyle='#194f4c';ctx.font='bold 24px sans-serif';
      ctx.fillText('Учебное вложение к отчёту',28,55);
      ctx.font='18px sans-serif';ctx.fillText(file.name,28,102);
      setUrl(canvas.toDataURL('image/png'));return;
    }
    let active=true,link='';
    mediaStore('readonly',s=>s.get(file.key)).then(blob=>{
      if(active && blob){link=URL.createObjectURL(blob);setUrl(link);}
    }).catch(()=>{});
    return ()=>{active=false;if(link)URL.revokeObjectURL(link)};
  },[file,local]);
  return url?<figure>{file.type.startsWith('video/')?<video controls playsInline preload="metadata" src={url}/>:file.type.startsWith('image/')?<img src={url} alt={file.name}/>:null}<figcaption><a download={file.name} href={url}>{file.name}</a></figcaption></figure>:<p>{file.name} · файл недоступен</p>;
}
export function FilePreviews({files}){
  return <div className="media-grid">{files.filter(f=>/^(image|video)\//.test(f.type)).map((file,i)=><Attachment key={i+file.name} file={file} local/>)}</div>;
}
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
    logEvent(p,fixed?'Подтверждение':'Результат выезда',fixed?'Инспектор подтвердил устранение при выезде и закрыл задачу':'После выезда проблема остаётся в надзоре','Инспектор');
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
    {p.visitAt&&p.status==='review'&&p.visitKind&&<p>{p.visitNoticeSentAt?'УК уведомлена в демо · '+formatDate(p.visitNoticeSentAt,true):'Назначено без уведомления УК'}</p>}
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
  const [body,setBody]=useState(''),[files,setFiles]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [checked,setChecked]=useState(false);
  const [comment,setComment]=useState('');
  const review=p.status==='review',inspector=isInspector();
  const reports=p.reports || (p.report?[{body:p.report,time:p.reportedAt,files:[],forwarded:false}]:[]);
  const visible=reports.filter(r=>!inspector||r.forwarded);
  function approve(){
    const report=p.reports?.at(-1);
    if(!isInspector()||p.status!=='review'||p.visitPlannedAt||!p.awaitingReview||!checked||!report?.forwarded||!report.body.trim()||!report.files.length)return;
    updateDeadlines();
    p.status='closed';p.resolvedAt=state.clock;p.deadline=null;p.awaitingReview=false;
    logEvent(p,'Подтверждение','ЖКХ проверило отчёт и закрыло задачу','Инспектор');save();
  }
  function returnReport(e){
    e.preventDefault();
    const report=p.reports?.at(-1);
    const instructions=comment.trim();
    if(!isInspector() || !review || p.visitPlannedAt || !p.awaitingReview || !report?.forwarded || report.revision || !instructions)return;
    updateDeadlines();
    report.revision={comment:instructions,time:state.clock};
    p.awaitingReview=false;
    logEvent(p,'Доработка','ЖКХ вернуло отчёт на доработку: '+instructions,'Инспектор');
    if(p.reports.filter(r=>r.revision).length>=3)p.reportsLocked=true;
    setComment('');setChecked(false);save();
  }
  function accept(){
    updateDeadlines();if(isInspector()||p.status!=='pending')return;
    if(!p.steps){
      const kind=classify({title:p.title,text:p.messages.map(m=>m.text).join(' ')});
      const registered=p.registeredAt||state.events.filter(e=>e.id===p.id&&e.type==='Доставка карточки').at(-1)?.time||state.clock;
      configurePlan(p,kind,registered,['agreed','lighting'].includes(kind)?{agreed:afterDays(state.rules.work)}:{});
    }
    p.status='work';logEvent(p,'Принято в работу','Проблема взята в работу');save();
  }
  async function submit(e){
    e.preventDefault();if(busy||inspector||p.reportsLocked||p.visitPlannedAt||!body.trim())return;
    setBusy(true);setError('');
    try{
      if(files.some(f=>!(/^(image|video)\//).test(f.type)))throw Error('Выберите фото или видео.');
      const attached=files.map(f=>({key:crypto.randomUUID(),name:f.name,type:f.type}));
      if(files.length)await mediaStore('readwrite',s=>{files.forEach((f,i)=>s.put(f,attached[i].key))});
      updateDeadlines();
      if(sessionStorage.getItem('pulse.demo.session')!=='demo'||p.reportsLocked||p.visitPlannedAt||!state.problems.includes(p)||!['work','review'].includes(p.status))throw Error('Статус задачи изменился. Откройте карточку повторно.');
      if(p.steps?.some(s=>!s.done))throw Error('Сначала зафиксируйте результат каждого этапа.');
      const forwarded=p.status==='review'||!!p.escalatedAt;
      if(forwarded && !attached.length)throw Error('Для ЖКХ приложите фото или видео.');
      if(p.awaitingReview)throw Error('Отчёт уже передан на проверку.');
      if(forwarded){p.escalatedAt ||= state.clock;p.awaitingReview=true;}
      p.reports=[...reports,{body:body.trim(),time:state.clock,files:attached,forwarded}];
      p.reportedAt=state.clock;p.status=forwarded?'review':'closed';
      p.deadline=null;
      if(!forwarded)p.resolvedAt=state.clock;
      logEvent(p,'Отчёт о работах',forwarded?'Отчёт о выполнении передан в ЖКХ':'Отчёт сохранён в базе УК');
      state.events[0].forwarded=forwarded;setBody('');setFiles([]);save();
    }catch(err){setError(err.message||'Не удалось сохранить отчёт.');}finally{setBusy(false);}
  }
  if(inspector&&!visible.length&&!p.visitPlannedAt)return null;
  return <Panel title="Выполнение работ">{!inspector&&p.status==='pending'&&<button className="btn" onClick={accept}>Принять в работу</button>}
  {!inspector&&['pending','work'].includes(p.status)&&<button type="button" className="secondary" onClick={()=>referUnresolved(p)}>Проблема не решена — передать в ЖКХ</button>}
  {!inspector&&p.reportsLocked&&!p.visitPlannedAt&&<p>Дальнейшие действия определяет жилищный надзор.</p>}
  {p.visitPlannedAt&&(inspector?<Inspection p={p}/>:<p>Приём отчётов завершён. Решение по задаче принимает жилищный надзор.</p>)}
  {!inspector&&review&&!p.awaitingReview&&reports.at(-1)?.revision&&<div className="notice"><div><b>Отчёт возвращён на доработку</b><p>{reports.at(-1).revision.comment}</p></div></div>}
  {!inspector&&!p.reportsLocked&&!p.visitPlannedAt&&!p.awaitingReview&&(review||p.status==='work')&&<form onSubmit={submit}><p>{review?'Для закрытия задачи ЖКХ проверит письменный отчёт и приложенное фото или видео.':'Отчёт и вложения сохранятся в базе УК.'}</p><div className="actions">{templates.filter((_,i)=>review||i!==2).map(([name,text])=><button type="button" className="secondary" key={name} onClick={()=>setBody(text)}>{name}</button>)}</div><label>Выполненные работы<textarea required value={body} onChange={e=>setBody(e.target.value)}/></label><label>Фото и видео<input type="file" multiple required={review} accept="image/*,video/*" onChange={e=>setFiles([...e.target.files])}/></label><FilePreviews files={files}/><button className="btn" disabled={busy||!body.trim()||(review&&!files.length)}>{review?'Передать отчёт в ЖКХ':'Сохранить отчёт УК'}</button></form>}
  {!p.visitPlannedAt&&p.awaitingReview&&<p role="status">Отчёт ожидает проверки ЖКХ.</p>}{error&&<p role="alert">{error}</p>}{visible.map((r,i)=><article key={i}><strong>{formatDate(r.time,true)} · {r.forwarded?'Передан в ЖКХ':'Сохранён в УК'}</strong><p>{r.body}</p>{r.revision&&<p><b>Замечание ЖКХ · {formatDate(r.revision.time,true)}</b><br/>{r.revision.comment}</p>}<div className="media-grid">{r.files.map(f=><Attachment key={f.key} file={f}/>)}</div></article>)}{inspector&&review&&!p.visitPlannedAt&&p.awaitingReview&&<div><label><input style={{width:"auto",justifySelf:"start"}} type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>Я проверил текст отчёта и вложения</label><button className="btn" disabled={!checked} onClick={approve}>Подтвердить решение и закрыть задачу</button>
    <form onSubmit={returnReport}><label>Что нужно исправить<textarea required maxLength={2000} value={comment} onChange={e=>setComment(e.target.value)}/></label>
    <button className="secondary" disabled={!comment.trim()}>Вернуть на доработку</button></form></div>}{!visible.length&&!review&&p.status==='closed'&&<p>Работы завершены.</p>}</Panel>;
}
