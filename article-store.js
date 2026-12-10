/* IndexedDB storage. Files/Blobs are structured-cloned, not stored as blob URLs. */
window.RunoArticleStore = (() => {
 'use strict';
 let opening;
 const request = r => new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 function open(){
  if(!opening) opening=new Promise((resolve,reject)=>{
   if(!window.indexedDB){reject(new Error('IndexedDB is not available in this browser.'));return;}
   const r=indexedDB.open('runo-insights-library',1);
   r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains('articles'))db.createObjectStore('articles',{keyPath:'id'});};
   r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();opening=null;};resolve(db);};
   r.onerror=()=>reject(r.error);r.onblocked=()=>reject(new Error('Close other publisher tabs and reload.'));
  }).catch(e=>{opening=null;throw e;});
  return opening;
 }
 async function transaction(mode,fn){
  const db=await open();const tx=db.transaction('articles',mode);const store=tx.objectStore('articles');
  const complete=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||new Error('Storage transaction aborted.'));tx.onerror=()=>{};});
  // Register the completion handler before any requests can complete.
  try{const result=await fn(store);await complete;return result;}catch(e){try{tx.abort();}catch(_){}await complete.catch(()=>{});throw e;}
 }
 return {
  list:()=>transaction('readonly',s=>request(s.getAll())),
  get:id=>transaction('readonly',s=>request(s.get(id))),
  save:(article,expected)=>transaction('readwrite',async s=>{
   const old=await request(s.get(article.id));
   if((old?.revision||0)!==expected)throw new Error('Article changed in another tab. Export a backup of your saved articles or reload before editing; your unsaved changes remain in this editor.');
   const saved={...article,revision:expected+1};await request(s.put(saved));return saved;
  }),
  remove:(id,revision)=>transaction('readwrite',async s=>{const old=await request(s.get(id));if(!old||old.revision!==revision)throw new Error('Article changed in another tab. Refresh the publisher.');await request(s.delete(id));}),
  addMany:articles=>transaction('readwrite',async s=>{for(const a of articles)await request(s.add({...a,revision:1}));})
 };
})();
