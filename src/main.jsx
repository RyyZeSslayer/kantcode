import {Icon} from './Icon.jsx';
import {VisitCalendar} from './Calendar.jsx';
import {CompanyGuide,InspectorHome,InspectorGuide,Supervision} from './Inspector.jsx';
import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import {sessionKey,activeProblem,isInspector,visibleProblems,subscribe,snapshot,updateDeadlines} from './model.js';
import {Archive,Detail} from './Problems.jsx';
import {Overview,Statistics,Houses,Journal} from './Workspace.jsx';
import {Letters,Mailbox} from './Operations.jsx';
import {organization,role} from './model.js';
import {focusProblemAction} from './ui.jsx';
import {Notifications} from './Notifications.jsx';
import {mountAppeals} from './supervision.js';
import '../styles.css';
const accounts={demo:'Кабинет УК',inspector:'Жилищный надзор'};

const pages=[
  ['home','Главная',Overview],['statistics','Статистика',Statistics],['houses','Дома',Houses],
  ['supervision','Надзор',SupervisionScreen],['calendar','Календарь',VisitCalendar],
  ['letters','Письма',Letters],['journal','История действий',Journal],['archive','Архив решённых задач',Archive],['inbox','Входящие письма',Mailbox],['guide','Справка инспектора',InspectorGuide]
];
const restricted=new Set(['supervision','calendar','access','letters']);

// Only one server page is loaded at a time. Never import real appeals into the demo model.
// Local Vite defaults to the existing HTTP API for reading. Override with a tunnel
// or use same-origin /api behind an HTTPS reverse proxy for administrative actions.
const appealsApiBase=import.meta.env.VITE_APPEALS_API_BASE ||
  (window.location.protocol==='https:' ? '/api' : 'http://94.232.42.161:8000/api');

function MySqlAppeals(){
  const container=useRef(null);
  useEffect(()=>{
    const widget=mountAppeals(container.current,{
      apiBase:appealsApiBase,
      pageSize:20,
      showSort:true
    });
    return ()=>widget.destroy();
  },[]);
  return <section aria-label="Реальные обращения">
    <h1>Дела жилищного надзора</h1>
    <p className="hint">Реальные обращения из MySQL, отсортированные по оценке серьёзности. Оценка ИИ предварительная и требует проверки инспектором.</p>
    <div ref={container}/>
  </section>;
}

const staticDemo=!import.meta.env.VITE_APPEALS_API_BASE&&
  (location.protocol==='file:'||location.hostname.endsWith('.github.io'));

function SupervisionScreen(props){
  const [view,setView]=useState(props.initialStatus?'workflow':'appeals');
  if(staticDemo)return <Supervision {...props}/>;
  return <>
    <div role="group" aria-label="Раздел надзора" style={{display:'flex',flexWrap:'wrap',gap:10,marginBottom:16}}>
      <button type="button" className={view==='appeals'?'btn':'secondary'} aria-pressed={view==='appeals'} onClick={()=>setView('appeals')}>Обращения из MySQL</button>
      <button type="button" className={view==='workflow'?'btn':'secondary'} aria-pressed={view==='workflow'} onClick={()=>setView('workflow')}>Дела надзора (демо)</button>
    </div>
    {view==='appeals'?<MySqlAppeals/>:<Supervision {...props}/>}
  </>;
}

