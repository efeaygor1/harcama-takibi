/* Telefona özgü kısım: ilk açılış, ana ekrana ekleme, yedek, yeni sürüm. */
{
const $=id=>document.getElementById(id),{toast,why,mesgul}=window.UYG,{ios}=KAYIT;
const bellek={al:k=>{try{return localStorage.getItem('harcama-takibi.'+k)}catch{return null}},yaz:(k,v)=>{try{localStorage.setItem('harcama-takibi.'+k,v)}catch{}}};
const kurulu=()=>navigator.standalone===true||['standalone','fullscreen','minimal-ui'].some(m=>matchMedia('(display-mode:'+m+')').matches);
const ua=navigator.userAgent,android=/Android/.test(ua),gomulu=/Instagram|FBAN|FBAV|FB_IAB|Line\/|; wv\)/.test(ua);
const PAY='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M7 8H5v9.5h10V8h-2M10 12.5V2.5M6.8 5.5 10 2.3l3.2 3.2"/></svg>';

/* ---------- ilk açılış ve kurulum yardımı ---------- */
let istem=null;
addEventListener('beforeinstallprompt',e=>{e.preventDefault();istem=e;if($('hello').open&&$('hello').dataset.tur==='kur')yardim()});
addEventListener('appinstalled',()=>{istem=null;$('howto').hidden=true;if($('hello').open)$('hello').close();toast('Uygulama telefonuna eklendi, ana ekrandan aç')});
function ac(tur,baslik,giris,adim,not,tamam){
  const d=$('hello');d.dataset.tur=tur;$('helloh').textContent=baslik;$('hellop').textContent=giris;
  $('hellos').innerHTML=adim.map(a=>'<li><div>'+a+'</div></li>').join('');$('hellon').textContent=not;$('hellon').hidden=!not;
  $('helloadd').hidden=!(tur==='kur'&&istem);$('hellook').textContent=tamam;$('hellook').className=$('helloadd').hidden?'main':'plain';
  if(!d.open)d.showModal();
}
function yardim(){
  const giris='Ana ekranında kendi simgesiyle durur, internet olmadan da açılır.';
  if(gomulu)return ac('kur','Önce tarayıcıda aç','Bu sayfa başka bir uygulamanın içinde açıldı, buradan telefona eklenemez.',
    ['Köşedeki menüye dokun','<strong>'+(ios?'Safari’de aç':'Chrome’da aç')+'</strong> ya da “Tarayıcıda aç” seç','Açılan sayfada buradaki adımlar yeniden görünür'],'','Tamam');
  if(ios){
    const chrome=/CriOS/.test(ua);
    return ac('kur','Telefonuna ekle',giris,[
      chrome?'Adres çubuğunun sağındaki <strong>Paylaş</strong> '+PAY+' düğmesine dokun':'<strong>Paylaş</strong> '+PAY+' düğmesine dokun. Görünmüyorsa önce üç noktaya dokun',
      'Listeyi aşağı kaydırıp <strong>Ana Ekrana Ekle</strong> seç',
      '<strong>Web Uygulaması Olarak Aç</strong> görünüyorsa açık kalsın, <strong>Ekle</strong> de',
      'Bundan sonra ana ekrandaki <strong>Harcama</strong> simgesinden aç'],
      'Harcamalarını simgeden açtıktan sonra gir. Burada yazdıkların ana ekrandaki uygulamaya geçmez.','Tamam');
  }
  if(android)return ac('kur','Telefonuna ekle',giris,istem?['Aşağıdaki <strong>Telefona ekle</strong> düğmesine dokun','Çıkan soruda <strong>Yükle</strong> de','Bundan sonra ana ekrandaki <strong>Harcama</strong> simgesinden aç']:[
      'Chrome’da adres çubuğunun yanındaki <strong>üç nokta</strong> menüsünü aç',
      '<strong>Yükle ve kısayol oluştur</strong> ya da <strong>Ana ekrana ekle</strong> seç, sonra <strong>Yükle</strong> de',
      'Bundan sonra ana ekrandaki <strong>Harcama</strong> simgesinden aç'],'','Tamam');
  ac('kur','Telefonunda kullan','Bu sayfa telefona eklenen bir uygulama olarak hazırlandı.',['Bu bağlantıyı telefonunda aç, iPhone’da <strong>Safari</strong>, Android’de <strong>Chrome</strong> ile','Orada çıkan ekleme adımlarını izle'],'Bilgisayarda da kullanabilirsin, kayıtlar o zaman bu tarayıcıda durur ve telefona geçmez.','Tamam');
}
const tanit=()=>ac('tanit','Hoş geldin','Üç adımda başlarsın.',[
  '<strong>Harcama ekle:</strong> tutarı yaz, kategoriye dokun, ekle',
  '<strong>Kartlar:</strong> kredi kartının adını ve kesim gününü yaz. Kart harcaman, ekstreyi “Ödedim” diye işaretlediğin gün bütçenden düşer',
  '<strong>Günlük limit:</strong> elindeki parayı ve bir tarih yaz, günde ne kadar harcayabileceğini gör'],
  'Kayıtların yalnız bu telefonda durur. Ara sıra sayfanın altından yedek al.','Başla');
