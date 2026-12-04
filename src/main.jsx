import LiveCases,{liveApi,readCases} from './LiveCases.jsx';
import {Icon} from './Icon.jsx';
import {VisitCalendar} from './Calendar.jsx';
import {CompanyGuide,InspectorHome,InspectorGuide,Supervision} from './Inspector.jsx';
import {RegisterArchive} from './SupervisionRegister.jsx';
import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import {sessionKey,activeProblem,isInspector,visibleProblems,subscribe,snapshot,updateDeadlines} from './model.js';
import {Archive,Detail} from './Problems.jsx';
import {Overview,Statistics,Houses,Journal} from './Workspace.jsx';
import {Letters,Mailbox} from './Operations.jsx';
import {organization,role} from './model.js';
import {SectionIcon,focusProblemAction} from './ui.jsx';
import {Notifications} from './Notifications.jsx';
import '../styles.css';
const accounts={demo:'Кабинет УК',inspector:'Жилищный надзор'};

const pages=[
  ['home','Главная',Overview],['statistics','Статистика',Statistics],['houses','Дома',Houses],
  ['supervision','Надзор',Supervision],['calendar','Календарь',VisitCalendar],
  ['letters','Письма',Letters],['journal','История',Journal],['archive','Архив решённых задач',Archive],['inbox','Входящие письма',Mailbox],['guide','Справка инспектора',InspectorGuide]
];
const restricted=new Set(['supervision','calendar','access','letters']);

const registerPages=new Set(['home','statistics','calendar','archive','guide']);
const sourceKey='pulse.inspector.source';

function Brand(){return <div className="brand"><b className="brand-mark"><Icon name="houses"/></b>Умное ЖКХ</div>;}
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
function Login({onLogin,onLive,theme}){
  const [error,setError]=useState(''),[info,setInfo]=useState('');
  async function submit(e){
    e.preventDefault();const form=new FormData(e.currentTarget);
    const login=form.get('username').trim();
    if(Object.keys(accounts).includes(login) && form.get('password')==='pulse39')onLogin(login);
    else if(['uk','inspector'].includes(login)&&liveApi.startsWith('https://')){
      try{
        const auth='Basic '+btoa(login+':'+form.get('password'));
        await readCases(auth);onLive({auth,role:login});
      }catch(e){setError(e.message);}
    }else {setInfo('');setError('Проверьте логин и пароль.');}
  }
  return <main className="login-page">
    <div className="login-top"><Brand/>{theme}</div>
    <section className="login-panel"><h1>Вход в кабинет</h1><p className="hint">Введите логин и пароль сотрудника.</p>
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
  const [demoMode,setDemoMode]=useState(()=>sessionStorage.getItem(sourceKey)==='demo');
  const useDemo=!inspector||demoMode;
  function switchSource(demo){
    sessionStorage.setItem(sourceKey,demo?'demo':'register');
    if(!demo&&!registerPages.has(route))location.hash='home';
    setDemoMode(demo);
  }
  const accessible=pages.filter(([key])=>inspector ? (useDemo?key!=='inbox':registerPages.has(key)) : !restricted.has(key))
    .map(page=>!inspector&&page[0]==='guide'?['guide','Справка УК',CompanyGuide]:page);
  const home='home';
  const page=route==='problem'&&useDemo?['problem','Карточка проблемы',Detail]:accessible.find(([k])=>k===route);
  const [key,title,PageScreen]=page || accessible.find(([k])=>k===home);
  const Screen=inspector&&key==='home'?InspectorHome:!useDemo&&key==='archive'?RegisterArchive:PageScreen;
  const cases=useDemo?visibleProblems():[];
  const p=id ? cases.find(c=>c.id===id) : (key==='letters'?(cases.find(activeProblem)||cases[0]):key==='houses'?(cases.find(activeProblem)||cases[0]):cases[0]);
  const unavailable=(!page && !!route) || (['problem','houses','letters'].includes(key) && (!p || (key==='problem' && !id)));
  useEffect(()=>{
    document.title=title+' · Умное ЖКХ';setMenu(false);
    if(useDemo)updateDeadlines();
    if(new URLSearchParams(query).get('action')==='work')focusProblemAction();else window.scrollTo(0,0);
  },[hash,title,useDemo]);
  useEffect(()=>{
    const tick=useDemo?setInterval(updateDeadlines,60000):null;
    function escape(e){if(e.key==='Escape')setMenu(false);}
    window.addEventListener('keydown',escape);return ()=>{clearInterval(tick);window.removeEventListener('keydown',escape);};
  },[useDemo]);
  return <>{menu&&<button className="menu-shade" aria-label="Закрыть меню" onClick={()=>setMenu(false)}/>}
  <div className="shell" data-role={role()}><header>
  <aside className={'sidebar'+(menu?' open':'')} id="sidebar"><Brand/><div className="workspace">Рабочее пространство</div>
  <nav aria-label="Рабочие разделы">{accessible.filter(([k])=>!inspector||k!=='archive').map(([k,label])=><a key={k} href={'#'+k} onClick={()=>setMenu(false)} aria-current={k===(key==='problem'?'home':key)?'page':undefined}><Icon name={k}/><span>{label}</span></a>)}</nav>
  <footer>Калининградская область</footer></aside>
  <button id="menu" aria-label="Меню разделов" aria-expanded={menu} aria-controls="sidebar" onClick={()=>setMenu(!menu)}><Icon name="menu"/></button>
    <div className="header-tools">
      {inspector?<div className="source-switch" role="group" aria-label="Источник данных">
        <button type="button" aria-pressed={!useDemo} onClick={()=>switchSource(false)}>Реестр</button>
        <button type="button" aria-pressed={useDemo} onClick={()=>switchSource(true)}>Демо</button>
      </div>:<span className="demo">Данные для демо</span>}
      {theme}{useDemo&&<Notifications cases={cases}/>}<AccountMark inspector={inspector}/><button className="logout" onClick={logout}>Выйти</button>
    </div>
  </header>
  <main><div id="view">{unavailable?<section><h1>{page && !id && !p?'Карточек пока нет':'Страница недоступна'}</h1><a href={'#'+(inspector&&!useDemo?'home':inspector?'supervision':'problems')}>{!useDemo?'На главную':'К списку проблем'} <Icon name="arrow"/></a></section>:<SectionIcon.Provider value={key==='problem'?'houses':key}><Screen initialSlide={requestedRoute==='deadlines'?1:0} key={key+'/'+requestedRoute+'/'+(id||'')+'/'+initialStatus+'/'+useDemo} demo={useDemo} p={p} initialStatus={initialStatus}/></SectionIcon.Provider>}</div></main></div></>;
}
function App(){
  const [live,setLive]=useState(null);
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
  if(live)return <LiveCases session={live} theme={theme} logout={()=>setLive(null)}/>;
  if(!signed)return <Login theme={theme} onLive={setLive} onLogin={login=>{sessionStorage.setItem(sessionKey,login);setSigned(true);}}/>;
  return <Workspace theme={theme} logout={()=>{sessionStorage.removeItem(sessionKey);location.hash='';setSigned(false);document.title='Вход · Умное ЖКХ';}}/>;
}
createRoot(document.getElementById('root')).render(<App/>);
