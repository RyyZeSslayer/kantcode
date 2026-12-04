import React,{useId,useRef,useState} from 'react';
import {FilterPicker} from './FilterPicker.jsx';
import {normalize} from './model.js';
import {Heading,Panel,Table} from './ui.jsx';
import records from './supervisionRegister.json';

export const registerCount=records.length;

const pageSize=25;
const years=[...new Set(records.map(({date})=>date.slice(0,4)))];
const seasons=['Зима','Весна','Лето','Осень'];
const dateLabel=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeZone:'UTC'});
const searchRecords=records.map(record=>({
  ...record,
  addressWords:normalize(record.address||'').split(' '),
  codes:[record.article||'',...record.cases,...record.appeals].map(value=>' '+normalize(value))
}));

function ProtocolDate({date}){
  return <time dateTime={date}>{dateLabel.format(new Date(date))}</time>;
}

export function RegisterList(){
  const [year,setYear]=useState('');
  const [season,setSeason]=useState('');
  const [day,setDay]=useState('');
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(0);
  const [selected,setSelected]=useState(null);
  const dialog=useRef(null);
  const dialogTitle=useId();
  const search=normalize(query);
  const terms=search.split(' ').filter(Boolean);
  const matches=searchRecords.filter(({date,codes,addressWords})=>
    (!day||date===day)&&(!year||date.startsWith(year))&&
    (!season||seasons[Math.floor(Number(date.slice(5,7))%12/3)]===season)&&
    (!search||codes.some(code=>code.includes(' '+search))||
      terms.every(term=>addressWords.some(word=>/^\d+$/.test(term)?word===term:word.startsWith(term)))));
  const pages=Math.max(1,Math.ceil(matches.length/pageSize));
  const rows=matches.slice(page*pageSize,(page+1)*pageSize);

  function openCase(record){
    setSelected(record);
    dialog.current.showModal();
  }

  function clearFilters(){
    setQuery('');setDay('');setYear('');setSeason('');setPage(0);
  }

  return <Panel className="table-panel protocol-register" title="В архиве" sub="Реестр жилищного надзора. Период определяется по дате протокола.">
    <div className="filters register-filters">
      <input type="search" aria-label="Поиск по адресу, номеру дела или статье"
        placeholder="Адрес, номер дела или статья" value={query} onChange={event=>{setQuery(event.target.value);setPage(0);}}/>
      <label className="date-filter register-date">Дата протокола<input type="date" value={day}
        min={records.at(-1).date} max={records[0].date} onChange={event=>{setDay(event.target.value);setPage(0);}}/></label>
      <FilterPicker label="Год протокола" value={year} onChange={value=>{setYear(value);setPage(0);}}
        options={ [['','Все годы'],...years.map(value=>[value,value])] }/>
      <FilterPicker label="Сезон протокола" value={season} onChange={value=>{setSeason(value);setPage(0);}}
        options={ [['','Все сезоны'],...seasons.map(value=>[value,value])] }/>
      {(query||day||year||season)&&<button type="button" className="secondary" onClick={clearFilters}>Сбросить фильтры</button>}
    </div>
    <Table cols={['Номер дела','Адрес МКД','Дата протокола','Статья КоАП РФ']} rows={rows.map(record=>[
      <button type="button" className="register-case-link" onClick={()=>openCase(record)}>
        {record.cases[0]||record.appeals[0]||'Открыть карточку'}
      </button>,
      <span title={record.address||undefined}>{record.address||'—'}</span>,<ProtocolDate date={record.date}/>,record.article||'Требуется уточнение'
    ])} empty="По выбранным фильтрам протоколов нет."/>
    <div className="register-pager">
      <span role="status">Найдено: {matches.length.toLocaleString('ru-RU')} · Страница {page+1} из {pages}</span>
      {pages>1&&<>
        <button type="button" className="secondary" disabled={page===0} onClick={()=>setPage(page-1)}>Назад</button>
        <button type="button" className="secondary" disabled={page+1===pages} onClick={()=>setPage(page+1)}>Далее</button>
      </>}
    </div>
    <dialog ref={dialog} className="register-case" aria-labelledby={dialogTitle} onClose={()=>setSelected(null)}>
      <div className="register-case-header">
        <h2 id={dialogTitle}>Карточка дела</h2>
        <button type="button" className="secondary" onClick={()=>dialog.current.close()}>Закрыть</button>
      </div>
      {selected&&<dl>
        <dt>Номера дела</dt><dd>{selected.cases.join(', ')||'Нет в выгрузке'}</dd>
        {selected.appeals.length>0&&<><dt>Номера дел при обжаловании</dt><dd>{selected.appeals.join(', ')}</dd></>}
        <dt>Адрес МКД</dt><dd>{selected.address||'Нет в выгрузке'}</dd>
        <dt>Дата протокола</dt><dd><ProtocolDate date={selected.date}/></dd>
        <dt>Статья КоАП РФ</dt><dd>{selected.article||'Требуется уточнение'}</dd>
      </dl>}
    </dialog>
  </Panel>;
}

export function RegisterArchive(){
  return <><Heading title="Архив решённых задач"/><RegisterList/></>;
}
