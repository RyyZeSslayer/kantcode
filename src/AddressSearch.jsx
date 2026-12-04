import React,{useId,useState} from 'react';
import {normalize} from './model.js';

const addressOrder=new Intl.Collator('ru',{numeric:true,sensitivity:'base'});

export function AddressSearch({label,placeholder=label,value,onChange,options,onSelect=onChange}){
  const [open,setOpen]=useState(false);
  const id=useId();
  const query=normalize(value);
  const matches=[...new Set(options)].filter(option=>normalize(option).includes(query)).sort(addressOrder.compare);
  return <div className="address-search"
    onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}
    onKeyDown={e=>{if(e.key==='Escape'){e.currentTarget.querySelector('input').focus();setOpen(false);}}}>
    <input type="search" role="combobox" aria-label={label} aria-autocomplete="list" aria-expanded={open}
      aria-controls={open?id:undefined} placeholder={placeholder} value={value}
      onFocus={()=>setOpen(true)} onClick={()=>setOpen(true)}
      onChange={e=>{onChange(e.target.value);setOpen(true);}}
      onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();setOpen(true);requestAnimationFrame(()=>document.getElementById(id)?.querySelector('button')?.focus());}}}/>
    {open&&<div className="choices" id={id} role="listbox" aria-label="Адреса"
      onKeyDown={e=>{
        if(!['ArrowDown','ArrowUp'].includes(e.key))return;
        e.preventDefault();
        const option=e.key==='ArrowDown'?e.target.nextElementSibling:e.target.previousElementSibling;
        option?.focus();
      }}>
      {matches.map(option=><button type="button" role="option" aria-selected={value===option} key={option}
        onMouseDown={e=>e.preventDefault()} onClick={e=>{
          e.currentTarget.closest('.address-search').querySelector('input').focus();
          onSelect(option);setOpen(false);
        }}>{option}</button>)}
      {!matches.length&&<p>Адресов не найдено.</p>}
    </div>}
  </div>;
}