function Brand(){return <div className="brand"><b className="brand-mark">Ж</b>ЖКХ Pulse</div>;}
const themeKey='pulse.theme';
const themes=[
  ['light','Светлая тема','sun'],
  ['dark','Тёмная тема','moon']
];
function ThemeSwitch({value,onChange}){
  return <div className="theme-switch" role="group" aria-label="Тема оформления">
    {themes.map(([mode,label,icon])=><button key={mode} type="button" aria-label={label} title={label}
      aria-pressed={mode===value} onClick={()=>onChange(mode)}>
      <Icon name={icon}/>
    </button>)}
  </div>;
}
const companyLogos={'УК «Северный квартал»':'company'};
function AccountMark({inspector}){
  const label=inspector?accounts.inspector:organization;
  return <span className="account-mark" role="img" aria-label={label} tabIndex={0}>
    <Icon name={inspector?'inspector':companyLogos[organization]||'houses'}/>
    <span className="account-tooltip" aria-hidden="true">{label}</span>
  </span>;
}
function Login({onLogin,theme}){
  const [error,setError]=useState(''),[info,setInfo]=useState('');
  function submit(e){
    e.preventDefault();const form=new FormData(e.currentTarget);
    const login=form.get('username').trim();
    if(Object.keys(accounts).includes(login) && form.get('password')==='pulse39')onLogin(login);
    else {setInfo('');setError('Проверьте логин и пароль демоаккаунта.');}
  }
  return <main className="login-page"><section className="login-panel">
    <div className="login-top"><Brand/>{theme}</div><h1>Вход в кабинет</h1><p className="hint">Введите логин и пароль сотрудника.</p>
    <form onSubmit={submit}><label>Логин<input name="username" required autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="Введите логин"/></label>
    <label>Пароль<input type="password" name="password" required autoComplete="current-password" placeholder="Введите пароль"/></label>
    {error&&<p role="alert" className="login-error">{error}</p>}<button className="btn">Войти</button></form>
    <button className="secondary" onClick={()=>{setError('');setInfo('Вход через Госуслуги пока недоступен. Используйте демоаккаунт ниже.');}}>Войти через Госуслуги</button>
    {info&&<p role="status">{info}</p>}<div className="credentials">Демоаккаунты <span>УК · <b>demo</b></span><span>Жилищный надзор · <b>inspector</b></span><span>Общий пароль · <b>pulse39</b></span></div>
  </section></main>;
}
function subscribeRoute(fn){window.addEventListener('hashchange',fn);return ()=>window.removeEventListener('hashchange',fn);}
function Workspace({logout,theme}){
  useSyncExternalStore(subscribe,snapshot);
  const hash=useSyncExternalStore(subscribeRoute,()=>location.hash);
  const [path,query]=hash.slice(1).split('?');
  const [requestedRoute,id]=path.split('/');
  const aliases={deadlines:'home',overview:'home',problems:'home',company:id?'problem':'home',rules:''};
  const route=Object.hasOwn(aliases,requestedRoute)?aliases[requestedRoute]:requestedRoute;
  const initialStatus=new URLSearchParams(query).get('status') || '';
  const [menu,setMenu]=useState(false);
  const inspector=isInspector();
  const accessible=pages.filter(([key])=>inspector ? key!=='inbox' : !restricted.has(key))
    .map(page=>!inspector&&page[0]==='guide'?['guide','Справка УК',CompanyGuide]:page);
  const home='home';
  const page=route==='problem'?['problem','Карточка проблемы',Detail]:accessible.find(([k])=>k===route);
  const [key,title,PageScreen]=page || accessible.find(([k])=>k===home);
  const Screen=inspector&&key==='home'?InspectorHome:PageScreen;
  const cases=visibleProblems();
  const p=id ? cases.find(c=>c.id===id) : (key==='letters'?(cases.find(activeProblem)||cases[0]):key==='houses'?(cases.find(activeProblem)||cases[0]):cases[0]);
  const unavailable=(!page && !!route) || (['problem','houses','letters'].includes(key) && (!p || (key==='problem' && !id)));
  useEffect(()=>{
    document.title=title+' · ЖКХ Pulse';setMenu(false);updateDeadlines();
    if(new URLSearchParams(query).get('action')==='work')focusProblemAction();else window.scrollTo(0,0);
  },[hash,title]);
  useEffect(()=>{
    const tick=setInterval(updateDeadlines,60000);
    function escape(e){if(e.key==='Escape')setMenu(false);}
    window.addEventListener('keydown',escape);return ()=>{clearInterval(tick);window.removeEventListener('keydown',escape);};
  },[]);
  return <>{menu&&<button className="menu-shade" aria-label="Закрыть меню" onClick={()=>setMenu(false)}/>}
  <aside className={'sidebar'+(menu?' open':'')} id="sidebar"><Brand/><div className="workspace">Рабочее пространство</div>
  <nav aria-label="Рабочие разделы">{accessible.map(([k,label])=><a key={k} href={'#'+k} onClick={()=>setMenu(false)} aria-current={k===(key==='problem'?'home':key)?'page':undefined}><Icon name={k}/><span>{label}</span></a>)}</nav>
  <footer>Калининградская область</footer></aside>
  <div className="shell" data-role={role()}><header><button id="menu" aria-label="Меню разделов" aria-expanded={menu} aria-controls="sidebar" onClick={()=>setMenu(!menu)}><Icon name="menu"/></button><div className="breadcrumb">Рабочая панель <span>/</span> <strong>{title}</strong></div>
    <div className="header-tools"><span className="demo">Данные для демо</span>
      {theme}<Notifications cases={cases}/><AccountMark inspector={inspector}/><button className="logout" onClick={logout}>Выйти</button>
    </div>
  </header>
  <main><div id="view">{unavailable?<section><h1>{page && !id && !p?'Карточек пока нет':'Страница недоступна'}</h1><a href={'#'+(inspector?'supervision':'problems')}>К списку проблем <Icon name="arrow"/></a></section>:<Screen initialSlide={requestedRoute==='deadlines'?1:0} key={key+'/'+requestedRoute+'/'+(id||'')+'/'+initialStatus} p={p} initialStatus={initialStatus}/>}</div></main></div></>;
}
function App(){
  const [signed,setSigned]=useState(()=>Object.keys(accounts).includes(sessionStorage.getItem(sessionKey)));
  const [themeMode,setThemeMode]=useState(()=> {
    const saved=localStorage.getItem(themeKey);
    return saved==='rgb'?'dark':themes.some(([mode])=>mode===saved)?saved:(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
  });
  const theme=<ThemeSwitch value={themeMode} onChange={setThemeMode}/>;
  React.useLayoutEffect(()=>{
    document.documentElement.dataset.theme=themeMode;
    localStorage.setItem(themeKey,themeMode);
  },[themeMode]);
  if(!signed)return <Login theme={theme} onLogin={login=>{sessionStorage.setItem(sessionKey,login);setSigned(true);}}/>;
  return <Workspace theme={theme} logout={()=>{sessionStorage.removeItem(sessionKey);location.hash='';setSigned(false);document.title='Вход · ЖКХ Pulse';}}/>;
}
createRoot(document.getElementById('root')).render(<App/>);
