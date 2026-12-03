import {nextStep} from './serviceTimes.js';
import React,{useEffect,useRef,useState} from 'react';
import {address,byDeadline,deadlineLevel,deadlineLabels} from './model.js';

export function Notifications({cases}){
  const rank={overdue:0,urgent:1,soon:2,pending:3};
  const items=cases.map(p=>({p,level:deadlineLevel(p)||(p.status==='pending'?'pending':'')}))
    .filter(item=>item.level)
    .sort((a,b)=>rank[a.level]-rank[b.level]||byDeadline(a.p,b.p));
  const [open,setOpen]=useState(false);
  const root=useRef(null),trigger=useRef(null);
  useEffect(()=>{
    if(!open)return;
    const dismiss=e=>{if(!root.current?.contains(e.target))setOpen(false);};
    const close=()=>setOpen(false);
    document.addEventListener('pointerdown',dismiss);
    document.addEventListener('focusin',dismiss);
    window.addEventListener('hashchange',close);
    return ()=>{
      document.removeEventListener('pointerdown',dismiss);
      document.removeEventListener('focusin',dismiss);
      window.removeEventListener('hashchange',close);
    };
  },[open]);
  function select(e){
    if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
    e.preventDefault();
    const target=e.currentTarget.hash;
    setOpen(false);
    if(location.hash!==target){location.hash=target;return;}
    const work=document.getElementById('problem-work');
    if(work?.firstElementChild){work.focus();work.scrollIntoView({block:'start'});}
  }
  return <div ref={root} className="bell" onKeyDown={e=>{
    if(e.key==='Escape'&&open){setOpen(false);trigger.current.focus();}
  }}>
    <button ref={trigger} className="bell-button" type="button" aria-expanded={open} aria-controls="notifications" aria-label={'Уведомления: '+items.length} onClick={()=>setOpen(value=>!value)}><span aria-hidden="true">🔔</span> {items.length}</button>
    {open&&<div id="notifications" className="bell-list"><strong>Уведомления</strong>{items.map(({p,level})=><a key={p.id} href={'#problem/'+p.id+'?action=work'} onClick={select}>
      <b>{p.status==='pending'&&level!=='pending'?'Новая проблема · ':''}{deadlineLabels[level]}</b><span>{p.title} · {address(p)}</span>{p.steps&&<small>{p.missedDeadline?p.reason:nextStep(p)?.label}</small>}</a>)}{!items.length&&<p>Новых проблем и предупреждений о сроках нет.</p>}</div>}
  </div>;
}
