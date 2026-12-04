import {Icon} from './Icon.jsx';
import {casePriorities,casePriorityOf,inspectorQueues,inspectorQueueOf} from './supervision.js';
import React from 'react';
import { isInspector,statuses, formatDate } from './model.js';

export function focusProblemAction() {
  const action=document.getElementById('problem-accept');
  const work=document.getElementById('problem-work');
  const target=action||(work?.firstElementChild?work:null)||document.getElementById('problem-heading');
  target?.focus({preventScroll:true});
  target?.scrollIntoView({block:'start'});
}

export function Link({to, id, children, button=false}) {
  return <a className={button?'btn':undefined} href={'#'+to+(id?'/'+encodeURIComponent(id):'')}>{children}</a>;
}
export const SectionIcon=React.createContext(null);

export function Heading({title, sub, children, id}) {
  const icon=React.useContext(SectionIcon);
  return <div className="page-head"><div><h1 id={id} tabIndex={id?-1:undefined}>{icon&&<span className="heading-icon"><Icon name={icon}/></span>}{title}</h1>{sub&&<p className="subtitle">{sub}</p>}</div>{children}</div>;
}
export function Panel({title, sub, children, className}) {
  return <section className={className}><h2>{title}</h2>{sub && <p className="hint">{sub}</p>}{children}</section>;
}
export function Badge({p}) {
  if(isInspector()&&(p.status==='review'||p.escalatedAt)){
    const queue=inspectorQueues[inspectorQueueOf(p)];
    return queue?<span className={'badge '+queue[1]}>{queue[0]}</span>:null;
  }
  return <span className={'badge '+p.status}>{statuses[p.status]}</span>; }
export function PriorityBadge({p}) {
  const level=casePriorityOf(p);
  const {label,tone}=casePriorities[level];
  return <span className={'badge '+tone} data-priority={level}>{label}</span>;
}
export function Table({cols, rows, rowClasses=[], empty='Записей нет.'}) {
  return <><div className="table-frame"><table className="grid-table"><thead><tr>{cols.map(c=><th key={c} scope="col" data-label={c}>{c}</th>)}</tr></thead>
  <tbody>{rows.map((row,i)=><tr key={i} className={rowClasses[i]}>{row.map((cell,j)=><td key={cols[j]} data-label={cols[j]}>{cell}</td>)}</tr>)}</tbody></table></div>
  {!rows.length && <p role="status" className="hint">{empty}</p>}</>;
}
export function Timeline({events}) {
  return events.length?<ul className="timeline">{events.map((e,i)=><li key={i}><time>{formatDate(e.time,true)}</time><span>{e.description}</span></li>)}</ul>:<p className="hint">Событий пока нет.</p>;
}
export function Metrics({items}) {
  return <div className="metrics">{items.map(([label,count,note,to,tone])=><Link key={label} to={to}><span className={tone?'badge '+tone:undefined}>{label}</span><b>{count}</b><small>{note}</small></Link>)}</div>;
}
