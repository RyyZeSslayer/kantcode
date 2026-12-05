import React,{useEffect,useMemo,useRef,useState} from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {DISTRICTS} from './mrk/territories.js';
import {fetchAllAppeals,groupAppeals,makeCoordinateIndex,normAddress} from './appealsMapData.mjs';

const CENTER=[54.71,20.51];
const BOUNDS=[[54.2,19.5],[55.4,23.0]];
const COLORS={high:'#d44747',medium:'#db9b28',low:'#319487',unknown:'#9299a6'};
const LABELS={high:'70–100 · высокая важность',medium:'40–69 · средняя важность',low:'0–39 · низкая важность',unknown:'Без оценки'};
const COORDS_URL=import.meta.env.VITE_APPEALS_COORDS_URL||(import.meta.env.BASE_URL||'/')+'appeal-house-coordinates.json';
const TILE_URL=import.meta.env.VITE_OSM_TILE_URL||'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const num=v=>v==null?'—':Number(v).toLocaleString('ru-RU',{maximumFractionDigits:1});
const districtLabel=m=>DISTRICTS?.[String(m).slice(0,8)]||m;
const addressLabel=h=>[districtLabel(h.municipality),h.address].filter(Boolean).join(', ');
const dateLabel=d=>d?String(d).slice(0,10).split('-').reverse().join('.'):'—';
const PAGE_SIZE=15;
function Priority({score,level}){
  return <span style={{color:COLORS[level],fontWeight:650}}>{num(score)}</span>;
}
function Pager({page,total,onChange}){
  const pages=Math.max(1,Math.ceil(total/PAGE_SIZE)),current=Math.min(page,pages);
  return <div className="systemic-pager"><button className="secondary" type="button" disabled={current===1} onClick={()=>onChange(current-1)}>Назад</button><small>{current} / {pages} · {num(total)} записей</small><button className="secondary" type="button" disabled={current===pages} onClick={()=>onChange(current+1)}>Далее</button></div>;
}
function MapHouseDetails({house,onClose}){
  const [page,setPage]=useState(1);
  const current=Math.min(page,Math.max(1,Math.ceil(house.appeals.length/PAGE_SIZE)));
  return <div className="systemic-detail" style={{marginTop:16,padding:12,border:'1px solid currentColor',borderRadius:8}}>
    <div className="systemic-detail-head"><b>{addressLabel(house)}</b><button type="button" className="secondary" onClick={onClose}>Закрыть</button></div>
    <p>Жалоб: <b>{num(house.count)}</b> · Максимальная важность: <Priority score={house.maxScore} level={house.urgency}/> · Средняя: {num(house.meanScore)} · Оценено: {num(house.scored)}</p>
    {house.provisional&&<p className="systemic-alert">Адрес совпал с единственным объектом в муниципалитете OSM. Населённый пункт требует проверки.</p>}
    {!house.position&&<p className="systemic-note">Координаты не найдены; адрес не отображён на карте.</p>}
    <div className="systemic-table-wrap"><table className="systemic-table"><thead><tr><th>№ жалобы</th><th>Дата</th><th>Тема</th><th>Важность</th></tr></thead><tbody>
      {house.appeals.slice((current-1)*PAGE_SIZE,current*PAGE_SIZE).map(a=><tr key={a.id}><td>{a.id}</td><td>{dateLabel(a.date)}</td><td>{[a.subject,a.subsubject].filter(Boolean).join(' · ')||'Тема недоступна'}</td><td>{num(a.score)}</td></tr>)}
    </tbody></table></div><Pager page={current} total={house.appeals.length} onChange={setPage}/>
  </div>;
}

