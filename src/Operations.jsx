import {mediaStore,Attachment} from './WorkReport.jsx';
import {FilterPicker} from './FilterPicker.jsx';
import React,{useState} from 'react';
import {state,activeProblem,isInspector,visibleProblems,statuses,organization,address,save,formatDate,logEvent,importRecords,exampleImport} from './model.js';
import {Heading,Panel,Table} from './ui.jsx';

export function Letters({p}){
  const key='inspector/'+p.id, recipient=organization;
  const cases=visibleProblems().filter(c=>activeProblem(c)||c.id===p.id);
  const [body,setBody]=useState(()=>state.drafts[key]??('По адресу '+address(p)+' зарегистрировано обращений: '+p.messages.length+'. Тема — '+p.title+'.\n\n'+p.messages[0].text+'\n\nТекущий статус: '+statuses[p.status]+'. '+p.reason+'\n\nПросим проверить обстоятельства и сообщить о принятых мерах.'));
  const [feedback,setFeedback]=useState(''),[busy,setBusy]=useState(false);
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
        state.letters.unshift({id:p.id,body,role:'inspector',recipient,time:state.clock,attachments});
        logEvent(p,'Письмо','Письмо доставлено в кабинет УК','Инспектор');
        delete state.drafts[key];delete state.letterDraftFiles[key];
      }else{
        state.drafts[key]=body;state.letterDraftFiles[key]=attachments;
      }
      save();input.value='';setSavedFiles(send?[]:attachments);
      if(send)setBody('');
      setFeedback(send?'Письмо доставлено в кабинет УК.':'Черновик сохранён.');
    }catch{setFeedback('Сохранить письмо не удалось. Проверьте свободное место в браузере.');}
    finally{setBusy(false);}

  }
  return <><Heading title="Предпросмотр письма" sub={'Материалы по карточке '+p.id}/><div className="columns side-first"><Panel title="Адрес и получатель">
    <div className="field">Улица<FilterPicker label="Улица" value={p.street} options={[...new Set(cases.map(c=>c.street))].map(s=>[s,'ул. '+s])} onChange={v=>open(cases.find(c=>c.street===v))}/></div>
    <div className="field">Дом<FilterPicker label="Дом" value={p.house} options={[...new Set(nearby.map(c=>c.house))].map(h=>[h,h])} onChange={v=>open(nearby.find(c=>c.house===v))}/></div>
    <div className="field">Проблема<FilterPicker label="Проблема" value={p.id} options={nearby.filter(c=>c.house===p.house).map(c=>[c.id,c.title])} onChange={v=>open(nearby.find(c=>c.id===v))}/></div><p>Получатель</p><strong>{recipient}</strong></Panel>
    <Panel title="Запрос о проверке" sub="Черновик по выбранному дому"><form onSubmit={submit}><p><b>{p.title} · {address(p)}</b></p><label>Текст письма<textarea required rows={8} value={body} onChange={e=>{setBody(e.target.value);setFeedback('');}}/></label><label>Вложения<input type="file" name="files" multiple/></label>{savedFiles.map(f=><p key={f.key}>{f.name} <button type="button" onClick={()=>setSavedFiles(savedFiles.filter(x=>x.key!==f.key))}>Убрать</button></p>)}<div className="actions"><button className="secondary" disabled={busy} value="draft">Сохранить черновик</button><button className="btn" disabled={busy} value="send">Отправить в УК</button></div><p role="status">{feedback}</p></form></Panel></div>
    <Mailbox outgoing/></>;
}
export function Mailbox({outgoing=false}){
  const letters=state.letters.filter(l=>l.role==='inspector'&&visibleProblems().some(p=>p.id===l.id));
  return <Panel title={outgoing?'Исходящие письма':'Входящие письма ЖКХ'}>{letters.map((l,i)=><details key={l.time+l.id+i}><summary>{formatDate(l.time,true)} · {l.id} · {outgoing?l.recipient:'Жилищный надзор'}</summary><p style={{whiteSpace:'pre-wrap'}}>{l.body}</p><a href={'#problem/'+l.id}>Открыть обращение</a><div className="media-grid">{l.attachments?.map(f=><Attachment key={f.key} file={f}/>)}</div></details>)}{!letters.length&&<p>Писем пока нет.</p>}</Panel>;
}
