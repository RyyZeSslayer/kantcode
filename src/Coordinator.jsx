import React,{useState} from 'react';
import {state,address,organization,formatDate,coordinatorSignals,dispatchReceipt} from './model.js';
import {Heading,Panel,Table,Link,Badge} from './ui.jsx';

function caseLink(p){return <Link to="problem" id={p.id}>{p.title} · {address(p)}</Link>;}

export function Assignments(){
  const rows=state.inbox.filter(r=>r.problemId).sort((a,b)=>Date.parse(b.sentAt)-Date.parse(a.sentAt)).map(r=>{
    const p=state.problems.find(p=>p.id===r.problemId);
    return [formatDate(r.sentAt,true),r.id,caseLink(p),organization,<Badge p={p}/>];
  });
  return <Panel title="Поручения МРК" sub="Обращения, направленные одновременно в ОМС и управляющую компанию."><Table cols={['Передано','Обращение','Проблема','Исполнитель','Статус']} rows={rows} empty="Переданных поручений пока нет."/></Panel>;
}

export function Coordinator(){
  const {overdue,repeats,spikes}=coordinatorSignals();
  const waiting=state.inbox.filter(r=>!r.problemId);
  const [feedback,setFeedback]=useState('');
  function send(r){
    try{dispatchReceipt(r);setFeedback('Обращение '+r.id+' передано в ОМС и УК.');}
    catch(e){setFeedback(e.message);}
  }
  return <><Heading title="Кабинет координатора МРК" sub={'Калининград · '+formatDate(state.clock)+' · оперативная сводка'}><Link to="import" button>Загрузить обращения</Link></Heading>
    <div className="metrics">{[['Просрочки',overdue.length,'Нарушен срок УК','late'],['Повторы после ремонта',repeats.length,'Требуют контроля','repeat'],['Рост жалоб',spikes.length,'Домов с ростом обращений','spikes'],['Входящие',waiting.length,'Ожидают передачи','incoming']].map(([label,count,note,id])=><button type="button" className="signal" key={id} onClick={()=>document.getElementById(id).scrollIntoView({block:'start'})}><span>{label}</span><b>{count}</b><small>{note}</small></button>)}</div>
    <div id="incoming"><Panel title="Входящие МРК" sub={'Получатели поручения — ОМС Калининграда и '+organization+'. Срок ответа по новой проблеме отсчитывается с передачи.'}><Table cols={['Дата','Тема и адрес','Сообщение жителя','Поручение']} rows={waiting.map(r=>[formatDate(r.date),<><b>{r.title}</b><br/>{address(r)}</>,r.text,<button className="secondary" onClick={()=>send(r)}>Направить в ОМС и УК</button>])} empty="Все входящие обработаны."/><span role="status">{feedback}</span></Panel></div>
    <div className="columns"><div id="late"><Panel title="Просрочки"><Table cols={['Проблема','Причина']} rows={overdue.map(p=>[caseLink(p),p.reason+(p.missedDeadline?' · '+formatDate(p.missedDeadline,true):'')])} empty="Открытых просрочек нет."/></Panel></div>
    <div id="repeat"><Panel title="Повторы после ремонта"><Table cols={['Проблема','Последнее сообщение']} rows={repeats.map(p=>[caseLink(p),p.messages[0]?.text])} empty="Повторов после ремонта нет."/></Panel></div></div>
    <div id="spikes"><Panel title="Дома с резким ростом жалоб" sub="За последние 7 дней поступило минимум 3 жалобы и как минимум вдвое больше среднего за неделю в предыдущие 28 дней."><Table cols={['Адрес','За 7 дней','За предыдущие 28 дней','Среднее за неделю']} rows={spikes.map(h=>[h.label,h.recent,h.previous,(h.previous/4).toLocaleString('ru-RU')])} empty="Домов с таким ростом жалоб нет."/></Panel></div><Assignments/></>;
}
