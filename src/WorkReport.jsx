import React,{useEffect,useState} from 'react';
import {state,isInspector,save,updateDeadlines,afterDays,logEvent,formatDate} from './model.js';
import {Panel} from './ui.jsx';

const templates=[
  ['Устранение нарушения','По указанному адресу выполнены необходимые работы по устранению выявленной проблемы. Причина возникновения нарушения устранена. Работы завершены в полном объёме.'],
  ['Ремонт оборудования','Выполнен ремонт оборудования. После ремонта проведена проверка работоспособности.'],
  ['Проверка результата','Управляющая компания сообщает о выполнении работ и направляет заявку на подтверждение фактического устранения проблемы.']
];
async function mediaStore(mode,operation){
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('pulse.report.media',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('files');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction('files',mode);
    const result=operation(tx.objectStore('files'));
    tx.oncomplete=()=>resolve(result?.result);
    tx.onabort=()=>reject(tx.error);
  });}finally{db.close();}
}
function Attachment({file}){
  const [url,setUrl]=useState('');
  useEffect(()=>{
    let active=true,link='';
    mediaStore('readonly',s=>s.get(file.key)).then(blob=>{
      if(active && blob){link=URL.createObjectURL(blob);setUrl(link);}
    }).catch(()=>{});
    return ()=>{active=false;if(link)URL.revokeObjectURL(link)};
  },[file.key]);
  return url?<figure>{file.type.startsWith('video/')?<video controls src={url}/>:<img src={url} alt={file.name}/>}<figcaption><a download={file.name} href={url}>{file.name}</a></figcaption></figure>:<p>{file.name} · файл недоступен</p>;
}
export function WorkReport({p}){
  const [body,setBody]=useState(''),[files,setFiles]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const review=p.status==='review',inspector=isInspector();
  const reports=p.reports || (p.report?[{body:p.report,time:p.reportedAt,files:[],forwarded:false}]:[]);
  const visible=reports.filter(r=>!inspector||r.forwarded);
  function accept(){
    updateDeadlines();if(isInspector()||p.status!=='pending')return;
    p.status='work';p.deadline=afterDays(state.rules.work);logEvent(p,'Принято в работу','Проблема взята в работу');save();
  }
  async function submit(e){
    e.preventDefault();if(busy||inspector||!body.trim())return;
    setBusy(true);setError('');
    try{
      if(files.some(f=>!(/^(image|video)\//).test(f.type)))throw Error('Выберите фото или видео.');
      const attached=files.map(f=>({key:crypto.randomUUID(),name:f.name,type:f.type}));
      if(files.length)await mediaStore('readwrite',s=>{files.forEach((f,i)=>s.put(f,attached[i].key))});
      updateDeadlines();
      if(isInspector()||!['work','review'].includes(p.status))throw Error('Статус задачи изменился. Откройте карточку повторно.');
      const forwarded=p.status==='review'||!!p.escalatedAt;
      if(forwarded)p.escalatedAt ||= state.clock;
      p.reports=[...reports,{body:body.trim(),time:state.clock,files:attached,forwarded}];
      p.reportedAt=state.clock;p.status=forwarded?'closed':'reported';
      if(forwarded)p.deadline=null;
      logEvent(p,'Отчёт о работах',forwarded?'Отчёт о выполнении передан в ЖКХ':'Отчёт сохранён в базе УК');
      state.events[0].forwarded=forwarded;save();
    }catch(err){setError(err.message||'Не удалось сохранить отчёт.');}finally{setBusy(false);}
  }
  if(inspector&&!visible.length)return null;
  return <Panel title="Выполнение работ">{!inspector&&p.status==='pending'&&<button className="btn" onClick={accept}>Принять в работу</button>}
  {!inspector&&(review||p.status==='work')&&<form onSubmit={submit}><p>{review?'Отчёт и вложения будут доступны ЖКХ.':'Отчёт и вложения сохранятся в базе УК.'}</p><div className="actions">{templates.filter((_,i)=>review||i!==2).map(([name,text])=><button type="button" className="secondary" key={name} onClick={()=>setBody(text)}>{name}</button>)}</div><label>Выполненные работы<textarea required value={body} onChange={e=>setBody(e.target.value)}/></label><label>Фото и видео<input type="file" multiple accept="image/*,video/*" onChange={e=>setFiles([...e.target.files])}/></label><button className="btn" disabled={busy||!body.trim()}>{review?'Передать отчёт в ЖКХ':'Сохранить отчёт УК'}</button></form>}
  {error&&<p role="alert">{error}</p>}{visible.map((r,i)=><article key={i}><strong>{formatDate(r.time,true)} · {r.forwarded?'Передан в ЖКХ':'Сохранён в УК'}</strong><p>{r.body}</p><div className="media-grid">{r.files.map(f=><Attachment key={f.key} file={f}/>)}</div></article>)}{!visible.length&&!review&&p.status==='closed'&&<p>Работы завершены.</p>}</Panel>;
}
