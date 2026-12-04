import React,{useState} from 'react';
import {address,formatDate,isInspector,save,state,visibleProblems} from './model.js';
import {Heading,Panel} from './ui.jsx';

export function Letters({p}){
  const selection=new URLSearchParams(location.hash.split('?')[1]).get('inspection');
  const inspection=/^\d+$/.test(selection??'')?p.inspections?.[Number(selection)]:null;
  const key='citizen/'+p.id+(inspection?'/inspection/'+selection:'');
  const summary=inspection?.fixed?'По итогам выезда устранение проблемы подтверждено.':'По итогам выезда проблема сохраняется. Дело остаётся на рассмотрении.';
  const initial='Здравствуйте! По вашему обращению '+p.id+' по адресу '+address(p)+'.'+
    (inspection?'\n\nРезультат выезда от '+formatDate(inspection.time)+'. '+summary+'\n\n'+inspection.notes:'');
  const [body,setBody]=useState(()=>state.drafts[key]??initial);
  const [saved,setSaved]=useState(false);
  return <><Heading title="Ответы гражданам" sub={p.id+' · '+p.title}/><Panel title="Черновик ответа">
    <label>Дело<select value={p.id} onChange={e=>{location.hash='letters/'+e.target.value;}}>
      {visibleProblems().map(entry=><option key={entry.id} value={entry.id}>{entry.id} · {entry.title}</option>)}
    </select></label>
    <form onSubmit={e=>{e.preventDefault();if(!isInspector()||!body.trim())return;state.drafts[key]=body;save();setSaved(true);}}>
      <label>Текст ответа<textarea required rows={8} value={body} onChange={e=>{setBody(e.target.value);setSaved(false);}}/></label>
      <button className="btn">Сохранить черновик</button>{saved&&<p role="status">Черновик сохранён.</p>}
    </form>
  </Panel></>;
}
