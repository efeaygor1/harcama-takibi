{
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY'});
const plain=new Intl.NumberFormat('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2});
const compact=new Intl.NumberFormat('tr-TR',{notation:'compact',maximumFractionDigits:1});
const tl=k=>money.format(k/100);

/* ---------- tarih: hep yerel gün ---------- */
const pad=n=>String(n).padStart(2,'0');
const iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const dayAgo=n=>{const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()-n);return iso(d)};
const thisMonth=()=>dayAgo(0).slice(0,7);
const local=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d||1,12)};
const addMonth=(m,n)=>{const d=local(m);d.setMonth(d.getMonth()+n);return iso(d).slice(0,7)};
const monthName=m=>local(m).toLocaleDateString('tr-TR',{month:'long',year:'numeric'});
const validDate=s=>/^\d{4}-\d\d-\d\d$/.test(s)&&iso(local(s))===s&&s>='2000-01-01'&&s<='2100-01-01';

/* "1.234,50", "1234.5", "1.500" -> kuruş; anlaşılmazsa null */
function parse(text){
  let s=String(text).replace(/[\s₺]/g,'').replace(/tl$/i,'');
  if(!/^[\d.,]+$/.test(s))return null;
  const c=s.lastIndexOf(','),p=s.lastIndexOf('.');
  if(c>=0&&p>=0){const dec=c>p?',':'.',th=dec===','?'.':',';s=s.split(th).join('').replace(dec,'.')}
  else if(c>=0)s=s.replace(',','.');
  else if(/^\d{1,3}(\.\d{3})+$/.test(s))s=s.split('.').join('');
  if(!/^\d*(\.\d{0,2})?$/.test(s)||!/\d/.test(s))return null;
  const k=Math.round(Number(s)*100);
  return k>=0&&k<=1e11?k:null;
}

/* ---------- günlük limit hesabı (HESAP) ----------
   Eldeki para p.cashDay günü girildi. O andan sonraki harcamalar düşülür, sonraki gelirler eklenir. */
const daysIn=m=>{const d=local(m);return new Date(d.getFullYear(),d.getMonth()+1,0).getDate()};
const gap=(a,b)=>Math.round((local(b)-local(a))/864e5);
const plusDay=(s,n)=>{const d=local(s);d.setDate(d.getDate()+n);return iso(d)};
function incomeDates(from,to,list){
  const out=[];
  for(let m=from.slice(0,7);m<=to.slice(0,7);m=addMonth(m,1))for(const i of list){
    const date=m+'-'+pad(Math.min(i.day,daysIn(m))),amount=i.next&&m>=i.next.from?i.next.amount:i.amount;
    if(date>=from&&date<=to)out.push({date,amount,name:i.name||''});
  }
  return out.sort((a,b)=>a.date.localeCompare(b.date));
}
/* Bir harcamanın bütçeden düşen parçaları. Nakit: harcandığı gün. Kartsız taksit: harcama günü ve sonraki ayların aynı günü.
   Kart: k. parça k. ekstreye girer ve yalnız o parça ödendi diye işaretlendiyse, ödendiği gün düşer (paid).
   Ödenmemişken date son ödeme günüdür, o gün geçtiyse bugündür: borç hep önümüzde durur.
   Ekstre: kesim günü dahil o güne kadarki harcamalar. due yoksa son ödeme kesimden GRACE gün sonra, varsa ayın o günü.
   cut yoksa (ilk sürümün tek günlü kartı) ay sonu kesilmiş, sonraki ayın due günü ödenecek sayılır.
   pays: 'harcama#k' -> {id,card,paid,at}. wait: nakit olmayan. Kuruş farkı ilk taksitte. */
const GRACE=10;
const onDay=(m,d)=>m+'-'+pad(Math.min(d,daysIn(m)));
function charges(x,cards,pays,today){
  const n=x.inst>1?x.inst:1,part=Math.floor(x.amount/n),amt=i=>i?part:x.amount-part*(n-1);
  if(!x.card&&n===1)return [{date:x.date,amount:x.amount,k:1,n,x}];
  let m=x.date.slice(0,7);
  if(!x.card)return [...Array(n)].map((_,i)=>({date:onDay(addMonth(m,i),+x.date.slice(8)),amount:amt(i),k:i+1,n,x,wait:true}));
  const c=cards.find(c=>c.id===x.card)||{due:1},day=c.cut||31;
  if(x.date>onDay(m,day))m=addMonth(m,1);
  return [...Array(n)].map((_,i)=>{
    const s=addMonth(m,i),cut=onDay(s,day),due=c.due?onDay(c.due>day?s:addMonth(s,1),c.due):plusDay(cut,GRACE);
    const p=pays?.get(x.id+'#'+(i+1)),pay=p?.card===x.card?p:null;
    return {date:pay?pay.paid:today&&due<today?today:due,amount:amt(i),k:i+1,n,x,wait:true,stmt:s,cut,due,pay};
  });
}
const owed=c=>!!c.x.card&&!c.pay;
/* xs: charges() çıktıları */
function dailyLimit(today,p,list,xs){
  const total=a=>a.reduce((t,x)=>t+x.amount,0);
  const all=incomeDates(p.cashDay,p.until,list),same=all.filter(i=>i.date===p.cashDay);
  const inc=all.filter(i=>i.date>p.cashDay||p.sameDayIn===false);
  /* önceden yapılmış alışverişin ödemesi: o günün harcaması değil, borcu */
  const debt=(c,day)=>c.wait&&(!!c.x.card||c.x.date<day),samePay=xs.filter(c=>c.date===p.cashDay&&debt(c,p.cashDay)&&!owed(c));
  /* para yazıldığı gün ödenen: yazmadan önce işaretlendiyse paradan çıkmış sayılır, soru cevaplandıysa cevap geçer */
  const gone=c=>p.sameDayOut??!(c.pay&&c.pay.at>p.cashAt);
  const out=xs.filter(c=>c.date<=p.until&&(owed(c)||c.date>p.cashDay||c.date===p.cashDay&&(debt(c,p.cashDay)?!gone(c):String(c.x.createdAt)>p.cashAt)));
  const got=inc.filter(i=>i.date<=today),coming=inc.filter(i=>i.date>today);
  const past=out.filter(c=>!owed(c)&&(c.date<today||c.date===today&&debt(c,today))),paid=past.filter(c=>c.wait),spent=total(past),todaySpent=total(out.filter(c=>c.date===today&&!debt(c,today))),planned=out.filter(c=>c.date>today||owed(c));
  const n=gap(today,p.until)+1,pool=p.cash+total(got)-spent,sum=pool+total(coming)-total(planned);
  /* k. günün sonuna kadar harcanabilecek toplam; en dar yer limiti belirler */
  const avail=[pool];
  for(let k=1;k<=n;k++){const d=plusDay(today,k-1);avail[k]=pool+total(coming.filter(i=>i.date<=d))-total(planned.filter(x=>x.date<=d))}
  const phases=[];let s=0,used=0;
  while(s<n){let best=s+1,rate=Infinity;for(let k=s+1;k<=n;k++){const v=(avail[k]-used)/(k-s);if(v<=rate+1e-6){rate=v;best=k}}
    phases.push({from:plusDay(today,s),to:plusDay(today,best-1),days:best-s,rate:Math.floor(rate)});used=avail[best];s=best}
  return {n,same,samePay,sameGone:samePay.every(gone),paid,got,coming,spent,todaySpent,planned,pool,sum,avg:Math.floor(sum/n),phases,now:pool-todaySpent};
}
/* ---------- HESAP SONU ---------- */

