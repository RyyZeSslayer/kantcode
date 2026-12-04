import {Icon} from './Icon.jsx';
import {mediaStore,Attachment,FilePreviews} from './WorkReport.jsx';
import {MonthGrid} from './Calendar.jsx';
import {FilterPicker} from './FilterPicker.jsx';
import React,{useState} from 'react';
import {state,activeProblem,isInspector,visibleProblems,organization,address,appointmentNotice,updateDeadlines,save,formatDate,logEvent} from './model.js';
import {Heading,Panel,Table} from './ui.jsx';

function messageTemplate(p){
  return 'Здравствуйте! По обращению '+p.id+' ('+p.title+' · '+address(p)+') просим проверить проблему и сообщить о принятых мерах.\n\n'+p.messages[0].text;
}

function deliverLetter(p,body,attachments=[],demoEmail=false){
  state.letters.unshift({id:p.id,body,role:'inspector',recipient:organization,time:state.clock,attachments,...(demoEmail?{demoEmail:true}:{})});
  logEvent(p,'Письмо',demoEmail?'Сообщение доставлено в кабинет УК. Отправка на email отмечена в демо.':'Письмо доставлено в кабинет УК','Инспектор');
}

export function QuickMessage({p}){
  const [feedback,setFeedback]=useState('');
  const body=messageTemplate(p);
  const alreadySent=()=>state.letters.some(letter=>letter.id===p.id&&letter.demoEmail&&letter.body===body);
  const sent=alreadySent();
  function send(){
    if(!isInspector()||p.status!=='review'||alreadySent())return;
    deliverLetter(p,body,[],true);
    save();
    setFeedback('Сообщение во «Входящих» УК. Email отмечен как отправленный в демо.');
  }
  return <div className="actions message-actions">
    <button type="button" className="btn" onClick={send} disabled={sent}>{sent?'Сообщение отправлено':'Попросить УК устранить проблему'}</button>
    <a href={'#letters/'+p.id}>Изменить текст или добавить файлы</a>
    {!p.visitPlannedAt&&<details><summary>Назначить выезд</summary><LetterVisit key={p.id} p={p}/></details>}
    {p.visitAt&&<VisitWarning p={p}/>}
    {feedback&&<p role="status">{feedback}</p>}
  </div>;
}

function VisitWarning({p}){
  const sent=()=>state.letters.some(l=>l.id===p.id&&l.visitNoticeAt===p.visitAt);
  function notify(){
    if(!isInspector()||!p.visitAt||p.status!=='review'||sent())return;
    deliverLetter(p,appointmentNotice(p),[],true);
    state.letters[0].visitNoticeAt=p.visitAt;
    save();
  }
  return <button type="button" className="secondary" disabled={sent()} onClick={notify}>{sent()?'УК предупреждена':'Предупредить УК о выезде письмом'}</button>;
}

function LetterVisit({p}){
  const [error,setError]=useState('');
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Kaliningrad'}).format(new Date(state.clock));
  const [month,setMonth]=useState(today.slice(0,7));
  const [day,setDay]=useState('');
  if(!isInspector()||p.status!=='review')return null;
  function schedule(event){
    event.preventDefault();
    updateDeadlines();
    const time=Date.parse(day+'T'+event.currentTarget.elements.time.value+'+02:00');
    if(!Number.isFinite(time)||time<=Date.parse(state.clock)){
      setError('Выберите будущее время по часам демостенда.');return;
    }
    if(p.visitAt||p.status!=='review')return;
    p.visitPlannedAt ||= state.clock;
    p.visitAt=new Date(time).toISOString();
    logEvent(p,'Назначение выезда',appointmentNotice(p),'Инспектор');
    setError('');save();
  }
  return <div><h3>Выезд к УК</h3>{p.visitAt?<p role="status">{appointmentNotice(p)}</p>:
    <form onSubmit={schedule}><MonthGrid {...{today,month,setMonth}} selected={day} onSelect={setDay} minDay={today}/>
      <label>Время (Калининград)<input name="time" type="text" placeholder="ЧЧ:ММ" pattern="([01][0-9]|2[0-3]):[0-5][0-9]" maxLength={5} required/></label>
      <button className="btn" disabled={!day}>Назначить выезд</button>{error&&<p role="alert">{error}</p>}</form>}
    <p><a href="#calendar">Календарь выездов</a></p></div>;
}