// The map obtains all complaints directly from /api/appeals. The offline catalog
// contains only verified building-level coordinates; it never contains scores.
export function AppealsMap({api}){
  const [rows,setRows]=useState(null),[coordinates,setCoordinates]=useState(new Map());
  const [progress,setProgress]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[coordError,setCoordError]=useState(''),[mapError,setMapError]=useState('');
  const [refresh,setRefresh]=useState(0),[query,setQuery]=useState(''),[level,setLevel]=useState(''),[showProvisional,setShowProvisional]=useState(true),[page,setPage]=useState(1),[selected,setSelected]=useState(null);
  const [catalogTime,setCatalogTime]=useState('');
  const el=useRef(null),mapRef=useRef(null),layersRef=useRef(null),markersRef=useRef(new Map()),detailsRef=useRef(null);
  useEffect(()=>{
    const ctrl=new AbortController();let alive=true;
    setError('');setCoordError('');setProgress(null);setLoading(true);
    // Failures are independent: missing coordinates do not hide complaints or statistics.
    fetchAllAppeals(api,ctrl.signal,p=>{if(alive)setProgress(p);}).then(data=>{if(alive){setRows(data);setLoading(false);}}).catch(e=>{if(alive&&!ctrl.signal.aborted){setError(e.message||'Ошибка загрузки жалоб');setLoading(false);}});
    fetch(COORDS_URL,{signal:ctrl.signal,cache:'no-cache'}).then(async r=>{
      if(!r.ok)throw new Error(`Справочник координат недоступен (HTTP ${r.status}).`);
      let body;try{body=await r.json();}catch{throw new Error('Справочник координат отсутствует или не является JSON.');}
      return {index:makeCoordinateIndex(body),generated_at:body.generated_at};
    }).then(data=>{if(alive){setCoordinates(data.index);setCatalogTime(data.generated_at||'');}}).catch(e=>{if(alive&&!ctrl.signal.aborted)setCoordError(e.message||'Не удалось загрузить координаты.');});
    return()=>{alive=false;ctrl.abort();};
  },[api,refresh]);
  useEffect(()=>{
    if(!el.current)return;
    let map,observer;
    try{
      map=L.map(el.current,{center:CENTER,zoom:9,minZoom:6,maxZoom:19,scrollWheelZoom:false,preferCanvas:true});
      const tiles=L.tileLayer(TILE_URL,{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a> · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener noreferrer">Сообщить об ошибке</a>'});
      tiles.on('tileerror',()=>setMapError('Часть подложки OSM не загрузилась. Список жалоб и координаты не потеряны.'));
      tiles.on('tileload',()=>setMapError(''));
      tiles.addTo(map);
      layersRef.current=L.layerGroup().addTo(map);mapRef.current=map;
      if(typeof ResizeObserver!=='undefined'){observer=new ResizeObserver(()=>map.invalidateSize());observer.observe(el.current);}
    }catch(e){setMapError('Не удалось создать карту Leaflet: '+e.message);}
    return()=>{observer?.disconnect();map?.remove();mapRef.current=null;layersRef.current=null;markersRef.current.clear();};
  },[]);
  const grouped=useMemo(()=>groupAppeals(rows||[],coordinates),[rows,coordinates]);
  const visible=useMemo(()=>grouped.houses.filter(h=>(!level||h.urgency===level)&&(!query||normAddress(addressLabel(h)+' '+h.aliases.join(' ')).includes(normAddress(query)))),[grouped,query,level]);
  const points=useMemo(()=>visible.filter(h=>h.position&&(!h.provisional||showProvisional)),[visible,showProvisional]);
  const current=Math.min(page,Math.max(1,Math.ceil(visible.length/PAGE_SIZE)));
  const selectedHouse=grouped.houses.find(h=>h.key===selected);
  function selectHouse(h){setSelected(h.key);}
  useEffect(()=>{if(selectedHouse)detailsRef.current?.scrollIntoView({behavior:'smooth',block:'nearest'});},[selected]);
  useEffect(()=>{
    const map=mapRef.current,layer=layersRef.current;if(!map||!layer)return;
    layer.clearLayers();markersRef.current.clear();
    // More urgent houses drawn last so they are not hidden by less urgent markers.
    for(const h of [...points].reverse()){
      const radius=Math.min(24,7+Math.sqrt(h.count)*3);
      const marker=L.circleMarker(h.position,{radius,color:h.provisional?'#f4f4f4':COLORS[h.urgency],weight:h.provisional?2:1,fillColor:COLORS[h.urgency],fillOpacity:h.provisional ? .62 : .82,dashArray:h.provisional?'4 3':null});
      const tooltip=document.createElement('span');tooltip.textContent=`${addressLabel(h)} · жалоб: ${num(h.count)} · максимум: ${num(h.maxScore)}${h.provisional?' · населённый пункт требует проверки':''}`;
      marker.bindTooltip(tooltip,{direction:'top',sticky:true});
      marker.on('click',()=>setSelected(h.key));marker.addTo(layer);markersRef.current.set(h.key,marker);
    }
    if(points.length===1)map.setView(points[0].position,15);
    else if(points.length>1)map.fitBounds(L.latLngBounds(points.map(h=>h.position)),{padding:[30,30],maxZoom:15});
    else map.fitBounds(BOUNDS,{padding:[10,10],maxZoom:9});
  },[points]);
  function focusHouse(h){
    selectHouse(h);
    const marker=markersRef.current.get(h.key);if(marker&&mapRef.current){mapRef.current.setView(h.position,16);marker.openTooltip();}
  }
  return <>
    <p className="systemic-note">Источник: /api/appeals · Все даты в базе. Цвет — максимальная важность жалобы по дому, размер — число жалоб. Это не оценка системного риска из таблицы ниже.</p>
    <div className="systemic-controls">
      <label>Адрес или муниципалитет <input type="search" value={query} placeholder="Улица, дом" onChange={e=>{setQuery(e.target.value);setPage(1);}}/></label>
      <label>Важность <select value={level} onChange={e=>{setLevel(e.target.value);setPage(1);}}><option value="">Все оценки</option>{Object.entries(LABELS).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
      <button type="button" className="secondary" onClick={()=>{setLevel('');setQuery('');setPage(1);}}>Сбросить</button>
      <button type="button" className="secondary" onClick={()=>setRefresh(v=>v+1)} disabled={loading}>Обновить жалобы и координаты</button>
    </div>
    {loading&&<p role="status" className="systemic-note">Загрузка всех страниц API… {progress?`${num(progress.loaded)}${progress.total==null?'':` из ${num(progress.total)}`} жалоб` : ''}</p>}
    {error&&<p role="alert" className="systemic-error">{error}{rows?' Показана последняя успешно загруженная выборка.':''}</p>}
    {rows&&<div className="systemic-kpis" style={{margin:'12px 0'}}>{[['Жалоб в API',grouped.total],['Адресных групп',grouped.houses.length],['На карте (по фильтрам)',points.length],['Без надёжного адреса',grouped.missingAddress]].map(([label,v])=><div className="systemic-kpi" key={label}><span>{label}</span><strong>{num(v)}</strong></div>)}</div>}
    <div ref={el} className="systemic-map" style={{height:440,minHeight:320,zIndex:0,borderRadius:8,background:'#dde4e8'}} aria-label="OpenStreetMap: дома с жалобами"/>
    {mapError&&<p className="systemic-error" role="alert">{mapError}</p>}
    <div className="systemic-legend" style={{flexWrap:'wrap',marginTop:10}}>{Object.entries(LABELS).map(([key,label])=><span key={key}><i style={{background:COLORS[key]}}/> {label}</span>)}</div>
    <label style={{display:'flex',gap:6,alignItems:'center',margin:'8px 0'}}><input type="checkbox" checked={showProvisional} onChange={e=>setShowProvisional(e.target.checked)}/> Показывать предварительные совпадения по муниципалитету (пунктир)</label>
    {coordError&&<p className="systemic-alert" role="status">{coordError} Запустите tools/build_appeals_coordinates.py на компьютере для создания public/appeal-house-coordinates.json.{coordinates.size?' Используется предыдущий справочник.':''}</p>}
    {rows&&<small className="systemic-note">На карте {num(points.length)} из {num(visible.length)} адресных групп по фильтрам. Всего без координат: {num(grouped.houses.length-grouped.mapped)}; жалоб без оценки: {num(grouped.unranked)}. Адресные группы без совпадения остаются в списке. {catalogTime?`Справочник: ${dateLabel(catalogTime)}.`:''}</small>}
    {rows&&<details style={{marginTop:12}}><summary>Дома по важности жалоб ({num(visible.length)})</summary>
      <div className="systemic-table-wrap"><table className="systemic-table"><thead><tr><th>Адрес</th><th>Жалоб</th><th>Максимум</th><th>Средняя</th><th>Координаты</th></tr></thead><tbody>{visible.slice((current-1)*PAGE_SIZE,current*PAGE_SIZE).map(h=><tr key={h.key}><td><button className="systemic-link" type="button" onClick={()=>focusHouse(h)}>{addressLabel(h)}</button></td><td>{num(h.count)}</td><td><Priority score={h.maxScore} level={h.urgency}/></td><td>{num(h.meanScore)}</td><td>{h.position?(h.provisional?'Требуют проверки':'Найдены в OSM'):'Не найдены'}</td></tr>)}</tbody></table>{!visible.length&&<p className="systemic-empty">Нет адресов по выбранным фильтрам.</p>}</div><Pager page={current} total={visible.length} onChange={setPage}/></details>}
    {selectedHouse&&<div ref={detailsRef}><MapHouseDetails key={selectedHouse.key} house={selectedHouse} onClose={()=>setSelected(null)}/></div>}
  </>;
}