/* ---------- durum ---------- */
const DEFAULTS=[['market','Market'],['yemek','Yeme içme'],['ulasim','Ulaşım'],['fatura','Fatura ve abonelik'],['ev','Ev ve kira'],['egitim','Eğitim'],['saglik','Sağlık'],['giyim','Giyim'],['eglence','Eğlence'],['diger','Diğer']].map(([id,name])=>({id,name}));
let db=null,view=thisMonth(),only=null,query='',settings={categories:DEFAULTS,budget:null},settingsLive=false,late=false,dead=false,busy=false,editing=null,draft=null,plan=null,planLive=false,incomes=[],incLive=false,incDraft=[],cards=[],cardsSeen=false,cardsLive=false,monthsSeen=false,tab='h',book=new Map(),kedit=null,kopen=false,allDues=false,linkMonth=thisMonth(),payWant=null,paysSeen=false,paying=null;
const pays=new Map();
const picked=new Set();
const months=new Map(),subs=new Map();
const catName=id=>settings.categories.find(c=>c.id===id)?.name||'Diğer';
const items=m=>subs.get(m)?.items||[];
const cardName=id=>cards.find(c=>c.id===id)?.name||'Kart';
const title=x=>x.note||catName(x.category);
const waits=x=>!!x.card||x.inst>1;
const find=id=>{for(const s of subs.values()){const x=s.items?.find(i=>i.id===id);if(x)return x}};
const ch=x=>charges(x,cards,pays,dayAgo(0));
/* book: ay -> o ay bütçeden düşen parçalar */
function build(){book=new Map();for(const s of subs.values())for(const x of s.items||[])for(const c of ch(x)){const m=c.date.slice(0,7);book.has(m)?book.get(m).push(c):book.set(m,[c])}}
const due=m=>book.get(m)||[];
const posted=c=>!c.wait||(c.x.card?!!c.pay:c.date<=dayAgo(0));
const state=g=>!g.card?(posted(g.list[0])?'Taksit':'Taksit · günü gelince düşer'):g.pay?g.list.length+' harcama':g.open?'Ödeme bekliyor · son ödeme '+dm(g.due)+(g.due<dayAgo(0)?', süresi geçti':''):'Kesim '+dm(g.cut)+' · son ödeme '+dm(g.due);
const pending=()=>[...book.values()].flat().filter(c=>!posted(c)).sort((a,b)=>a.date.localeCompare(b.date));
/* kart parçaları: ödenmişse aynı ödeme, değilse aynı ekstre tek satır. open: kesilmiş, ödenmemiş */
function groups(cs){
  const g=new Map();
  for(const c of cs){
    const k=!c.x.card?c.x.id+'|'+c.k:c.pay?'p|'+c.pay.id:c.x.card+'|'+c.stmt;
    if(g.has(k))g.get(k).list.push(c);
    else g.set(k,{key:k,date:c.date,card:c.x.card,stmt:c.stmt,cut:c.cut,due:c.due,pay:c.pay,open:owed(c)&&c.cut<=dayAgo(0),list:[c],name:c.x.card?cardName(c.x.card)+(c.pay?' ödemesi':' ekstresi'):title(c.x)+(c.n>1?' '+c.k+'/'+c.n:'')});
  }
  for(const v of g.values())v.amount=sum(v.list);
  return [...g.values()];
}
const sum=a=>a.reduce((t,x)=>t+x.amount,0);

/* ---------- kayıt yeri ---------- */
const itemRef=(date,id)=>{const c=db.collection('months/'+date.slice(0,7)+'/items');return id?c.doc(id):c.doc()};
const why=e=>e?.code==='quota_exceeded'?'Telefonda yer kalmamış, kaydedemedim. Biraz yer açıp yeniden dene.':'Kaydedemedim. Yeniden dene, olmazsa uygulamayı kapatıp aç.';
async function twice(fn){try{return await fn()}catch(e){if(e?.code!=='unavailable')throw e;await new Promise(r=>setTimeout(r,600+Math.random()*600));return fn()}}
async function put(id,x){
  const m=x.date.slice(0,7),ref=itemRef(x.date,id);
  /* later: bu ayda kartla ya da taksitle alışveriş var; değer, son ekstrenin olabileceği ay (2 ay pay). Dolu aylar hep okunur */
  const later=waits(x)?addMonth((c=>c.due||c.date)(charges(x,cards).at(-1)).slice(0,7),2):'';
  if(!months.has(m)||later&&!(months.get(m)>=later)){
    const d=db.doc('months/'+m),s=await twice(()=>d.get());
    if(!s.exists&&s.metadata?.fromCache)throw {code:'unavailable'};
    const old=s.exists&&s.data().later||'',to=later>old?later:old;
    if(!s.exists)await twice(()=>d.set({month:m,...(to&&{later:to})}));else if(to!==old)await twice(()=>d.update({later:to}));
    months.set(m,to);
  }
  await twice(()=>ref.set({amount:x.amount,category:x.category,date:x.date,note:x.note||'',createdAt:x.createdAt||'',...(x.card&&{card:x.card}),...(x.inst>1&&{inst:x.inst})}));
  watch();again(m);
  return ref.id;
}
const again=m=>subs.get(m)?.again?.().catch(()=>{});
const drop=async x=>{await twice(()=>itemRef(x.date,x.id).delete());again(x.date.slice(0,7))};

function lastSix(){const now=thisMonth(),end=view<=now&&view>addMonth(now,-6)?now:view;return [5,4,3,2,1,0].map(n=>addMonth(end,-n))}
const planOn=()=>plan&&plan.until>=dayAgo(0)&&plan.cashDay>=dayAgo(366)&&plan.cashDay<=dayAgo(0);
function planMonths(){const a=[];if(planOn())for(let m=plan.cashDay.slice(0,7);m<=plan.until.slice(0,7)&&a.length<30;m=addMonth(m,1))a.push(m);return a}
/* ödenmemiş ekstre ne kadar eski olursa olsun önümüzdedir: kart ya da taksit içeren bütün aylar okunur */
const open=()=>[...months].filter(([,l])=>l).map(([m])=>m).sort().reverse();
const has=a=>monthsSeen&&cardsSeen&&paysSeen&&a.every(m=>subs.get(m)?.items);
const ok=t=>has([t,...open()]);
function watch(){
  if(!db)return;
  const want=new Set([...lastSix(),view,addMonth(view,-1),thisMonth(),linkMonth,...planMonths(),...open()]);
  for(const [m,s] of subs)if(!want.has(m)){s.stop?.();subs.delete(m)}
  for(const m of want)if(!subs.has(m)){
    const s={items:null,live:false},c=db.collection('months/'+m+'/items');subs.set(m,s);
    const fill=q=>{
      s.items=q.docs.map(d=>({...d.data(),id:d.id})).filter(x=>Number.isFinite(x.amount)&&validDate(String(x.date))).map(x=>({...x,card:typeof x.card==='string'?x.card:'',inst:Number.isInteger(x.inst)&&x.inst>1&&x.inst<=36?x.inst:1}));
      s.live=!q.metadata.fromCache;render();
    },lost=()=>{dead=true;render()};
    /* sayfa başına 64 canlı abonelik sınırı var: çok eski taksit ayları bir kez okunur, yazınca yeniden */
    if([...subs.values()].filter(x=>x.stop).length<50)s.stop=c.onSnapshot(fill,lost);
    else{s.again=()=>twice(()=>c.get()).then(fill);s.again().catch(lost)}
  }
}
async function start(){
  db=await KAYIT.ac().catch(()=>null);
  if(!db){dead=true;render();return}
  db.doc('settings/main').onSnapshot(s=>{
    if(s.exists){const d=s.data();if(Array.isArray(d.categories)&&d.categories.length)settings={categories:d.categories.map(c=>({...c})),budget:Number.isFinite(d.budget)?d.budget:null}}
    if(!s.metadata.fromCache)settingsLive=true;
    chips();render();
  },()=>{dead=true;render()});
  db.doc('settings/plan').onSnapshot(s=>{
    const d=s.exists?s.data():null;
    plan=d&&Number.isFinite(d.cash)&&validDate(String(d.cashDay))&&validDate(String(d.until))?{...d}:null;
    if(!s.metadata.fromCache)planLive=true;
    if(plan&&!untilDirty)$('p-until').value=plan.until;
    watch();render();
  },()=>{dead=true;render()});
  db.doc('settings/incomes').onSnapshot(s=>{
    const l=s.exists?s.data().list:[];
    incomes=(Array.isArray(l)?l:[]).filter(i=>Number.isFinite(i.amount)&&i.day>=1&&i.day<=31).map(i=>({...i})).sort((a,b)=>a.day-b.day);
    if(!s.metadata.fromCache)incLive=true;render();
  },()=>{dead=true;render()});
  db.doc('settings/cards').onSnapshot(s=>{
    const l=s.exists?s.data().list:[],day=d=>Number.isInteger(d)&&d>=1&&d<=31;
    cards=(Array.isArray(l)?l:[]).filter(c=>c&&typeof c.id==='string'&&(day(c.due)||day(c.cut))).map(c=>({id:c.id,name:String(c.name||'Kart'),...(day(c.due)&&{due:c.due}),...(day(c.cut)&&{cut:c.cut}),...(c.archived&&{archived:true})}));
    cardsSeen=true;if(!s.metadata.fromCache)cardsLive=true;render();
  },()=>{dead=true;render()});
  /* payments/<id> {card,stmt,paid,at,parts:['harcama#k']}: bir ekstrenin ödendi işareti */
  db.collection('payments').onSnapshot(q=>{
    pays.clear();
    for(const d of q.docs){const p=d.data();if(typeof p.card==='string'&&validDate(String(p.paid))&&Array.isArray(p.parts))for(const k of p.parts)pays.set(String(k),{id:d.id,card:p.card,paid:p.paid,at:String(p.at||'')})}
    paysSeen=true;render();
  },()=>{dead=true;render()});
  db.collection('months').onSnapshot(q=>{for(const d of q.docs){const l=d.data().later;months.set(d.id,typeof l==='string'?l:'')}monthsSeen=true;watch();render()},()=>{dead=true;render()});
  watch();render();
}

