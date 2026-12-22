(function(){
'use strict';
const $=id=>document.getElementById(id), editor=$('editor');
const localImages=new Map(), unresolved=new Map();
let featuredFile=null, featuredUrl='', featuredError='', encoderPromise=null, approved=null, busy=false, savedRange=null, replaceTarget=null, seq=0;
const MAX_BYTES=50*1024*1024, MAX_DIM=3200;
const status=(m,k='info')=>{$('status').textContent=m;$('status').dataset.kind=k;};
const slugify=s=>String(s||'').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'insight';
const safeStem=s=>slugify(String(s||'image').split(/[\\/]/).pop().replace(/\.[^.]+$/,''));
const sizeText=b=>b>=1048576?(b/1048576).toFixed(2)+' MB':Math.max(1,Math.round(b/1024))+' KB';
// The public canonical controls the default name; the user may override only the HTML filename.
function articleFilename(canonical,override=''){
 const manual=String(override||'').trim();
 let stem=manual?manual.replace(/\.html$/i,''):canonicalImageFolder(canonical);
 if(!stem||stem==='.'||stem==='..'||/[<>:"/\\|?*\x00-\x1f\x7f]/.test(stem)||/[. ]$/.test(stem)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem))throw new Error('Enter a valid HTML filename without folder paths or reserved characters.');
 if(stem.toLowerCase()==='index'){
  if(manual)throw new Error('index.html is reserved for the generated listing cards. Choose a different article filename.');
  stem='index-article';
 }
 const filename=stem+'.html';
 if(new TextEncoder().encode(filename).length>255)throw new Error('HTML filename is too long. Use a shorter name.');
 return filename;
}
function defaultFilename(canonical){
 try{return articleFilename(canonicalUrl(canonical));}catch(_){return '';}
}
function updateFilename(){$('filename').value=defaultFilename($('canonical').value);}
function setProgress(p,show=true){$('progress').style.display=show?'block':'none';$('progressBar').style.width=Math.max(0,Math.min(100,p))+'%';}
function buttons(){for(const b of document.querySelectorAll('.editor-toolbar button,#previewBtn,#openPreviewBtn,#clearFeatured,#assetList button'))b.disabled=busy;for(const b of document.querySelectorAll('.left input,.left textarea,.left select'))b.disabled=busy;$('downloadBtn').disabled=busy||!approved;$('htmlBtn').disabled=busy||!approved;editor.contentEditable=busy?'false':'true';updateLibraryButtons();}
function invalidate(){if(approved)$('previewState').textContent='Content changed — preview again before download.';approved=null;reviewed=false;markDirty();buttons();}
async function task(fn,{change=true}={}){if(busy)return;if(change)invalidate();busy=true;buttons();try{await fn();}catch(e){status(e.message||String(e),'error');}finally{busy=false;setProgress(0,false);renderAssets();buttons();if(change)markDirty();else scheduleSave();}}
function blobIsAvif(b){return b&&b.size>16&&b.type==='image/avif';}
async function verifyAvif(b){if(!blobIsAvif(b))return false;const a=new Uint8Array(await b.slice(0,256).arrayBuffer());if(String.fromCharCode(...a.slice(4,8))!=='ftyp')return false;const n=Math.min(new DataView(a.buffer).getUint32(0),a.length);for(let i=8;i+4<=n;i+=4){if(i===12)continue;const brand=String.fromCharCode(...a.slice(i,i+4));if(brand==='avif'||brand==='avis')return true;}return false;}
async function loadAvifEncoder(){if(location.protocol==='file:')throw new Error('Open the publisher on HTTPS or localhost, not file://.');if(!encoderPromise)encoderPromise=Promise.resolve(async(pixels,options)=>{let last;for(const url of ['./vendor/avif/encode.js','https://esm.sh/@jsquash/avif@2.1.1','https://cdn.jsdelivr.net/npm/@jsquash/avif@2.1.1/+esm']){try{const m=await import(url);const encode=m.encode||m.default;if(typeof encode!=='function')throw new Error('Encoder missing');const result=await encode(pixels,options);if(!await verifyAvif(new Blob([result],{type:'image/avif'})))throw new Error('Invalid AVIF result');return result;}catch(e){last=e;}}throw new Error('AVIF encoding failed. Check network/CDN access or resize the image. '+last.message);});return encoderPromise;}
async function convertToAvif(file){if(!file||!file.size)throw new Error('Empty image file.');if(file.size>MAX_BYTES)throw new Error('Image exceeds 50 MB. Resize it before importing.');const name=safeStem(file.name)+'.avif';let bitmap;try{bitmap=await createImageBitmap(file);}catch(e){throw new Error('Cannot decode '+(file.name||'image')+'. Use PNG, JPEG, WebP or AVIF.');}let canvas;try{if(await verifyAvif(file)&&Math.max(bitmap.width,bitmap.height)<=MAX_DIM)return new File([file],name,{type:'image/avif'});const scale=Math.min(1,MAX_DIM/Math.max(bitmap.width,bitmap.height));canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error('Canvas unavailable.');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);let out=await new Promise(resolve=>{try{canvas.toBlob(resolve,'image/avif',.82);}catch(_){resolve(null);}});if(!await verifyAvif(out)){const encode=await loadAvifEncoder();out=new Blob([await encode(ctx.getImageData(0,0,canvas.width,canvas.height),{quality:78,qualityAlpha:85,speed:8,subsample:3})],{type:'image/avif'});}if(!await verifyAvif(out))throw new Error('Encoder returned a non-AVIF file.');const check=await createImageBitmap(out);check.close();return new File([out],name,{type:'image/avif'});}finally{bitmap.close();if(canvas){canvas.width=1;canvas.height=1;}}}
function addImageFile(file){const url=URL.createObjectURL(file);localImages.set(url,file);return url;}
function blobToDataUrl(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=()=>reject(new Error('Could not prepare image preview.'));r.readAsDataURL(blob);});}
function captureRange(){const sel=getSelection();if(sel?.rangeCount){const r=sel.getRangeAt(0);if(editor.contains(r.commonAncestorContainer))return r.cloneRange();}if(savedRange&&editor.contains(savedRange.commonAncestorContainer))return savedRange.cloneRange();const r=document.createRange();r.selectNodeContents(editor);r.collapse(false);return r;}
function insertFragment(frag,range){const r=range&&editor.contains(range.commonAncestorContainer)?range:captureRange();const last=frag.lastChild;if(!last)return;r.deleteContents();r.insertNode(frag);r.setStartAfter(last);r.collapse(true);savedRange=r.cloneRange();const sel=getSelection();sel.removeAllRanges();sel.addRange(r);}
function focusEditor(){if(busy)return;editor.focus();if(savedRange&&editor.contains(savedRange.commonAncestorContainer)){const s=getSelection();s.removeAllRanges();s.addRange(savedRange);}}
const idFor=()=> 'image-'+(++seq);
function makeImage(alt=''){const img=document.createElement('img');img.dataset.imageId=idFor();img.alt=alt;return img;}
function figure(img){const fig=document.createElement('figure');fig.className='wp-block-image';fig.append(img);return fig;}
function resolveImage(img,file){img.src=addImageFile(file);delete img.dataset.avifMissing;unresolved.delete(img.dataset.imageId);}
function markMissing(img,source,file,error){img.removeAttribute('src');img.dataset.avifMissing='true';unresolved.set(img.dataset.imageId,{source,file,error});if(!img.alt)img.alt='Image needs replacement';}
function allowedImage(s){return /^(https?:\/\/|blob:|data:image\/|file:)/i.test(s||'')?s:'';}
function safeLink(s){try{const u=new URL(s,'https://runo.ai/');return ['https:','http:','mailto:','tel:'].includes(u.protocol)?u.href:'';}catch(_){return '';}}
function imageSources(n){
 const values=['src','data-src','data-original','data-original-src','data-lazy-src','data-image-source','data-url','o:href'].map(k=>n.getAttribute(k));
 for(const attr of ['srcset','data-srcset']){const value=n.getAttribute(attr)||'';if(value.startsWith('data:image/')){values.push(value.split(/\s+/)[0]);}else for(const candidate of value.split(','))values.push(candidate.trim().split(/\s+/)[0]);}
 return [...new Set(values.map(v=>allowedImage((v||'').trim())).filter(Boolean))].sort((a,b)=>Number(/^(data:image\/|blob:)/i.test(b))-Number(/^(data:image\/|blob:)/i.test(a)));
}
function setImageSources(img,n,images=localImages){const sources=imageSources(n);const local=sources.find(src=>images.has(src));if(local)img.setAttribute('src',local);else if(sources.length){img.dataset.imageSource=sources[0];img.dataset.imageSources=JSON.stringify(sources);}}
// Docs often uses a one-cell table to draw a text callout. Keep real data tables intact.
function calloutCell(table){
 if(table.localName!=='table'||table.parentElement?.closest('table')||table.querySelector('table,caption,thead,tfoot'))return null;
 const rows=table.rows;
 if(rows.length!==1||rows[0].cells.length!==1)return null;
 const cell=rows[0].cells[0];
 if(cell.localName!=='td'||cell.colSpan!==1||cell.rowSpan!==1||!cell.textContent.trim())return null;
 return cell;
}
function normalizeCallout(box){
 // Preserve paragraphs/lists and wrap bare inline runs in a paragraph.
 const blockTags=new Set(['P','DIV','H2','BLOCKQUOTE','PRE','UL','OL','FIGURE','TABLE','HR']);
 let paragraph=null;
 for(const child of [...box.childNodes]){
  if(child.nodeType===1&&blockTags.has(child.tagName)){paragraph=null;continue;}
  if(!paragraph){
   if(child.nodeType===3&&!child.textContent.trim())continue;
   paragraph=document.createElement('p');box.insertBefore(paragraph,child);
  }
  paragraph.append(child);
 }
 // Google Docs uses styled spans for bold labels; use semantic strong in the callout.
 for(const span of box.querySelectorAll('span')){
  if(span.style.fontWeight!=='bold')continue;
  span.style.removeProperty('font-weight');
  const strong=span.closest('strong')?null:document.createElement('strong');
  if(strong){
   if(span.style.cssText)strong.style.cssText=span.style.cssText;
   strong.append(...span.childNodes);span.replaceWith(strong);
  }else if(!span.style.cssText){span.replaceWith(...span.childNodes);}
 }
}
const CALLOUT_STYLE='.blog-content .summary-highlight{background:#fff6f2;border-left:3px solid #ff5730;border-radius:0 14px 14px 0;padding:24px 28px;margin:20px 0;overflow-wrap:anywhere}.blog-content .summary-highlight p{margin:0}.blog-content .summary-highlight p+p{margin-top:12px}';

// Build new elements from an inert template: never insert raw clipboard HTML into the editor.
function sanitize(html,images=localImages){const t=document.createElement('template');t.innerHTML=html;const out=document.createDocumentFragment();const allowed=new Set('p div h1 h2 h3 h4 h5 h6 br strong b em i u s strike del sub sup blockquote pre code ul ol li a table thead tbody tfoot tr th td figure figcaption hr span img'.split(' '));const drop=new Set('script style iframe object embed form button input textarea select meta link head title svg math video audio canvas noscript'.split(' '));function visit(n,parent,inHeading=false){if(n.nodeType===3){parent.append(document.createTextNode(n.nodeValue));return;}if(n.nodeType!==1)return;let tag=n.localName.toLowerCase();if(drop.has(tag))return;if(tag==='picture'){for(const c of n.childNodes)if(c.nodeType===1&&c.localName==='img')visit(c,parent,inHeading);return;}if(/imagedata$/.test(tag)){const img=makeImage(n.getAttribute('alt')||'');setImageSources(img,n,images);parent.append(img);return;}if(tag==='table'){
 const cell=calloutCell(n);
 if(cell){
  const box=document.createElement('div');box.className='summary-highlight';
  for(const c of cell.childNodes)visit(c,box,inHeading);
  normalizeCallout(box);
  if(box.textContent.trim()||box.querySelector('img')){parent.append(box);return;}
 }
}if(!allowed.has(tag)){for(const c of n.childNodes)visit(c,parent,inHeading);return;}if(/^h[1-6]$/.test(tag)){tag='h2';inHeading=true;}if(inHeading&&['span','strong','b'].includes(tag)){for(const c of n.childNodes)visit(c,parent,inHeading);return;}if(tag==='b'&&n.style.fontWeight==='normal'){for(const c of n.childNodes)visit(c,parent,inHeading);return;}if(tag==='b')tag='strong';if(tag==='i')tag='em';if(tag==='img'){const img=makeImage(n.getAttribute('alt')||'');if(n.dataset.imageId)img.dataset.imageId=n.dataset.imageId;setImageSources(img,n,images);if(n.dataset.avifMissing)img.dataset.avifMissing='true';parent.append(img);return;}const el=document.createElement(tag);if(tag==='a'){const href=safeLink(n.getAttribute('href')||'');if(n.getAttribute('href')&&href)el.href=href;}if(tag==='td'||tag==='th')for(const k of ['rowspan','colspan']){const v=Number(n.getAttribute(k));if(Number.isInteger(v)&&v>0&&v<=100)el.setAttribute(k,String(v));}if(tag==='ol'){const v=Number(n.getAttribute('start'));if(Number.isInteger(v)&&v>0)el.start=v;}if(tag==='figure')el.className='wp-block-image';const isCallout=tag==='div'&&n.classList.contains('summary-highlight');if(isCallout)el.className='summary-highlight';const css=n.style;const align=css.textAlign;if(!inHeading&&['left','center','right','justify'].includes(align))el.style.textAlign=align;if(!inHeading&&tag==='span'){if(css.fontWeight==='bold'||Number(css.fontWeight)>=600)el.style.fontWeight='bold';if(css.fontStyle==='italic')el.style.fontStyle='italic';if(/underline/.test(css.textDecoration))el.style.textDecoration='underline';if(/line-through/.test(css.textDecoration))el.style.textDecoration='line-through';}for(const c of n.childNodes)visit(c,el,inHeading);if(isCallout)normalizeCallout(el);parent.append(el);}for(const n of t.content.childNodes)visit(n,out);return out;}
function imageFiles(files){return files.filter(f=>f&&f.size&&((f.type||'').startsWith('image/')||/\.(png|jpe?g|gif|webp|avif|bmp|tiff?|svg)$/i.test(f.name||'')));}
async function equalFiles(a,b){if(a.size!==b.size)return false;const x=new Uint8Array(await a.arrayBuffer()),y=new Uint8Array(await b.arrayBuffer());return x.every((v,i)=>v===y[i]);}
async function dedupFiles(files){const out=[];for(const f of imageFiles(files)){let duplicate=false;for(const x of out)if(await equalFiles(f,x)){duplicate=true;break;}if(!duplicate)out.push(f);}return out;}
async function fetchImage(src){if(!/^(https?:\/\/|blob:|data:image\/)/i.test(src||''))return null;let url;try{url=new URL(src,location.href);}catch(_){return null;}const modes=['omit'];if(url.protocol==='https:'&&/(^|\.)googleusercontent\.com$/.test(url.hostname))modes.push('include');for(const credentials of modes){try{const r=await fetch(src,{mode:'cors',credentials,referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)});if(!r.ok)continue;const len=Number(r.headers.get('content-length'));if(len>MAX_BYTES)continue;const b=await r.blob();if(!b.size||b.size>MAX_BYTES||(!b.type.startsWith('image/')&&!/^(blob:|data:image\/)/i.test(src)))continue;return new File([b],'pasted-image.'+(b.type.split('/')[1]||'img'),{type:b.type});}catch(_){}}return null;}
async function pastePayload(html,text,files,range,replace=false,clipboard=false){status('Reading copied content…');setProgress(5);const wrap=document.createDocumentFragment();if(html)wrap.append(sanitize(html));if(!wrap.textContent.trim()&&!wrap.querySelector('img')&&text)for(const line of text.split(/\r?\n/)){const p=document.createElement('p');p.textContent=line||'\u00a0';wrap.append(p);}let available=await dedupFiles(files);let imgs=[...wrap.querySelectorAll('img')];const records=[];for(const img of imgs){const source=img.dataset.imageSource||img.getAttribute('src')||'';let sources=[source];try{sources=[...new Set([source,...JSON.parse(img.dataset.imageSources||'[]')])];}catch(_){}delete img.dataset.imageSource;delete img.dataset.imageSources;let file=null;for(const candidate of sources){file=localImages.get(candidate)||await fetchImage(candidate);if(file)break;}if(file){for(let j=0;j<available.length;j++)if(await equalFiles(file,available[j])){available.splice(j,1);break;}}records.push({img,source,file});}
// Only match remaining clipboard binaries by document order if the number of missing slots agrees.
const missing=records.filter(r=>!r.file);if(missing.length&&missing.length===available.length){for(const r of missing)r.file=available.shift();}
// An image-only paste (or clipboard files without HTML image positions) still preserves every file.
if(!imgs.length){for(const file of available){const img=makeImage();wrap.append(figure(img));records.push({img,source:'',file});}available=[];}
let done=0,failed=0;for(let i=0;i<records.length;i++){const {img,source,file}=records[i];status('Converting article image '+(i+1)+' of '+records.length+' to AVIF…');setProgress(10+Math.round(85*(i+1)/Math.max(1,records.length)));try{if(!file)throw new Error('Clipboard did not expose image bytes (or the source blocked access).');resolveImage(img,await convertToAvif(file));done++;}catch(e){markMissing(img,source,file,e.message);failed++;}}
// Ambiguous extra files must not be silently assigned to the wrong image. Retain them visibly at the end.
for(const file of available){const img=makeImage('Unmatched clipboard image');wrap.append(figure(img));try{resolveImage(img,await convertToAvif(file));done++;}catch(e){markMissing(img,'',file,e.message);failed++;}}
if(replace){editor.replaceChildren();const r=document.createRange();r.selectNodeContents(editor);r.collapse(true);range=r;}insertFragment(wrap,range);if(clipboard&&!records.length&&!available.length){status('Text pasted. The clipboard supplied no readable image elements or image files. If the original contains images, use Import Google Docs ZIP or Import DOCX.','warning');return;}status('Content imported. '+done+' AVIF image(s) ready.'+(failed?' '+failed+' need attention in the image list.':'')+(available.length?' '+available.length+' unmatched clipboard image(s) appended; review their positions.':''),failed||available.length?'warning':'success');}
function renderAssets(){const imgs=[...editor.querySelectorAll('img')],list=$('assetList');list.replaceChildren();let ok=0,total=0;for(let i=0;i<imgs.length;i++){const img=imgs[i],file=localImages.get(img.getAttribute('src')),missing=!file;const row=document.createElement('div');row.className='asset-row';row.dataset.missing=String(missing);if(file){ok++;total+=file.size;const thumb=document.createElement('img');thumb.src=img.src;thumb.alt='';row.append(thumb);}const text=document.createElement('div');text.className='asset-text';text.textContent='Content image '+(i+1)+(file?' · AVIF':' · Needs image');const small=document.createElement('small');small.textContent=file?sizeText(file.size):(unresolved.get(img.dataset.imageId)?.error||'Image unavailable; replace or remove it.');text.append(small);row.append(text);for(const [name,action] of [['Replace',()=>{replaceTarget=img;$('replaceImage').click();}],['Remove',()=>{img.remove();invalidate();renderAssets();status('Image removed. Preview again before downloading.');}]]){const b=document.createElement('button');b.type='button';b.className='btn';b.textContent=name;b.disabled=busy;b.onclick=action;row.append(b);}if(missing){const b=document.createElement('button');b.type='button';b.className='btn';b.textContent='Retry';b.disabled=busy;b.onclick=()=>task(async()=>{const r=unresolved.get(img.dataset.imageId);const file=r?.file||await fetchImage(r?.source);if(!file)throw new Error('Image is still unavailable. Use Replace or import DOCX.');resolveImage(img,await convertToAvif(file));status('Image recovered. Preview again.','success');});row.append(b);}list.append(row);}$('assetSummary').textContent=imgs.length?`${ok} of ${imgs.length} content images ready · ${sizeText(total)} AVIF assets`:'No article images yet.';const feature=$('featuredInfo');feature.replaceChildren();feature.hidden=!featuredFile&&!featuredError;$('clearFeatured').hidden=feature.hidden;if(featuredFile){const thumb=document.createElement('img');thumb.src=featuredUrl;thumb.alt='Featured image';let name;try{name=canonicalFeaturedName();}catch(_){name='Enter a valid canonical URL to name the featured image';}feature.append(thumb,document.createTextNode(name+' · '+sizeText(featuredFile.size)));}else if(featuredError)feature.textContent=featuredError;}
function getClipboard(e){const cd=e.clipboardData;return {html:cd?.getData('text/html')||'',text:cd?.getData('text/plain')||'',files:[...Array.from(cd?.items||[]).filter(x=>x.kind==='file').map(x=>x.getAsFile()).filter(Boolean),...Array.from(cd?.files||[])]};}
function clipboardImageStats(html){const t=document.createElement('template');t.innerHTML=html||'';const nodes=[...t.content.querySelectorAll('*')].filter(n=>n.localName==='img'||/imagedata$/.test(n.localName));return {count:nodes.length,embedded:nodes.filter(n=>imageSources(n).some(src=>/^(data:image\/|blob:)/i.test(src))).length};}
async function readRichClipboard(){
 if(!navigator.clipboard?.read)throw new Error('Clipboard read is unavailable. Use Ctrl+V inside the editor.');
 let items;try{items=await navigator.clipboard.read({unsanitized:['text/html']});}catch(e){if(e.name==='NotAllowedError'||e.name==='SecurityError')throw e;items=await navigator.clipboard.read();}
 const result={html:'',text:'',files:[]};for(const item of items){for(const type of item.types){try{const blob=await item.getType(type);if(type==='text/html'&&!result.html)result.html=await blob.text();else if(type==='text/plain'&&!result.text)result.text=await blob.text();else if(type.startsWith('image/'))result.files.push(new File([blob],'clipboard.'+type.split('/')[1],{type}));}catch(_){/* A failed representation must not discard the others. */}}}return result;
}
function mergeClipboard(eventData,raw){const a=clipboardImageStats(eventData.html),b=clipboardImageStats(raw.html);const html=(b.count>a.count||(b.count===a.count&&b.embedded>a.embedded)||(!eventData.html&&raw.html))?raw.html:eventData.html;const chosen=clipboardImageStats(html);return {html,text:eventData.text||raw.text,files:[...eventData.files,...(chosen.count&&chosen.count===chosen.embedded?[]:raw.files)]};}
editor.addEventListener('paste',e=>{e.preventDefault();if(busy)return;const initial=getClipboard(e),range=captureRange();
 // Ask for higher-fidelity HTML only when the normal paste is missing image data.
 const stats=clipboardImageStats(initial.html);
 const mayNeedRecovery=!imageFiles(initial.files).length&&(!initial.html?!!initial.text:(stats.count>stats.embedded||(!stats.count&&/google-docs|docs-internal-guid|googleusercontent/i.test(initial.html))));
 const recovery=mayNeedRecovery&&navigator.clipboard?.read?readRichClipboard().catch(()=>null):Promise.resolve(null);
 task(async()=>{const raw=await recovery;const data=raw?mergeClipboard(initial,raw):initial;await pastePayload(data.html,data.text,data.files,range,false,true);}).then(focusEditor);
});
$('pasteBtn').onclick=()=>{if(busy)return;const range=captureRange();task(async()=>{let data;try{data=await readRichClipboard();}catch(e){throw new Error('Clipboard access unavailable. Allow clipboard permission in Chrome/Edge or press Ctrl+V inside the editor.');}if(!data.html&&!data.text&&!data.files.length)throw new Error('Clipboard is empty. Copy your document again.');await pastePayload(data.html,data.text,data.files,range,false,true);}).then(focusEditor);};
editor.addEventListener('dragover',e=>e.preventDefault());editor.addEventListener('drop',e=>{e.preventDefault();if(busy)return;const files=imageFiles([...e.dataTransfer.files]);if(!files.length)return;const r=document.caretRangeFromPoint?.(e.clientX,e.clientY)||captureRange();task(()=>pastePayload('','',files,r)).then(focusEditor);});
document.addEventListener('selectionchange',()=>{if(busy)return;const sel=getSelection();if(sel?.rangeCount&&editor.contains(sel.getRangeAt(0).commonAncestorContainer))savedRange=sel.getRangeAt(0).cloneRange();});
editor.addEventListener('input',()=>{invalidate();renderAssets();});
$('replaceImage').onchange=e=>{const file=e.target.files[0],img=replaceTarget;e.target.value='';if(!file||!img||!editor.contains(img))return;task(async()=>{status('Converting replacement image…');resolveImage(img,await convertToAvif(file));status('Image replaced. Preview again.','success');});};
$('featured').onchange=e=>{const f=e.target.files[0];task(async()=>{if(featuredUrl){URL.revokeObjectURL(featuredUrl);localImages.delete(featuredUrl);}featuredFile=null;featuredUrl='';featuredError='';if(!f){status('Featured image removed.');return;}try{status('Converting featured image…');setProgress(15);featuredFile=await convertToAvif(f);featuredUrl=addImageFile(featuredFile);status('Featured image converted to AVIF. Its filename follows the canonical URL.','success');}catch(e){featuredError='Featured image failed: '+e.message;throw e;}});};
$('clearFeatured').onclick=()=>{if(busy)return;if(featuredUrl){URL.revokeObjectURL(featuredUrl);localImages.delete(featuredUrl);}featuredFile=null;featuredUrl='';featuredError='';$('featured').value='';invalidate();renderAssets();status('Featured image removed. Preview again.');};
$('inlineImageBtn').onclick=()=>{$('inlineImages').click();};$('inlineImages').onchange=e=>{const files=[...e.target.files],range=captureRange();e.target.value='';if(files.length)task(()=>pastePayload('','',files,range)).then(focusEditor);};
let mammothPromise=null;function loadMammoth(){if(window.mammoth)return Promise.resolve(window.mammoth);if(!mammothPromise)mammothPromise=(async()=>{for(const src of ['./vendor/mammoth/mammoth.browser.min.js','https://unpkg.com/mammoth@1.9.0/mammoth.browser.min.js','https://cdn.jsdelivr.net/npm/mammoth@1.9.0/mammoth.browser.min.js']){try{await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=src;s.onload=resolve;s.onerror=()=>{s.remove();reject(new Error('DOCX library unavailable'));};document.head.append(s);});if(window.mammoth)return window.mammoth;}catch(_){}}throw new Error('DOCX reader could not load. Check internet access.');})().catch(e=>{mammothPromise=null;throw e;});return mammothPromise;}
$('importDocxBtn').onclick=()=>{$('docxFile').click();};$('docxFile').onchange=e=>{const file=e.target.files[0];e.target.value='';if(!file)return;if(!/\.docx$/i.test(file.name)){status('Select a .docx document.','error');return;}if(editor.textContent.trim()||editor.querySelector('img'))if(!confirm('Replace the current article with the DOCX content?'))return;task(async()=>{status('Reading DOCX and extracting embedded images…');setProgress(5);const mammoth=await loadMammoth();const result=await mammoth.convertToHtml({arrayBuffer:await file.arrayBuffer()},{convertImage:mammoth.images.imgElement(async img=>({src:'data:'+img.contentType+';base64,'+await img.read('base64')}))});if(!result.value.trim())throw new Error('DOCX has no readable content.');await pastePayload(result.value,'',[],null,true);}).then(focusEditor);};
// Google Docs HTML ZIP: map each relative image reference to its original local file.
async function importWebZip(file){
 if(!window.JSZip)throw new Error('ZIP reader unavailable. Ensure vendor/jszip/jszip.min.js is deployed.');
 if(file.size>MAX_BYTES*2)throw new Error('ZIP exceeds 100 MB. Reduce the document size.');
 const zip=await JSZip.loadAsync(await file.arrayBuffer());
 const entries=Object.values(zip.files).filter(e=>!e.dir);
 if(entries.length>2000)throw new Error('ZIP contains too many files.');
 const htmlFiles=entries.filter(e=>/\.html?$/i.test(e.name)&&!e.name.startsWith('__MACOSX/'));
 if(htmlFiles.length!==1)throw new Error('Select a Google Docs Web Page ZIP containing one HTML document.');
 const htmlEntry=htmlFiles[0];if(htmlEntry._data.uncompressedSize>20*1024*1024)throw new Error('HTML document exceeds 20 MB.');
 const t=document.createElement('template');t.innerHTML=await htmlEntry.async('string');
 const urls=new Map();let total=0;
 try{
  for(const img of t.content.querySelectorAll('img')){
   const raw=img.getAttribute('src')||img.getAttribute('data-src')||'';
   if(!raw||/^(data:|blob:|https?:|file:|\/\/)/i.test(raw))continue;
   let path;try{const base=new URL(htmlEntry.name.split('/').map(encodeURIComponent).join('/'),'https://local.invalid/');const url=new URL(raw,base);if(url.origin!=='https://local.invalid')continue;path=decodeURIComponent(url.pathname.slice(1));}catch(_){continue;}
   const entry=zip.file(path);if(!entry)continue;
   const ext=path.split('.').pop().toLowerCase();const type={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',avif:'image/avif',bmp:'image/bmp',svg:'image/svg+xml',tif:'image/tiff',tiff:'image/tiff'}[ext];if(!type)continue;
   if(!urls.has(path)){const bytes=entry._data.uncompressedSize;if(!Number.isFinite(bytes)||bytes>MAX_BYTES||total+bytes>MAX_BYTES*4)throw new Error('Embedded images exceed the import size limit.');total+=bytes;const blob=await entry.async('blob');urls.set(path,URL.createObjectURL(new Blob([blob],{type})));}
   img.setAttribute('src',urls.get(path));
  }
  await pastePayload(t.innerHTML,'',[],null,true);
 }finally{for(const url of urls.values())URL.revokeObjectURL(url);}
}
$('importWebZipBtn').onclick=()=>$('webZipFile').click();
$('webZipFile').onchange=e=>{const file=e.target.files[0];e.target.value='';if(!file)return;if((editor.textContent.trim()||editor.querySelector('img'))&&!confirm('Replace the current article with the Google Docs ZIP content?'))return;task(async()=>{status('Extracting Google Docs HTML and embedded images…');await importWebZip(file);}).then(focusEditor);};
for(const b of document.querySelectorAll('.editor-toolbar button'))b.addEventListener('mousedown',e=>e.preventDefault());
function command(cmd,arg=null){if(busy)return;focusEditor();document.execCommand(cmd,false,arg);invalidate();renderAssets();}
for(const b of document.querySelectorAll('[data-cmd]'))b.onclick=()=>command(b.dataset.cmd);for(const b of document.querySelectorAll('[data-block]'))b.onclick=()=>command('formatBlock',b.dataset.block);$('linkBtn').onclick=()=>{const u=prompt('Enter link URL');if(u){const safe=safeLink(u);if(safe)command('createLink',safe);else status('Invalid link URL.','error');}};$('clearFormat').onclick=()=>command('removeFormat');
function canonicalUrl(value=$('canonical').value){const raw=value.trim();if(!raw)throw new Error('Enter the canonical URL.');let u;try{u=new URL(raw);}catch(_){throw new Error('Enter a valid absolute canonical URL, including https://.');}if(!/^https?:$/.test(u.protocol))throw new Error('Canonical URL must use HTTP or HTTPS.');return u.href;}
function canonicalImageFolder(canonical=canonicalUrl()){
 const segment=new URL(canonical).pathname.replace(/\/+$/,'').split('/').pop();
 let stem;try{stem=decodeURIComponent(segment).replace(/\.html$/i,'');}catch(_){throw new Error('Invalid canonical URL filename.');}
 if(!stem||stem==='.'||stem==='..'||/[<>:"/\\|?*\x00-\x1f\x7f]/.test(stem)||/[. ]$/.test(stem)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem))throw new Error('Canonical URL must end in a valid article filename.');
 return stem;
}
function canonicalFeaturedName(canonical=canonicalUrl()){return canonicalImageFolder(canonical)+'.avif';}
function articleImagePath(canonical){
 return 'assets/'+encodeURIComponent(canonicalImageFolder(canonical))+'/';
}
function imageExportPath(page,name){return 'assets/'+page.imageFolder+'/'+name;}
function seoDescription(fields,content){
 const explicit=fields('metaDescription').value.trim();if(explicit)return explicit;
 const summary=fields('summary').value.trim();
 const plain=(summary||content.textContent||'').replace(/\s+/g,' ').trim();
 if(!plain)throw new Error('Enter a meta description for this article.');
 if(plain.length<=160)return plain;
 const cut=plain.slice(0,157);const space=cut.lastIndexOf(' ');return (space>100?cut.slice(0,space):cut).trimEnd()+'…';
}
function setPageMetadata(doc,{title,desc,keys,canonical,robots,socialImage}){
 const head=doc.head;
 const names=new Set(['description','keywords','robots','twitter:title','twitter:description','twitter:card','twitter:image','twitter:url']);
 const props=new Set(['og:title','og:description','og:image','og:url','og:type']);
 for(const el of head.querySelectorAll('title,meta,link')){
  const name=(el.getAttribute('name')||'').toLowerCase(),prop=(el.getAttribute('property')||'').toLowerCase(),equiv=(el.getAttribute('http-equiv')||'').toLowerCase();
  if(el.tagName==='TITLE'||(el.tagName==='LINK'&&(el.getAttribute('rel')||'').toLowerCase().split(/\s+/).includes('canonical'))||(el.tagName==='META'&&(names.has(name)||props.has(prop)||names.has(prop)||props.has(name)||name==='viewport'||el.hasAttribute('charset')||equiv==='x-ua-compatible')))el.remove();
 }
 const block=doc.createDocumentFragment();
 const meta=(attrs)=>{const el=doc.createElement('meta');for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value);block.appendChild(el);};
 meta({charset:'utf-8'});
 const titleEl=doc.createElement('title');titleEl.textContent=title;block.appendChild(titleEl);
 meta({name:'description',content:desc});
 meta({property:'og:title',content:title});meta({property:'og:description',content:desc});
 meta({name:'twitter:title',content:title});meta({name:'twitter:description',content:desc});
 const link=doc.createElement('link');link.rel='canonical';link.href=canonical;block.appendChild(link);
 meta({'http-equiv':'X-UA-Compatible',content:'IE=edge'});
 meta({name:'viewport',content:'width=device-width, initial-scale=1.0, maximum-scale=1'});
 meta({name:'robots',content:robots||'index, follow'});if(keys)meta({name:'keywords',content:keys});
 for(const [property,content] of Object.entries({'og:type':'article','og:image':socialImage,'og:url':canonical}))meta({property,content});
 for(const [name,content] of Object.entries({'twitter:card':'summary_large_image','twitter:image':socialImage,'twitter:url':canonical}))meta({name,content});
 head.prepend(block);
}

async function manifest(canonical,{editor,localImages,featuredFile,featuredError}=liveContext()){if(featuredError)throw new Error('Featured image failed conversion. Re-upload or clear it before preview.');const files=[],map=new Map(),used=new Set();let featuredName='';if(featuredFile){if(!await verifyAvif(featuredFile))throw new Error('Featured image is not valid AVIF.');featuredName=canonicalFeaturedName(canonical);used.add(featuredName.toLowerCase());files.push({name:featuredName,file:featuredFile});}let i=0;for(const img of editor.querySelectorAll('img')){const src=img.getAttribute('src')||'',f=localImages.get(src);i++;if(!f||!await verifyAvif(f))throw new Error('Content image '+i+' is missing or not AVIF. Replace or remove it in the image list.');if(map.has(src))continue;let n=i+'.avif';while(used.has(n.toLowerCase()))n='content-'+n;used.add(n.toLowerCase());map.set(src,n);files.push({name:n,file:f});}return {files,map,featuredName};}
// Build one document from the independently editable website templates.
const PUBLISHER_BUILD='2026-12-22-r4';
function assembleWebsiteTemplate(headerHtml,footerHtml,articleHtml){
 const parser=new DOMParser();
 const headerDoc=parser.parseFromString(headerHtml,'text/html');
 const footerDoc=parser.parseFromString(footerHtml,'text/html');
 const articleDoc=parser.parseFromString(articleHtml,'text/html');
 const websiteHeader=headerDoc.querySelectorAll('body > header');
 const websiteFooter=footerDoc.querySelectorAll('body > footer');
 const article=articleDoc.querySelectorAll('body > main.blog-page-wrap');
 if(websiteHeader.length!==1)throw new Error('header.html must contain exactly one top-level website <header>. Check that the uploaded file is the website header, not the publisher index.html.');
 if(!headerDoc.head.querySelector('title,meta,link,style,script'))throw new Error('header.html is missing the website head (metadata/CSS/scripts). Use your website header template, which includes the document head.');
 if(headerDoc.querySelector('footer,main.blog-page-wrap,.blog-content'))throw new Error('header.html includes an article or footer. Keep only the document head and shared website header.');
 if(websiteFooter.length!==1)throw new Error('footer.html must contain exactly one top-level website <footer>. Check that the correct footer file was uploaded.');
 if(footerDoc.querySelector('header,main.blog-page-wrap,.blog-content'))throw new Error('footer.html includes a website header or article. Keep only the footer and its scripts.');
 if(article.length!==1||article[0].querySelectorAll('.blog-content').length!==1)throw new Error('The publisher index.html article template is incomplete. Upload the index.html from this release.');
 // The HTML parser closes fragments automatically; no string-level body/html closure checks are needed.
 // Append each fragment to the header document's own body rather than concatenating closing tags.
 for(const node of Array.from(articleDoc.body.childNodes))headerDoc.body.appendChild(headerDoc.importNode(node,true));
 // A standalone footer may have resource scripts/styles in its head; preserve them with the footer.
 for(const node of Array.from(footerDoc.head.children))if(node.matches('script,style,link[rel="stylesheet"]'))headerDoc.head.appendChild(headerDoc.importNode(node,true));
 for(const node of Array.from(footerDoc.body.childNodes))headerDoc.body.appendChild(headerDoc.importNode(node,true));
 if(headerDoc.querySelectorAll('body > header').length!==1||headerDoc.querySelectorAll('body > main.blog-page-wrap').length!==1||headerDoc.querySelectorAll('body > footer').length!==1)throw new Error('Website templates could not be assembled into one header, article and footer.');
 return '<!doctype html>\n'+headerDoc.documentElement.outerHTML;
}
async function loadWebsiteTemplate(){
 if(location.protocol==='file:')throw new Error('Open the publisher through localhost or HTTPS, not by double-clicking index.html.');
 $('templateState').textContent='Build '+PUBLISHER_BUILD+' · Loading website templates…';
 try {
  const stamp=Date.now().toString();
  const parts=await Promise.all(['header.html','footer.html'].map(async name=>{
   const url=new URL(name,location.href);
   url.searchParams.set('publisher-build',PUBLISHER_BUILD);
   url.searchParams.set('t',stamp);
   const response=await fetch(url,{cache:'no-store',...(typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function'?{signal:AbortSignal.timeout(15000)}:{})});
   if(!response.ok)throw new Error(name+' returned HTTP '+response.status+' at '+url.pathname+'. Upload both template files beside the publisher index.html.');
   const content=await response.text();
   if(!content.trim())throw new Error(name+' is empty.');
   return content;
  }));
  const html=assembleWebsiteTemplate(parts[0],parts[1],window.RUNO_INSIGHTS_ARTICLE);
  $('templateState').textContent='Build '+PUBLISHER_BUILD+' · Website templates loaded · '+new Date().toLocaleTimeString();
  return html;
 }catch(e){$('templateState').textContent='Build '+PUBLISHER_BUILD+' · Template loading failed — '+e.message;throw new Error('Cannot load website templates ['+PUBLISHER_BUILD+']: '+e.message);}
}
const FEED_MODAL_SCRIPT = "\n         document.addEventListener('DOMContentLoaded', function () {\n            'use strict';\n\n            let modalTriggered = false;\n            const scrollThreshold = 30;\n\n            function checkScroll() {\n               if (modalTriggered) return;\n\n               const scrollTop = window.scrollY;\n               const scrollHeight = document.documentElement.scrollHeight - window.innerHeight;\n\n               if (scrollHeight <= 0) return;\n\n               const scrollPercentage = (scrollTop / scrollHeight) * 100;\n\n               if (scrollPercentage >= scrollThreshold) {\n                  const modalElement = document.getElementById('requestDemoModal');\n\n                  if (!modalElement || typeof bootstrap === 'undefined') return;\n\n                  // Avoid opening when another modal is already visible.\n                  if (document.querySelector('.modal.show')) return;\n\n                  modalTriggered = true;\n\n                  const demoModal = bootstrap.Modal.getOrCreateInstance(modalElement);\n                  demoModal.show();\n\n                  window.removeEventListener('scroll', checkScroll);\n               }\n            }\n\n            // Prevent automatic reopening if the visitor opens the form manually.\n            const modalElement = document.getElementById('requestDemoModal');\n\n            if (modalElement) {\n               modalElement.addEventListener('show.bs.modal', function () {\n                  modalTriggered = true;\n                  window.removeEventListener('scroll', checkScroll);\n               });\n            }\n\n            window.addEventListener('scroll', checkScroll, {passive: true});\n         });\n      ";
function applyArticleType(doc,type){
 for(const script of doc.querySelectorAll('script')){
  const code=script.textContent;
  if(script.hasAttribute('data-runo-feed-modal')||(/\bscrollThreshold\s*=\s*30\b/.test(code)&&/\bmodalTriggered\b/.test(code)&&/requestDemoModal/.test(code)&&/checkScroll/.test(code)))script.remove();
 }
 if(type==='feed'){
  const script=doc.createElement('script');
  script.setAttribute('data-runo-feed-modal','');
  script.textContent=FEED_MODAL_SCRIPT;
  doc.body.appendChild(script);
 }
}
function applySidebarCta(doc,fields){
 const heading=fields('ctaHeading').value.trim(),description=fields('ctaDescription').value.trim();
 if(!heading||!description)throw new Error('Enter both the CTA heading and CTA description.');
 const box=doc.querySelector('.blog-sidebar .blog-cta-box');
 if(!box?.querySelector('h2')||!box.querySelector('p'))throw new Error('Template is missing the sidebar CTA heading or description.');
 box.querySelector('h2').textContent=heading;
 box.querySelector('p').textContent=description;
}

async function buildPage(mode,templateHtml,context=liveContext()){const {$,editor,localImages,featuredFile}=context;const title=$('title').value.trim();if(!title)throw new Error('Enter the insight H1.');if(!editor.textContent.trim()&&!editor.querySelector('img'))throw new Error('Enter the insight content.');const canonical=canonicalUrl($('canonical').value),filename=articleFilename(canonical,$('filename').value),slug=filename.replace(/\.html$/i,''),imageFolder=canonicalImageFolder(canonical),imagePath=articleImagePath(canonical),m=await manifest(canonical,context);const doc=new DOMParser().parseFromString(templateHtml,'text/html');const articleType=$('articleType').value;if(!['blog','feed'].includes(articleType))throw new Error('Select Blog or Feed article.');applySidebarCta(doc,$);applyArticleType(doc,articleType);doc.title=$('metaTitle').value.trim()||title;const h1=doc.querySelector('[data-insight-title]');if(h1){h1.textContent=title;h1.removeAttribute('style');}else throw new Error('Template is missing [data-insight-title].');const date=$('date').value,dateEl=doc.querySelector('[data-insight-date]');if(dateEl){if(date){const d=new Date(date+'T00:00:00');dateEl.textContent='Published on '+d.toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'});}else dateEl.remove();}const author=$('author').value.trim(),authorEl=doc.querySelector('[data-insight-author]');if(authorEl){if(author)authorEl.textContent=author;else (authorEl.closest('.blog-author')||authorEl).remove();}const summary=doc.querySelector('[data-insight-summary]');if(summary){const value=$('summary').value.trim();if(value)summary.textContent=value;else summary.closest('.summary-highlight')?.remove();}const article=doc.querySelector('.blog-content');if(!article)throw new Error('Template is missing .blog-content.');const content=document.createElement('div');content.appendChild(sanitize(editor.innerHTML,localImages));const contentImgs=Array.from(content.querySelectorAll('img'));for(const img of contentImgs){const src=img.getAttribute('src')||'',name=m.map.get(src);if(name){const file=m.files.find(x=>x.name===name)?.file;img.setAttribute('src',mode==='preview'&&file?await blobToDataUrl(file):imagePath+encodeURIComponent(name));}img.removeAttribute('srcset');img.removeAttribute('data-pending-avif');img.removeAttribute('data-image-id');img.removeAttribute('data-image-source');img.removeAttribute('data-image-sources');img.removeAttribute('data-avif-missing');img.removeAttribute('data-avif-error');img.loading='lazy';if(!img.hasAttribute('alt'))img.alt='';}article.innerHTML=content.innerHTML;const articleStyle=doc.createElement('style');articleStyle.textContent='.blog-content img{max-width:100%;height:auto}.blog-content table{border-collapse:collapse;width:100%}.blog-content td,.blog-content th{border:1px solid #ddd;padding:8px}'+CALLOUT_STYLE;doc.head.appendChild(articleStyle);const heroWrap=doc.querySelector('.blog-hero-wrap'),hero=doc.querySelector('[data-insight-hero]');if(featuredFile&&hero){hero.src=mode==='preview'?await blobToDataUrl(featuredFile):imagePath+encodeURIComponent(m.featuredName);hero.alt=$('featuredAlt').value.trim()||title;hero.loading='eager';}else if(heroWrap)heroWrap.remove();const desc=seoDescription($,article),keys=$('keywords').value.trim();const socialImage=featuredFile?new URL(imagePath+encodeURIComponent(m.featuredName),canonical).href:'https://runo.ai/img/share-image.png';setPageMetadata(doc,{title:doc.title,desc,keys,canonical,robots:$('robots').value,socialImage});doc.querySelectorAll('script[type="application/ld+json"]').forEach(n=>n.remove());const schema={'@context':'https://schema.org','@type':'BlogPosting',headline:title,author:author?{'@type':'Organization',name:author}:undefined,datePublished:date||undefined,description:desc||undefined,mainEntityOfPage:{'@type':'WebPage','@id':canonical},image:featuredFile?[socialImage]:undefined,publisher:{'@type':'Organization',name:'Runo',logo:{'@type':'ImageObject',url:'https://runo.ai/img/logo.png'}}};Object.keys(schema).forEach(k=>schema[k]===undefined&&delete schema[k]);const ld=doc.createElement('script');ld.type='application/ld+json';ld.textContent=JSON.stringify(schema,null,2).replace(/</g,'\\u003c');doc.head.appendChild(ld);return{html:'<!doctype html>\n'+doc.documentElement.outerHTML,slug,imageFolder,imagePath,canonical,filename,manifest:m,articleType,title,date,author,description:desc,featuredAlt:$('featuredAlt').value.trim()||title};}

// index.html is deliberately a fragment for the existing listing page, not a new website layout.
function escapeHtml(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function indexCard(page){
 const e=escapeHtml,isBlog=page.articleType==='blog';
 // Index paths follow the selected publishing type, not the canonical URL directory.
 const filename=page.filename.replace(/\.html$/i,'');
 const href=e((isBlog?'':'articles/')+encodeURIComponent(filename));
 const src=e((isBlog?'blog/':'articles/assets/')+encodeURIComponent(page.imageFolder)+'/'+encodeURIComponent(page.manifest.featuredName));
 const date=page.date?new Date(page.date+'T00:00:00').toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'}):'';
 const image=page.manifest.featuredName?`
                     <div class="card-head">
                        <a class="blog-link" href="${href}">
                           <img src="${src}" alt="${e(page.featuredAlt)}" />
                        </a>
                     </div>`:'';
 return `<div class="col" style="position: relative; z-index: 0">
                  <div class="card blog-card h-100">${image}
                     <div class="card-body">${date?`
                        <div class="blog-date text-end small">Published Date : ${e(date)}</div>`:''}
                        <a class="blog-link" href="${href}">
                           <h5 class="card-title">${e(page.title)}</h5>
                        </a>
                        <div class="runo-author" aria-label="Blog author and reading time">${page.author?`
                           <span class="runo-author-main">
                              <span class="runo-author-icon" aria-hidden="true">
                                 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                                    <circle cx="12" cy="8" r="3.4"></circle>
                                    <path d="M5.5 20c.8-3.4 3-5.1 6.5-5.1s5.7 1.7 6.5 5.1"></path>
                                 </svg>
                              </span>
                              <span>${e(page.author)}</span>
                           </span>`:''}
                           <span class="blog-read-time" title="Estimated reading time" aria-live="polite">
                              <span class="read-time-value">Calculating...</span>
                           </span>
                        </div>
                        <p class="card-text blog-desc">${e(page.description)}</p>
                        <a href="${href}" class="btn-runo-dark mt-auto text-center" aria-label="Read more about ${e(page.title)}">Read More</a>
                     </div>
                  </div>
               </div>`;
}
function buildIndex(pages){
 return pages.map(page=>'<!-- '+(page.articleType==='blog'?'Blog':'Feed article')+' -->\n'+indexCard(page)).join('\n\n')+'\n';
}
const INDEX_INSTRUCTIONS='index.html contains listing-card markup only. Copy the applicable cards into your existing Blog or Feed listing grid; do not replace the live listing page. Feed card links use articles/<generated-filename-without-.html> and images use articles/assets/<canonical-folder>/<featured-filename>. Blog card links use <generated-filename-without-.html> and images use blog/<canonical-folder>/<featured-filename>. These are listing-card paths only; article HTML and ZIP image paths remain assets/<canonical-folder>/.\n';

let preparedDownloadUrl='';
function download(blob,name){
 if(preparedDownloadUrl)URL.revokeObjectURL(preparedDownloadUrl);
 preparedDownloadUrl=URL.createObjectURL(blob);
 const panel=$('preparedDownload'),a=$('preparedDownloadLink');a.href=preparedDownloadUrl;a.download=name;a.textContent='Download '+name;panel.hidden=false;
 // Automatic downloads can be blocked after an asynchronous ZIP build. The visible link remains available for a real user click.
 try{a.click();}catch(_){}
}
$('dismissDownload').onclick=()=>{$('preparedDownload').hidden=true;if(preparedDownloadUrl)URL.revokeObjectURL(preparedDownloadUrl);preparedDownloadUrl='';$('preparedDownloadLink').removeAttribute('href');};
function crc32(data){let c=-1;for(let i=0;i<data.length;i++){c^=data[i];for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^-1)>>>0;}
function u16(v){return[v&255,(v>>>8)&255];}function u32(v){return[v&255,(v>>>8)&255,(v>>>16)&255,(v>>>24)&255];}
async function makeZip(entries){const enc=new TextEncoder(),local=[],central=[];let offset=0;for(const entry of entries){const name=enc.encode(entry.name),data=typeof entry.data==='string'?enc.encode(entry.data):new Uint8Array(await entry.data.arrayBuffer()),crc=crc32(data);const lh=new Uint8Array([...u32(0x04034b50),...u16(20),...u16(0x0800),...u16(0),...u16(0),...u16(0),...u32(crc),...u32(data.length),...u32(data.length),...u16(name.length),...u16(0),...name]);local.push(lh,data);const ch=new Uint8Array([...u32(0x02014b50),...u16(20),...u16(20),...u16(0x0800),...u16(0),...u16(0),...u16(0),...u32(crc),...u32(data.length),...u32(data.length),...u16(name.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(offset),...name]);central.push(ch);offset+=lh.length+data.length;}const csize=central.reduce((n,a)=>n+a.length,0),count=central.length;const end=new Uint8Array([...u32(0x06054b50),...u16(0),...u16(0),...u16(count),...u16(count),...u32(csize),...u32(offset),...u16(0)]);return new Blob([...local,...central,end],{type:'application/zip'});}
function previewBase(html){
 const d=new DOMParser().parseFromString(html,'text/html');
 d.querySelectorAll('base').forEach(n=>n.remove());const base=d.createElement('base');base.href='https://runo.ai/';d.head.prepend(base);
 d.querySelectorAll('script,noscript,.runo-preloader,.progress-container,#runoCookieBanner,#runoCookieBackdrop').forEach(n=>n.remove());
 for(const link of d.querySelectorAll('link[rel=preload][as=style]')){link.rel='stylesheet';link.removeAttribute('as');link.removeAttribute('onload');}
 for(const link of d.querySelectorAll('link[rel=stylesheet][media=print][onload]')){link.media='all';link.removeAttribute('onload');}
 const headings=[...d.querySelectorAll('.blog-content h2')];const navs=[d.getElementById('tocDesktop'),d.getElementById('tocMobile')].filter(Boolean);
 headings.forEach((h,i)=>{h.id='preview-section-'+(i+1);for(const nav of navs){const a=d.createElement('a');a.className='toc-link';a.href='#'+h.id;a.textContent=h.textContent;nav.appendChild(a);}});
 const count=d.getElementById('tocCount');if(count)count.textContent=String(headings.length);const time=d.querySelector('#blogReadTime > span');if(time)time.textContent=Math.max(1,Math.ceil((d.querySelector('.blog-content')?.textContent.trim().split(/\s+/).length||0)/200))+' min read';
 return '<!doctype html>\n'+d.documentElement.outerHTML;
}
async function refreshPreview(){invalidate();await task(async()=>{status('Preparing preview and validating every AVIF image…');setProgress(10);const template=await loadWebsiteTemplate(),exported=await buildPage('download',template),preview=await buildPage('preview',template);const markup=previewBase(preview.html);$('preview').srcdoc=markup;$('previewLarge').srcdoc=markup;approved=exported;reviewed=true;markDirty();const saved=await persistCurrent();$('previewState').textContent='Current content previewed · downloads enabled';status('Preview ready. '+exported.manifest.files.length+' verified AVIF image(s). '+(saved?'Review the page, then download the ZIP.':'Storage unavailable or save failed; you can still download the ZIP from this editor.'),saved?'success':'warning');},{change:false});}
$('previewBtn').onclick=refreshPreview;$('openPreviewBtn').onclick=async()=>{if(!approved)await refreshPreview();if(approved)$('previewModal').classList.add('open');};$('closePreview').onclick=()=>$('previewModal').classList.remove('open');$('previewModal').onclick=e=>{if(e.target===$('previewModal'))$('previewModal').classList.remove('open');};document.addEventListener('keydown',e=>{if(e.key==='Escape')$('previewModal').classList.remove('open');});
$('downloadBtn').onclick=()=>{if(!approved||busy)return;const p=approved;task(async()=>{status('Preparing ZIP…');const entries=[{name:p.filename,data:p.html},{name:'index.html',data:buildIndex([p])},...p.manifest.files.map(f=>({name:imageExportPath(p,f.name),data:f.file})),{name:'README.txt',data:'Runo Insights export\nHTML: '+p.filename+'\nCanonical: '+p.canonical+'\nImage folder: assets/'+p.imageFolder+'/\nWebsite image path: '+p.imagePath+'\nUpload HTML to its canonical page location and place the assets/ folder beside the HTML at its public URL directory. All exported images are verified AVIF.\n'+INDEX_INSTRUCTIONS}];download(await makeZip(entries),p.slug+'.zip');status('ZIP prepared. If the browser did not start downloading, use the visible download link.','success');},{change:false});};
$('htmlBtn').onclick=()=>{if(!approved||busy)return;download(new Blob([approved.html],{type:'text/html;charset=utf-8'}),approved.filename);status('HTML prepared. Use ZIP to include the image files.','success');};
for(const el of document.querySelectorAll('.left input:not([type=file]):not([readonly]),.left textarea,.left select'))el.addEventListener('input',()=>{if(el.id==='canonical')updateFilename();invalidate();if(el.id==='canonical')renderAssets();});
// Normalize a custom name when the writer leaves the field. Invalid drafts remain editable;
// preview validates the final name and never writes an unsafe or colliding ZIP entry.
$('filename').addEventListener('blur',()=>{
 try{const value=articleFilename(canonicalUrl($('canonical').value),$('filename').value);if(value!==$('filename').value){$('filename').value=value;invalidate();}}catch(_){}
});
/* Article library: persistent drafts, reusable AVIF assets and backup/restore. */
const store=window.RunoArticleStore;
const originalFieldNames=['title','date','author','metaTitle','metaDescription','keywords','canonical','robots','featuredAlt','summary'];
const newFieldNames=['articleType','ctaHeading','ctaDescription','filename'];
const fieldNames=[...originalFieldNames,...newFieldNames];
const DEFAULT_CTA_HEADING='Make every call more productive.';
const DEFAULT_CTA_DESCRIPTION='Calling, CRM, and AI in one place to help your team connect, capture, and act.';
function defaultArticleType(canonical=''){
 try{return /(?:^|\/)blogs?(?:\/|$)/i.test(new URL(canonical).pathname)?'blog':'feed';}catch(_){return 'feed';}
}
function fieldValue(fields={},key){
 if(key==='articleType')return ['blog','feed'].includes(fields[key])?fields[key]:defaultArticleType(fields.canonical);
 if(key==='filename')return typeof fields.filename==='string'&&fields.filename.trim()?fields.filename:defaultFilename(fields.canonical||'');
 if(typeof fields[key]==='string')return fields[key];
 if(key==='ctaHeading')return DEFAULT_CTA_HEADING;
 if(key==='ctaDescription')return DEFAULT_CTA_DESCRIPTION;
 return '';
}
function normalizeFields(fields={}){return Object.fromEntries(fieldNames.map(key=>[key,fieldValue(fields,key)]));}
const today=()=>{const n=new Date();return new Date(n.getTime()-n.getTimezoneOffset()*60000).toISOString().slice(0,10);};
const uuid=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
let activeId=uuid(),revision=0,createdAt=new Date().toISOString(),dirty=false,changeVersion=0,saveTimer,saveInFlight=null,storageReady=false,library=[],reviewed=false;
const selection=new Set();
function libStatus(message,kind='info'){$('libraryStatus').textContent=message;$('libraryStatus').dataset.kind=kind;}
function saveStatus(message,kind='info'){$('saveState').textContent=message;$('saveState').dataset.kind=kind;}
function markDirty(){dirty=true;changeVersion++;saveStatus('Unsaved changes · autosave pending');scheduleSave();}
function scheduleSave(){clearTimeout(saveTimer);if(dirty&&storageReady&&!busy)saveTimer=setTimeout(()=>{if(!busy)persistCurrent();},850);}
function liveContext(){return {$,editor,localImages,featuredFile,featuredError};}
function snapshot(){
 const fields=Object.fromEntries(fieldNames.map(k=>[k,$(k).value]));
 const content=document.createElement('template');content.content.append(sanitize(editor.innerHTML));
 const images=[];const originals=[...editor.querySelectorAll('img')];
 [...content.content.querySelectorAll('img')].forEach((img,i)=>{
  const original=originals[i],src=img.getAttribute('src'),file=localImages.get(src),missing=unresolved.get(original?.dataset.imageId);
  const id='asset-'+(i+1);images.push({id,file:file||null,retryFile:missing?.file||null,source:((v)=>/^blob:/i.test(v)?'':v)(missing?.source||img.dataset.imageSource||''),error:file?'':missing?.error||'Image unavailable; replace or remove it.'});
  img.removeAttribute('src');img.removeAttribute('data-image-source');img.removeAttribute('data-image-sources');img.dataset.imageId=id;
  if(file)delete img.dataset.avifMissing;else img.dataset.avifMissing='true';
 });
 return {id:activeId,revision,createdAt,updatedAt:new Date().toISOString(),fields,html:content.innerHTML,images,featuredFile,featuredError,status:reviewed?'ready':'draft'};
}
async function persistCurrent(force=false){
 clearTimeout(saveTimer);if(saveInFlight)await saveInFlight;
 if(!dirty&&!force)return true;
 if(!storageReady){saveStatus('Storage unavailable. Article not saved.','error');return false;}
 const version=changeVersion;let record;try{record=snapshot();}catch(e){saveStatus('Save failed: '+e.message,'error');return false;}
 saveStatus('Saving article and images…');
 saveInFlight=(async()=>{try{
  const saved=await store.save(record,revision);revision=saved.revision;
  if(version===changeVersion)dirty=false;
  library=[saved,...library.filter(a=>a.id!==saved.id)];renderLibrary();
  saveStatus(dirty?'New changes pending…':'Saved locally · '+new Date(saved.updatedAt).toLocaleTimeString(),'success');return true;
 }catch(e){saveStatus('Not saved: '+(e.message||e.name)+' · keep this tab open.','error');return false;}})();
 const result=await saveInFlight;saveInFlight=null;if(result&&dirty)scheduleSave();return result;
}
async function flushCurrent(){clearTimeout(saveTimer);if(saveInFlight)await saveInFlight;if(dirty&&!await persistCurrent())throw new Error('Current article could not be saved. Resolve the storage error before switching articles.');}
function hydrate(record,map){
 const container=document.createElement('div');container.append(sanitize(record.html,map));
 const byId=new Map(record.images.map(a=>[a.id,a]));const missing=new Map();
 for(const img of container.querySelectorAll('img')){
  const a=byId.get(img.dataset.imageId);img.dataset.imageId=idFor();img.removeAttribute('src');delete img.dataset.imageSource;delete img.dataset.imageSources;
  if(a?.file instanceof Blob){const url=URL.createObjectURL(a.file);map.set(url,a.file);img.src=url;delete img.dataset.avifMissing;}
  else{img.dataset.avifMissing='true';missing.set(img.dataset.imageId,{file:a?.retryFile||null,source:a?.source||'',error:a?.error||'Image unavailable; replace or remove it.'});}
 }return {container,missing};
}
function clearLive(){for(const url of localImages.keys())URL.revokeObjectURL(url);localImages.clear();unresolved.clear();editor.replaceChildren();featuredFile=null;featuredUrl='';featuredError='';savedRange=null;replaceTarget=null;approved=null;for(const k of ['featured','inlineImages','replaceImage','docxFile','webZipFile'])$(k).value='';$('preview').srcdoc='';$('previewLarge').srcdoc='';$('previewState').textContent='Preview required before download.';}
function loadRecord(record){
 clearLive();activeId=record?.id||uuid();revision=record?.revision||0;createdAt=record?.createdAt||new Date().toISOString();
 for(const k of fieldNames)$(k).value=record?fieldValue(record.fields,k):fieldValue({date:today(),author:'Runo Team',robots:'index, follow'},k);
 if(record){const {container,missing}=hydrate(record,localImages);editor.replaceChildren(...container.childNodes);for(const [id,r] of missing)unresolved.set(id,r);featuredFile=record.featuredFile||null;featuredError=record.featuredError||'';if(featuredFile)featuredUrl=addImageFile(featuredFile);}
 reviewed=record?.status==='ready';dirty=false;clearTimeout(saveTimer);changeVersion++;renderAssets();renderLibrary();buttons();saveStatus(record?'Loaded saved article · preview again to review current templates':'New article · autosave enabled');status(record?'Saved article loaded.':'Ready to create a new article.');
}
function filtered(){const q=$('articleSearch').value.toLowerCase().trim(),filter=$('articleFilter').value;return library.filter(a=>(filter==='all'||a.status===filter)&&(!q||((a.fields.title||'')+' '+(a.fields.canonical||'')).toLowerCase().includes(q))).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));}
function updateLibraryButtons(){
 const disabled=busy||!storageReady;const ready=library.filter(a=>a.status==='ready');
 for(const id of ['newArticle','backupArticles','restoreArticles','saveArticle','selectReady','clearSelection','bulkDownload','allDownload','articleSearch','articleFilter','backupFile'])$(id).disabled=disabled;
 $('backupArticles').disabled=disabled||(!library.length&&!dirty);$('selectReady').disabled=disabled||!filtered().some(a=>a.status==='ready');$('clearSelection').disabled=disabled||!selection.size;$('bulkDownload').disabled=disabled||!selection.size;$('allDownload').disabled=disabled||!ready.length;
 for(const b of $('articleRows').querySelectorAll('button,input'))b.disabled=disabled||b.dataset.disabled==='true';
}
function renderLibrary(){
 const ready=library.filter(a=>a.status==='ready');for(const id of selection)if(!ready.some(a=>a.id===id))selection.delete(id);
 $('totalArticles').textContent=library.length;$('draftArticles').textContent=library.length-ready.length;$('readyArticles').textContent=ready.length;
 const rows=$('articleRows');rows.replaceChildren();const visible=filtered();
 if(!visible.length){const row=rows.insertRow(),cell=row.insertCell();cell.colSpan=5;cell.textContent=library.length?'No matching articles.':'No saved articles yet. Start writing below.';}
 for(const a of visible){const row=rows.insertRow();if(a.id===activeId)row.className='active-article';const cell=row.insertCell();const check=document.createElement('input');check.type='checkbox';check.setAttribute('aria-label','Select '+(a.fields.title||'untitled article'));check.checked=selection.has(a.id);check.dataset.disabled=String(a.status!=='ready');check.onchange=()=>{if(check.checked)selection.add(a.id);else selection.delete(a.id);updateLibraryButtons();};cell.append(check);
 const info=row.insertCell(),name=document.createElement('div'),detail=document.createElement('small');name.className='article-name';name.textContent=a.fields.title||'Untitled article';detail.textContent=(fieldValue(a.fields,'articleType')==='blog'?'Blog':'Feed article')+' · '+(a.fields.canonical||'No canonical URL');info.append(name,detail);
 const badge=document.createElement('span');badge.className='article-state '+a.status;badge.textContent=a.status==='ready'?'Ready':'Draft';row.insertCell().append(badge);row.insertCell().textContent=new Date(a.updatedAt).toLocaleString();const actions=row.insertCell(),wrap=document.createElement('div');wrap.className='article-buttons';actions.append(wrap);
 const action=(label,fn,disabled=false)=>{const b=document.createElement('button');b.className='btn';b.type='button';b.textContent=label;b.dataset.disabled=String(disabled);b.onclick=fn;wrap.append(b);};
 action('Edit',()=>openArticle(a.id));action('Preview',()=>openArticle(a.id,true));action('ZIP',()=>exportArticles([a.id],true),a.status!=='ready');action('Duplicate',()=>duplicateArticle(a.id));action('Delete',()=>deleteArticle(a.id));
 }updateLibraryButtons();
}
async function reloadLibrary(){library=await store.list();renderLibrary();}
async function libraryTask(fn){if(busy||!storageReady)return;await task(async()=>{try{await fn();}catch(e){libStatus(e.message||String(e),'error');}},{change:false});}
async function openArticle(id,preview=false){let loaded=false;await libraryTask(async()=>{await flushCurrent();const a=await store.get(id);if(!a)throw new Error('Article no longer exists. Reload the library.');loadRecord(a);loaded=true;$('saveArticle').scrollIntoView({block:'center',behavior:'smooth'});});if(loaded&&preview)await refreshPreview();}
function duplicateArticle(id){libraryTask(async()=>{await flushCurrent();const a=await store.get(id);if(!a)throw new Error('Article no longer exists.');const copy={...a,id:uuid(),revision:0,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),status:'draft',fields:{...normalizeFields(a.fields),title:(a.fields.title||'Untitled article')+' (copy)',canonical:'',filename:''}};await store.addMany([copy]);await reloadLibrary();loadRecord(await store.get(copy.id));libStatus('Article duplicated as a draft. Enter a new canonical URL.','success');});}
function deleteArticle(id){if(!confirm('Permanently delete this saved article and its images?'))return;libraryTask(async()=>{await flushCurrent();const a=await store.get(id);if(!a)throw new Error('Article no longer exists.');await store.remove(id,a.revision);selection.delete(id);if(activeId===id)loadRecord(null);await reloadLibrary();libStatus('Article deleted.','success');});}
function recordContext(record){const map=new Map(),{container}=hydrate(record,map);return {$:id=>({value:fieldValue(record.fields,id)}),editor:container,localImages:map,featuredFile:record.featuredFile,featuredError:record.featuredError,dispose:()=>{for(const url of map.keys())URL.revokeObjectURL(url);}};}
async function exportArticles(ids,single=false){
 if(!ids.length)return;
 if(!single&&!confirm('Regenerate '+ids.length+' ready article(s) using the latest header and footer? Drafts are excluded.'))return;
 await libraryTask(async()=>{await flushCurrent();const all=await store.list(),selected=ids.map(id=>all.find(a=>a.id===id));if(selected.some(a=>!a||a.status!=='ready'))throw new Error('An article is missing or has changed to draft. Preview it again before exporting.');
 const template=await loadWebsiteTemplate(),zip=new JSZip(),usedPaths=new Set(),usedCanonical=new Set(),usedImageFolders=new Set(),index=[],cards=[];let count=0,total=0;
 function add(name,data){const key=name.toLowerCase();if(usedPaths.has(key))throw new Error('Duplicate export path: '+name+'. Check the selected article filenames and canonical URL filenames, then preview again.');usedPaths.add(key);total+=typeof data==='string'?new Blob([data]).size:data.size;if(total>600*1024*1024)throw new Error('Export exceeds 600 MB. Select fewer articles.');zip.file(name,data);}
 for(const a of selected){libStatus('Generating '+(++count)+' of '+selected.length+' · '+(a.fields.title||'Untitled'));setProgress(count/selected.length*85);const c=recordContext(a);try{const p=await buildPage('download',template,c);const canonical=canonicalUrl(a.fields.canonical);if(usedCanonical.has(canonical))throw new Error('Duplicate canonical URL: '+canonical);usedCanonical.add(canonical);const folderKey=p.imageFolder.toLowerCase();if(p.manifest.files.length&&usedImageFolders.has(folderKey))throw new Error('Duplicate image folder: '+p.imageFolder+'. Use distinct canonical filenames or export separately.');if(p.manifest.files.length)usedImageFolders.add(folderKey);add(p.filename,p.html);for(const f of p.manifest.files)add(imageExportPath(p,f.name),f.file);cards.push(p);index.push({filename:p.filename,canonical,imageFolder:p.imageFolder,imagePath:p.imagePath,images:p.manifest.files.length});}catch(e){throw new Error((a.fields.title||'Untitled')+': '+e.message);}finally{c.dispose();}}
 add('index.html',buildIndex(cards));
 add('README.txt',INDEX_INSTRUCTIONS+'\nRuno Insights export\nUpload each HTML to its intended canonical location and place assets/ beside the HTML at each public URL directory.\n\n'+index.map(a=>a.filename+' → '+a.canonical+' ('+a.images+' images)\nassets/'+a.imageFolder+'/ → '+a.imagePath).join('\n'));
 const result=await zip.generateAsync({type:'blob',compression:'STORE'},m=>setProgress(85+m.percent*.15));download(result,single?index[0].filename.replace(/\.html$/i,'.zip'):'runo-articles-'+today()+'.zip');libStatus('ZIP generated for '+index.length+' article(s).','success');
 });
}
async function backupAll(){await libraryTask(async()=>{await flushCurrent();const all=await store.list();if(!all.length)throw new Error('No saved articles to back up.');const zip=new JSZip(),records=[];let total=0;function blobEntry(blob,path){if(!(blob instanceof Blob))return null;total+=blob.size;if(total>600*1024*1024)throw new Error('Backup exceeds 600 MB. Use smaller images or remove old articles after exporting.');zip.file(path,blob);return {path,type:blob.type};}
 for(const [i,a] of all.entries()){const prefix='articles/'+i+'/';records.push({...a,featuredFile:blobEntry(a.featuredFile,prefix+'featured'),images:a.images.map((im,j)=>({...im,file:blobEntry(im.file,prefix+j+'-avif'),retryFile:blobEntry(im.retryFile,prefix+j+'-original')}))});}
 const metadata=JSON.stringify({format:'runo-insights-backup',version:1,articles:records});if(new Blob([metadata]).size>50*1024*1024)throw new Error('Backup metadata exceeds 50 MB. Reduce oversized article content.');zip.file('backup.json',metadata);libStatus('Preparing backup…');download(await zip.generateAsync({type:'blob',compression:'STORE'},m=>setProgress(m.percent)),'runo-article-backup-'+today()+'.zip');libStatus('Backup generated. Keep it in a safe location.','success');});}
async function restoreBackup(file){await libraryTask(async()=>{await flushCurrent();if(!file||file.size>650*1024*1024)throw new Error('Backup is too large (650 MB limit).');const zip=await JSZip.loadAsync(file),meta=zip.file('backup.json');if(!meta||meta._data.uncompressedSize>50*1024*1024)throw new Error('Invalid or oversized publisher backup.');const parsed=JSON.parse(await meta.async('string'));if(parsed.format!=='runo-insights-backup'||parsed.version!==1||!Array.isArray(parsed.articles)||parsed.articles.length>5000)throw new Error('Unsupported backup format.');let total=0;const restored=[];
 async function readBlob(ref,expected,avif=false){if(ref==null)return null;if(ref.path!==expected||typeof ref.type!=='string'||(avif?ref.type!=='image/avif':(ref.type!==''&&ref.type!=='application/octet-stream'&&!ref.type.startsWith('image/'))))throw new Error('Invalid backup image reference.');const entry=zip.file(expected),size=entry?._data.uncompressedSize;if(!entry||!Number.isFinite(size)||size<=0||size>MAX_BYTES||(total+=size)>600*1024*1024)throw new Error('Invalid or oversized image in backup.');const b=new Blob([await entry.async('uint8array')],{type:ref.type});if(avif&&!await verifyAvif(b))throw new Error('Backup contains an invalid AVIF image.');return b;}
 for(const [i,a] of parsed.articles.entries()){if(!a||typeof a.html!=='string'||a.html.length>10*1024*1024||!a.fields||!Array.isArray(a.images)||a.images.length>3000||!originalFieldNames.every(k=>typeof a.fields[k]==='string')||!newFieldNames.every(k=>a.fields[k]===undefined||typeof a.fields[k]==='string')||(a.fields.articleType!==undefined&&!['blog','feed'].includes(a.fields.articleType)))throw new Error('Invalid article data in backup.');const prefix='articles/'+i+'/',fields=normalizeFields(a.fields),images=[];const cleaned=document.createElement('template');cleaned.content.append(sanitize(a.html,new Map()));const nodes=[...cleaned.content.querySelectorAll('img')];if(nodes.length!==a.images.length)throw new Error('Backup image count does not match article content.');for(const [j,im] of a.images.entries()){if(!im||im.id!=='asset-'+(j+1)||nodes[j].dataset.imageId!==im.id)throw new Error('Invalid backup image order.');const img=nodes[j];img.removeAttribute('src');delete img.dataset.imageSource;delete img.dataset.imageSources;images.push({id:im.id,file:await readBlob(im.file,prefix+j+'-avif',true),retryFile:await readBlob(im.retryFile,prefix+j+'-original'),source:typeof im.source==='string'?allowedImage(im.source):'',error:typeof im.error==='string'?im.error:''});}
 const featured=await readBlob(a.featuredFile,prefix+'featured',true);restored.push({id:uuid(),createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),fields,html:cleaned.innerHTML,images,featuredFile:featured,featuredError:typeof a.featuredError==='string'?a.featuredError:'',status:'draft'});}
 if(!restored.length)throw new Error('Backup contains no articles.');if(!confirm('Restore '+restored.length+' article(s) as new drafts? Existing articles will not be overwritten.'))return;await store.addMany(restored);await reloadLibrary();libStatus('Restored '+restored.length+' article(s). Preview each before exporting.','success');});}
async function initLibrary(){
 $('date').value=today();try{await reloadLibrary();storageReady=true;renderLibrary();libStatus('Local article library ready. Save or edit an article below.');if(navigator.storage?.persisted&&!await navigator.storage.persisted())libStatus('Local article library ready. Use Backup all regularly; browser data can be cleared.');}catch(e){libStatus('Article storage unavailable: '+(e.message||e.name),'error');saveStatus('Autosave unavailable. You can still preview and download the current article.','error');}finally{buttons();scheduleSave();}
}
$('newArticle').onclick=()=>libraryTask(async()=>{await flushCurrent();loadRecord(null);$('title').focus();});
$('saveArticle').onclick=()=>libraryTask(async()=>{if(await persistCurrent(true)){libStatus('Article saved.','success');if(navigator.storage?.persist)navigator.storage.persist().catch(()=>{});}});
$('articleSearch').oninput=renderLibrary;$('articleFilter').onchange=renderLibrary;$('selectReady').onclick=()=>{for(const a of filtered())if(a.status==='ready')selection.add(a.id);renderLibrary();};$('clearSelection').onclick=()=>{selection.clear();renderLibrary();};$('bulkDownload').onclick=()=>exportArticles([...selection]);$('allDownload').onclick=()=>exportArticles(library.filter(a=>a.status==='ready').map(a=>a.id));$('backupArticles').onclick=backupAll;$('restoreArticles').onclick=()=>$('backupFile').click();$('backupFile').onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)restoreBackup(file);};
window.addEventListener('beforeunload',e=>{if(dirty||saveInFlight||busy){e.preventDefault();e.returnValue='';}});
// Refresh the library on returning to a tab; do not overwrite the active editor.
window.addEventListener('focus',()=>{if(storageReady&&!busy&&!saveInFlight)reloadLibrary().catch(e=>libStatus(e.message,'error'));});

initLibrary();if(!$('filename').value)updateFilename();renderAssets();buttons();if(location.protocol==='file:')status('Use HTTPS GitHub Pages or localhost to enable AVIF and clipboard access.','warning');
})();

