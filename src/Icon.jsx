import React from 'react';

const paths={
  pulse:"M2 13h5l3-8 4 14 3-8 2 2h3",
  home:'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z',
  statistics:'M4 4v16h16M8 16v-4m5 4V8m5 8v-6',
  houses:'M3 21h18M5 21V5h9v16m0-12h5v12M8 9h3m-3 4h3m-3 4h3',
  supervision:'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11zm-3-10 2 2 4-4',
  inspector:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM3 21v-2a5 5 0 0 1 5-5h4m7 0 3 1v2c0 2-1 4-3 5-2-1-3-3-3-5v-2z',
  company:'M3 19h18M5 19v-8l5-4v12m0-14 8 4v10m-5-7h2m-2 3h2',
  calendar:'M3 5h18v16H3zm0 5h18M7 3v4m10-4v4M7 14h2m3 0h2m3 0h1m-11 3h2m3 0h2',
  letters:'M3 5h18v14H3zM3 6l9 7 9-7',
  inbox:'M3 13l3-8h12l3 8v6H3zm0 0h5l2 3h4l2-3h5',
  journal:'M12 7v5l3 2M4.6 7A9 9 0 1 1 3 12m0-8v4h4',
  archive:'M3 4h18v5H3zm2 5v11h14V9m-9 4h4',
  guide:'M12 6v14m0-14c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1z',
  bell:'M9 21a3 3 0 0 0 6 0M18 8a6 6 0 0 0-12 0c0 7-3 8-3 9h18c0-1-3-2-3-9z',
  menu:'M4 6h16M4 12h16M4 18h16',
  down:'m6 9 6 6 6-6',
  left:'m15 6-6 6 6 6',
  right:'m9 6 6 6-6 6',
  arrow:'M4 12h15m-6-6 6 6-6 6',
  moon:'M20 15A9 9 0 0 1 9 4 9 9 0 1 0 20 15z',
  sun:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8m0-5v2m0 14v2M3 12h2m14 0h2M6 6l1 1m10 10 1 1M6 18l1-1M17 7l1-1'
};

export function Icon({name}){
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
