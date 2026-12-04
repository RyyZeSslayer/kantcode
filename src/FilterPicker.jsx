import {Icon} from './Icon.jsx';
import React, {useEffect, useId, useRef, useState} from 'react';

export function FilterPicker({label, options, value, onChange}) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const id = useId();
  const selected = options.find(([key]) => key === value)?.[1];

  useEffect(() => {
    if (!open) return;
    const dismiss = e => { if (!root.current.contains(e.target)) setOpen(false); };
    const option = root.current.querySelector('[aria-selected="true"]');
    option?.focus({preventScroll:true});
    option?.scrollIntoView({block:'nearest'});
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current.focus({preventScroll:true});
  }
  function navigate(e) {
    if (e.key === 'Escape' && open) { e.preventDefault(); close(); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    if (!open) { setOpen(true); return; }
    const items = Array.from(root.current.querySelectorAll('[role="option"]'));
    const index = items.indexOf(e.target);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length-1 : index+(e.key === 'ArrowDown' ? 1 : -1);
    items[Math.max(0, Math.min(next, items.length-1))]?.focus();
  }
  return <div className="category" ref={root} onKeyDown={navigate}
    onBlur={e=>{if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);}}>
    <button type="button" className="picker" ref={trigger} aria-haspopup="listbox" aria-label={label+' · '+selected}
      aria-expanded={open} aria-controls={open?id:undefined}
      onMouseDown={e=>{if(open)e.preventDefault();}}
      onClick={()=>open?close():setOpen(true)}><span>{selected}</span><Icon name="down"/></button>
    {open && <div className="choices" id={id} role="listbox" aria-label={label}>
      {options.map(([key,text])=><button type="button" role="option" tabIndex={-1} aria-selected={value===key} key={key}
        onMouseDown={e=>e.preventDefault()} onClick={()=>{onChange(key);close();}}>{text}{value===key && <span aria-hidden="true"> ✓</span>}</button>)}
    </div>}
  </div>;
}
