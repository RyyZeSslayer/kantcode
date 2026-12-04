// Fixed UTC+02 for the Kaliningrad demo. Calendar exceptions cover 2026–2027.
const minute=60000, day=1440*minute, offset=120*minute;
export const profiles={
  inquiry:'Общий запрос собственника', accident:'Авария внутридомовой инженерной системы',
  sewer:'Засор внутридомовой канализации', chute:'Засор мусоропровода',
  lift:'В лифте застряли люди', roof:'Локальная протечка кровли', drain:'Повреждение водостока',
  quality:'Качество коммунальной услуги, причина неизвестна', bill:'Проверка начислений на личном приёме',
  lighting:'Освещение подъезда',
  agreed:'Работы по согласованному сроку'
};
const holidays=new Set('01-01 01-02 01-03 01-04 01-05 01-06 01-07 01-08 02-23 03-08 05-01 05-09 06-12 11-04'.split(' '));
const daysOff=new Set('2026-01-09 2026-03-09 2026-05-11 2026-12-31 2027-02-22 2027-05-03 2027-05-10 2027-06-14 2027-11-05 2027-12-31'.split(' '));
export function workingDue(start,count){
  const local=new Date(Date.parse(start)+offset);
  while(count){
    local.setUTCDate(local.getUTCDate()+1);
    const date=local.toISOString().slice(0,10);
    if(date<'2026-01-01'||date>'2027-12-31')return null;
    if(date==='2027-02-20'||(local.getUTCDay()%6!==0&&!daysOff.has(date)&&!holidays.has(date.slice(5))))count--;
  }
  local.setUTCHours(23,59,59,999);
  return new Date(+local-offset).toISOString();
}
export function localInput(time){return new Date(Date.parse(time)+offset).toISOString().slice(0,16);}
export function nextStep(p){return p.steps?.filter(s=>!s.done).sort((a,b)=>(Date.parse(a.due)||Infinity)-(Date.parse(b.due)||Infinity))[0];}
export function classify(r){
  const text=(r.title+' '+r.text).toLowerCase();
  if(/лифт/.test(text)&&/застрял[аи]? (?:в|люди|человек|пассажир)|(?:люди|человек|пассажир[ы]?) (?:внутри|застрял|заперт)/.test(text)&&!/без пассажир|не застрял/.test(text))return 'lift';
  if(/засор/.test(text)&&/мусоропровод/.test(text))return 'chute';
  if(/засор/.test(text)&&/канализац|водоотвед/.test(text))return 'sewer';
  if(/протечка кровли/.test(text))return 'roof';
  if(/водосток/.test(text))return 'drain';
  if(/освещени|ламп[ауы]|погас свет/.test(text))return 'lighting';
  if(/начислен/.test(text))return 'bill';
  return 'agreed';
}
export function makeSteps(kind,start,{damage,agreed}={}){
  const at=n=>new Date(Date.parse(start)+n*minute).toISOString();
  const step=(label,due)=>({label,due:due||null});
  switch(kind){
    case 'accident':return [step('Локализовать аварию',at(30)),step('Сообщить жителю срок работ',at(30)),step('Восстановить подачу услуги',agreed),step('Устранить повреждение',damage?new Date(Date.parse(damage)+3*day).toISOString():null)];
    case 'lighting':return [step('Восстановить освещение подъезда',agreed)];
    case 'sewer':return [step('Устранить засор канализации',at(120))];
    case 'chute':{
      const midnight=Math.floor((Date.parse(start)+offset)/day)*day-offset;
      const due=Math.max(Date.parse(at(120)),midnight+8*60*minute);
      return [step('Устранить засор мусоропровода',new Date(due>midnight+23*60*minute?midnight+day+8*60*minute:due).toISOString())];
    }
    case 'lift':return [step('Освободить пассажиров',at(30)),step('Восстановить работу лифта',agreed)];
    case 'roof':return [step('Устранить локальную протечку',at(1440))];
    case 'drain':return [step('Отремонтировать водосток',at(7200))];
    case 'quality':return [step('Проверить качество услуги',agreed||at(120))];
    case 'bill':return [step('Проверить начисления',agreed||start),step('Выдать результат проверки',null)];
    case 'inquiry':return [step('Ответить жителю',workingDue(start,10))];
    default:return [step('Выполнить согласованные работы',agreed)];
  }
}
export function monthLimit(time){
  const d=new Date(Date.parse(time)+offset),last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+2,0)).getUTCDate();
  d.setUTCMonth(d.getUTCMonth()+1,Math.min(last,d.getUTCDate()));
  return new Date(+d-offset).toISOString();
}
