import React,{useState} from 'react';
import {FilterPicker} from './FilterPicker.jsx';
import {Heading,Panel,Table} from './ui.jsx';
import records from './supervisionRegister.json';

export const registerCount=records.length;

const pageSize=25;
const years=[...new Set(records.map(([date])=>date.slice(0,4)))];
const seasons=['Зима','Весна','Лето','Осень'];
const dateLabel=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeZone:'UTC'});

export function RegisterList(){
  const [year,setYear]=useState('');
  const [season,setSeason]=useState('');
  const [page,setPage]=useState(0);
  const matches=records.filter(([date])=>
    (!year||date.startsWith(year))&&(!season||seasons[Math.floor(Number(date.slice(5,7))%12/3)]===season));
  const pages=Math.max(1,Math.ceil(matches.length/pageSize));
  const rows=matches.slice(page*pageSize,(page+1)*pageSize);
  return <Panel className="table-panel" title="В архиве" sub="Реестр жилищного надзора. Период определяется по дате протокола.">
    <div className="filters register-filters">
      <FilterPicker label="Год протокола" value={year} onChange={value=>{setYear(value);setPage(0);}}
        options={ [['','Все годы'],...years.map(value=>[value,value])] }/>
      <FilterPicker label="Сезон протокола" value={season} onChange={value=>{setSeason(value);setPage(0);}}
        options={ [['','Все сезоны'],...seasons.map(value=>[value,value])] }/>
    </div>
    <Table cols={['Дата протокола','Статья КоАП РФ']} rows={rows.map(([date,article])=>[
      <time dateTime={date}>{dateLabel.format(new Date(date))}</time>,article||'Требуется уточнение'
    ])} empty="За выбранный период протоколов нет."/>
    <div className="register-pager">
      <span role="status">Найдено: {matches.length.toLocaleString('ru-RU')} · Страница {page+1} из {pages}</span>
      {pages>1&&<>
        <button type="button" className="secondary" disabled={page===0} onClick={()=>setPage(page-1)}>Назад</button>
        <button type="button" className="secondary" disabled={page+1===pages} onClick={()=>setPage(page+1)}>Далее</button>
      </>}
    </div>
  </Panel>;
}

export function RegisterArchive(){
  return <><Heading title="Архив решённых задач"/><RegisterList/></>;
}
