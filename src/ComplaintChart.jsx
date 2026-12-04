import React,{useState} from 'react';
import {FilterPicker} from './FilterPicker.jsx';
import {Panel,Table,Link} from './ui.jsx';
import {address,state} from './model.js';
import protocols from './supervisionRegister.json';

const compare=new Intl.Collator('ru',{numeric:true}).compare;
function options(values,all){
  return [['',all],...[...new Set(values)].sort(compare).map(value=>[value,value])];
}
function counts(rows,key){
  const groups=new Map();
  for(const row of rows)groups.set(row[key],(groups.get(row[key])||0)+1);
  return [...groups].sort((a,b)=>b[1]-a[1]||compare(a[0],b[0]));
}
const registerRows=protocols.map(p=>({house:p.address||'Адрес не указан',topic:p.article||'Статья не указана',date:p.date,text:p.cases.join(', ')||'—'}));

export function ComplaintChart({problems=[],register=false}){
  const [street,setStreet]=useState(''),[house,setHouse]=useState(''),[period,setPeriod]=useState(''),[topic,setTopic]=useState('');
  const rows=register?registerRows:problems.flatMap(p=>p.messages.filter(m=>m.outcome!=='confirmed').map(m=>({
    street:address(p).split(', ')[0],house:address(p),topic:p.title,date:m.date,text:m.text,id:p.id
  })));
  const byStreet=street?rows.filter(r=>r.street===street):rows;
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Kaliningrad'}).format(new Date(register?Date.now():state.clock));
  const since=Date.parse(today)-(Number(period)-1)*86400000;
  const filtered=byStreet.filter(r=>(!house||r.house===house)&&(!period||(Date.parse(r.date.slice(0,10))>=since&&r.date.slice(0,10)<=today)));
  const bars=counts(filtered,'topic');
  const details=filtered.filter(r=>r.topic===topic);
  return <Panel title={register?'Протоколы по статьям':'На что жалуются жители'}>
    <div className="filters">
      {!register&&<FilterPicker label="Улица" options={options(rows.map(r=>r.street),'Все улицы')} value={street} onChange={v=>{setStreet(v);setHouse('');setTopic('');}}/>}
      <FilterPicker label="Дом" options={options(byStreet.map(r=>r.house),'Все дома')} value={house} onChange={v=>{setHouse(v);setTopic('');}}/>
      <FilterPicker label="Период" options={ [['','За всё время'],['7','За 7 дней'],['30','За 30 дней']] } value={period} onChange={v=>{setPeriod(v);setTopic('');}}/>
    </div>
    <p>{register?'Протоколов':'Обращений жителей'} · <strong>{filtered.length}</strong></p>
    <div className="complaint-bars">{bars.map(([name,total])=><button key={name} type="button" aria-pressed={name===topic} onClick={()=>setTopic(name===topic?'':name)}>
      <span>{name}</span><span className="bar-track" aria-hidden="true"><i style={{width:100*total/bars[0][1]+'%'}}/></span><b>{total}</b>
    </button>)}</div>
    {!bars.length&&<p>За выбранный период записей нет.</p>}
    {!!details.length&&<><h3>{topic}</h3>{!house?<Table cols={['Адрес',register?'Протоколы':'Обращения']} rows={counts(details,'house').map(([label,n])=>[<button className="register-case-link" onClick={()=>setHouse(label)}>{label}</button>,n])}/>:
      <Table cols={register?['Дата протокола','Номер дела']:['Дата','Обращение','Карточка']} rows={[...details].sort((a,b)=>b.date.localeCompare(a.date)).map(r=>{
        const date=new Date(r.date).toLocaleDateString('ru-RU',{timeZone:'Europe/Kaliningrad'});
        return register?[date,r.text]:[date,r.text,<Link to="problem" id={r.id}>{r.id}</Link>];
      })}/>}</>}
  </Panel>;
}
