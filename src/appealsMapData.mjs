// Pure helpers: no Leaflet, browser storage or remote geocoder.
// Keep normalization aligned with tools/building_address.py.
const scalar = v => typeof v === 'string' || typeof v === 'number' ? String(v) : '';
export const normAddress = v => scalar(v).toLowerCase().replace(/ё/g,'е').replace(/\s+/gu,' ').trim();
const WORD = '[а-яa-z0-9_]';
const UNIT = /[ ,;]+(?:квартира|кварт|кв|офис|помещение|пом|комната|комн|подъезд|этаж)(?:\.\s*|\s+|(?=\d))\s*(?:№\s*)?(?:\d+[а-яa-z]?|\[скрыто\]|\[удалено\]|\*+|хх+|не указан[ао]?)(?=$|[ ,;.])/giu;
const HOUSE_NUMBER = '\\d+[а-яa-z]?(?:/\\d+[а-яa-z]?)?';
const HOUSE_END = new RegExp(`(${HOUSE_NUMBER})((?:[ ,]+(?:корп|стр) ${HOUSE_NUMBER})*)$`,'u');
const STREET_TYPE = '(?:ул|проспект|пер|пл|наб|бульвар|шоссе|проезд|тупик|аллея)';
const addressWords = [
  ['(?:город\\s+|г(?:\\.\\s*|\\s+))(?=[а-яa-z])',''],
  ['(?:улица\\s+|ул(?:\\.\\s*|\\s+))(?=[а-яa-z0-9])','ул '],
  ['(?:проспект|пр-т|просп)\\.?\\s+','проспект '],
  ['(?:переулок|пер)\\.?\\s+','пер '],
  ['(?:площадь|пл)\\.?\\s+','пл '],
  ['(?:набережная|наб)\\.?\\s+','наб '],
  ['(?:бульвар|бул|б-р)\\.?\\s+','бульвар '],
  ['(?:дом|д)\\.?\\s*(?=\\d)','д '],
  ['(?:корпус|корп|к)\\.?\\s*(?=\\d)','корп '],
  ['(?:строение|стр)\\.?\\s*(?=\\d)','стр '],
].map(([pattern,value])=>[new RegExp(`(?<!${WORD})${pattern}`,'gu'),value]);
const containsWord = words => new RegExp(`(?<!${WORD})(?:${words})(?!${WORD})`,'u');
const UNIT_WORD=containsWord('кв|квартира|кварт|офис|помещение|подъезд|этаж|комната');
const STREET_INVALID=containsWord('кв|квартира|офис|помещение|подъезд|этаж|д|корп|стр');
const stripPunctuation = v => v.replace(/^[ ,;.]+|[ ,;.]+$/g,'');
export function normalizeBuilding(address,municipality){
  const m=normAddress(municipality); let a=normAddress(address);
  if(!m||!a||a.length>512||['0','null','none','-'].includes(m))return null;
  UNIT.lastIndex=0;
  const unit=UNIT.exec(a);
  if(unit){
    const tail=a.slice(unit.index); UNIT.lastIndex=0;
    if(stripPunctuation(tail.replace(UNIT,'')))return null;
    a=a.slice(0,unit.index);
  }
  if(UNIT_WORD.test(a)||/^(?:г\.\s*|г\s+|город\s+)[^,]+,\s*(?:д\.|дом)\s*\d/u.test(a))return null;
  a=a.replace(/^\d{6}\s*[, ]+/u,'').replace(/№\s*(?=\d)/gu,'');
  for(const [regex,value] of addressWords)a=a.replace(regex,value);
  a=stripPunctuation(a.replace(/\s*,\s*/gu,', ')).replace(/\s+/gu,' ');
  const h=HOUSE_END.exec(a); if(!h)return null;
  const before=a.slice(0,h.index);let street;
  if(/(?:^|[ ,])д $/u.test(before))street=before.replace(/(?:^|[ ,])д $/u,'').replace(/^[ ,]+|[ ,]+$/g,'');
  else if(before.endsWith(', '))street=before.slice(0,-2).replace(/^[ ,]+|[ ,]+$/g,'');
  else if(before.endsWith(' ')&&new RegExp(`(?:^|, )${STREET_TYPE}\\s+\\S`,'u').test(before))street=before.replace(/^[ ,]+|[ ,]+$/g,'');
  else return null;
  street=street.replace(/\s+/gu,' ');
  if(!/[а-яa-z]/u.test(street)||STREET_INVALID.test(street)||new RegExp(`,\\s*${HOUSE_NUMBER}$`,'u').test(street)||/[;\n]/u.test(street))return null;
  const extra=h[2].replace(/[ ,]+/g,' ').trim();
  const canonical=`${street}, д. ${h[1]}${extra?' '+extra:''}`;
  return canonical.length<=512?[m,canonical]:null;
}
export const addressKey = pair => JSON.stringify(pair);
export function scoreOf(v){
  if(typeof v!=='number'&&typeof v!=='string')return null;
  if(typeof v==='string'&&!/^\d{1,3}$/.test(v.trim()))return null;
  const n=Number(v);return Number.isInteger(n)&&n>=0&&n<=100?n:null;
}
export function urgency(score){return score==null?'unknown':score>=70?'high':score>=40?'medium':'low';}
export function validPosition(pos){return Array.isArray(pos)&&pos.length===2&&pos.every(Number.isFinite)&&pos[0]>=54.2&&pos[0]<=55.4&&pos[1]>=19.5&&pos[1]<=23;}
export function makeCoordinateIndex(file){
  if(file?.version!==1||!Array.isArray(file.entries))throw new Error('Неверный формат справочника координат. Пересоздайте его скриптом.');
  const result=new Map();
  for(const e of file.entries){
    if(!e||typeof e.municipality!=='string'||typeof e.address!=='string'||!validPosition(e.pos)||!['osm_exact','osm_unique_district'].includes(e.source)||typeof e.ref!=='string')continue;
    const key=addressKey([e.municipality,e.address]);
    if(result.has(key))throw new Error('Повтор адреса в справочнике координат.');
    result.set(key,e);
  }
  return result;
}
// All available appeals are counted exactly once. Never treat a missing score as 0.
export function groupAppeals(rows,coordinates=new Map()){
  const groups=new Map(),seen=new Set();let missingAddress=0,unranked=0,total=0;
  for(const a of rows){
    const id=scalar(a?.id);if(!id||seen.has(id))continue;seen.add(id);total++;
    const score=scoreOf(a.priority_score);if(score==null)unranked++;
    const pair=normalizeBuilding(a.address,a.municipality);if(!pair){missingAddress++;continue;}
    const key=addressKey(pair), geo=coordinates.get(key);
    // Merge notation variants only when they were matched to the same OSM object,
    // municipality and position. Never merge district-only matches with exact ones.
    const gid=geo?JSON.stringify([pair[0],geo.ref,geo.pos,geo.source]):key;
    let g=groups.get(gid);
    if(!g){g={key:gid,municipality:pair[0],address:pair[1],position:geo?.pos||null,provisional:geo?.source==='osm_unique_district',aliases:new Set(),appeals:[],count:0,maxScore:null,scored:0,sum:0};groups.set(gid,g);}
    g.aliases.add(pair[1]);g.count++;
    if(score!=null){g.maxScore=g.maxScore==null?score:Math.max(g.maxScore,score);g.scored++;g.sum+=score;}
    g.appeals.push({id,score,subject:scalar(a.subject),subsubject:scalar(a.subsubject),date:scalar(a.appeal_date)});
  }
  const houses=[...groups.values()].map(g=>({...g,aliases:[...g.aliases],meanScore:g.scored?g.sum/g.scored:null,urgency:urgency(g.maxScore),appeals:g.appeals.sort((a,b)=>(b.score??-1)-(a.score??-1)||b.date.localeCompare(a.date)||b.id.localeCompare(a.id))}));
  houses.sort((a,b)=>(b.maxScore??-1)-(a.maxScore??-1)||b.count-a.count||a.address.localeCompare(b.address,'ru'));
  return {houses,total,missingAddress,unranked,mapped:houses.filter(h=>h.position).length};
}
const MAX_PAGES=20000;
function optionalInt(value){if(value==null||value==='')return null;const n=Number(value);if(!Number.isSafeInteger(n)||n<0)throw new Error('Неверные заголовки пагинации API.');return n;}
export async function fetchAllAppeals(api,signal,onProgress=()=>{},fetcher=fetch){
  const rows=[],ids=new Set();let expected=null,expectedPages=null;
  for(let page=1;page<=MAX_PAGES;page++){
    const r=await fetcher(`${api}/appeals?page=${page}&page_size=50`,{signal,cache:'no-store'});
    if(!r.ok)throw new Error(`Не удалось загрузить жалобы: HTTP ${r.status} (страница ${page}).`);
    const body=await r.json();if(!Array.isArray(body))throw new Error('API /appeals должен возвращать массив жалоб.');
    const total=optionalInt(r.headers.get('X-Total-Count')),pages=optionalInt(r.headers.get('X-Total-Pages')),actualPage=optionalInt(r.headers.get('X-Page'));
    if(actualPage!=null&&actualPage!==page)throw new Error('Сервер вернул другую страницу жалоб.');
    if(page===1){expected=total;expectedPages=pages;}
    else if((total!=null&&expected!=null&&total!==expected)||(pages!=null&&expectedPages!=null&&pages!==expectedPages))throw new Error('Количество жалоб изменилось при загрузке. Повторите запрос.');
    for(const a of body){
      const id=scalar(a?.id);if(!id)throw new Error('В API есть жалоба без идентификатора.');
      if(ids.has(id))throw new Error('Повторились ID между страницами. Возможно, база обновилась; повторите загрузку.');
      ids.add(id);
      // Retain only fields necessary for this map, not the full complaint/answer.
      rows.push({id,address:a.address,municipality:a.municipality,priority_score:a.priority_score,subject:a.subject,subsubject:a.subsubject,appeal_date:a.appeal_date});
    }
    onProgress({loaded:rows.length,total:expected,page,pages:expectedPages});
    if(expected!=null&&rows.length>expected)throw new Error('API вернул больше жалоб, чем указано в заголовке.');
    const finished=expected!=null&&rows.length===expected||expectedPages!=null&&page>=expectedPages||body.length===0;
    if(finished){if(expected!=null&&rows.length!==expected)throw new Error('Получены не все жалобы. Повторите загрузку.');return rows;}
    // If CORS does not expose count headers, continue to the first empty page.
    // Never assume a short response is the last page.
  }
  throw new Error('Превышено ограничение в 20 000 страниц; данные не показаны как полная выборка.');
}
