import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Heading, Panel} from './ui.jsx';
import {DISTRICTS} from './mrk/territories.js';
import './systemic.css';

// Vite: set VITE_SYSTEMIC_API_URL to the full backend /api prefix if needed.
const API = (import.meta.env.VITE_SYSTEMIC_API_URL || (import.meta.env.DEV ? 'http://94.232.42.161:8000/api' : '/api')).replace(/\/+$/, '');
const RISK = {high:'Высокий', warning:'Предупреждение', low:'Низкий'};
const STATUS = {unknown:'Нет данных о сроке', active:'Открыто', overdue:'Просрочен ответ', closed:'Закрыто'};
const PAGE_SIZE = 15;
const MAP_COLORS = {high:'#c73737', warning:'#d99116', low:'#347c8d'};
const num = n => n == null ? '—' : Number(n).toLocaleString('ru-RU', {maximumFractionDigits:2});
const day = d => d ? String(d).slice(0,10).split('-').reverse().join('.') : '—';
const norm = v => String(v ?? '').trim().toLocaleLowerCase('ru-RU').replaceAll('ё','е');
const fullAddress = h => [municipalityLabel(h.municipality),h.address].filter(Boolean).join(', ');

async function getJSON(path, token, signal, method='GET') {
  const headers = token ? {Authorization:`Bearer ${token}`} : {};
  const response = await fetch(API+path, {method, headers, signal, cache:'no-store'});
  let body;
  try { body = await response.json(); } catch { body = null; }
  if (!response.ok) {
    const detail = typeof body?.detail === 'string' ? body.detail : '';
    const messages = {401:'Требуется токен доступа к аналитике.', 403:'Доступ закрыт. Проверьте настройки доступа и разрешение на показ адресов.', 409:'Анализ ещё не выполнен. Запустите python -m app.systemic на сервере.', 503:'База аналитики недоступна. Проверьте миграцию и настройки MySQL.'};
    const isMap=path.includes('/map/config')||path.endsWith('/geocode');
    const error = new Error(isMap&&detail ? detail : [messages[response.status] || `Ошибка HTTP ${response.status}`, detail].filter(Boolean).join(' '));
    error.status = response.status;
    throw error;
  }
  if (!body) throw new Error('Сервер вернул пустой ответ. Проверьте адрес API.');
  return body;
}

function RiskLabel({value}) {
  return <span className={'systemic-risk systemic-risk-'+value}>{RISK[value] || '—'}</span>;
}

function TrendLabel({item}) {
  if (!item) return '—';
  if (item.new_signal) return <span className="systemic-trend">Новый всплеск</span>;
  if (item.spike) return <span className="systemic-trend">×{num(item.growth_ratio)}</span>;
  if (item.previous_weekly_average == null) return <span title="Недостаточно исторических данных">—</span>;
  return item.growth_ratio == null ? '—' : `×${num(item.growth_ratio)}`;
}

function Pager({page,total,size,onChange}) {
  const pages = Math.max(1,Math.ceil(total/size));
  const current = Math.min(page,pages);
  return <div className="systemic-pager">
    <button type="button" className="secondary" disabled={current<=1} onClick={()=>onChange(current-1)}>Назад</button>
    <small>Страница {current} из {pages} · записей: {total}</small>
    <button type="button" className="secondary" disabled={current>=pages} onClick={()=>onChange(current+1)}>Далее</button>
  </div>;
}

