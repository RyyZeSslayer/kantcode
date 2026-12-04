export const stages={
  received:['Поступило в надзор','Изучите жалобы и основание передачи. Примите дело на рассмотрение.','pending'],
  investigating:['На рассмотрении','Проверьте хронологию и при необходимости подготовьте запрос в УК.','work'],
  report:['Отчёт на проверке','Изучите текст и приложения. Подтвердите устранение или укажите, что исправить.','work'],
  revision:['На доработке','УК получила замечания. Следующий отчёт снова поступит на проверку.','pending'],
  schedule:['Требуется назначить выезд','Выберите дату и время осмотра.','review'],
  scheduled:['Выезд назначен','Дата осмотра указана в карточке. После выезда внесите результат.','work'],
  result:['Ожидается результат выезда','Назначенное время наступило. Зафиксируйте фактическое состояние объекта.','pending'],
  followup:['Требуется повторный осмотр','Нарушение сохранилось. Назначьте следующий осмотр.','review'],
  closed:['Устранение подтверждено','Инспектор принял отчёт или подтвердил устранение при осмотре.','closed'],
  archive:['В архиве','С даты решения прошло три месяца. История доступна для просмотра.','closed']
};
export function stageOf(p,now){
  if(p.archivedAt)return 'archive';
  if(p.status==='closed')return 'closed';
  if(p.visitAt)return Date.parse(p.visitAt)<=Date.parse(now)?'result':'scheduled';
  if(p.visitPlannedAt)return p.inspections?.at(-1)?.fixed===false?'followup':'schedule';
  if(p.awaitingReview)return 'report';
  if(p.reportsLocked)return 'investigating';
  if(p.reports?.at(-1)?.revision)return 'revision';
  return p.inspectorStartedAt?'investigating':'received';
}
export const inspectorQueues={
  schedule:['Требуется назначить выезд','review'],
  work:['В работе','work'],
  archive:['В архиве','closed']
};
export function inspectorQueueOf(p){
  if(p.archivedAt)return 'archive';
  if(p.status!=='review')return null;
  return p.visitPlannedAt&&!p.visitAt?'schedule':'work';
}
export const casePriorities={
  critical:{label:'Критический',tone:'review',rank:0},
  elevated:{label:'Повышенный',tone:'pending',rank:1},
  routine:{label:'Обычный',tone:'closed',rank:2}
};

const safetyIssue=/авари|утечк[аи] газ|пожар|задымлен|обрушен|разрушение крыльца|ограждение балкона|оголенн|оголённ|застрял.*лифт/iu;
const routineIssue=/освещени|уборк|домофон|шум|вывоз|дверь тамбура/iu;
const pendingAction={result:0,report:1,schedule:2,followup:2};

export function casePriorityOf(p){
  if(Object.hasOwn(casePriorities,p.priority))return p.priority;
  const text=[p.title,...(p.messages||[]).map(message=>message.text)].join(' ');
  if(['accident','lift'].includes(p.profile)||safetyIssue.test(text))return 'critical';
  return routineIssue.test(p.title)?'routine':'elevated';
}

export function byCasePriority(a,b){
  return casePriorities[casePriorityOf(a)].rank-casePriorities[casePriorityOf(b)].rank;
}

