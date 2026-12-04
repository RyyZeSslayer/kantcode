export async function mediaStore(mode,operation){
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('pulse.report.media',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('files');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction('files',mode);
    const result=operation(tx.objectStore('files'));
    tx.oncomplete=()=>resolve(result?.result);
    tx.onabort=()=>reject(tx.error);
  });}finally{db.close();}
}