// Both keys are configured on the backend. Only the public JS key is sent to the browser.
// HTTP geocoding runs on FastAPI; results live in memory for the map only.
const REGION_BOUNDS = [[54.2, 19.5], [55.35, 22.95]];
const REGION_CENTER = [54.71, 20.51];
const MAX_LOOKUPS = 100;
const districtCode = m => /^27\d{6}(?:\d{3})?$/.test(String(m||'')) ? String(m).slice(0,8) : '';
function municipalityLabel(m) {
  const code=districtCode(m), stem=DISTRICTS[code];
  return stem ? (code==='27701000'?stem:stem+' округ / район') : String(m||'');
}
function validPosition(pos){return Array.isArray(pos)&&pos.length===2&&pos.every(Number.isFinite)&&pos[0]>=REGION_BOUNDS[0][0]&&pos[0]<=REGION_BOUNDS[1][0]&&pos[1]>=REGION_BOUNDS[0][1]&&pos[1]<=REGION_BOUNDS[1][1];}
function existingPosition(h){
  if(h.latitude==null||h.longitude==null||h.latitude===''||h.longitude==='') return null;
  const pos=[Number(h.latitude),Number(h.longitude)];
  return validPosition(pos)?{pos,provisional:false}:null;
}
const cacheKey=h=>JSON.stringify([h.building_key,h.municipality,h.address]);
// Page-memory cache only. No localStorage, no MySQL writes, no persistent Yandex data.
const geoCache=new Map();
let mapLoadPromise=null;
function loadYandex(mapKey){
  if(!mapKey) return Promise.reject(new Error('Укажите YANDEX_MAP_KEY в .env бэкенда.'));
  if(mapLoadPromise) return mapLoadPromise;
  mapLoadPromise=new Promise((resolve,reject)=>{
    let ownedScript=null,done=false;
    const finish=(error,api)=>{if(done)return;done=true;clearTimeout(timer);if(error){ownedScript?.remove();reject(error);}else resolve(api);};
    const ready=()=>{
      const api=window.ymaps;
      if(!api?.ready){finish(new Error('JavaScript API Яндекс Карт не загружен.'));return;}
      try{api.ready(()=>{if(!api.Map||!api.Placemark||!api.templateLayoutFactory)finish(new Error('API карты недоступен. Проверьте ключ.'));else finish(null,api);},()=>finish(new Error('Яндекс Карты отклонили инициализацию. Проверьте ключ.')));}catch{finish(new Error('Ошибка инициализации Яндекс Карт.'));}
    };
    const timer=setTimeout(()=>finish(new Error('Не удалось загрузить Яндекс Карты. Проверьте интернет, ключ и HTTP Referer.')),25000);
    if(window.ymaps?.ready){ready();return;}
    ownedScript=document.createElement('script');
    ownedScript.src='https://api-maps.yandex.ru/2.1/?'+new URLSearchParams({apikey:mapKey,lang:'ru_RU',coordorder:'latlong'});
    ownedScript.async=true;ownedScript.onload=ready;ownedScript.onerror=()=>finish(new Error('Не удалось загрузить JavaScript API Яндекс Карт.'));
    document.head.appendChild(ownedScript);
  }).catch(error=>{mapLoadPromise=null;throw error;});
  return mapLoadPromise;
}
async function lookupYandex(buildingKey,token,signal){
  const data=await getJSON(`/systemic/houses/${encodeURIComponent(buildingKey)}/geocode`,token,signal,'POST');
  if(data.result===null)return null;
  if(!validPosition(data.result?.pos)||typeof data.result.provisional!=='boolean')
    throw new Error('Сервер вернул некорректные координаты.');
  return data.result;
}
const escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
function HouseMap({houses,onSelect,token}) {
  const el=useRef(null),mapRef=useRef(null),apiRef=useRef(null),jobRef=useRef(null);
  const [ready,setReady]=useState(false),[mapError,setMapError]=useState(''),[loadAttempt,setLoadAttempt]=useState(0);
  const [cacheVersion,setCacheVersion]=useState(0),[running,setRunning]=useState(false),[lookupError,setLookupError]=useState(''),[progress,setProgress]=useState(null),[showProvisional,setShowProvisional]=useState(false);
  const items=useMemo(()=>houses.map(h=>({h,key:cacheKey(h),existing:existingPosition(h),eligible:!!h.address&&/^[0-9a-f]{64}$/.test(h.building_key||'')})),[houses]);
  const results=useMemo(()=>items.map(i=>({...i,result:i.existing||geoCache.get(i.key)?.result||null,attempted:geoCache.has(i.key)})),[items,cacheVersion]);
  const pending=results.filter(i=>!i.existing&&!i.attempted&&i.eligible);
  const provisional=results.filter(i=>i.result?.provisional).length;
  const confirmed=results.filter(i=>i.result&&!i.result.provisional).length;
  const points=useMemo(()=>results.filter(i=>i.result&&(!i.result.provisional||showProvisional)),[results,showProvisional]);
  useEffect(()=>{
    let dead=false,instance=null,observer=null;
    const ctrl=new AbortController();
    setReady(false);setMapError('');
    getJSON('/systemic/map/config',token,ctrl.signal).then(config=>{
      if(dead)return null;
      return loadYandex(config.map_key);
    }).then(api=>{
      if(dead||!api||!el.current)return;
      instance=new api.Map(el.current,{center:REGION_CENTER,zoom:9,controls:['zoomControl','fullscreenControl']});
      instance.behaviors.disable('scrollZoom');
      apiRef.current=api;mapRef.current=instance;
      if(typeof ResizeObserver!=='undefined'){observer=new ResizeObserver(()=>instance?.container.fitToViewport());observer.observe(el.current);}
      setReady(true);
    }).catch(e=>{if(!dead)setMapError(e.message||'Ошибка загрузки карты.');});
    return()=>{dead=true;ctrl.abort();observer?.disconnect();if(instance)instance.destroy();if(mapRef.current===instance){mapRef.current=null;apiRef.current=null;}};
  },[loadAttempt,token]);
  useEffect(()=>()=>{jobRef.current?.abort();jobRef.current=null;},[]);
  useEffect(()=>{
    const map=mapRef.current,api=apiRef.current;
    if(!ready||!map||!api)return;
    map.geoObjects.removeAll();
    for(const {h,result} of points){
      const count=Math.max(0,Number(h.recent_count)||0,Number(h.active_count)||0);
      const risk=h.map_risk||h.risk;
      const color=MAP_COLORS[risk]||MAP_COLORS.low;
      const radius=Math.min(19,8+Math.sqrt(count)*2.5),size=radius*2;
      const hint=`${fullAddress(h)} · за 7 дней: ${num(h.recent_count)} · открыто: ${num(h.active_count)} · просрочено: ${num(h.overdue_count)}${result.provisional?' · населённый пункт требует проверки':''}`;
      const border=result.provisional?'2px dashed #fff':'2px solid #fff';
      // All interpolated values in the layout are fixed colors or finite numbers.
      const layout=api.templateLayoutFactory.createClass(`<div style="position:absolute;left:${-radius}px;top:${-radius}px;width:${size}px;height:${size}px;box-sizing:border-box;border:${border};border-radius:50%;background:${color};color:white;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 5px #0005;font:600 11px sans-serif;opacity:${result.provisional ? .65 : .9}">${Math.min(999,count)}</div>`);
      const marker=new api.Placemark(result.pos,{hintContent:escapeHTML(hint)},{iconLayout:layout,iconShape:{type:'Circle',coordinates:[0,0],radius},openBalloonOnClick:false,hideIconOnBalloonOpen:false});
      marker.events.add('click',()=>onSelect(h));
      map.geoObjects.add(marker);
    }
    if(!running&&points.length){
      if(points.length===1)map.setCenter(points[0].result.pos,15);
      else{const bounds=map.geoObjects.getBounds();if(bounds)map.setBounds(bounds,{checkZoomRange:true,zoomMargin:35}).then(()=>{if(mapRef.current===map&&map.getZoom()>16)map.setZoom(16);},()=>{});}
    }
  },[ready,points,onSelect,running]);
  async function findHouses(){
    if(jobRef.current||!ready||!pending.length)return;
    const ctrl=new AbortController();jobRef.current=ctrl;
    // One explicit user action, no automatic bulk requests on filtering or reload.
    const batch=pending.slice(0,MAX_LOOKUPS);
    setRunning(true);setLookupError('');setProgress({done:0,total:batch.length});
    try{
      let done=0;
      for(const i of batch){
        if(ctrl.signal.aborted)break;
        if(!geoCache.has(i.key)){
          const result=await lookupYandex(i.h.building_key,token,ctrl.signal);
          if(ctrl.signal.aborted)break;
          geoCache.set(i.key,{result});
        }
        done++;setCacheVersion(n=>n+1);setProgress({done,total:batch.length});
      }
    }catch(e){if(!ctrl.signal.aborted)setLookupError(e.message||'Геокодирование остановлено.');}
    finally{if(jobRef.current===ctrl){jobRef.current=null;setRunning(false);}}
  }
  return <>
    <>
      <div ref={el} hidden={!!mapError} className="systemic-map" aria-label="Яндекс Карта домов с жалобами" style={{minHeight:320}}/>
      {!ready&&!mapError&&<p role="status" className="systemic-note">Загрузка Яндекс Карт…</p>}
      {mapError&&<><iframe className="systemic-map" title="Карта Калининградской области" src="https://www.openstreetmap.org/export/embed.html?bbox=19.5%2C54.2%2C22.95%2C55.35&amp;layer=mapnik" style={{border:0}}/><p role="alert" className="systemic-error">{mapError}</p><button type="button" className="secondary" onClick={()=>setLoadAttempt(n=>n+1)}>Повторить загрузку карты</button><small className="systemic-note">Резервная подложка OpenStreetMap не отображает метки домов. Статистика ниже загружается независимо от карты.</small></>}
      {ready&&houses.length>0&&<div className="systemic-controls">
        <button type="button" className="secondary" disabled={running||!pending.length} onClick={findHouses}>{running?'Поиск адресов…':pending.length?`Найти дома на карте (${Math.min(MAX_LOOKUPS,pending.length)})`:'Нет новых адресов для поиска'}</button>
        {running&&<button type="button" className="secondary" onClick={()=>jobRef.current?.abort()}>Остановить поиск</button>}
        {!!provisional&&<label style={{display:'flex',alignItems:'center',gap:6}}><input type="checkbox" checked={showProvisional} onChange={e=>setShowProvisional(e.target.checked)}/> Показать непроверенные населённые пункты ({provisional})</label>}
      </div>}
      {progress&&<p role="status" className="systemic-note">Проверено адресов: {progress.done} из {progress.total}.</p>}
      {lookupError&&<p className="systemic-error" role="alert">{lookupError}</p>}
    </>
    {houses.length>0&&<div className="systemic-legend"><span><i style={{background:MAP_COLORS.high}}/> Высокий риск или просрочка ответа</span><span><i style={{background:MAP_COLORS.warning}}/> Предупреждение или от 3 открытых жалоб</span><span><i style={{background:MAP_COLORS.low}}/> Остальные дома</span></div>}
    {houses.length>0&&<small className="systemic-note">Показано на карте: {ready?points.length:0} из {houses.length}. Подтверждённые адресные совпадения: {confirmed}; требуют проверки населённого пункта: {provisional}; без совпадения или ещё не проверены: {houses.length-confirmed-provisional}. Размер маркера зависит от числа жалоб. Дома без координат остаются в таблице ниже.</small>}

  </>;
}