export function compareInspectorCases(a,b,now){
  const critical=Number(casePriorityOf(b)==='critical')-Number(casePriorityOf(a)==='critical');
  const action=(pendingAction[stageOf(a,now)]??3)-(pendingAction[stageOf(b,now)]??3);
  function recentCount(p){
    const today=Date.parse(now.slice(0,10));
    return (p.messages||[]).filter(m=>{
      const age=today-Date.parse(m.date.slice(0,10));
      return m.outcome!=='confirmed'&&age>=0&&age<7*86400000;
    }).length;
  }
  return critical||action||byCasePriority(a,b)||recentCount(b)-recentCount(a);
}
export function addInspectorCases(db){
  if(db.inspectorExamples)return false;
  const now=Date.parse(db.clock);
  let num=Math.max(...db.problems.map(p=>Number(p.id.slice(2))||0));
  const examples=[
    ['Подвальная','6','Авария канализации','Вода снова появилась у ревизии в подвале.','Повтор после ремонта','received'],
    ['Тихая','17','Освещение лестницы','Вечером темно на площадках второго и третьего этажей.','Просрочен ответ УК','investigating'],
    ['Речная','23','Повреждение водостока','Вода из разошедшегося стыка попадает на стену дома.','Истёк срок ремонта','report'],
    ['Липовая','9','Дверь тамбура','Доводчик не удерживает дверь после замены крепления.','Повтор после ремонта','revision']
  ];
  for(const [street,house,title,text,reason,stage] of examples){
    const id='P-'+String(++num).padStart(3,'0');
    const at=h=>new Date(now-h*3600000).toISOString();
    const p={id,street,house,title,reason,status:'review',deadline:null,escalatedAt:at(24),messages:[{date:at(48).slice(0,10),text,source:'Приёмная · демо'}]};
    const event=(h,type,description,actor)=>db.events.push({time:at(h),id,type,description,actor});
    event(24,'Эскалация',reason,'Система');
    if(stage!=='received'){p.inspectorStartedAt=at(20);event(20,'Рассмотрение','Дело принято на рассмотрение','Инспектор');}
    if(stage==='report'||stage==='revision'){
      p.reportedAt=at(4);p.awaitingReview=stage==='report';
      const report={time:p.reportedAt,forwarded:true,body:stage==='report'?'Стык трубы соединён, крепление заменено.':'Доводчик отрегулирован.',files:[{demoSheet:true,key:id+'-proof',name:'Материалы работ.png',type:'image/png'}]};
      p.reports=[report];event(4,'Отчёт о работах','УК передала отчёт и приложение','УК');db.events.at(-1).forwarded=true;
      if(stage==='revision'){report.revision={time:at(2),comment:'Покажите закрывание двери после регулировки.'};event(2,'Доработка',report.revision.comment,'Инспектор');}
    }
    db.problems.push(p);
  }
  db.events.sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));db.inspectorExamples=1;
  return true;
}