/* ---------- çizim ---------- */
function chips(){
  const on=document.querySelector('[name=cat]:checked')?.value,act=settings.categories.filter(c=>!c.archived);
  const html=act.map(c=>`<label><input type="radio" name="cat" value="${esc(c.id)}"><span>${esc(c.name)}</span></label>`).join('');
  if($('chips').dataset.h===html)return;
  $('chips').dataset.h=html;$('chips').innerHTML=html;pick(on);
}
function pick(id){for(const r of document.querySelectorAll('[name=cat]'))r.checked=r.value===id}
function paint(el,html){
  if(el._h===html)return;
  const key=el.contains(document.activeElement)&&document.activeElement.dataset.key;
  el._h=html;el.innerHTML=html;
  if(key)[...el.querySelectorAll('[data-key]')].find(b=>b.dataset.key===key)?.focus({preventScroll:true});
}
function render(){
  build();
  const s=subs.get(view),all=items(view),ready=ok(view),now=thisMonth(),mine=due(view),done=mine.filter(posted),wait=mine.filter(c=>!posted(c)),total=sum(done),P=sum(wait);
  $('month').textContent=monthName(view);$('now').hidden=view===now;
  $('total').textContent=ready?tl(total):'…';
  const st=dead?'Kayıtlara ulaşamıyorum. Uygulamayı kapatıp yeniden aç. Gizli sekmede açtıysan normal sekmede dene.':!ready?(late?'Kayıtlara henüz ulaşamadım, denemeyi sürdürüyorum.':'Kayıtların açılıyor…'):!s?.live&&late?'Bağlantı yok gibi, bu liste güncel olmayabilir.':'';
  $('status').hidden=!st;$('statustext').textContent=st;
  $('addbtn').disabled=!db||dead||busy;

  const prev=addMonth(view,-1),upto=dayAgo(0).slice(8);
  const before=ok(prev)?sum(due(prev).filter(c=>posted(c)&&(view!==now||c.date.slice(8)<=upto))):0;
  const pn=local(prev).toLocaleDateString('tr-TR',{month:'long'});
  let cmp='';
  if(ready&&before&&view<=now){const d=total-before;cmp=(view===now?pn+' ayının aynı gününe göre ':pn+' ayına göre ')+(d?tl(Math.abs(d))+(d>0?' fazla':' az'):'aynı')}
  else if(ready&&all.length)cmp=all.length+' harcama';
  $('compare').textContent=cmp;
  const later=all.filter(waits),say=[],how=[later.some(x=>x.card)&&'kartla',later.some(x=>!x.card)&&'taksitle'].filter(Boolean).join(' ve ');
  const Pc=sum(wait.filter(c=>c.x.card));
  if(ready&&Pc)say.push((view===now?'Bu ay ödenecek ':'Bu ayda ödenecek ')+tl(Pc)+' kart borcun var, ödendi diye işaretleyince düşer.');
  if(ready&&P>Pc)say.push(tl(P-Pc)+' taksit günü gelince düşer.');
  if(ready&&later.length)say.push('Bu ay '+how+' yaptığın '+tl(sum(later))+' harcama, ödedikçe düşer.');
  $('later').textContent=say.join(' ');

  const b=settings.budget;
  if(b){const left=b-total,over=left<0,rest=left-P,w=Math.min(100,total/b*100);let per='';
    if(rest>0&&view===now){const d=new Date(),n=new Date(d.getFullYear(),d.getMonth()+1,0).getDate()-d.getDate()+1;per='günde '+tl(Math.floor(rest/n))}
    paint($('budget'),`<div class="bl"><strong>${over?tl(-left)+' aştın':tl(left)+' kaldı'}</strong><span>${per}</span></div><div class="meter${over?' over':''}"><i style="width:${w}%"></i>${P?`<i class="p" style="width:${Math.min(100-w,P/b*100)}%"></i>`:''}</div><div class="bl"><span>Bütçe ${tl(b)}</span><span>%${Math.round(total/b*100)} kullanıldı</span></div>${P?`<div class="bl"><span>Bekleyen ${tl(P)} düşünce ${rest<0?tl(-rest)+' aşılır':tl(rest)+' kalır'}</span></div>`:''}`)}
  else paint($('budget'),settingsLive?'<button type="button" id="setbudget">Aylık bütçe belirle</button>':'');

  const by=new Map();for(const c of done)by.set(c.x.category,(by.get(c.x.category)||0)+c.amount);
  if(only&&!by.has(only)&&ready)only=null;
  const rows=[...by].sort((a,c)=>c[1]-a[1]),top=rows[0]?.[1]||1;
  paint($('cats'),rows.map(([id,k])=>`<li><button type="button" data-key="${esc(id)}" aria-pressed="${only===id}"><span class="n">${esc(catName(id))}</span><span>${tl(k)}</span><span class="p">%${Math.round(k/total*100)}</span><i style="--w:${k/top*100}%"></i></button></li>`).join('')||`<li class="soft">${!ready?'':mine.length||all.length?'Bu ay bütçeden henüz bir şey düşmedi.':'İlk harcamayla birlikte kategorilerin burada sıralanır.'}</li>`);

  const six=lastSix().map(m=>[m,sum(due(m).filter(posted)),sum(due(m).filter(c=>!posted(c)))]),hi=Math.max(...six.map(x=>x[1]+x[2]),1);
  paint($('cols'),six.map(([m,k,p])=>{const t=esc(monthName(m))+': '+tl(k)+(p?', bekleyen '+tl(p):'');return `<button type="button" data-key="${m}" ${m===view?'aria-current="true"':''} aria-label="${t}" title="${t}"><span class="v">${k||p?compact.format((k||p)/100):'–'}</span><span class="c">${p?`<i class="p" style="--h:${p/hi*100}%"></i>`:''}<i style="--h:${k/hi*100}%"></i></span><span>${local(m).toLocaleDateString('tr-TR',{month:'short'})}</span></button>`}).join(''));
  $('trendhint').hidden=!six.some(x=>x[2]);

  const q=query.trim().toLocaleLowerCase('tr-TR');
  const hit=x=>(!only||x.category===only)&&(!q||(x.note+' '+catName(x.category)+' '+(x.card?cardName(x.card):'')).toLocaleLowerCase('tr-TR').includes(q));
  const shown=all.filter(hit),parts=mine.filter(c=>c.wait&&hit(c.x)),sel=done.filter(c=>hit(c.x));
  $('filter').hidden=!only&&!q;
  $('filtertext').textContent=(only?catName(only)+': ':'')+(parts.length||shown.some(waits)?'bütçeden düşen '+tl(sum(sel)):shown.length+' harcama, '+tl(sum(shown)));
  const days=new Map(),row=(d,v)=>days.has(d)?days.get(d).push(v):days.set(d,[v]);
  const li=(key,data,nt,ct,am,w)=>`<li><button type="button" data-key="${esc(key)}" ${data}><span class="nt">${esc(nt)}${ct?`<span class="ct">${esc(ct)}</span>`:''}</span><span class="am${w?' w':''}">${tl(am)}</span></button></li>`;
  /* günü gelen ödemeler: süzgeç yokken kart başına tek satır, varken tek tek */
  if(only||q)for(const c of parts)row(c.date,{am:c.amount,on:posted(c),h:li(c.x.id+'#'+c.k,`data-id="${esc(c.x.id)}"`,title(c.x)+(c.n>1?' '+c.k+'/'+c.n:''),(c.x.card?cardName(c.x.card)+(c.pay?' ödemesinde':' ekstresinde · ödenince düşer'):'Taksit'+(posted(c)?'':' · günü gelince düşer')),c.amount,!posted(c))});
  else for(const g of groups(parts))row(g.date,{am:g.amount,on:posted(g.list[0]),h:li('g'+g.key,g.card?`data-g="${esc(g.key)}"`:`data-id="${esc(g.list[0].x.id)}"`,g.name,state(g),g.amount,!posted(g.list[0]))});
  for(const x of shown.sort((a,c)=>String(c.createdAt).localeCompare(String(a.createdAt)))){
    let ct=x.note?catName(x.category):'';
    if(waits(x)){const f=ch(x)[0];ct=[catName(x.category),x.card&&cardName(x.card),x.inst>1?x.inst+' taksit, ilki '+(x.card?dm(f.cut)+' ekstresinde':dm(f.date)):dm(f.cut)+' ekstresi'+(f.pay?', ödendi':'')].filter(Boolean).join(' · ')}
    row(x.date,{am:x.amount,on:!waits(x),h:li(x.id,`data-id="${esc(x.id)}"`,title(x),ct,x.amount,waits(x))});
  }
  paint($('days'),[...days].sort((a,b)=>b[0].localeCompare(a[0])).map(([d,xs])=>{const on=xs.filter(v=>v.on);return `<div class="day"><div><span class="num">${+d.slice(8)}</span><span class="wd">${local(d).toLocaleDateString('tr-TR',{weekday:'short'})}</span></div><ul>${xs.map(v=>v.h).join('')}${on.length>1||on.length&&xs.length>1?`<li class="dt"><span>${on.length<xs.length?'Bütçeden düşen':'Gün toplamı'}</span><span>${tl(on.reduce((t,v)=>t+v.am,0))}</span></li>`:''}</ul></div>`}).join('')||(ready?`<p class="empty">${all.length||mine.length?'<strong>Eşleşen harcama yok</strong>Aramayı değiştir ya da tümünü göster.':`<strong>${esc(monthName(view))} boş</strong>Tutarı yaz, kategoriye dokun, ekle. Harcamaların gün gün burada dizilir.`}</p>`:''));
  $('expmonth').disabled=!all.length;
  drawPays();drawPlan();drawCards();
}
const SUF=['u','i','si','ü','ü','i','sı','si','i','u'],nth=d=>d+"'"+(d===20?'si':d===30?'u':SUF[d%10]);
const dm=s=>local(s).toLocaleDateString('tr-TR',{day:'numeric',month:'short',...(s.slice(0,4)!==dayAgo(0).slice(0,4)&&{year:'numeric'})}).replace(/ /g,'\u00a0');
const nameOf=i=>i.name||'Gelir';
function drawPlan(){
  $('p-save').disabled=!planLive||dead||busy;$('openinc').disabled=!incLive;
  $('inctext').textContent=incomes.length?'Her ay: '+incomes.map(i=>(i.name?i.name+', ':'')+nth(i.day)+' '+tl(i.next&&thisMonth()>=i.next.from?i.next.amount:i.amount)).join(' · '):incLive?'Düzenli gelir eklemedin, hesap yalnız elindeki parayla yapılır.':'';
  const left=settings.budget?settings.budget-sum(due(thisMonth()).filter(posted)):0;
  $('p-fill').hidden=!(left>0&&ok(thisMonth())&&!plan);$('p-fill').textContent='Bu ayın bütçesinden kalanı yaz: '+tl(left);$('p-fill').dataset.k=left;
  $('p-cashl').textContent=plan?'Elindeki parayı güncelle (₺)':'Elindeki para (₺)';
  $('p-cash').placeholder=plan?'Aynı kalacaksa boş bırak':'Şu an harcayabileceğin tutar';
  const out=$('planout');
  if(!planLive&&!plan)return paint(out,'');
  if(!plan)return paint(out,'<p class="empty" style="padding:0"><strong>Günde ne kadar harcayabilirsin?</strong>Elindeki parayı ve bir tarih yaz. O güne kadar gelecek düzenli gelirlerin de hesaba katılır.</p>');
  if(!planOn())return paint(out,`<p class="empty" style="padding:0"><strong>${plan.until<dayAgo(0)?esc(dm(plan.until))+' geride kaldı':'Elindeki tutar eskidi'}</strong>Elindeki parayı ve yeni bir tarih yaz.</p>`);
  const ms=planMonths();
  if(!incLive&&!incomes.length||ms.some(m=>!ok(m)))return paint(out,'<p class="soft">Hesaplanıyor…</p>');
  const today=dayAgo(0),L=dailyLimit(today,plan,incomes,ms.flatMap(due)),first=L.phases[0],lim=Math.max(0,first.rate),row=(a,b,c='')=>`<li class="${c}"><span>${a}</span><span>${b}</span></li>`;
  const subsOf=a=>a.map(i=>row(esc(dm(i.date)+' '+nameOf(i)),'+'+tl(i.amount),'sub')).join('');
  const minus=a=>groups(a.filter(c=>c.wait)).sort((x,y)=>x.date.localeCompare(y.date)).map(g=>row(esc(dm(g.pay?g.date:g.due||g.date)+' '+g.name),'−'+tl(g.amount),'sub')).join('');
  let h=L.sum<=0?`<p class="big">${tl(0)}</p><p>${esc(dm(plan.until))} gününe kadar harcanacak para kalmıyor${L.sum<0?', '+tl(-L.sum)+' eksik':''}.</p>`
    :`<p>${esc(dm(plan.until))} dahil ${L.n} gün için günlük limit</p><p class="big">${tl(L.avg)}</p>`;
  if(L.sum>0&&first.rate<L.avg){
    const nx=L.coming.find(i=>i.date>first.to);
    h+=`<div class="warn"><p><strong>${nx?esc(dm(nx.date))+' gelirine kadar':'İlk günlerde'} günde en fazla ${tl(lim)}</strong></p><p>${first.rate<0?'Günü gelecek ödemelere elindeki para yetmiyor.':'Limit gelecek paraya da dayanıyor. Her gün '+tl(L.avg)+' harcarsan elindeki para o gelirden önce biter.'}</p><ul class="lines">${L.phases.map(f=>row(esc(f.days>1?dm(f.from)+' – '+dm(f.to):dm(f.from)),'günde '+tl(Math.max(0,f.rate)))).join('')}</ul></div>`;
  }
  if(L.todaySpent)h+=`<p style="margin-top:12px"><strong>Bugün ${L.todaySpent>lim?tl(L.todaySpent-lim)+' aştın':tl(lim-L.todaySpent)+' daha harcayabilirsin'}</strong> <span class="soft">(${tl(L.todaySpent)} harcadın)</span></p>`;
  h+='<ul class="lines">'+row(esc(dm(plan.cashDay))+' günü elindeki para',tl(plan.cash))
    +(L.got.length?row('O günden beri gelen','+'+tl(sum(L.got)))+subsOf(L.got):'')
    +(L.spent+L.todaySpent?row(L.paid.length?'Sonradan düşen harcama ve ödemeler':'Sonradan eklediğin harcamalar','−'+tl(L.spent+L.todaySpent))+minus(L.paid):'')
    +(L.coming.length?row('Gelecek para','+'+tl(sum(L.coming)))+subsOf(L.coming):row('Bu tarihe kadar gelecek para',tl(0)))
    +(L.planned.length?row(L.planned.some(c=>c.wait)?'Bu tarihe kadar düşecek ödemeler':'İleri tarihli harcamalar','−'+tl(sum(L.planned)))+minus(L.planned):'')
    +row('Toplam',tl(L.sum-L.todaySpent),'tot')+'</ul>'
    +(L.todaySpent?'<p class="hint">Günlük limit bugünün başındaki paraya göre hesaplanır, bugünkü harcaman limitten düşer.</p>':'');
  const beyond=sum(pending().filter(c=>c.date>plan.until));
  if(beyond)h+=`<p class="hint">Bu tarihten sonra ödenecek kart borcu ve taksit: ${tl(beyond)}. Limite dahil değil.</p>`;
  if(L.samePay.length)h+=`<fieldset style="margin-top:14px"><legend class="lab">${esc(dm(plan.cashDay))} ödemesi (${tl(sum(L.samePay))}) yazdığın paradan çıkmış mıydı?</legend><div class="chips">${[['1','Evet, çıkmıştı'],['0','Hayır, ayrıca düş']].map(([v,t])=>`<label><input type="radio" name="sameout" id="sameout${v}" value="${v}" data-key="sameout${v}"${(plan.sameDayOut??L.sameGone)===(v==='1')?' checked':''}><span>${t}</span></label>`).join('')}</div></fieldset>`;
  if(L.same.length)h+=`<fieldset style="margin-top:14px"><legend class="lab">${esc(dm(plan.cashDay))} geliri (${tl(sum(L.same))}) yazdığın tutarın içinde mi?</legend><div class="chips">${[['1','Evet, içinde'],['0','Hayır, ayrıca ekle']].map(([v,t])=>`<label><input type="radio" name="samein" id="samein${v}" value="${v}" data-key="samein${v}"${(plan.sameDayIn!==false)===(v==='1')?' checked':''}><span>${t}</span></label>`).join('')}</div></fieldset>`;
  paint(out,h);
}

