/* Kayıt yeri: her şey bu cihazda, tarayıcının IndexedDB deposunda durur. Hiçbir yere gönderilmez.
   Düzen NOTLAR.md'de. Anahtar [koleksiyon, kimlik], değer kaydın kendisi. */
window.KAYIT=(()=>{
const AD='harcama-takibi',DEPO='kayit',subs=new Set();
let bag=null;
const yol=p=>{const i=p.lastIndexOf('/');return [p.slice(0,i),p.slice(i+1)]};
const aralik=c=>IDBKeyRange.bound([c,''],[c,'\uffff']);
const kod=e=>({code:e?.name==='QuotaExceededError'?'quota_exceeded':'yazilamadi',message:String(e?.message||e)});

function baglan(){
  return bag??=new Promise((ok,no)=>{
    const r=indexedDB.open(AD,1);
    r.onupgradeneeded=()=>r.result.createObjectStore(DEPO);
    r.onerror=()=>no(r.error);
    r.onsuccess=()=>{const d=r.result;d.onclose=()=>{bag=null};d.onversionchange=()=>{d.close();bag=null};ok(d)};
  }).catch(e=>{bag=null;throw e});
}
/* Telefon uygulamayı arka planda uyutunca bağlantı kopabilir: bir kez yeniden bağlanıp denenir. */
async function islem(mod,is,ikinci){
  try{
    const d=await baglan();
    return await new Promise((ok,no)=>{
      const t=d.transaction(DEPO,mod);let son;
      t.oncomplete=()=>ok(son?.());t.onabort=()=>no(t.error||new Error('iptal'));
      try{son=is(t.objectStore(DEPO),t)}catch(e){no(e);try{t.abort()}catch{}} /* yarım kalan hiçbir şey yazılmasın */
    });
  }catch(e){
    if(ikinci||e?.name==='QuotaExceededError')throw kod(e);
    bag=null;return islem(mod,is,true);
  }
}
const kayit=(id,v)=>({id,exists:v!==undefined,data:()=>v,metadata:{fromCache:false}});
const okuKayit=p=>islem('readonly',s=>{const r=s.get(yol(p));return()=>kayit(yol(p)[1],r.result)});
const okuListe=c=>islem('readonly',s=>{const k=s.getAllKeys(aralik(c)),v=s.getAll(aralik(c));return()=>({docs:k.result.map((a,i)=>kayit(a[1],v.result[i])),metadata:{fromCache:false}})});

/* Dinleyiciler: yazınca bu sayfadakiler, öbür açık sekmeler ve öne dönen sayfa yeniden okur. */
const kanal='BroadcastChannel' in window?new BroadcastChannel(AD):null;
async function haber(s){const no=++s.no;try{const v=await s.oku();if(subs.has(s)&&no===s.no)s.f(v)}catch(e){if(subs.has(s)&&no===s.no)s.hata?.(e)}}
const duyur=yollar=>Promise.all([...subs].filter(s=>!yollar||yollar.some(p=>s.p===p||s.p===yol(p)[0])).map(haber));
if(kanal)kanal.onmessage=e=>duyur(e.data);
const sonra=async yollar=>{try{kanal?.postMessage(yollar)}catch{}await duyur(yollar)};
document.addEventListener('visibilitychange',()=>{if(!document.hidden)duyur(null)});
const dinle=(p,oku,f,hata)=>{const s={p,oku,f,hata,no:0};subs.add(s);haber(s);return()=>subs.delete(s)};

/* İlk kayıttan sonra tarayıcıdan bu depoyu yer açmak için silmemesi istenir. */
let istendi=false;
const kalici=async()=>{if(istendi)return;istendi=true;try{if(!await navigator.storage?.persisted?.())await navigator.storage?.persist?.()}catch{}};
async function yaz(p,is){await islem('readwrite',is);kalici();await sonra([p])}
const yeniKimlik=()=>Date.now().toString(36)+[...crypto.getRandomValues(new Uint8Array(8))].map(b=>(b%36).toString(36)).join('');
const belge=p=>({id:yol(p)[1],path:p,get:()=>okuKayit(p),
  set:v=>yaz(p,s=>{s.put(v,yol(p))}),
  update:v=>yaz(p,(s,t)=>{const r=s.get(yol(p));r.onsuccess=()=>{r.result===undefined?t.abort():s.put({...r.result,...v},yol(p))}}),
  delete:()=>yaz(p,s=>{s.delete(yol(p))}),
  onSnapshot:(f,h)=>dinle(p,()=>okuKayit(p),f,h)});
const db={doc:belge,collection:c=>({doc:id=>belge(c+'/'+(id||yeniKimlik())),get:()=>okuListe(c),onSnapshot:(f,h)=>dinle(c,()=>okuListe(c),f,h)})};

/* ---------- yedek ---------- */
const hepsi=()=>islem('readonly',s=>{const k=s.getAllKeys(),v=s.getAll();return()=>k.result.map((a,i)=>[a.join('/'),v.result[i]])});
const say=l=>({harcama:l.filter(([p])=>p.includes('/items/')).length,kart:(l.find(([p])=>p==='settings/cards')?.[1]?.list||[]).filter(c=>!c.archived).length});
async function yedekle(){const l=await hepsi();return {uygulama:AD,surum:2,tarih:new Date().toISOString(),kayitlar:Object.fromEntries(l)}}
/* Dosyadan gelen her kayıt, uygulamanın kendi yazdığı kalıba uymalı; tek bir uymayan kayıt bile yüklemeyi durdurur. */
const gun=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&!isNaN(new Date(s)),ay=s=>typeof s==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s),tam=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b,yazi=(s,n)=>typeof s==='string'&&s.length<=n,kim=s=>typeof s==='string'&&/^[\w-]{1,64}$/.test(s);
const TUTAR=[0,1e11],KALIP=[
  [/^settings\/main$/,v=>Array.isArray(v.categories)&&v.categories.length>0&&v.categories.every(c=>kim(c?.id)&&yazi(c.name,60))&&(v.budget==null||tam(v.budget,...TUTAR))&&(v.budgets==null||Array.isArray(v.budgets)&&v.budgets.every(b=>ay(b?.from)&&tam(b.amount,...TUTAR)))&&(v.carry==null||typeof v.carry==='object'&&Object.entries(v.carry).every(([m,k])=>ay(m)&&tam(k,...TUTAR)))],
  [/^settings\/incomes$/,v=>Array.isArray(v.list)&&v.list.every(i=>kim(i?.id)&&tam(i.day,1,31)&&tam(i.amount,...TUTAR)&&(i.name==null||yazi(i.name,60))&&(i.acc==null||kim(i.acc))&&(!i.next||ay(i.next.from)&&tam(i.next.amount,...TUTAR)))],
  [/^settings\/plan$/,v=>tam(v.cash,...TUTAR)&&yazi(v.cashAt,40)&&gun(v.cashDay)&&gun(v.until)],
  [/^settings\/cards$/,v=>Array.isArray(v.list)&&v.list.every(c=>kim(c?.id)&&yazi(c.name,60)&&(c.cut==null||tam(c.cut,1,31))&&(c.due==null||tam(c.due,1,31))&&(c.limit==null||tam(c.limit,1,1e11))&&(c.cut||c.due))],
  [/^months\/\d{4}-(0[1-9]|1[0-2])$/,(v,p)=>v.month===p.slice(7)&&(v.later==null||v.later===''||ay(v.later))],
  [/^months\/\d{4}-(0[1-9]|1[0-2])\/items\/[\w-]{1,64}$/,(v,p)=>tam(v.amount,...TUTAR)&&gun(v.date)&&v.date.slice(0,7)===p.slice(7,14)&&kim(v.category)&&(v.note==null||yazi(v.note,200))&&(v.createdAt==null||yazi(v.createdAt,40))&&(v.card==null||kim(v.card))&&(v.acc==null||kim(v.acc))&&(v.inst==null||tam(v.inst,1,36))],
  [/^extras\/[\w-]{1,64}$/,v=>gun(v.date)&&tam(v.amount,1,1e11)&&(v.note==null||yazi(v.note,200))&&(v.createdAt==null||yazi(v.createdAt,40))&&(v.acc==null||kim(v.acc))],
  [/^accounts\/[\w-]{1,64}$/,v=>(v.type==='cash'||v.type==='bank')&&yazi(v.name,60)&&tam(v.amount,-1e13,1e13)&&gun(v.day)&&yazi(v.at,40)&&yazi(v.createdAt,40)&&(v.archived==null||gun(v.archived))&&(v.inc==null||gun(v.inc))],
  [/^payments\/[\w-]{1,64}$/,v=>kim(v.card)&&ay(v.stmt)&&gun(v.paid)&&(v.acc==null||kim(v.acc))&&yazi(v.at??'',40)&&Array.isArray(v.parts)&&v.parts.every(k=>/^[\w-]{1,64}#\d{1,2}$/.test(k))]];
function coz(metin){
  let y;try{y=JSON.parse(metin)}catch{throw {code:'bozuk'}}
  if(y?.uygulama!==AD||!y.kayitlar||typeof y.kayitlar!=='object')throw {code:'yabanci'};
  /* 2: kart limiti, ekstra para, devir ve hesaplar geldi. 1 numaralı yedekler aynen açılır */
  if(!(y.surum<=2))throw {code:'yeni'};
  const l=Object.entries(y.kayitlar);
  for(const [p,v] of l){const k=KALIP.find(([r])=>r.test(p));if(!k||!v||typeof v!=='object'||!k[1](v,p))throw {code:'bozuk'}}
  const aylar=new Set(l.map(([p])=>p));
  for(const [p] of l)if(p.includes('/items/')&&!aylar.has(p.slice(0,14)))throw {code:'bozuk'};
  return {tarih:String(y.tarih||''),liste:l,...say(l)};
}
/* Hepsi tek işlemde: ya tümü yerine geçer ya hiçbir şey değişmez. Eski kayıtları geri almak için döndürür. */
async function degistir(l){
  const eski=await hepsi();
  await islem('readwrite',s=>{s.clear();for(const [p,v] of l)s.put(v,yol(p))});
  kalici();await sonra(null);return eski;
}
/* ---------- dosya verme ---------- */
const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
async function dosya(ad,metin,tur){
  const f=new File([metin],ad,{type:tur});
  /* Ana ekrandan açılan iPhone uygulamasında indirme güvenilir değil; paylaş menüsündeki "Dosyalara Kaydet" kullanılır. */
  if(ios&&navigator.canShare?.({files:[f]})){
    try{await navigator.share({files:[f]});return}catch(e){if(e?.name==='AbortError')throw {code:'declined'};if(e?.name!=='NotAllowedError')throw e}
  }
  const u=URL.createObjectURL(f),a=document.createElement('a');a.href=u;a.download=ad;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),6e4);
}
return {ac:async()=>{await baglan();return db},yedekle,coz,degistir,ozet:async()=>say(await hepsi()),dosya,ios};
})();