// MySQL appeals list. React mounts this widget into an isolated container.
export function mountAppeals(root, {
  apiBase = '/api',
  pageSize = 20,
  showSort = true,
} = {}) {
  if (typeof root === 'string') root = document.querySelector(root);
  if (!(root instanceof HTMLElement)) throw new Error('Appeals container not found');
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) {
    throw new Error('pageSize must be an integer from 1 to 50');
  }
  const base = new URL(apiBase.replace(/\/$/, '') + '/', window.location.href);
  const url = path => new URL(path, base);
  const endpoint = url('appeals');
  const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
  const secureSort = endpoint.protocol === 'https:' ||
    (endpoint.protocol === 'http:' && localHosts.has(endpoint.hostname));

  // All interpolated database content is written with textContent, never innerHTML.
  root.innerHTML = `
    <style>
      .kant-appeals { font: inherit; color: inherit; margin: 20px 0; }
      .kant-appeals * { box-sizing: border-box; }
      .kant-appeals h2 { margin: 0 0 5px; font-size: 1.3rem; }
      .ka-head,.ka-admin,.ka-nav { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
      .ka-head { justify-content:space-between; margin-bottom:12px; }
      .ka-muted { opacity:.76; font-size:.88em; }
      .ka-admin { margin:12px 0; }
      .ka-admin[hidden] { display:none; }
      .kant-appeals button,.kant-appeals input { font:inherit; color:inherit; background:transparent;
        border:1px solid #62748a80; border-radius:7px; padding:9px 12px; }
      .kant-appeals button { cursor:pointer; }
      .kant-appeals button:disabled { opacity:.45; cursor:not-allowed; }
      .ka-primary { background:#275472!important; color:#f1f7ff!important; }
      .ka-scroll { overflow-x:auto; border:1px solid #62748a80; border-radius:8px; }
      .ka-table { border-collapse:collapse; width:100%; min-width:730px; font-size:.92em; }
      .ka-table th,.ka-table td { text-align:left; padding:12px; vertical-align:top; border-bottom:1px solid #62748a55; }
      .ka-table th { background:#62748a20; white-space:nowrap; }
      .ka-table tbody tr:last-child td { border-bottom:0; }
      .ka-table tbody tr:nth-child(even) { background:#62748a0d; }
      .ka-score { display:inline-block; padding:4px 8px; border-radius:5px; font-weight:600; white-space:nowrap; }
      .ka-score.high { background:#a12e3d33; color:#e76d76; }
      .ka-score.medium { background:#b17b1833; color:#d5a04d; }
      .ka-score.low { background:#33765333; color:#65b58d; }
      .ka-score.none { background:#62748a33; }
      .ka-subject { font-weight:600; overflow-wrap:anywhere; }
      .ka-detail { white-space:pre-wrap; overflow-wrap:anywhere; margin:8px 0; max-height:320px; overflow:auto; }
      .ka-table summary { cursor:pointer; margin-top:7px; }
      .ka-nav { justify-content:space-between; margin-top:12px; }
      .ka-page-input { width:80px; }
      .ka-error { color:#e76d76; }
    </style>
    <section class="kant-appeals">
      <div class="ka-head">
        <div><h2>Все обращения по серьёзности</h2><div class="ka-muted" data-total></div></div>
        <button type="button" data-reload>Обновить список</button>
      </div>
      <div class="ka-admin" data-admin>
        <label>Токен администратора <input type="password" data-token autocomplete="off" placeholder="Токен сортировки" aria-label="Токен сортировки"></label>
        <button type="button" class="ka-primary" data-sort>ИИ: обновить приоритеты</button>
        <label><input type="checkbox" data-force> Пересчитать все оценки</label>
        <span class="ka-muted" data-sort-status role="status" aria-live="polite"></span>
      </div>
      <div class="ka-muted" data-status role="status" aria-live="polite"></div>
      <div class="ka-scroll">
        <table class="ka-table">
          <thead><tr><th>№</th><th>Приоритет ИИ</th><th>Обращение</th><th>Адрес</th><th>Дата</th></tr></thead>
          <tbody data-rows></tbody>
        </table>
      </div>
      <div class="ka-nav">
        <button type="button" data-prev>← Назад</button>
        <div><span data-page>Страница 1</span> <input type="number" class="ka-page-input" data-page-input min="1" value="1" aria-label="Номер страницы"> <button type="button" data-go>Перейти</button></div>
        <button type="button" data-next>Далее →</button>
      </div>
    </section>`;
  const q = key => root.querySelector(`[data-${key}]`);
  const nodes = Object.fromEntries(['total','reload','admin','token','sort','force','sort-status',
    'status','rows','prev','next','page','page-input','go'].map(key => [key,q(key)]));
  let page = 1, total = 0, pages = 0, ranked = 0;
  let loading = false, sorting = false, disposed = false, pageAbort;
  let sortAbort = null;

  const text = (tag, value, cls) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    el.textContent = value == null || value === '' ? '—' : String(value);
    return el;
  };
  function message(el, value, error = false) {
    el.textContent = value;
    el.classList.toggle('ka-error', error);
  }
  function syncNav() {
    nodes.prev.disabled = loading || page <= 1;
    nodes.next.disabled = loading || page >= pages;
    nodes.go.disabled = loading || pages === 0;
    nodes.reload.disabled = loading;
    nodes['page-input'].max = String(Math.max(1,pages));
    nodes['page-input'].value = String(page);
    nodes.page.textContent = pages ? `Страница ${page} из ${pages}` : 'Нет обращений';
    nodes.total.textContent = `Всего: ${total} · Оценено ИИ: ${ranked} · Не оценено: ${total-ranked}`;
  }
  function render(rows) {
    const fragment = document.createDocumentFragment();
    for (const row of rows) {
      const tr = document.createElement('tr');
      tr.append(text('td',row.id));
      const scoreCell = document.createElement('td');
      const score = row.priority_score;
      const valid = Number.isInteger(score) && score >= 0 && score <= 100;
      const color = !valid ? 'none' : score >= 90 ? 'high' : score >= 70 ? 'medium' : 'low';
      scoreCell.append(text('span', valid ? `${score} / 100` : 'Не оценено', `ka-score ${color}`));
      tr.append(scoreCell);
      const titleCell = document.createElement('td');
      titleCell.append(text('div', row.subject || 'Тема недоступна', 'ka-subject'));
      if (row.subsubject) titleCell.append(text('div', row.subsubject, 'ka-muted'));
      if (row.description || row.answer || row.agency || row.municipality || row.created_at || row.ranked_at) {
        const details = document.createElement('details');
        details.append(text('summary','Подробнее'));
        if (row.description) details.append(text('p',row.description,'ka-detail'));
        if (row.answer) {
          details.append(text('strong','Ответ:'));
          details.append(text('p',row.answer,'ka-detail'));
        }
        if (row.agency) details.append(text('p',`Ведомство: ${row.agency}`,'ka-muted'));
        if (row.municipality) details.append(text('p',`Муниципалитет: ${row.municipality}`,'ka-muted'));
        if (row.created_at) details.append(text('p',`Добавлено: ${row.created_at}`,'ka-muted'));
        if (row.ranked_at) details.append(text('p',`Оценено ИИ: ${row.ranked_at}`,'ka-muted'));
        titleCell.append(details);
      }
      tr.append(titleCell, text('td',row.address), text('td',row.appeal_date));
      fragment.append(tr);
    }
    if (!rows.length) {
      const tr=document.createElement('tr'), td=text('td','Нет обращений на этой странице');
      td.colSpan=5; tr.append(td); fragment.append(tr);
    }
    nodes.rows.replaceChildren(fragment);
  }
  async function load(target = 1) {
    if (disposed) return;
    target = Math.max(1, Math.trunc(Number(target) || 1));
    if (pageAbort) pageAbort.abort();
    const controller = new AbortController();
    pageAbort = controller;
    loading = true; syncNav();
    message(nodes.status,'Загрузка страницы…');
    try {
      const requestURL = url('appeals');
      requestURL.searchParams.set('page',String(target));
      requestURL.searchParams.set('page_size',String(pageSize));
      const response = await fetch(requestURL,{signal:controller.signal,cache:'no-store'});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const rows = await response.json();
      if (!Array.isArray(rows) || rows.length > pageSize) throw new Error('Некорректный ответ API');
      function countHeader(name) {
        const raw = response.headers.get(name);
        if (raw === null || !/^\d+$/.test(raw)) throw new Error(`Нет заголовка ${name}; проверьте новую версию API и CORS`);
        return Number(raw);
      }
      const newTotal = countHeader('X-Total-Count');
      const newPages = countHeader('X-Total-Pages');
      const newRanked = countHeader('X-Ranked-Count');
      if (disposed || pageAbort !== controller) return;
      total = newTotal; pages = newPages; ranked = newRanked;
      if (target > Math.max(1,pages)) { await load(Math.max(1,pages)); return; }
      page = target;
      render(rows);
      const hidden = rows.length > 0 && rows.every(row => !row.subject && !row.description && !row.address);
      message(nodes.status, hidden ? 'Текст и адреса недоступны. Проверьте наличие данных и настройки публикации на сервере.' : rows.length ? '' : 'Список пуст.', hidden);
    } catch (error) {
      if (error.name !== 'AbortError' && !disposed && pageAbort === controller) {
        message(nodes.status,`Не удалось загрузить список: ${error.message}`,true);
      }
    } finally {
      if (!disposed && pageAbort === controller) { loading=false; syncNav(); }
    }
  }

  function delay(ms, signal) {
    return new Promise((resolve,reject) => {
      if (signal.aborted) { reject(new DOMException('Aborted','AbortError')); return; }
      const onAbort = () => { clearTimeout(timer); reject(new DOMException('Aborted','AbortError')); };
      const timer = setTimeout(() => { signal.removeEventListener('abort',onAbort); resolve(); },ms);
      signal.addEventListener('abort',onAbort,{once:true});
    });
  }
  async function sort() {
    if (disposed || sorting || !secureSort) return;
    const token = nodes.token.value.trim();
    if (!token) { message(nodes['sort-status'],'Введите токен администратора.',true); return; }
    const force = nodes.force.checked;
    if (force && !window.confirm('Пересчитать все оценки? Это потребует дополнительных запросов к ИИ.')) return;
    nodes.token.value = '';
    sorting = true; nodes.sort.disabled = true; nodes.force.disabled = true; nodes.token.disabled = true;
    const controller = new AbortController(); sortAbort=controller;
    const headers = {Authorization:`Bearer ${token}`};
    try {
      const target = url('appeals/sort');
      target.searchParams.set('force',String(force));
      let res = await fetch(target,{method:'POST',headers,signal:controller.signal,cache:'no-store'});
      if (!res.ok) throw new Error(res.status === 401 ? 'Неверный токен' : `HTTP ${res.status}`);
      let state = await res.json();
      while (state.status === 'running') {
        message(nodes['sort-status'],'ИИ рассчитывает оценки. Предыдущий список доступен.');
        await delay(3000,controller.signal);
        res = await fetch(url('appeals/sort/status'),{headers,signal:controller.signal,cache:'no-store'});
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        state = await res.json();
      }
      if (state.status === 'succeeded') {
        message(nodes['sort-status'],'Сортировка сохранена в MySQL.');
        await load(1);
      } else if (state.status === 'failed') {
        message(nodes['sort-status'],'Ошибка сортировки. Старые оценки сохранены. Проверьте server.log.',true);
      } else {
        message(nodes['sort-status'],'Статус потерян (возможно, сервер перезапущен). Проверьте server.log.',true);
      }
    } catch(error) {
      if (error.name !== 'AbortError' && !disposed) {
        message(nodes['sort-status'],`Не удалось получить статус: ${error.message}. Если задача запущена, она продолжится на сервере.`,true);
      }
    } finally {
      if (!disposed) { sorting=false; nodes.sort.disabled=!secureSort; nodes.force.disabled=false; nodes.token.disabled=false; }
    }
  }
  nodes.prev.addEventListener('click',()=>load(page-1));
  nodes.next.addEventListener('click',()=>load(page+1));
  nodes.go.addEventListener('click',()=>load(Math.min(Math.max(1,pages),Math.max(1,Number(nodes['page-input'].value)||1))));
  nodes['page-input'].addEventListener('keydown',e=>{ if(e.key==='Enter') nodes.go.click(); });
  nodes.reload.addEventListener('click',()=>load(page));
  nodes.sort.addEventListener('click',sort);
  nodes.admin.hidden = !showSort;
  if (!secureSort) {
    nodes.sort.disabled = nodes.force.disabled = nodes.token.disabled = true;
    message(nodes['sort-status'],'Для запуска ИИ нужен HTTPS или локальный SSH-туннель.');
  }
  syncNav();
  load(1);
  // Call destroy when removing the panel or navigating to another SPA route.
  return {reload:()=>load(page), destroy() {
    disposed=true; pageAbort?.abort(); sortAbort?.abort(); root.replaceChildren();
  }};
}