/* ---------- ödeme ve taksit seçimi ---------- */
const INST='<option value="1">Tek çekim</option>'+[...Array(35)].map((_,i)=>`<option value="${i+2}">${i+2} taksit</option>`).join('');
$('inst').innerHTML=$('e-inst').innerHTML=INST;
const payVal=()=>document.querySelector('[name=pay]:checked')?.value||'';
function drawPays(){
  const act=cards.filter(c=>!c.archived),on=payWant??payVal();
  const html='<label><input type="radio" name="pay" id="pay-cash" value="" checked><span>Nakit ya da banka kartı</span></label>'+act.map(c=>`<label><input type="radio" name="pay" id="pay-${esc(c.id)}" value="${esc(c.id)}"><span>${esc(c.name)}</span></label>`).join('')+(cardsSeen&&!act.length?'<button type="button" class="plain" id="gocards">Kredi kartı ekle</button>':'');
  if($('pays').dataset.h!==html){$('pays').dataset.h=html;$('pays').innerHTML=html;for(const r of document.querySelectorAll('[name=pay]'))if(r.value===on){r.checked=true;payWant=null}}
  showWhen();
}
function whenText(x){
  if(!waits(x)||!validDate(x.date))return '';
  const cs=charges(x,cards),a=cs[0],z=cs.at(-1),g=c=>x.card?dm(c.cut)+' ekstresine girer':dm(c.date)+' günü';
  if(cs.length===1)return g(a)+', son ödeme '+dm(a.due)+'. Ödendi diye işaretlediğin gün bütçeden düşer.';
  return (x.amount?`${tl(x.amount)} toplam, ${x.inst} taksit: ${a.amount===z.amount?'ayda '+tl(z.amount):'ilki '+tl(a.amount)+', sonrakiler '+tl(z.amount)}.`:'Tutara taksitlerin toplamını yaz.')+(x.card?` İlki ${dm(a.cut)}, sonuncusu ${dm(z.cut)} ekstresine girer. Her taksit kendi ekstresi ödenince düşer.`:` İlki ${g(a)}, sonuncusu ${g(z)} bütçeden düşer.`);
}
const say=(id,t)=>{$(id).hidden=!t;if($(id).textContent!==t)$(id).textContent=t};
const showWhen=()=>say('when',whenText({amount:parse($('amount').value)||0,date:chosenDay(),card:payVal(),inst:+$('inst').value}));
const showEditWhen=()=>{if(editing)say('e-when',whenText({amount:parse($('e-amount').value)||0,date:$('e-date').value,card:$('e-pay').value,inst:+$('e-inst').value}))};
$('addform').addEventListener('input',()=>showWhen());$('addform').addEventListener('change',()=>showWhen());
$('editform').addEventListener('input',()=>showEditWhen());$('editform').addEventListener('change',()=>showEditWhen());
$('pays').onchange=()=>{payWant=null};
$('pays').onclick=e=>{if(e.target.id==='gocards'){setTab('k');$('k-name').focus()}};

