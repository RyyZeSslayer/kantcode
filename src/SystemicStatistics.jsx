import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import './systemic.css';

// Vite: set VITE_SYSTEMIC_API_URL to the full backend /api prefix if needed.
const API = (import.meta.env.VITE_SYSTEMIC_API_URL || (import.meta.env.DEV ? 'http://94.232.42.161:8000/api' : '/api')).replace(/\/+$/, '');
const MAP_COLORS = {high:'#c73737', warning:'#d99116', low:'#347c8d'};
const num = n => n == null ? '—' : Number(n).toLocaleString('ru-RU', {maximumFractionDigits:2});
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

// Both keys are configured on the backend. Only the public JS key is sent to the browser.
// HTTP geocoding runs on FastAPI; results live in memory for the map only.
const REGION_BOUNDS = [[54.2, 19.5], [55.35, 22.95]];
const REGION_CENTER = [54.71, 20.51];
const MAX_LOOKUPS = 100;
const DISTRICTS = {
  '27503000':'Багратионовский','27506000':'Гвардейский','27507000':'Гурьевский',
  '27510000':'Зеленоградский','27513000':'Краснознаменский','27514000':'Неманский',
  '27515000':'Нестеровский','27516000':'Озёрский','27518000':'Полесский',
  '27519000':'Правдинский','27527000':'Славский','27539000':'Черняховский',
  '27701000':'Калининград','27705000':'Балтийский','27709000':'Гусевский',
  '27711000':'Ладушкинский','27712000':'Мамоновский','27717000':'Пионерский',
  '27725000':'Светловский','27730000':'Советский','27734000':'Светлогорский',
  '27740000':'Янтарный'
};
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
      {mapError&&<><iframe className="systemic-map" title="Карта Калининградской области" src="https://www.openstreetmap.org/export/embed.html?bbox=19.5%2C54.2%2C22.95%2C55.35&amp;layer=mapnik" style={{border:0}}/><p role="alert" className="systemic-error">{mapError}</p><button type="button" className="secondary" onClick={()=>setLoadAttempt(n=>n+1)}>Повторить загрузку карты</button></>}
      {ready&&houses.length>0&&<div className="systemic-controls">
        <button type="button" className="secondary" disabled={running||!pending.length} onClick={findHouses}>{running?'Поиск адресов…':pending.length?`Найти дома на карте (${Math.min(MAX_LOOKUPS,pending.length)})`:'Нет новых адресов для поиска'}</button>
        {running&&<button type="button" className="secondary" onClick={()=>jobRef.current?.abort()}>Остановить поиск</button>}
        {!!provisional&&<label style={{display:'flex',alignItems:'center',gap:6}}><input type="checkbox" checked={showProvisional} onChange={e=>setShowProvisional(e.target.checked)}/> Показать непроверенные населённые пункты ({provisional})</label>}
      </div>}
      {progress&&<p role="status" className="systemic-note">Проверено адресов: {progress.done} из {progress.total}.</p>}
      {lookupError&&<p className="systemic-error" role="alert">{lookupError}</p>}
    </>
    {houses.length>0&&<div className="systemic-legend"><span><i style={{background:MAP_COLORS.high}}/> Высокий риск или просрочка ответа</span><span><i style={{background:MAP_COLORS.warning}}/> Предупреждение или от 3 открытых жалоб</span><span><i style={{background:MAP_COLORS.low}}/> Остальные дома</span></div>}
    {houses.length>0&&<small className="systemic-note">Показано на карте: {points.length} из {houses.length}. Подтверждённые адресные совпадения: {confirmed}; требуют проверки населённого пункта: {provisional}; без совпадения или ещё не проверены: {houses.length-confirmed-provisional}. Размер маркера зависит от числа жалоб.</small>}

  </>;
}


export function SystemicStatistics(){
  const [houses,setHouses]=useState([]),[selected,setSelected]=useState(null);
  const [error,setError]=useState(null),[loading,setLoading]=useState(true);
  const [token,setToken]=useState(''),[draftToken,setDraftToken]=useState('');
  const [attempt,setAttempt]=useState(0);
  const selectHouse=useCallback(house=>setSelected(house),[]);
  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);setError(null);setSelected(null);setHouses([]);
    getJSON('/systemic/overview',token,controller.signal)
      .then(data=>{if(!controller.signal.aborted)setHouses(data.houses||[]);})
      .catch(error=>{if(!controller.signal.aborted)setError(error);})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[token,attempt]);
  return <section className="systemic-root">
    <h1>Карта Калининградской области</h1>
    <HouseMap houses={houses} onSelect={selectHouse} token={token}/>
    {loading&&<p role="status">Загружаем метки домов…</p>}
    {error&&<div>
      <p role="alert">Метки домов недоступны.</p>
      {(error.status===401||error.status===403)&&<form className="systemic-controls" onSubmit={event=>{
        event.preventDefault();setToken(draftToken.trim());setDraftToken('');setAttempt(n=>n+1);
      }}>
        <label>Токен чтения<input type="password" autoComplete="off" value={draftToken} onChange={event=>setDraftToken(event.target.value)} required/></label>
        <button className="secondary">Подключиться</button>
      </form>}
      <button type="button" className="secondary" onClick={()=>setAttempt(n=>n+1)}>Повторить загрузку меток</button>
    </div>}
    {selected&&<div>
      <h2>{fullAddress(selected)}</h2>
      <p>Жалоб за 7 дней · {num(selected.recent_count)}. Открыто · {num(selected.active_count)}. Просрочено · {num(selected.overdue_count)}.</p>
      <button type="button" className="secondary" onClick={()=>setSelected(null)}>Закрыть сведения о доме</button>
    </div>}
  </section>;
}
