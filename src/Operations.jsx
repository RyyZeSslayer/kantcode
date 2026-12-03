import {FilterPicker} from './FilterPicker.jsx';
import React,{useState} from 'react';
import {state,activeProblem,isInspector,visibleProblems,statuses,organization,address,save,formatDate,logEvent,importRecords,exampleImport} from './model.js';
import {Heading,Panel,Table} from './ui.jsx';

export function Letters({p}){
  const key='inspector/'+p.id, recipient=organization;
  const cases=visibleProblems().filter(c=>activeProblem(c)||c.id===p.id);
  const [body,setBody]=useState(()=>state.drafts[key]??('По адресу '+address(p)+' зарегистрировано обращений: '+p.messages.length+'. Тема — '+p.title+'.\n\n'+p.messages[0].text+'\n\nТекущий статус: '+statuses[p.status]+'. '+p.reason+'\n\nПросим проверить обстоятельства и сообщить о принятых мерах.'));
  const [feedback,setFeedback]=useState('');
  const nearby=cases.filter(c=>c.street===p.street);
  function open(c){location.hash='letters/'+c.id;}
  function submit(e){
    e.preventDefault();if(!isInspector() || !visibleProblems().includes(p) || !body.trim())return;
    const send=e.nativeEvent.submitter?.value==='send';
    if(send){state.letters.unshift({id:p.id,body,role:'inspector',recipient,time:state.clock});logEvent(p,'Письмо','Демо-письмо зарегистрировано: '+recipient,'Инспектор');}
    state.drafts[key]=body;save();setFeedback(send?'Демо-письмо зарегистрировано в исходящих.':'Черновик сохранён.');
  }
  return <><Heading title="Предпросмотр письма" sub={'Материалы по карточке '+p.id}/><div className="columns side-first"><Panel title="Адрес и получатель">
    <div className="field">Улица<FilterPicker label="Улица" value={p.street} options={[...new Set(cases.map(c=>c.street))].map(s=>[s,'ул. '+s])} onChange={v=>open(cases.find(c=>c.street===v))}/></div>
    <div className="field">Дом<FilterPicker label="Дом" value={p.house} options={[...new Set(nearby.map(c=>c.house))].map(h=>[h,h])} onChange={v=>open(nearby.find(c=>c.house===v))}/></div>
    <div className="field">Проблема<FilterPicker label="Проблема" value={p.id} options={nearby.filter(c=>c.house===p.house).map(c=>[c.id,c.title])} onChange={v=>open(nearby.find(c=>c.id===v))}/></div><p>Получатель</p><strong>{recipient}</strong></Panel>
    <Panel title="Запрос о проверке" sub="Черновик по выбранному дому"><form onSubmit={submit}><p><b>{p.title} · {address(p)}</b></p><label>Текст письма<textarea required rows={8} value={body} onChange={e=>{setBody(e.target.value);setFeedback('');}}/></label><div className="actions"><button className="secondary" value="draft">Сохранить черновик</button><button className="btn" value="send">Отправить · демо</button></div><p role="status">{feedback}</p></form></Panel></div>
    <Panel title="Исходящие письма"><Table cols={['Дата','Карточка','Получатель']} rows={state.letters.filter(l=>l.role==='inspector' && visibleProblems().some(c=>c.id===l.id)).map(l=>[formatDate(l.time,true),l.id,l.recipient])}/></Panel></>;
}
export function Access(){
  return <><Heading title="Доступ к данным" sub="Состав данных в демонстрационных кабинетах."/><Panel title="Роли и права доступа"><Table cols={['Роль','Объекты','Данные заявителя','Действия']} rows={[
    ['Управляющая компания','Свои дома','Скрыты','Принять задачу и сообщить о работах'],
    ['Инспектор надзора','Объекты надзора','Демонстрационные записи обезличены','Проверить историю и подготовить письмо']]}/></Panel>
    <Panel title="Предпросмотр карточки для УК"><p><b>Лесная, 12 · подъезд 2</b></p><p>Протечка кровли. Доступны место проблемы и тексты обезличенных сообщений.</p></Panel></>;
}
export function Imports(){
  const [feedback,setFeedback]=useState('');
  async function submit(e){
    e.preventDefault();const file=e.currentTarget.elements.upload.files[0];
    try{
      if(file.size>5*1024*1024)throw Error('Максимальный размер файла — 5 МБ.');
      setFeedback(importRecords(JSON.parse(await file.text()),file.name));
    }catch(error){setFeedback(error instanceof SyntaxError?'Проверьте формат JSON.':error.message);}
  }
  return <><Heading title="Импорт обращений" sub="Новые жалобы поступают напрямую в очередь УК."/><Panel title="Загрузка выгрузки" sub="Дата сообщения и время регистрации учитываются отдельно. Если registeredAt отсутствует, регистрацией считается время загрузки. Повторные идентификаторы источника пропускаются. Для подтверждения устранения добавьте к записи поле outcome со значением confirmed.">
    <form onSubmit={submit}><label>Обезличенные обращения · JSON<input type="file" name="upload" accept=".json,application/json" required/></label><div className="actions"><button className="btn">Загрузить файл</button><a className="secondary" download="appeals-demo.json" href={'data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(exampleImport,null,2))}>Скачать пример JSON</a></div></form><p role="status">{feedback}</p></Panel>
    <Panel title="История загрузок"><Table cols={['Выгрузка','Дата','Принято','Дубли','Без подходящего отчёта']} rows={state.imports.map(i=>[i.name,formatDate(i.time,true),i.added,i.skipped,i.unmatched||0])}/></Panel></>;
}