/* ---------- bildirim ---------- */
let tt;
function toast(text,undo){
  clearTimeout(tt);$('toasttext').textContent=text;$('toastbtn').hidden=!undo;$('toast').hidden=false;
  $('toastbtn').onclick=async()=>{$('toast').hidden=true;try{await undo()}catch(e){toast(why(e))}};
  tt=setTimeout(()=>$('toast').hidden=true,undo?8000:6000);
}
const go=m=>{view=m;only=null;query='';$('search').value='';late=false;arm();watch();render()};
let at;const arm=()=>{clearTimeout(at);at=setTimeout(()=>{late=true;render()},10000)};

/* ---------- ekleme ---------- */
const chosenDay=()=>{const v=document.querySelector('[name=day]:checked').value;return v==='x'?$('otherday').value:dayAgo(+v)};
const label=()=>{const k=parse($('amount').value);$('addbtn').textContent=busy?'Kaydediliyor…':k?tl(k)+' ekle':'Ekle'};
const showDay=()=>{const o=$('day-other').checked;$('otherday').hidden=!o;if(o&&!$('otherday').value)$('otherday').value=dayAgo(2)};
$('amount').oninput=()=>{$('adderr').textContent='';label()};
for(const r of document.querySelectorAll('[name=day]'))r.onchange=showDay;
$('chips').onchange=()=>$('adderr').textContent='';
$('addform').onsubmit=async e=>{
  e.preventDefault();if(busy||!db)return;
  const amount=parse($('amount').value),category=document.querySelector('[name=cat]:checked')?.value,date=chosenDay(),note=$('note').value.trim();
  const bad=(t,f)=>{$('adderr').textContent=t;f?.focus()};
  if(!amount)return bad('Tutarı 125 ya da 1.250,50 gibi yaz.',$('amount'));
  if(!category)return bad('Bir kategori seç.',document.querySelector('[name=cat]'));
  if(!validDate(date))return bad('Geçerli bir gün seç.',$('otherday'));
  const x={amount,category,date,note,createdAt:new Date().toISOString(),card:payVal(),inst:+$('inst').value};
  if(amount<x.inst)return bad('Tutar bu kadar taksite bölünemeyecek kadar küçük.',$('amount'));
  busy=true;label();$('addbtn').disabled=true;$('adderr').textContent='';
  try{
    x.id=await put(null,x);
    $('addform').reset();pick(null);$('otherday').value='';showDay();
    if(date.slice(0,7)!==view)go(date.slice(0,7));
    toast(tl(amount)+' eklendi: '+(waits(x)?(x.card?cardName(x.card):'')+(x.inst>1?(x.card?', ':'')+x.inst+' taksit':''):catName(category)),()=>drop(x));
  }catch(err){$('adderr').textContent=why(err)}
  busy=false;label();render();
};

/* ---------- düzenleme ---------- */
$('days').onclick=e=>{
  const b=e.target.closest('[data-key]');if(!b)return;
  b.dataset.g?openPay(b.dataset.g):openEdit(find(b.dataset.id));
};
const allGroups=()=>groups([...book.values()].flat().filter(c=>c.x.card));
function openPay(key){
  const g=paying=allGroups().find(g=>g.key===key),today=dayAgo(0);if(!g)return;
  g.list.sort((a,b)=>b.x.date.localeCompare(a.x.date));
  $('payh').textContent=cardName(g.card)+', '+dm(g.cut)+' ekstresi: '+tl(g.amount);
  $('payinfo').textContent=g.pay?dm(g.pay.paid)+' günü ödendi diye işaretlendi, bütçeden o gün düştü.':g.open?'Son ödeme '+dm(g.due)+(g.due<today?', süresi geçti':'')+'. Ödediğin günü seç, tutar o gün bütçeden düşsün.':'Hesap '+dm(g.cut)+' günü kesilecek. Kesilince ödendi diye işaretleyebilirsin.';
  $('payrows').innerHTML=g.list.map(c=>`<li><button type="button" data-id="${esc(c.x.id)}"><span class="nt">${esc(title(c.x))}<span class="ct">${esc(dm(c.x.date)+' alışverişi'+(c.n>1?' · '+c.k+'/'+c.n+' taksit':''))}</span></span><span class="am">${tl(c.amount)}</span></button></li>`).join('');
  const can=g.open||!!g.pay;$('paydate').hidden=$('pay-save').hidden=!can;$('pay-undo').hidden=!g.pay;
  $('pay-day').min=g.pay&&g.pay.paid<g.cut?g.pay.paid:g.cut;$('pay-day').max=today;$('pay-day').value=g.pay?g.pay.paid:today;
  $('pay-save').textContent=g.pay?'Günü değiştir':'Ödendi';$('payerr').textContent='';
  $('paydlg').showModal();
}
$('payform').onsubmit=async e=>{
  e.preventDefault();const g=paying,paid=$('pay-day').value,ref=()=>db.doc('payments/'+g.pay.id);
  if(busy||!db||!g||!(g.open||g.pay))return;
  if(!validDate(paid)||paid>dayAgo(0)||paid<$('pay-day').min)return $('payerr').textContent='Kesim günü ile bugün arasında bir gün seç.';
  busy=true;$('pay-save').disabled=true;
  try{
    if(g.pay)await twice(()=>ref().update({paid}));
    else{
      const d=db.collection('payments').doc();
      await twice(()=>d.set({card:g.card,stmt:g.stmt,paid,at:new Date().toISOString(),parts:g.list.map(c=>c.x.id+'#'+c.k)}));
      toast(tl(g.amount)+' ödendi, '+dm(paid)+' günü bütçeden düştü',()=>twice(()=>d.delete()));
    }
    $('paydlg').close();
  }catch(err){$('payerr').textContent=why(err)}
  busy=false;$('pay-save').disabled=false;render();
};
$('pay-undo').onclick=async()=>{
  const g=paying;if(busy||!g?.pay)return;busy=true;
  try{await twice(()=>db.doc('payments/'+g.pay.id).delete());$('paydlg').close();toast('Ekstre yeniden ödeme bekliyor')}catch(err){$('payerr').textContent=why(err)}
  busy=false;render();
};
$('remindlist').onclick=e=>{const b=e.target.closest('[data-g]');if(b)openPay(b.dataset.g)};
$('payrows').onclick=e=>{const b=e.target.closest('[data-id]');if(b){$('paydlg').close();openEdit(find(b.dataset.id))}};
function openEdit(x){
  if(!x)return;
  editing=x;$('editerr').textContent='';
  $('e-amount').value=plain.format(x.amount/100);$('e-date').value=x.date;$('e-note').value=x.note||'';
  $('e-cat').innerHTML=settings.categories.filter(c=>!c.archived||c.id===x.category).map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  if(!settings.categories.some(c=>c.id===x.category))$('e-cat').add(new Option('Diğer',x.category));
  $('e-cat').value=x.category;
  $('e-pay').innerHTML='<option value="">Nakit ya da banka kartı</option>'+cards.filter(c=>!c.archived||c.id===x.card).map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  if(x.card&&!cards.some(c=>c.id===x.card))$('e-pay').add(new Option('Kart',x.card));
  $('e-pay').value=x.card||'';$('e-inst').value=String(x.inst||1);showEditWhen();$('editdlg').showModal();
}
$('editform').onsubmit=async e=>{
  e.preventDefault();if(busy)return;
  const old=editing,amount=parse($('e-amount').value),date=$('e-date').value;
  if(!amount)return $('editerr').textContent='Tutarı 125 ya da 1.250,50 gibi yaz.';
  if(!validDate(date))return $('editerr').textContent='Geçerli bir gün seç.';
  const x={...old,amount,date,category:$('e-cat').value,note:$('e-note').value.trim(),card:$('e-pay').value,inst:+$('e-inst').value};
  if(amount<x.inst)return $('editerr').textContent='Tutar bu kadar taksite bölünemeyecek kadar küçük.';
  busy=true;$('e-save').disabled=true;
  try{
    await put(x.id,x);
    if(date.slice(0,7)!==old.date.slice(0,7))await drop(old);
    $('editdlg').close();
    if(tab==='h'&&date.slice(0,7)!==old.date.slice(0,7))go(date.slice(0,7));
    toast('Değişiklik kaydedildi');
  }catch(err){$('editerr').textContent=why(err)}
  busy=false;$('e-save').disabled=false;render();
};
$('e-del').onclick=async()=>{
  if(busy)return;const x=editing;busy=true;
  try{await drop(x);$('editdlg').close();toast(tl(x.amount)+' silindi',()=>put(x.id,x))}catch(err){$('editerr').textContent=why(err)}
  busy=false;render();
};
for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>b.closest('dialog').close();

