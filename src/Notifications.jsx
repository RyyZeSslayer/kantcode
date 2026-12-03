import React from 'react';
import {address,byDeadline,deadlineLevel,deadlineLabels} from './model.js';

export function Notifications({cases}){
  const rank={overdue:0,urgent:1,soon:2,pending:3};
  const items=cases.map(p=>({p,level:deadlineLevel(p)||(p.status==='pending'?'pending':'')}))
    .filter(item=>item.level)
    .sort((a,b)=>rank[a.level]-rank[b.level]||byDeadline(a.p,b.p));
  return <details className="bell" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.open=false;}} onKeyDown={e=>{if(e.key==='Escape'){e.currentTarget.open=false;e.currentTarget.querySelector('summary').focus();}}}>
    <summary aria-label={'Уведомления: '+items.length}><span aria-hidden="true">🔔</span> {items.length}</summary>
    <div className="bell-list"><strong>Уведомления</strong>{items.map(({p,level})=><a key={p.id} href={'#problem/'+p.id+'?action=work'} onClick={e=>{e.currentTarget.closest('details').open=false;if(location.hash===e.currentTarget.hash)document.getElementById('problem-work')?.focus();}}>
      <b>{p.status==='pending'&&level!=='pending'?'Новая проблема · ':''}{deadlineLabels[level]}</b><span>{p.title} · {address(p)}</span></a>)}{!items.length&&<p>Новых проблем и предупреждений о сроках нет.</p>}</div>
  </details>;
}