$('hellook').onclick=()=>$('hello').close();
/* Android'de kurmadan önce yardımı gören, uygulamayı ilk açışında tanıtımı da görür */
$('hello').addEventListener('close',()=>bellek.yaz($('hello').dataset.tur,'1'));
$('helloadd').onclick=async()=>{const p=istem;if(!p)return;istem=null;p.prompt();const s=await p.userChoice.catch(()=>null);if(s?.outcome==='accepted')$('hello').close();else yardim()};
$('howto').hidden=kurulu();$('howto').onclick=yardim;
(async()=>{
  const bos=!(await KAYIT.ozet().catch(()=>({harcama:1}))).harcama;
  if(!bos)return;
  if(kurulu()){if(!bellek.al('tanit'))tanit()}else if(!bellek.al('kur'))yardim();
})();

/* ---------- yedek ---------- */
const gun=s=>new Date(s).toLocaleDateString('tr-TR',{day:'numeric',month:'long',year:'numeric'});
const sonYedek=()=>{const s=bellek.al('yedek');$('lastbak').textContent=s?'Son yedek: '+gun(s)+'.':'Henüz yedek almadın.'};
const adet=o=>o.harcama+' harcama'+(o.kart?', '+o.kart+' kart':'');
sonYedek();
$('bakup').onclick=async()=>{
  try{
    const y=await KAYIT.yedekle(),n=new Date(),iki=x=>String(x).padStart(2,'0');
    if(!Object.keys(y.kayitlar).length)return toast('Yedeklenecek kayıt yok.');
    await KAYIT.dosya('harcama-yedek-'+n.getFullYear()+'-'+iki(n.getMonth()+1)+'-'+iki(n.getDate())+'.json',JSON.stringify(y),'application/json');
    bellek.yaz('yedek',y.tarih);sonYedek();toast(ios?'Yedek dosyası hazır':'Yedek dosyası İndirilenler klasöründe');
  }catch(e){if(e?.code!=='declined')toast('Yedek dosyasını kaydedemedim. Yeniden dene.')}
};
let gelen=null;
$('bakin').onclick=()=>{$('bakfile').value='';$('bakfile').click()};
$('bakfile').onchange=async()=>{
  const f=$('bakfile').files[0];if(!f)return;
  try{
    if(f.size>2e7)throw {code:'yabanci'};
    gelen=KAYIT.coz(await f.text());const var_=await KAYIT.ozet();
    $('bakt').textContent=(isNaN(new Date(gelen.tarih))?'Yedekte ':gun(gelen.tarih)+' tarihli yedekte ')+adet(gelen)+' var. '+(var_.harcama||var_.kart?'Bu telefondaki '+adet(var_)+' silinir, yerine yedektekiler gelir.':'Bu telefonda henüz kayıt yok.');
    $('bakerr').textContent='';$('bakdlg').showModal();
  }catch(e){toast({yabanci:'Bu, Harcama takibi yedeği değil.',yeni:'Bu yedek daha yeni bir sürümden. Önce uygulamayı güncelle.'}[e?.code]||'Yedek dosyası bozuk, hiçbir şey değişmedi.')}
};
$('bakyes').onclick=async()=>{
  $('bakyes').disabled=true;
  try{const eski=await KAYIT.degistir(gelen.liste);$('bakdlg').close();toast(adet(gelen)+' geri yüklendi',async()=>{await KAYIT.degistir(eski)})}
  catch(e){$('bakerr').textContent=why(e)+' Kayıtların olduğu gibi duruyor.'}
  $('bakyes').disabled=false;
};

/* ---------- internetsiz açılma ve yeni sürüm ----------
   Yeni sürüm arka planda iner. Yarım kalan giriş yoksa kendiliğinden, varsa "Yenile" ile geçilir. */
if('serviceWorker' in navigator){
  const sw=navigator.serviceWorker;let vardi=!!sw.controller,yenilendi=false,iste=false,reg=null;
  const gec=()=>reg?.waiting?.postMessage('gec');
  const bak=()=>{if(!reg?.waiting||!vardi)return;if(mesgul())$('newver').hidden=false;else gec()};
  sw.addEventListener('controllerchange',()=>{if(!vardi){vardi=true;return}if(yenilendi)return;if(!iste&&mesgul()){$('newver').hidden=false;return}yenilendi=true;location.reload()});
  $('newgo').onclick=()=>{iste=true;if(reg?.waiting)gec();else location.reload()};
  sw.register('sw.js',{updateViaCache:'none'}).then(r=>{
    reg=r;bak();
    r.addEventListener('updatefound',()=>{const n=r.installing;n?.addEventListener('statechange',()=>{if(n.state==='installed')bak()})});
    let son=Date.now();
    document.addEventListener('visibilitychange',()=>{if(document.hidden)return;bak();if(Date.now()-son>36e5){son=Date.now();r.update().catch(()=>{})}});
  }).catch(()=>{});
}
}