/* ---------- kategoriler ve bütçe ---------- */
function drawCats(){
  $('s-cats').innerHTML=draft.map((c,i)=>c.archived?`<div class="addrow" style="margin-bottom:8px"><span class="soft" style="align-self:center">${esc(c.name)} (kaldırıldı)</span><button type="button" class="plain" data-a="back" data-i="${i}">Geri getir</button></div>`:
  `<div class="crow"><input value="${esc(c.name)}" maxlength="30" data-i="${i}" aria-label="Kategori adı"><button type="button" class="ghost" data-a="up" data-i="${i}" aria-label="${esc(c.name)} yukarı"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2"><path d="m4 12.5 6-6 6 6"/></svg></button><button type="button" class="ghost" data-a="down" data-i="${i}" aria-label="${esc(c.name)} aşağı"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2"><path d="m4 7.5 6 6 6-6"/></svg></button><button type="button" class="ghost" data-a="off" data-i="${i}" aria-label="${esc(c.name)} kategorisini kaldır"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2"><path d="m5 5 10 10M15 5 5 15"/></svg></button></div>`).join('');
}
function openSettings(focus){
  if(!settingsLive)return toast('Ayarlar henüz açılmadı, birazdan yeniden dene.');
  draft=settings.categories.map(c=>({...c}));$('s-budget').value=settings.budget?plain.format(settings.budget/100):'';
  $('seterr').textContent='';$('s-new').value='';drawCats();$('setdlg').showModal();if(focus)$('s-budget').focus();
}
$('opensettings').onclick=()=>openSettings();
$('budget').onclick=e=>{if(e.target.id==='setbudget')openSettings(true)};
$('s-cats').oninput=e=>{draft[e.target.dataset.i].name=e.target.value};
$('s-cats').onclick=e=>{
  const b=e.target.closest('[data-a]');if(!b)return;
  const i=+b.dataset.i,a=b.dataset.a,c=draft[i];
  if(a==='off'){draft.splice(i,1);draft.push({...c,archived:true})}
  if(a==='back'){draft.splice(i,1);const {archived,...r}=c;draft.splice(draft.filter(x=>!x.archived).length,0,r)}
  if(a==='up'&&i>0)[draft[i-1],draft[i]]=[c,draft[i-1]];
  if(a==='down'&&draft[i+1]&&!draft[i+1].archived)[draft[i+1],draft[i]]=[c,draft[i+1]];
  drawCats();
  const j=draft.indexOf(c);if(a==='up'||a==='down')$('s-cats').querySelector(`[data-a=${a}][data-i="${j}"]`)?.focus();
};
function addCat(){
  const name=$('s-new').value.trim();if(!name)return true;
  draft.splice(draft.filter(x=>!x.archived).length,0,{id:'k'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),name});
  $('s-new').value='';drawCats();
}
$('s-add').onclick=()=>{addCat();$('s-new').focus()};
$('s-new').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();addCat()}};
$('setform').onsubmit=async e=>{
  e.preventDefault();if(busy)return;addCat();
  const fail=t=>$('seterr').textContent=t,raw=$('s-budget').value.trim(),budget=raw?parse(raw):null;
  if(raw&&budget===null)return fail('Bütçeyi 20.000 gibi yaz ya da boş bırak.');
  const cats=draft.map(c=>({...c,name:c.name.trim()})),act=cats.filter(c=>!c.archived),low=act.map(c=>c.name.toLocaleLowerCase('tr-TR'));
  if(!act.length)return fail('En az bir kategori kalmalı.');
  if(low.includes(''))return fail('Adı boş bir kategori var.');
  if(new Set(low).size<low.length)return fail('Aynı adla iki kategori var.');
  busy=true;$('s-save').disabled=true;
  try{await twice(()=>db.doc('settings/main').set({categories:cats,budget:budget||null}));$('setdlg').close();toast('Ayarların kaydedildi')}catch(err){fail(why(err))}
  busy=false;$('s-save').disabled=false;render();
};

/* ---------- günlük limit: kaydetme ---------- */
let untilDirty=false;
$('p-until').oninput=()=>{untilDirty=true;$('planerr').textContent=''};
$('p-cash').oninput=()=>$('planerr').textContent='';
$('p-fill').onclick=()=>{$('p-cash').value=plain.format($('p-fill').dataset.k/100);$('p-cash').focus()};
const savePlan=p=>twice(()=>db.doc('settings/plan').set(p));
$('planform').onsubmit=async e=>{
  e.preventDefault();if(busy||!planLive)return;
  const raw=$('p-cash').value.trim(),cash=raw?parse(raw):null,until=$('p-until').value,fail=(t,f)=>{$('planerr').textContent=t;f.focus()};
  if(raw&&cash===null)return fail('Tutarı 125 ya da 1.250,50 gibi yaz.',$('p-cash'));
  if(!raw&&(!plan||plan.cashDay<dayAgo(366)))return fail('Elindeki parayı yaz.',$('p-cash'));
  if(!validDate(until))return fail('Bir tarih seç.',$('p-until'));
  if(until<dayAgo(0))return fail('Bugün ya da sonrası bir tarih seç.',$('p-until'));
  if(until>dayAgo(-366))return fail('En fazla bir yıl sonrasını seçebilirsin.',$('p-until'));
  const p=raw?{cash,cashAt:new Date().toISOString(),cashDay:dayAgo(0),sameDayIn:true,until}:{...plan,until};
  busy=true;$('p-save').disabled=true;
  try{await savePlan(p);$('p-cash').value='';untilDirty=false}catch(err){$('planerr').textContent=why(err)}
  busy=false;render();
};
$('planout').onchange=async e=>{const f={samein:'sameDayIn',sameout:'sameDayOut'}[e.target.name];if(f&&plan&&planLive)try{await savePlan({...plan,[f]:e.target.value==='1'})}catch(err){toast(why(err));$('planout')._h='';render()}};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&db){watch();render()}});

/* ---------- düzenli gelirler ---------- */
function drawInc(){
  const ms=[...Array(13)].map((_,i)=>addMonth(thisMonth(),i));
  $('i-rows').innerHTML=incDraft.map((c,i)=>{const list=c.from&&!ms.includes(c.from)?[c.from,...ms]:ms;return `<div class="irow">
    <div><label for="i-day${i}">Ayın günü</label><input id="i-day${i}" data-f="day" data-i="${i}" inputmode="numeric" maxlength="2" value="${esc(c.day)}" placeholder="1-31"></div>
    <div><label for="i-am${i}">Tutar (₺)</label><input id="i-am${i}" data-f="amount" data-i="${i}" inputmode="decimal" maxlength="16" value="${esc(c.amount)}"></div>
    <div class="full"><label for="i-nm${i}">İsim (isteğe bağlı)</label><input id="i-nm${i}" data-f="name" data-i="${i}" maxlength="30" value="${esc(c.name)}"></div>
    ${c.change?`<div><label for="i-fr${i}">Şu aydan itibaren</label><select id="i-fr${i}" data-f="from" data-i="${i}">${list.map(m=>`<option value="${m}"${m===c.from?' selected':''}>${esc(monthName(m))}</option>`).join('')}</select></div>
    <div><label for="i-na${i}">Yeni tutar (₺)</label><input id="i-na${i}" data-f="to" data-i="${i}" inputmode="decimal" maxlength="16" value="${esc(c.to)}"></div>`:''}
    <div class="full acts"><button type="button" class="plain" data-a="change" data-i="${i}">${c.change?'Zammı kaldır':'Zam ekle'}</button><button type="button" class="plain push" data-a="off" data-i="${i}">Geliri sil</button></div></div>`}).join('');
}
const blank=()=>({id:'g'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),day:'',amount:'',name:''});
$('openinc').onclick=()=>{
  if(!incLive)return;
  /* çoktan başlamış zam artık geçerli tutardır */
  const base=planOn()?plan.cashDay.slice(0,7):thisMonth();
  incDraft=incomes.map(i=>{const past=i.next&&i.next.from<=base,n=past?null:i.next;return {id:i.id,day:String(i.day),amount:plain.format((past?i.next.amount:i.amount)/100),name:i.name||'',change:!!n,from:n?.from,to:n?plain.format(n.amount/100):''}});
  if(!incDraft.length)incDraft=[blank()];
  $('incerr').textContent='';drawInc();$('incdlg').showModal();
};
$('i-rows').oninput=e=>{const f=e.target.dataset.f;if(f)incDraft[e.target.dataset.i][f]=e.target.value};
$('i-rows').onclick=e=>{
  const b=e.target.closest('[data-a]');if(!b)return;const i=+b.dataset.i,c=incDraft[i];
  if(b.dataset.a==='off')incDraft.splice(i,1);else{c.change=!c.change;c.from=addMonth(thisMonth(),1);c.to=''}
  drawInc();if(b.dataset.a==='change')$(c.change?'i-na'+i:'i-am'+i).focus();
};
$('i-add').onclick=()=>{incDraft.push(blank());drawInc();$('i-day'+(incDraft.length-1)).focus()};
$('incform').onsubmit=async e=>{
  e.preventDefault();if(busy||!incLive)return;
  const list=[],fail=t=>$('incerr').textContent=t;
  for(const c of incDraft){
    if(![c.day,c.amount,c.name].some(v=>String(v).trim()))continue;
    const day=/^\d{1,2}$/.test(c.day.trim())?+c.day:0,amount=parse(c.amount),x={id:c.id,name:c.name.trim(),day,amount};
    if(day<1||day>31)return fail('Ayın gününü 1 ile 31 arasında yaz.');
    if(!amount)return fail(nth(day)+' için tutarı 3.500 gibi yaz.');
    if(c.change){const to=parse(c.to);if(!to)return fail(nth(day)+' için yeni tutarı yaz ya da zammı kaldır.');x.next={from:c.from,amount:to}}
    list.push(x);
  }
  busy=true;$('i-save').disabled=true;
  try{await twice(()=>db.doc('settings/incomes').set({list}));$('incdlg').close();toast('Gelirlerin kaydedildi')}catch(err){fail(why(err))}
  busy=false;$('i-save').disabled=false;render();
};