export function Letters({p}){
  const key='inspector/'+p.id, recipient=organization;
  const cases=visibleProblems().filter(c=>activeProblem(c)||c.id===p.id);
  const [body,setBody]=useState(()=>state.drafts[key]??messageTemplate(p));
  const [feedback,setFeedback]=useState(''),[busy,setBusy]=useState(false);
  const [chosen,setChosen]=useState([]);
  const [savedFiles,setSavedFiles]=useState(state.letterDraftFiles?.[key]||[]);
  const nearby=cases.filter(c=>c.street===p.street);
  function open(c){location.hash='letters/'+c.id;}
  async function submit(e){
    e.preventDefault();if(busy||!isInspector() || !visibleProblems().includes(p) || !body.trim())return;
    const send=e.nativeEvent.submitter?.value==='send';
    const input=e.currentTarget.elements.files;
    const files=Array.from(input.files);
    setBusy(true);setFeedback('');
    try{
      const meta=files.map(f=>({key:crypto.randomUUID(),type:f.type,name:f.name}));
      if(files.length)await mediaStore('readwrite',store=>files.forEach((f,i)=>store.put(f,meta[i].key)));
      const attachments=[...savedFiles,...meta];
      state.letterDraftFiles ||= {};
      if(send){
        deliverLetter(p,body,attachments,true);
        delete state.drafts[key];delete state.letterDraftFiles[key];
      }else{
        state.drafts[key]=body;state.letterDraftFiles[key]=attachments;
      }
      save();input.value='';setChosen([]);setSavedFiles(send?[]:attachments);
      if(send)setBody('');
      setFeedback(send?'Письмо доставлено в кабинет УК. Email отмечен как отправленный в демо.':'Черновик сохранён.');
    }catch{setFeedback('Сохранить письмо не удалось. Проверьте свободное место в браузере.');}
    finally{setBusy(false);}

  }
  return <><Heading title="Предпросмотр письма" sub={'Материалы по карточке '+p.id}/><div className="columns side-first"><Panel title="Адрес и получатель">
    <div className="field">Улица<FilterPicker label="Улица" value={p.street} options={[...new Set(cases.map(c=>c.street))].map(s=>[s,'ул. '+s])} onChange={v=>open(cases.find(c=>c.street===v))}/></div>
    <div className="field">Дом<FilterPicker label="Дом" value={p.house} options={[...new Set(nearby.map(c=>c.house))].map(h=>[h,h])} onChange={v=>open(nearby.find(c=>c.house===v))}/></div>
    <div className="field">Проблема<FilterPicker label="Проблема" value={p.id} options={nearby.filter(c=>c.house===p.house).map(c=>[c.id,c.title])} onChange={v=>open(nearby.find(c=>c.id===v))}/></div><p>Получатель</p><strong>{recipient}</strong></Panel>
    <Panel title="Запрос о проверке" sub="Черновик по выбранному дому"><form onSubmit={submit}><p><b>{p.title} · {address(p)}</b></p><label>Текст письма<textarea required rows={8} value={body} onChange={e=>{setBody(e.target.value);setFeedback('');}}/></label><label>Вложения<input type="file" name="files" multiple onChange={e=>setChosen([...e.target.files])}/></label><FilePreviews files={chosen}/>{savedFiles.map(f=><div key={f.key} className="media-grid"><Attachment file={f}/> <button type="button" onClick={()=>setSavedFiles(savedFiles.filter(x=>x.key!==f.key))}>Убрать</button></div>)}<div className="actions"><button className="secondary" disabled={busy} value="draft">Сохранить черновик</button><button className="btn" disabled={busy} value="send">Отправить в УК</button></div><p role="status">{feedback}</p></form></Panel></div>
    <Mailbox outgoing/></>;
}
export function Mailbox({outgoing=false}){
  const cases=new Map(visibleProblems().map(p=>[p.id,p]));
  const letters=state.letters.filter(l=>l.role==='inspector'&&cases.has(l.id))
    .sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));
  return <Panel className="mailbox" title={outgoing?'Исходящие письма':'Входящие письма ЖКХ'}>
    {letters.map((letter,index)=>{
      const p=cases.get(letter.id), files=letter.attachments||[];
      return <details className="mail-item" key={letter.id+letter.time+index}>
        <summary>
          <span className="mail-symbol"><Icon name="letters"/></span>
          <span className="mail-copy">
            <small>{outgoing?'Кому · '+(letter.recipient||organization):'От · Жилищный надзор'}</small>
            <strong>{p.title} · {address(p)}</strong>
            <span className="mail-preview">{letter.body}</span>
          </span>
          <span className="mail-meta"><time dateTime={letter.time}>{formatDate(letter.time,true)}</time>
            {files.length>0&&<small>Вложения · {files.length}</small>}</span>
          <Icon name="down"/>
        </summary>
        <div className="mail-content">
          <small>Кому · {letter.recipient||organization}</small>
          <p>{letter.body}</p>
          {files.length>0&&<div className="media-grid">{files.map(f=><Attachment key={f.key} file={f}/>)}</div>}
          <a href={'#problem/'+p.id}>Открыть обращение {p.id}</a>
          {outgoing&&letter.demoEmail&&<small>Email · демо-отправка</small>}
        </div>
      </details>;
    })}
    {!letters.length&&<p>Писем пока нет.</p>}
  </Panel>;
}
