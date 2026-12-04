import React,{useEffect,useState} from 'react';

const labels={new:'В реестре',assigned:'Передано в УК',work:'В работе УК',escalated:'Передано в надзор',reported:'На проверке',closed:'Решено'};
const actions={uk:{assigned:[['work','Принять в работу'],['escalated','Передать в надзор']],work:[['reported','Сообщить об устранении'],['escalated','Передать в надзор']]},inspector:{new:[['assigned','Передать в УК']],reported:[['closed','Подтвердить устранение'],['work','Вернуть в работу']],escalated:[['work','Вернуть в УК'],['closed','Подтвердить устранение']]}};
export const liveApi=(import.meta.env.VITE_HOUSING_API_URL||'').replace(/\/$/,'');
export async function readCases(auth,before=0,signal){
  const res=await fetch(liveApi+'/workspace/cases?before='+before,{headers:{Authorization:auth},cache:'no-store',signal});
  if(!res.ok)throw Error(res.status===401?'Проверьте рабочий логин и пароль.':'Не удалось загрузить рабочую базу.');
  return res.json();
}
export default function LiveCases({session,logout,theme}){
  const [history,setHistory]=useState([0]),[page,setPage]=useState({rows:[],next:null}),[error,setError]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0);
  const before=history.at(-1);
  useEffect(()=>{
    const abort=new AbortController();let timer;
    async function poll(){
      try{const data=await readCases(session.auth,before,abort.signal);if(!abort.signal.aborted){setPage(data);setError('');}}
      catch(e){if(!abort.signal.aborted)setError(e.message);}
      if(!abort.signal.aborted)timer=setTimeout(poll,2000);
    }
    poll();return ()=>{abort.abort();clearTimeout(timer);};
  },[session,before,refresh]);
  async function change(row,status){
    setBusy(true);
    try{
      const res=await fetch(liveApi+'/workspace/cases/'+row.id,{method:'POST',headers:{Authorization:session.auth,'Content-Type':'application/json'},body:JSON.stringify({status,revision:row.revision})});
      if(!res.ok)throw Error(res.status===409?'Другой сотрудник уже изменил дело. Обновите список.':'Изменение не сохранено.');
      setRefresh(n=>n+1);
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  return <main className="live-cases"><header><strong>Умное ЖКХ</strong>{theme}<button onClick={logout}>Выйти</button></header>
    <h1>{session.role==='uk'?'Дела управляющей компании':'Обращения жилищного надзора'}</h1>
    {error&&<p role="alert">{error}</p>}
    <section>{page.rows.length===0?<p>Нет доступных обращений на этой странице.</p>:<table><thead><tr>{['Дело','Адрес','Тема','Статус','Действие'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{page.rows.map(row=><tr key={row.id}><td>№ {row.id}<br/>{row.appeal_date}</td><td>{row.address||'—'}</td><td>{row.subsubject||row.subject}</td><td>{labels[row.status]}</td><td>{(actions[session.role][row.status]||[]).map(([status,text])=><button key={status} disabled={busy} onClick={()=>change(row,status)}>{text}</button>)}</td></tr>)}</tbody></table>}
    <button disabled={history.length===1} onClick={()=>setHistory(h=>h.slice(0,-1))}>Назад</button> <button disabled={!page.next} onClick={()=>setHistory(h=>[...h,page.next])}>Далее</button></section></main>;
}