/* ---------- kartlar sekmesi ---------- */
function setTab(t){
  tab=t;const k=t==='k';
  $('bandh').hidden=$('mainh').hidden=k;$('bandk').hidden=$('maink').hidden=!k;
  for(const [id,on] of [['tab-h',!k],['tab-k',k]])on?$(id).setAttribute('aria-current','page'):$(id).removeAttribute('aria-current');
}
const fromHash=()=>setTab(location.hash==='#kartlar'?'k':'h');
for(const [id,t,h] of [['tab-h','h','#harcamalar'],['tab-k','k','#kartlar']])$(id).onclick=e=>{e.preventDefault();setTab(t);try{location.hash=h}catch{}window.scrollTo?.(0,0)};
addEventListener('hashchange',fromHash);

const dayNum=v=>{v=v.trim();const n=/^\d{1,2}$/.test(v)?+v:0;return n>=1&&n<=31?n:0};
/* autoDue: son ödeme günü elle yazılmadı, kesimden 10 gün sonrası */
let autoDue=true;
const formDates=()=>{
  const d=dayNum($('k-due').value),cut=dayNum($('k-cut').value);
  return cut&&(autoDue||d&&d!==cut)?charges({date:dayAgo(0),amount:3,card:'?',inst:3},[{id:'?',cut,...(!autoDue&&{due:d})}]).map(c=>c.due):[];
};
const fillDue=()=>{if(autoDue){const [a]=formDates();$('k-due').value=a?+a.slice(8):''}};
function cardHint(){
  const [a,b,c]=formDates();
  $('k-hint').textContent=a?(autoDue?'Son ödeme, kesimden 10 gün sonra. Ayın uzunluğuna göre günü değişir, sıradakiler: '+[a,b,c].map(dm).join(', ')+'. ':'')+'Bugün bu kartla yaptığın harcamanın son ödeme günü '+dm(a)+'.'
    :'Kesim günü, ekstrenin geldiği ve ödeyebildiğin ilk gün. Yazınca son ödeme günü 10 gün sonrası olarak dolar, istersen değiştirirsin.';
}
function drawCards(){
  const act=cards.filter(c=>!c.archived),gone=cards.filter(c=>c.archived),ready=has(open()),wait=ready?pending():[],gs=groups(wait).sort((a,b)=>(b.open-a.open)||(a.due||a.date).localeCompare(b.due||b.date)),hot=gs.filter(g=>g.open);
  $('remind').hidden=!hot.length;
  paint($('remindlist'),hot.map(g=>`<li><span>${esc(cardName(g.card))}, ${tl(g.amount)} · son ödeme ${esc(dm(g.due))}${g.due<dayAgo(0)?', süresi geçti':''}</span><button type="button" data-key="${esc(g.key)}" data-g="${esc(g.key)}">Ödedim</button></li>`).join(''));
  $('ktotal').textContent=ready?tl(sum(wait)):'…';
  $('knext').textContent=!ready?'':hot.length?tl(sum(hot))+' kesilmiş ekstrede, ödemeni bekliyor.':gs.length?'Sıradaki: '+gs[0].name+', '+tl(gs[0].amount)+(gs[0].card?', kesim '+dm(gs[0].cut):', '+dm(gs[0].date))+'.':act.length?'Bekleyen kart borcu ya da taksit yok.':'Kartını ekle. Kart harcamaların, ekstreyi ödediğin gün bütçeden düşsün.';
  const about=c=>!c.cut?'Ödeme her ayın '+nth(c.due)+'. <strong>Kesim günü eksik, Düzenle ile tamamla.</strong>':'Kesim her ayın '+nth(c.cut)+', son ödeme '+(c.due?nth(c.due):'10 gün sonra');
  paint($('cards'),(cardsSeen&&!act.length?'<li class="kart"><div class="face no"><div class="chip"></div><div><strong class="kn">Kartın burada</strong><p class="ab" style="color:inherit">Adını ve günlerini aşağıya yaz.</p></div></div></li>':'')+act.map((c,i)=>{const g=gs.filter(g=>g.card===c.id);return `<li class="kart"><div class="face f${i%4}"><div class="chip"></div><div><strong class="kn">${esc(c.name)}</strong><p class="ab">${about(c)}</p></div></div><div class="kh">${ready?`<p>${g.length?tl(g[0].amount)+(g[0].open?' <strong>ödeme bekliyor</strong>, son ödeme '+esc(dm(g[0].due)):', '+esc(dm(g[0].cut))+' ekstresinde')+(g.length>1?` <span class="soft">· toplam bekleyen ${tl(sum(g))}</span>`:''):'<span class="soft">Bekleyen borç yok</span>'}</p>`:'<p></p>'}<button type="button" class="plain" data-key="${esc(c.id)}" data-a="edit" aria-label="${esc(c.name)} kartını düzenle">Düzenle</button></div></li>`}).join('')
    +gone.map(c=>`<li class="kart"><div class="kh"><span class="soft">${esc(c.name)} (kaldırıldı)</span><button type="button" class="plain" data-key="${esc(c.id)}" data-a="back">Geri getir</button></div></li>`).join(''));
  const show=kopen||cardsSeen&&!act.length;
  $('cardform').hidden=!show;$('k-new').hidden=show||!cardsSeen;$('k-cancel').hidden=!act.length;$('k-off').hidden=!kedit;
  $('cardfh').textContent=kedit?'Kartı düzenle':'Kart ekle';$('k-save').disabled=!cardsLive||dead||busy;cardHint();

  const most=allDues?gs:gs.slice(0,6);
  const dueRow=(g,nt,ct)=>`<li><button type="button" data-key="${esc(g.key)}" ${g.card?`data-g="${esc(g.key)}"`:`data-id="${esc(g.list[0].x.id)}"`}><span class="nt">${esc(nt)}<span class="ct">${esc(ct)}</span></span><span class="am">${tl(g.amount)}</span></button></li>`;
  paint($('dues'),most.map(g=>dueRow(g,g.name,g.card?state(g)+' · '+g.list.length+' harcama':dm(g.date)+' günü düşer')).join('')||`<li class="soft">${ready?'Kartla ya da taksitle harcama ekledikçe ekstrelerin burada sıralanır.':''}</li>`);
  const old=ready?allGroups().filter(g=>g.pay).sort((a,b)=>b.pay.paid.localeCompare(a.pay.paid)).slice(0,3):[];
  $('paidbox').hidden=!old.length;paint($('paids'),old.map(g=>dueRow(g,g.name,dm(g.pay.paid)+' günü ödendi · '+dm(g.cut)+' ekstresi')).join(''));
  $('duemore').hidden=gs.length<=6;$('duemore').textContent=allDues?'Daha az göster':'Hepsini göster ('+gs.length+')';

  const run=new Map();for(const c of wait)if(c.n>1)run.has(c.x.id)?run.get(c.x.id).push(c):run.set(c.x.id,[c]);
  $('instp').hidden=!run.size;
  paint($('insts'),[...run].map(([id,cs])=>{const x=cs[0].x;return `<li><button type="button" data-key="${esc(id)}" data-id="${esc(id)}"><span class="nt">${esc(title(x))}<span class="ct">${esc([x.card&&cardName(x.card),x.inst+' taksitin '+(x.inst-cs.length)+' tanesi '+(x.card?'ödendi':'düştü'),'ayda '+tl(cs.at(-1).amount),'son taksit '+dm(cs.at(-1).due||cs.at(-1).date)].filter(Boolean).join(' · '))}</span></span><span class="am">${tl(sum(cs))}<span class="ct">kaldı</span></span></button></li>`}).join(''));

  /* eski kayıtları karta bağlama: hangisinin kartla yapıldığını yalnız kullanıcı bilir */
  const ms=[...new Set([...months.keys(),linkMonth])].sort().reverse(),free=items(linkMonth).filter(x=>!waits(x)).sort((a,b)=>b.date.localeCompare(a.date)||String(b.createdAt).localeCompare(String(a.createdAt)));
  $('linkp').hidden=!act.length||!months.size;
  paint($('l-month'),ms.map(m=>`<option value="${esc(m)}">${esc(monthName(m))}</option>`).join(''));$('l-month').value=linkMonth;
  const cv=$('l-card').value;paint($('l-card'),act.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join(''));if(act.some(c=>c.id===cv))$('l-card').value=cv;
  paint($('l-list'),free.map(x=>`<label><input type="checkbox" id="l-${esc(x.id)}" value="${esc(x.id)}" data-key="${esc(x.id)}"><span class="nt">${esc(title(x))}<span class="ct">${esc(dm(x.date)+(x.note?' · '+catName(x.category):''))}</span></span><span class="am">${tl(x.amount)}</span></label>`).join('')||`<p class="soft">${subs.get(linkMonth)?.items?'Bu ayda karta bağlanacak harcama yok.':'Kayıtlar açılıyor…'}</p>`);
  for(const b of $('l-list').querySelectorAll('input'))b.checked=picked.has(b.value);
  const sel=free.filter(x=>picked.has(x.id));
  $('l-save').disabled=!sel.length||busy||dead;$('l-save').textContent=sel.length?sel.length+' harcamayı bağla, '+tl(sum(sel)):'Karta bağla';
}
$('l-list').onchange=e=>{e.target.checked?picked.add(e.target.value):picked.delete(e.target.value);$('linkerr').textContent='';render()};
$('l-month').onchange=e=>{linkMonth=e.target.value;picked.clear();watch();render()};
$('linkform').onsubmit=async e=>{
  e.preventDefault();if(busy||!db)return;
  const card=$('l-card').value,sel=items(linkMonth).filter(x=>!waits(x)&&picked.has(x.id));if(!sel.length||!card)return;
  busy=true;render();$('linkerr').textContent='';const did=[];
  try{for(const x of sel){await put(x.id,{...x,card});did.push(x);picked.delete(x.id)}}catch(err){$('linkerr').textContent=why(err)}
  busy=false;render();
  if(did.length)toast(did.length+' harcama '+cardName(card)+' kartına bağlandı',async()=>{for(const x of did)await put(x.id,x)});
};
const openDue=e=>{const b=e.target.closest('[data-key]');if(b)b.dataset.g?openPay(b.dataset.g):openEdit(find(b.dataset.id))};
$('dues').onclick=openDue;$('paids').onclick=openDue;$('insts').onclick=openDue;
$('duemore').onclick=()=>{allDues=!allDues;render()};
function cardForm(c){kedit=c?.id||null;kopen=true;$('k-name').value=c?.name||'';$('k-cut').value=c?.cut||'';$('k-due').value=c?.due||'';autoDue=!c?.due;fillDue();$('carderr').textContent='';render();$('k-name').focus()}
const closeCard=()=>{kopen=false;kedit=null;autoDue=true;for(const i of ['k-name','k-due','k-cut'])$(i).value='';$('carderr').textContent=''};
const saveCards=list=>twice(()=>db.doc('settings/cards').set({list}));
$('k-new').onclick=()=>cardForm();
$('k-cancel').onclick=()=>{closeCard();render()};
$('cards').onclick=async e=>{
  const b=e.target.closest('[data-a]'),c=b&&cards.find(c=>c.id===b.dataset.key);if(!c)return;
  if(b.dataset.a==='edit')return cardForm(c);
  if(cardsLive)try{await saveCards(cards.map(x=>{if(x.id!==c.id)return x;const {archived,...r}=x;return r}))}catch(err){toast(why(err))}
};
$('cardform').oninput=e=>{$('carderr').textContent='';if(e.target.id==='k-due')autoDue=!e.target.value.trim();if(e.target.id==='k-cut')fillDue();cardHint()};
$('k-due').onchange=()=>{fillDue();cardHint()};
$('cardform').onsubmit=async e=>{
  e.preventDefault();if(busy||!cardsLive)return;
  const fail=(t,f)=>{$('carderr').textContent=t;$(f).focus()},name=$('k-name').value.trim(),d=dayNum($('k-due').value),cut=dayNum($('k-cut').value),low=s=>s.toLocaleLowerCase('tr-TR');
  if(!name)return fail('Kartın adını yaz.','k-name');
  if(/\d{6}/.test(name.replace(/[\s-]/g,'')))return fail('Kart numarası yazma, adı yeterli.','k-name');
  if(cards.some(c=>c.id!==kedit&&!c.archived&&low(c.name)===low(name)))return fail('Bu adla bir kartın var.','k-name');
  if(!cut)return fail('Kesim gününü 1 ile 31 arasında yaz.','k-cut');
  if(!autoDue&&!d)return fail('Son ödeme gününü 1 ile 31 arasında yaz.','k-due');
  if(!autoDue&&d===cut)return fail('Son ödeme günü kesim gününden farklı olmalı.','k-due');
  const c={id:kedit||'c'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),name,cut,...(!autoDue&&{due:d})};
  busy=true;$('k-save').disabled=true;
  try{await saveCards(kedit?cards.map(x=>x.id===kedit?c:x):[...cards,c]);closeCard();toast(name+' kaydedildi')}catch(err){$('carderr').textContent=why(err)}
  busy=false;render();
};
$('k-off').onclick=async()=>{
  const c=cards.find(c=>c.id===kedit);if(!c||busy||!cardsLive)return;busy=true;
  try{await saveCards(cards.map(x=>x.id===c.id?{...x,archived:true}:x));closeCard();toast(c.name+' kaldırıldı. Ödenmemiş ekstreleri beklemeye devam eder.')}catch(err){$('carderr').textContent=why(err)}
  busy=false;render();
};

