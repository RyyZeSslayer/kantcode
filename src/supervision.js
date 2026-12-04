export const stages={
  received:['Поступило в надзор','Изучите жалобы и основание передачи. Примите дело на рассмотрение.','pending'],
  investigating:['На рассмотрении','Проверьте хронологию и при необходимости подготовьте запрос в УК.','work'],
  report:['Отчёт на проверке','Изучите текст и приложения. Подтвердите устранение или укажите, что исправить.','work'],
  revision:['На доработке','УК получила замечания. Следующий отчёт снова поступит на проверку.','pending'],
  schedule:['Требуется назначить выезд','После третьего возврата назначьте дату и время осмотра.','review'],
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
  if(p.reports?.at(-1)?.revision)return 'revision';
  return p.inspectorStartedAt?'investigating':'received';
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