function HouseDetails({house,asOf,token,refreshKey,onClose}) {
  const [page,setPage]=useState(1),[data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  useEffect(()=>{
    const ctrl=new AbortController();
    setLoading(true);setError('');setData(null);
    const q=new URLSearchParams({as_of:asOf,page:String(page),page_size:'25'});
    getJSON(`/systemic/houses/${encodeURIComponent(house.building_key)}/appeals?${q}`,token,ctrl.signal)
      .then(x=>{if(!ctrl.signal.aborted){setData(x);setLoading(false);}})
      .catch(e=>{if(!ctrl.signal.aborted){setError(e.message);setLoading(false);}});
    return ()=>ctrl.abort();
  },[house.building_key,asOf,token,page,refreshKey]);
  return <Panel title={fullAddress(house)} sub="Обоснование сигнала: исходные обращения и типы неисправностей.">
    <div className="systemic-detail-head"><RiskLabel value={house.risk}/><span>За 7 дней: <b>{house.recent_count}</b></span><span>Открыто (известно): <b>{num(house.active_count)}</b></span><span>Просрочено (известно): <b>{num(house.overdue_count)}</b></span><button type="button" className="secondary" onClick={onClose}>Закрыть</button></div>
    {house.company&&<p>Управляющая компания: <b>{house.company}</b></p>}
    {(house.categories||[]).length>0&&<div className="systemic-table-wrap"><table className="systemic-table"><thead><tr><th>Тип проблемы</th><th>За 7 дней</th><th>Среднее за неделю ранее</th><th>Рост</th><th>Риск</th></tr></thead><tbody>
      {(house.categories||[]).map(c=><tr key={c.code}><td>{c.label}</td><td>{c.recent_count}</td><td>{num(c.previous_weekly_average)}</td><td><TrendLabel item={c}/></td><td><RiskLabel value={c.risk}/></td></tr>)}
    </tbody></table></div>}
    {loading&&<p role="status">Загрузка обращений…</p>}
    {error&&<p role="alert" className="systemic-error">{error}</p>}
    {data&&<>
      <h3 className="systemic-subtitle">Обращения за расчётные 35 дней и более ранние открытые заявки</h3>
      <div className="systemic-table-wrap"><table className="systemic-table"><thead><tr><th>№</th><th>Дата</th><th>Тип / содержание</th><th>Статус</th></tr></thead><tbody>
        {data.appeals.map(a=><tr key={a.appeal_id}><td>{a.appeal_id}</td><td>{day(a.appeal_day)}{a.period==='recent'&&<small className="systemic-note">Текущая неделя</small>}</td><td>{a.categories.join('; ')||'Тип не определён'}{a.subject&&<small className="systemic-note">{a.subject}</small>}{a.description&&<small className="systemic-note systemic-description">{a.description}</small>}</td><td>{STATUS[a.status]||'—'}</td></tr>)}
      </tbody></table>{!data.appeals.length&&<p className="systemic-empty">Обращения не найдены.</p>}</div>
      {!data.text_enabled&&<small className="systemic-note">Текст обращений отключён настройкой сервера; номера, даты и классификация доступны.</small>}
      <Pager page={page} total={data.total_count} size={data.page_size} onChange={setPage}/>
    </>}
  </Panel>;
}

export function SystemicStatistics(){
  const [data,setData]=useState(null),[error,setError]=useState(null),[loading,setLoading]=useState(true);
  const [asOf,setAsOf]=useState(''),[refreshKey,setRefreshKey]=useState(0),[token,setToken]=useState(''),[draftToken,setDraftToken]=useState('');
  const [query,setQuery]=useState(''),[risk,setRisk]=useState(''),[municipality,setMunicipality]=useState(''),[category,setCategory]=useState('');
  const [companyQuery,setCompanyQuery]=useState(''),[companyPage,setCompanyPage]=useState(1),[page,setPage]=useState(1),[selected,setSelected]=useState(null);
  const detailRef=useRef(null);
  useEffect(()=>{
    const ctrl=new AbortController();
    setLoading(true);setError(null);setSelected(null);setPage(1);setCompanyPage(1);
    const suffix=asOf?`?${new URLSearchParams({as_of:asOf})}`:'';
    getJSON('/systemic/overview'+suffix,token,ctrl.signal)
      .then(x=>{
        if(ctrl.signal.aborted)return;
        if(!Array.isArray(x.houses)||!x.summary||typeof x.summary!=='object')throw new Error('Сервер вернул неполную сводку аналитики.');
        setData(x);setLoading(false);
      })
      .catch(e=>{if(!ctrl.signal.aborted){
        if(e.status===401||e.status===403)setData(null);
        setError(e);setLoading(false);
      }});
    return ()=>ctrl.abort();
  },[asOf,refreshKey,token]);
  const municipalities=useMemo(()=>[...new Set((data?.houses||[]).map(h=>String(h.municipality??'')))].filter(Boolean).sort((a,b)=>a.localeCompare(b,'ru')),[data]);
  const categories=useMemo(()=>[...new Map((data?.houses||[]).flatMap(h=>(h.categories||[]).map(c=>[c.code,c.label])))].sort((a,b)=>a[1].localeCompare(b[1],'ru')),[data]);
  const houses=useMemo(()=> (data?.houses||[]).filter(h=> (!query||norm(fullAddress(h)+' '+(h.company||'')).includes(norm(query))) && (!risk||h.risk===risk) && (!municipality||String(h.municipality??'')===municipality) && (!category||(h.categories||[]).some(c=>c.code===category))),[data,query,risk,municipality,category]);
  const companies=useMemo(()=> (data?.companies||[]).filter(c=>!companyQuery||norm(c.company).includes(norm(companyQuery))),[data,companyQuery]);
  const selectHouse=useCallback(h=>{setSelected(h.building_key);},[]);
  const selectedHouse=data?.houses.find(h=>h.building_key===selected);
  useEffect(()=>{if(selectedHouse) detailRef.current?.scrollIntoView({behavior:'smooth',block:'start'});},[selected]);
  const onFilter=setter=>e=>{setter(e.target.value);setPage(1);};
  const reset=()=>{setQuery('');setRisk('');setMunicipality('');setCategory('');setPage(1);};
  const changeDate=value=>{if(value!==asOf)setData(null);else setRefreshKey(n=>n+1);setAsOf(value);setQuery('');setRisk('');setMunicipality('');setCategory('');setCompanyQuery('');};
  const currentPage=Math.min(page,Math.max(1,Math.ceil(houses.length/PAGE_SIZE)));
  const currentCompanyPage=Math.min(companyPage,Math.max(1,Math.ceil(companies.length/PAGE_SIZE)));
  const summary=data?.summary;
  return <div className="systemic-root">
    <Heading title="Системные проблемы ЖКХ" sub="Раннее выявление повторяющихся неисправностей по обращениям из MySQL."/>
    <Panel title="Карта проблемных домов" sub="Нажмите на точку, чтобы увидеть исходные обращения."><HouseMap houses={houses} onSelect={selectHouse} token={token}/></Panel>
    <h2 className="systemic-subtitle">Статистика системных проблем</h2>
    <Panel title="Период анализа" sub="Скользящее окно 7 календарных дней, сравнение с предыдущими 28 днями.">
      <div className="systemic-controls"><label>Дата среза <input type="date" value={asOf||data?.as_of||''} min="1900-01-01" max={data?.snapshot?.today||undefined} onChange={e=>changeDate(e.target.value)}/></label>
      {data?.snapshot?.today&&<button type="button" className="secondary" onClick={()=>changeDate(data.snapshot.today)}>Сегодня</button>}
      <button type="button" className="secondary" onClick={()=>changeDate('')}>Последняя дата в базе</button>
      <button type="button" className="secondary" disabled={loading} onClick={()=>setRefreshKey(n=>n+1)}>Обновить сводку</button></div>
      {data&&<><p className="systemic-note">Текущий период: {day(data.recent_start)} — {day(data.as_of)}. База сравнения: {day(data.baseline_start)} — {day(data.baseline_end)}.</p>
      <small className="systemic-note">{data.snapshot?.refreshed_at&&<>Последний расчёт: {new Date(data.snapshot.refreshed_at).toLocaleString('ru-RU',{timeZone:'Europe/Kaliningrad'})} (Калининград) · {data.snapshot.classifier} · {num(data.snapshot.source_count)} записей. </>}Кнопка перечитывает сохранённый результат, не запускает GigaChat.</small>
      {data.snapshot?.today&&data.as_of!==data.snapshot.today&&<p className="systemic-note">Выбран исторический срез, а не текущая оперативная обстановка.</p>}
      {data.baseline_available===false&&<p className="systemic-alert">Недостаточно истории для полноценного сравнения за 28 дней. Рост не рассчитывается, но повторяющиеся жалобы учитываются.</p>}</>}
    </Panel>
    {loading&&<Panel title="Загрузка аналитики"><p role="status">Получаем данные из MySQL…</p></Panel>}
    {error&&<Panel title="Не удалось загрузить данные"><p role="alert" className="systemic-error">{error.message}</p>
      {data&&<p className="systemic-alert">Показана последняя успешно загруженная сводка за {day(data.as_of)}. Обновить данные не удалось.</p>}
      {!error.status&&<p className="systemic-note">Проверьте доступность API: {API}/systemic/overview. Ошибка загрузки карты не блокирует аналитику.</p>}
      {(error.status===401||error.status===403)&&<form className="systemic-controls" onSubmit={e=>{e.preventDefault();if(draftToken.trim()===token)setRefreshKey(n=>n+1);else {setData(null);setToken(draftToken.trim());}setDraftToken('');}}><label>Токен чтения <input type="password" autoComplete="off" value={draftToken} onChange={e=>setDraftToken(e.target.value)}/></label><button type="submit" className="secondary">Подключиться</button></form>}
      <button type="button" className="secondary" onClick={()=>setRefreshKey(n=>n+1)}>Повторить запрос</button>
    </Panel>}
    {data&&<>
      <div className="systemic-kpis" aria-label="Сводные показатели по всем домам">
        {[['Жалоб за 7 дней',summary.recent_appeals],['Дома в сводке',summary.houses],['Высокий риск',summary.systemic_houses],['Ранние предупреждения',summary.warning_houses],['УК с сигналами',summary.company_signals]].map(([label,value])=><div key={label} className="systemic-kpi"><span>{label}</span><strong>{num(value)}</strong></div>)}
      </div>
      <Panel title="Фильтры домов" className="compact-filters"><div className="systemic-controls">
        <label>Адрес или УК <input type="search" placeholder="Улица, дом, название УК" value={query} onChange={onFilter(setQuery)}/></label>
        <label>Муниципалитет <select value={municipality} onChange={onFilter(setMunicipality)}><option value="">Все</option>{municipalities.map(m=><option key={m} value={m}>{municipalityLabel(m)}</option>)}</select></label>
        <label>Риск <select value={risk} onChange={onFilter(setRisk)}><option value="">Все уровни</option>{Object.entries(RISK).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
        <label>Тип неисправности <select value={category} onChange={onFilter(setCategory)}><option value="">Все типы</option>{categories.map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
        <button type="button" className="secondary" onClick={reset}>Сбросить</button>
      </div></Panel>
      <Panel title="Дома с системными проблемами" sub="Высокий риск: от 5 однотипных жалоб за 7 дней. Предупреждение: от 3 однотипных жалоб или от 3 обращений при росте общего числа вдвое (если есть история).">
        <div className="systemic-table-wrap"><table className="systemic-table"><thead><tr><th>Адрес / УК</th><th>Основной тип</th><th>Всего за 7 дн.</th><th>Однотипных</th><th>Рост типа</th><th>Открыто*</th><th>Просрочено*</th><th>Риск</th></tr></thead><tbody>
          {houses.slice((currentPage-1)*PAGE_SIZE,currentPage*PAGE_SIZE).map(h=>{const c=(category?(h.categories||[]).find(x=>x.code===category):h.categories?.[0]);return <tr key={h.building_key}><td><button type="button" className="systemic-link" onClick={()=>selectHouse(h)}>{fullAddress(h)}</button><small className="systemic-note">{h.company||'УК не сопоставлена'}</small></td><td>{c?.label||'Не классифицировано'}{h.spike&&<small className="systemic-trend">Общий всплеск</small>}</td><td>{h.recent_count}</td><td>{c?.recent_count??'—'}</td><td><TrendLabel item={c}/></td><td>{num(h.active_count)}</td><td>{num(h.overdue_count)}</td><td><RiskLabel value={h.risk}/></td></tr>;})}
        </tbody></table>{!houses.length&&<p className="systemic-empty">По выбранным фильтрам домов нет.</p>}</div>
        <small className="systemic-note">* Только подтверждённые статусы из рабочего процесса. «—» означает отсутствие сведений. Риск — основание для проверки, а не подтверждённое нарушение. Показаны также дома без высокого риска.</small>
        <Pager page={currentPage} total={houses.length} size={PAGE_SIZE} onChange={setPage}/>
      </Panel>
      {selectedHouse&&<div ref={detailRef} className="systemic-detail"><HouseDetails key={`${selectedHouse.building_key}:${data.as_of}`} house={selectedHouse} asOf={data.as_of} token={token} refreshKey={refreshKey} onClose={()=>setSelected(null)}/></div>}
      <Panel title="Системные сигналы по управляющим компаниям" sub="Один тип неисправности минимум в двух домах одной УК. Сравнение числа жалоб за 7 дней со средним за предыдущие 28 дней.">
        <div className="systemic-controls"><label>Поиск УК <input type="search" value={companyQuery} onChange={e=>{setCompanyQuery(e.target.value);setCompanyPage(1);}}/></label></div>
        {!companies.length?<p className="systemic-empty">{!Array.isArray(data.companies)?'Сервер не предоставил сведения об УК.':data.companies.length?'По запросу ничего не найдено.':'Нет подтверждённого соответствия домов и УК. Заполните справочник systemic_buildings.'}</p>:<div className="systemic-table-wrap"><table className="systemic-table"><thead><tr><th>Управляющая компания</th><th>Тип проблемы / дома</th><th>Однотипных за 7 дн.</th><th>Среднее ранее</th><th>Рост</th><th>Риск</th></tr></thead><tbody>
          {companies.slice((currentCompanyPage-1)*PAGE_SIZE,currentCompanyPage*PAGE_SIZE).map(c=><React.Fragment key={c.company}>
            <tr className="systemic-company"><td><b>{c.company}</b><small className="systemic-note">Всего жалоб за 7 дней: {c.recent_count}; домов: {c.affected_houses}</small></td><td>{c.categories?.[0]?.label||'Тип не определён'}<small className="systemic-note">{c.categories?.[0]?`${c.categories?.[0].affected_houses} дом(ов)`:'—'}</small></td><td>{c.categories?.[0]?.recent_count??'—'}</td><td>{num(c.categories?.[0]?.previous_weekly_average)}</td><td><TrendLabel item={c.categories?.[0]}/></td><td><RiskLabel value={c.risk}/></td></tr>
            {(c.categories||[]).length>1&&<tr><td colSpan={6}><details><summary>Другие типы проблем ({(c.categories||[]).length-1})</summary><div className="systemic-other-types">{(c.categories||[]).slice(1).map(t=><div key={t.code}><span>{t.label} · {t.recent_count} жалоб · {t.affected_houses} дом(ов) · ранее {num(t.previous_weekly_average)} · <TrendLabel item={t}/></span><RiskLabel value={t.risk}/></div>)}</div></details></td></tr>}
          </React.Fragment>)}
        </tbody></table></div>}
        <Pager page={currentCompanyPage} total={companies.length} size={PAGE_SIZE} onChange={setCompanyPage}/>
        <small className="systemic-note">Сигнал указывает на повторяемость и рост, не доказывает вину УК. Используется актуальный справочник соответствий домов и УК; исторические смены УК не учитываются.</small>
      </Panel>
      <Panel title="Качество исходных данных"><div className="systemic-data-quality">
        <span>Без надёжного адреса за 7 дней: <b>{num(summary.missing_address_recent)}</b></span><span>Без определённого типа за 7 дней: <b>{num(summary.unclassified_recent)}</b></span><span>Без сопоставления с УК за 7 дней: <b>{num(summary.without_company_recent)}</b></span><span>Без сведений о статусе среди жалоб по домам за 7 дней: <b>{num(summary.workflow_unknown_recent)}</b></span><span>Без даты в снимке: <b>{num(data.snapshot?.missing_date_count)}</b></span><span>Будущие даты (исключены): <b>{num(data.snapshot?.future_date_count)}</b></span>
      </div><small className="systemic-note">Одна жалоба может содержать несколько неисправностей. В общем числе она учитывается один раз. Количество жалоб не равно количеству уникальных жителей. Адреса и категории, которые не удалось определить, не создают искусственные кластеры.</small></Panel>
    </>}
  </div>;
}