/* ---------- indirme ---------- */
const cell=s=>{s=String(s);if(/^[=+\-@\t\r]/.test(s))s="'"+s;return /[;"\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};
const trDay=d=>d.split('-').reverse().join('.');
const span=x=>{const c=ch(x),d=c=>c.x.card&&!c.pay?'ödenmedi':trDay(c.date),a=d(c[0]),z=d(c.at(-1));return a===z?a:a+' - '+z};
const csv=a=>'\ufeff'+['Tarih;Kategori;Not;Tutar (TL);Ödeme;Taksit;Bütçeden düştüğü gün',...a.sort((x,y)=>x.date.localeCompare(y.date)).map(x=>[trDay(x.date),cell(catName(x.category)),cell(x.note||''),(x.amount/100).toFixed(2).replace('.',','),cell(x.card?cardName(x.card):'Nakit ya da banka kartı'),x.inst>1?x.inst:1,span(x)].join(';'))].join('\r\n');
async function save(name,a){
  if(!a.length)return toast('İndirilecek kayıt yok.');
  try{await KAYIT.dosya(name,csv(a),'text/csv');toast(a.length+' kayıt dosyaya yazıldı')}
  catch(e){if(e?.code!=='declined')toast('Dosyayı kaydedemedim. Yeniden dene.')}
}
$('expmonth').onclick=()=>save('harcamalar-'+view+'.csv',[...items(view)]);
$('expall').onclick=async()=>{
  try{
    const ms=(await db.collection('months').get()).docs.map(d=>d.id).sort(),a=[];
    for(const m of ms)for(const d of (await db.collection('months/'+m+'/items').get()).docs)a.push({...d.data(),id:d.id});
    await save('harcamalar-tumu-'+dayAgo(0)+'.csv',a);
  }catch(e){toast('Kayıtların tamamını okuyamadım. Birazdan yeniden dene.')}
};

/* ---------- gezinme ---------- */
$('prev').onclick=()=>go(addMonth(view,-1));$('next').onclick=()=>go(addMonth(view,1));$('now').onclick=()=>go(thisMonth());
$('cols').onclick=e=>{const b=e.target.closest('[data-key]');if(b)go(b.dataset.key)};
$('cats').onclick=e=>{const b=e.target.closest('[data-key]');if(b){only=only===b.dataset.key?null:b.dataset.key;render()}};
$('search').oninput=e=>{query=e.target.value;render()};
$('clearfilter').onclick=()=>{only=null;query='';$('search').value='';render()};

chips();fromHash();arm();render();start();
$('exp').hidden=false;
/* telefon.js buradan yararlanır: bildirim ve "yarım kalan giriş var mı" */
window.UYG={toast,why,mesgul:()=>busy||!!document.querySelector('dialog[open]')||['amount','note','p-cash','k-name','k-cut','search'].some(id=>$(id).value)||picked.size>0||untilDirty};
}
