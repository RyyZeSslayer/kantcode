export const visitTypes = {
  inspection: {label:'Инспекционный визит', hint:'Без предварительного уведомления УК (ч. 4 ст. 70 № 248-ФЗ).'},
  survey: {label:'Выездное обследование', hint:'Общедоступный объект. Без взаимодействия с УК и без её информирования (ст. 75 № 248-ФЗ).'},
  check: {label:'Выездная проверка', hint:'Копию решения направляют УК минимум за 24 часа до начала проверки (ч. 6 ст. 73 № 248-ФЗ).'},
  urgent: {label:'Неотложная внеплановая выездная проверка', hint:'Начните незамедлительно. В течение 24 часов с поступления сведений нужно начать мероприятие и известить прокуратуру. УК можно не уведомлять (ч. 12 ст. 66 № 248-ФЗ).'}
};

const day = 86400000;

export function visitError({kind, time, now, received, reason, notify, hasDecision}){
  if(!Object.hasOwn(visitTypes,kind))return 'Выберите вид мероприятия.';
  if(!Number.isFinite(time)||time<=now)return 'Выберите будущее время по часам демостенда.';
  if(kind==='check'&&time-now<day)return 'До начала проверки должно оставаться не менее 24 часов.';
  if(kind==='urgent'){
    if(!reason?.trim()||!Number.isFinite(received)||received>now)return 'Укажите основание и фактическое время поступления сведений.';
    if(time>received+day)return 'Проверку нужно начать в течение 24 часов с поступления сведений.';
  }
  if(notify&&!['check','urgent'].includes(kind))return 'Для этого вида мероприятия уведомление УК недоступно.';
  if(kind==='check'&&!notify)return 'Для выездной проверки требуется уведомление УК.';
  if(notify&&!hasDecision)return 'Приложите копию решения о проведении проверки.';
  return '';
}
