// Relative hours keep the exercise actionable when an existing demo is upgraded.
const cases = [
  ['received','Каштановая','8','Запах гари в электрощитовой','После отключения автомата запах появился вновь.'],
  ['received','Каштановая','8','Перебои горячей воды','По вечерам из горячего крана идёт холодная вода.'],
  ['investigating','Набережная','14','Трещина над входом','Трещина от угла двери увеличилась после дождя.'],
  ['report','Каштановая','12','Ремонт перил','У входа качалась стойка перил.','Закрепили стойку и проверили поручень под нагрузкой.'],
  ['report','Набережная','6','Замена светильника','Темно у выхода с лестницы во двор.','Заменили светильник. На фото виден только корпус до включения.'],
  ['revision','Сиреневая','5','Герметизация окна','На лестнице скапливается вода под рамой.','Заделали шов с внешней стороны.'],
  ['schedule','Сиреневая','11','Расшатанная ступень','Верхняя ступень крыльца смещается под ногами.'],
  ['schedule','Набережная','14','Промокание фасада','После ремонта стена снова намокла.'],
  ['scheduled','Каштановая','8','Дренаж подвала','После ливня вода стоит у подвального входа.'],
  ['result','Сиреневая','5','Оголённый кабель','У двери в подвал виден кабель с повреждённой изоляцией.'],
  ['result','Каштановая','12','Доводчик входной двери','Дверь не закрывается до конца.'],
  ['followup','Набережная','6','Повторный осмотр кровли','Вода снова проступила у вентиляционной шахты.']
];

const visits = [
  ['schedule','Каштановая','8','Авария отопления','Температура в нескольких квартирах быстро падает после повреждения стояка. УК перекрыла участок, тепло пока не восстановлено.',null,true],
  ['schedule','Сиреневая','11','Оголённые провода у входа','После повреждения светильника у двери подъезда видны оголённые провода. УК оградила участок, ремонт ещё не выполнен.',null,true],
  ['schedule','Набережная','6','Вода у подвального окна','После дождя на общедоступном тротуаре у фасада стоит вода. Нужно осмотреть водоотвод со стороны улицы.'],
  ['schedule','Речная','23','Сломанные ограждения площадки','На открытой дворовой площадке ограждение отошло от стоек. Повреждение видно с дорожки.'],
  ['schedule','Каштановая','12','Повторная протечка стояка','УК сообщила о замене соединения, но жильцы снова заметили течь. Нужно осмотреть стояк и сверить документы о ремонте.'],
  ['schedule','Тихая','17','Перебои работы лифта','После обслуживания лифт снова останавливается между этажами. УК вывела его из эксплуатации, жильцов в кабине нет.'],
  ['schedule','Липовая','9','Неисправная вытяжка','После чистки канала тяга снова пропала. Требуется проверить работу вентиляции на месте.'],
  ['schedule','Сиреневая','5','Освещение у дворовой арки','Светильник в общедоступном проходе не включается вечером. Расположение видно с улицы.']
];

export function addInspectorPractice(db, now){
  if(db.inspectorPracticeVersion>=2)return false;
  const pendingCases=db.inspectorPracticeVersion===1?visits:[...cases,...visits];
  const at=hours=>new Date(now+hours*3600000).toISOString();
  let next=Math.max(100,...db.problems.map(p=>Number(p.id.slice(2))||0));
  for(const [stage,street,house,title,text,body,urgent] of pendingCases){
    const id='P-'+(++next);
    const message=(hours,description)=>({date:at(hours).slice(0,10),text:description,source:'Диспетчерская · демо'});
    const p={id,title,street,house,status:'review',deadline:null,reason:'УК сообщила, что проблема не решена',escalatedAt:at(-48),messages:[message(-96,text)]};
    if(urgent)p.priority='critical';
    db.problems.push(p);
    const event=(h,type,description,actor,extra={})=>db.events.push({time:at(h),id,type,description,actor,...extra});
    event(-96,'Доставка карточки','Обращение доставлено в УК','Система');
    if(title==='Перебои горячей воды'){
      for(const [h,detail] of [[-72,'На четвёртом этаже вечером снова холодная вода.'],[-50,'После восстановления подачи вода остыла и на первом этаже.']]){
        p.messages.push(message(h,detail));event(h,'Новое обращение',detail,'Система');
      }
    }
    event(-48,'Эскалация',p.reason,'Система');
    if(stage==='received')continue;
    p.inspectorStartedAt=at(-36);
    event(-36,'Рассмотрение','Дело принято на рассмотрение','Инспектор');
    if(body){
      p.reportedAt=at(-12);
      const report={time:p.reportedAt,forwarded:true,body,files:[{demoSheet:true,key:id+'-proof',name:'Материалы работ.png',type:'image/png'}]};
      p.reports=[report];p.awaitingReview=stage==='report';
      event(-12,'Отчёт о работах','УК передала отчёт и приложение','УК',{forwarded:true});
      if(stage==='revision'){
        report.revision={time:at(-6),comment:'Приложите фото внутреннего откоса после дождя.'};
        event(-6,'Доработка',report.revision.comment,'Инспектор');
      }
    }
    if(['schedule','scheduled','result','followup'].includes(stage)){
      p.visitPlannedAt=at(-24);p.reportsLocked=true;
      event(-24,'Выездная проверка','Инспектор решил провести осмотр','Инспектор');
      if(urgent){
        p.messages.unshift(message(-1,'Поступили новые сведения об ухудшении ситуации.'));
        event(-1,'Новое обращение','Поступили новые сведения об ухудшении ситуации','Система');
      }
      if(stage==='schedule')continue;
      const visit=at(stage==='scheduled'?24:-5);
      event(-20,'Назначение выезда','Назначен осмотр по адресу: ул. '+street+', '+house,'Инспектор');
      if(stage==='followup'){
        const notes='При осмотре обнаружена свежая влага у шахты. Требуется повторная проверка.';
        p.inspections=[{time:at(-4),scheduledAt:visit,fixed:false,notes}];
        event(-4,'Результат выезда',notes,'Инспектор');
      }else p.visitAt=visit;
    }
  }
  db.events.sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));
  db.inspectorPracticeVersion=2;
  return true;
}
