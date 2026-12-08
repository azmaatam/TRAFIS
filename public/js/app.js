'use strict';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const stat={menunggu_verifikasi:['Menunggu verifikasi','pending'],terverifikasi:['Terverifikasi','verified'],sedang_ditangani:['Sedang ditangani','processing'],selesai:['Selesai','completed'],ditolak:['Ditolak','rejected']};
const pub=['menunggu_verifikasi','terverifikasi','sedang_ditangani','selesai'], sev={ringan:'Ringan',sedang:'Sedang',berat:'Berat'}, roles={masyarakat:'Masyarakat',relawan:'Relawan',admin:'Admin'};
const label=s=>Object.hasOwn(stat,s)?stat[s][0]:'Tidak diketahui';
const level=s=>Object.hasOwn(sev,s)?sev[s]:'Belum dinilai';
const badge=s=>`<span class="pill ${Object.hasOwn(stat,s)?stat[s][1]:''}">${label(s)}</span>`;
const day=(v,time=false)=>v&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',...(time?{timeStyle:'short'}:{})}).format(new Date(v)):'—';
const idOf=v=>/^[1-9]\d*$/.test(String(v))&&Number.isSafeInteger(Number(v))?String(v):'';
function positionOf(lat,lng){
  const number=v=>typeof v==='number'||(typeof v==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim()))?Number(v):NaN;
  lat=number(lat);lng=number(lng);
  return Number.isFinite(lat)&&Math.abs(lat)<=90&&Number.isFinite(lng)&&Math.abs(lng)<=180?{lat,lng}:null;
}
const coords=p=>p?`${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`:'Belum tersedia';
const glyph={home:'<path d="m3 10 9-7 9 7v11h-6v-8H9v8H3z"/>',map:'<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15"/>',history:'<path d="M8 5H5v16h14V5h-3m-7-2h6v4H9zm-1 9h8m-8 4h6"/>',profile:'<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 7 0 0 1 16 0v2"/>',camera:'<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="3.5"/>',pin:'<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/>',arrow:'<path d="m9 6 6 6-6 6"/>',shield:'<path d="m12 3 8 3v5c0 4-3 8-8 10-5-2-8-6-8-10V6z"/><path d="m8 12 3 3 5-6"/>'};
const icon=n=>`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyph[n]}</svg>`;
const btn=(text,action,cls='',attrs='')=>`<button type="button" class="btn ${cls}" data-action="${action}" ${attrs}>${text}</button>`;
const tab=(text,page)=>btn(text,'navigate','quiet',`data-page="${page}"`);
const back=()=>`<div>${btn('← Kembali','back','quiet')}</div>`;
const heading=(label,title,desc='')=>`<header class="page-heading"><p class="eyebrow">${label}</p><h1>${title}</h1>${desc?`<p class="muted">${desc}</p>`:''}</header>`;
const notice=text=>`<p class="notice" role="status">${text}</p>`;
const errorBox=(e,retry=false)=>`<p class="notice error" role="alert">${esc(e.message)}</p>${retry?btn('Coba lagi','retry'):''}`;
const placeholder=(title,text)=>`<div class="map-alternative">${icon('map')}<strong>${title}</strong><p class="hint">${text}</p></div>`;
let token=localStorage.getItem('trafis_token'),user,current,controller,screen=0,disposals=[];
let lastAi=null;
let mapState,selected='',filters={status:'',severity:''},report,confirmation='',loginTarget='',saving=false,toastTimer;
function toast(s){const el=$('#toast');el.hidden=false;el.textContent=s;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,5000);}
function forget(){token=null;user=null;selected='';confirmation='';loginTarget='';filters={status:'',severity:''};localStorage.removeItem('trafis_token');localStorage.removeItem('trafis_user');}
async function api(path,{method='GET',body,signal,image=false}={}){
  const headers={Accept:image?'image/*':'application/json'},sentToken=token;
  if(sentToken)headers.Authorization=`Bearer ${sentToken}`;
  if(body&&!(body instanceof FormData)){headers['Content-Type']='application/json';body=JSON.stringify(body);}
  const res=await fetch(`/api${path}`,{method,headers,body,signal}).catch(e=>{if(e.name==='AbortError')throw e;throw new Error('Server tidak dapat dihubungi. Coba lagi.');});
  if(image&&res.ok){if(!/^image\//.test(res.headers.get('Content-Type')||''))throw new Error('Foto tidak tersedia.');return res.blob();}
  const data=res.status===204?null:await res.json().catch(()=>null);
  if(!res.ok){
    if(res.status===401&&sentToken&&token===sentToken&&!['/auth/login','/auth/logout'].includes(path)){forget();go('login',{},true);toast('Sesi berakhir. Silakan masuk kembali.');}
    const e=new Error(typeof data?.error==='string'?data.error:`Permintaan gagal (${res.status}).`);e.status=res.status;throw e;
  }
  return data;
}
const home=()=>user?.role==='admin'?'admin':user?.role==='relawan'?'volunteer':user?'dashboard':'login';
const landing=()=>user?'dashboard':'map';
const routes={login,register,dashboard,map:mapPage,history:historyPage,profile,volunteer:c=>queue(c,true),admin:c=>queue(c,false),'report-form':formPage,'report-detail':detail,'report-confirmation':confirmed};
const fromHash=()=>{const [page,id='']=location.hash.slice(1).split('/');return {page,id};};
function go(page,{id='',from=''}={},replace=false,focus=true){
  if(!Object.hasOwn(routes,page)||(!user&&!['map','login','register','report-detail'].includes(page))||(['login','register'].includes(page)&&user)||(page==='volunteer'&&user?.role!=='relawan')||(page==='admin'&&user?.role!=='admin'))page=home();
  id=idOf(id);if(page==='report-detail'&&!id)page=landing();if(page==='report-confirmation'&&(!id||confirmation!==id))page='history';
  controller?.abort();disposals.forEach(fn=>fn());disposals=[];controller=new AbortController();mapState=null;report=null;
  const turn=++screen;current={page,id,from};
  const hash=`#${page}${id&&['report-detail','report-confirmation'].includes(page)?`/${id}`:''}`;
  history[replace||hash===location.hash?'replaceState':'pushState'](current,'',hash);
  document.body.classList.toggle('auth-view',page==='login'||page==='register');
  nav();const main=$('#app-content');main.setAttribute('aria-busy','true');
  if(focus){window.scrollTo(0,0);main.focus();}
  const ctx={id,signal:controller.signal,get active(){return turn===screen;},put(html){if(this.active)main.innerHTML=html;},dispose(fn){if(this.active)disposals.push(fn);else fn();}};
  Promise.resolve().then(()=>ctx.active&&routes[page](ctx)).catch(e=>ctx.put(errorBox(e,true))).finally(()=>{if(ctx.active)main.setAttribute('aria-busy','false');});
}
function nav(){
  const n=$('#nav');n.hidden=!user;$('#session-label').textContent=user?roles[user.role]:'';
  const entries=[['dashboard','Beranda','home'],['map','Peta','map'],['history','Riwayat','history'],['profile','Profil','profile']];
  if(user?.role==='relawan')entries.splice(3,0,['volunteer','Relawan','shield']);
  if(user?.role==='admin')entries.splice(3,0,['admin','Admin','shield']);
  const page=({'report-form':'dashboard','report-detail':current.from||'history','report-confirmation':'history'})[current.page]||current.page;
  n.innerHTML=user?entries.map(([key,text,symbol])=>`<button type="button" class="nav-button" data-action="navigate" data-page="${key}"${page===key?' aria-current="page"':''}>${icon(symbol)}<span>${text}</span></button>`).join(''):'';
}
const authGlyph={email:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 6 9 7 9-7"/>',phone:'<path d="M6 3h4l2 5-3 2a13 13 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 4 5a2 2 0 0 1 2-2Z"/>',key:'<circle cx="7.5" cy="15.5" r="4.5"/><path d="m11 12 8-8m-3 3 3 3m-1-5 3 3"/>',eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',person:'<circle cx="12" cy="7" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'};
const authIcon=n=>`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${authGlyph[n]}</svg>`;
function login(ctx){
  let mode='email';
  ctx.put(`<section class="auth-screen"><div class="auth-hero"><img class="auth-logo" src="/assets/login-logo.png" alt="TRAFIS" width="154" height="114"></div><div class="auth-sheet">
    <header class="auth-heading"><h1>Selamat datang!</h1><p>Masuk untuk melanjutkan</p></header>
    <div class="auth-inner">
      <div class="auth-modes" role="group" aria-label="Cara masuk"><button type="button" data-auth-mode="email" aria-pressed="true">${authIcon('email')} Email</button><button type="button" data-auth-mode="phone" aria-pressed="false">${authIcon('phone')} No HP</button></div>
      <form id="login-form" class="auth-form">
        <label class="auth-field"><span id="auth-id-icon">${authIcon('email')}</span><input name="username" aria-label="Email atau nama pengguna" placeholder="Email" autocomplete="username" maxlength="254" required></label>
        <div class="auth-field">${authIcon('key')}<input name="password" aria-label="Kata sandi" placeholder="Password" type="password" autocomplete="current-password" maxlength="256" required><button type="button" class="auth-eye" aria-label="Tampilkan kata sandi" aria-pressed="false">${authIcon('eye')}</button></div>
        <p id="login-error" class="notice error" role="alert" hidden></p><button class="auth-submit" type="submit">Masuk</button>
      </form>
      <div class="auth-divider">atau</div><button type="button" class="auth-alt" id="auth-alt">Masuk dengan Nomor HP</button>
      <p class="auth-signup">Belum punya akun? ${tab('Daftar di sini','register')}</p>
      <p class="auth-map">${tab('Lihat peta publik','map')}</p>
    </div></div></section>`);
  const form=$('#login-form'), identifier=form.elements.username;
  function setMode(next){
    if(next===mode)return;mode=next;
    const phone=mode==='phone';identifier.type=phone?'tel':'text';identifier.inputMode=phone?'tel':'email';
    identifier.placeholder=phone?'Nomor HP':'Email';identifier.setAttribute('aria-label',phone?'Nomor HP':'Email atau nama pengguna');
    identifier.value='';$('#auth-id-icon').innerHTML=authIcon(mode);$('#login-error').hidden=true;
    document.querySelectorAll('[data-auth-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.authMode===mode)));
    $('#auth-alt').textContent=phone?'Masuk dengan Email':'Masuk dengan Nomor HP';
  }
  document.querySelectorAll('[data-auth-mode]').forEach(b=>b.addEventListener('click',()=>setMode(b.dataset.authMode)));
  $('#auth-alt').addEventListener('click',()=>{setMode(mode==='email'?'phone':'email');identifier.focus();});
  bindPasswordToggle(form);
  $('#login-form').addEventListener('submit',async e=>{
    e.preventDefault();const form=e.currentTarget,d=new FormData(form),submit=form.querySelector('[type=submit]'),msg=$('#login-error');if(submit.disabled)return;submit.disabled=true;msg.hidden=true;
    try{
      const {token:next,...account}=await api('/auth/login',{method:'POST',body:{username:d.get('username').trim(),password:d.get('password')},signal:ctx.signal})||{};
      if(!ctx.active)return;
      if(!next||!account.id||!Object.hasOwn(roles,account.role))throw new Error('Sesi tidak valid.');
      token=next;user=account;localStorage.setItem('trafis_token',token);
      const target=loginTarget;loginTarget='';
      if(target)go('report-detail',{id:target,from:'map'},true);else go(home(),{},true);
    }
    catch(e){if(ctx.active){msg.hidden=false;msg.textContent=e.message;submit.disabled=false;}}
  });
}
function bindPasswordToggle(form){
  const toggle=form.querySelector('.auth-eye');if(!toggle)return;
  toggle.addEventListener('click',()=>{const input=form.elements.password,show=input.type==='password';input.type=show?'text':'password';toggle.setAttribute('aria-pressed',String(show));toggle.setAttribute('aria-label',show?'Sembunyikan kata sandi':'Tampilkan kata sandi');});
}
function register(ctx){
  ctx.put(`<section class="auth-screen"><div class="auth-hero"><img class="auth-logo" src="/assets/login-logo.png" alt="TRAFIS" width="154" height="114"></div><div class="auth-sheet"><header class="auth-heading"><h1>Selamat datang!</h1><p>Daftar untuk melanjutkan</p></header><div class="auth-inner">
  <form id="register-form" class="auth-form">
    <label class="auth-field">${authIcon('person')}<input name="name" aria-label="Nama lengkap" placeholder="Nama Lengkap" autocomplete="name" maxlength="254" required></label>
    <label class="auth-field">${authIcon('email')}<input name="email" aria-label="Email" type="email" placeholder="Email" autocomplete="email" maxlength="254" required></label>
    <label class="auth-field">${authIcon('phone')}<input name="phone" aria-label="Nomor HP (opsional)" type="tel" placeholder="Nomor HP (opsional)" autocomplete="tel" maxlength="32"></label>
    <div class="auth-field">${authIcon('key')}<input name="password" aria-label="Kata sandi" type="password" placeholder="Password" autocomplete="new-password" minlength="8" maxlength="256" required><button type="button" class="auth-eye" aria-label="Tampilkan kata sandi" aria-pressed="false">${authIcon('eye')}</button></div>
    <p id="register-error" class="notice error" role="alert" hidden></p><button class="auth-submit" type="submit">Daftar</button>
  </form><p class="auth-signup">Sudah punya akun? ${tab('Masuk','login')}</p><p class="auth-map">${tab('Lihat peta publik','map')}</p></div></div></section>`);
  const form=$('#register-form');bindPasswordToggle(form);
  form.addEventListener('submit',async e=>{
    e.preventDefault();const d=new FormData(form),b=form.querySelector('[type=submit]'),msg=$('#register-error');if(b.disabled)return;b.disabled=true;msg.hidden=true;
    const email=d.get('email').trim();
    try{await api('/auth/register',{method:'POST',body:{username:email,email,name:d.get('name').trim(),phone:d.get('phone').trim(),password:d.get('password')},signal:ctx.signal});if(ctx.active){go('login',{},true);toast('Akun dibuat. Silakan masuk.');}}
    catch(e){if(ctx.active){msg.textContent=e.message;msg.hidden=false;b.disabled=false;}}
  });
}
async function logout(b){b.disabled=true;try{await api('/auth/logout',{method:'POST',signal:AbortSignal.timeout(8000)});}catch(e){if(e.status!==401)toast(`Sesi perangkat dihapus, tetapi server tidak mengonfirmasi keluar: ${e.message}`);}forget();go('login',{},true);}
const list=d=>{if(Array.isArray(d))return d;if(Array.isArray(d?.reports))return d.reports;throw new Error('Format daftar laporan tidak dikenali.');};
async function reports(signal){
  const seen=new Map(),limit=50;
  for(let skip=0;;skip+=limit){const page=list(await api(`/reports?limit=${limit}&skip=${skip}`,{signal})),before=seen.size;for(const r of page){const id=idOf(r?.id);if(id&&!seen.has(id))seen.set(id,r);}if(page.length<limit)break;if(before===seen.size)throw new Error('Daftar laporan tidak dapat dimuat seluruhnya.');}
  return [...seen.values()].sort((a,b)=>Number(b.id)-Number(a.id));
}
function rows(data,empty,action='detail',showPriority=false){
  return data.length?`<ul class="report-list">${data.map(r=>`<li><button type="button" class="report-button" data-action="${action}" data-id="${idOf(r.id)}" ${action==='select-point'?'aria-pressed="false"':''}><span class="report-icon">${icon(action==='select-point'?'pin':'history')}</span><span class="report-summary"><strong>${esc(r.title||'Tanpa judul')}</strong><span class="report-meta">${badge(r.status)}<span>${action==='select-point'?mapSeverity(r):day(r.created_at)}</span></span>${showPriority?priorityInfo(r):''}</span>${icon('arrow')}</button></li>`).join('')}</ul>`:notice(empty);
}
const mapSeverity=r=>`${r.status==='menunggu_verifikasi'?'Estimasi AI':'Tingkat'}: ${level(r.severity)}`;
function mapLegend(points){
  return `<ul class="map-legend" aria-label="Legenda tingkat kerusakan">${Object.entries(sev).map(([key,text])=>`<li><i class="dot ${key}" aria-hidden="true"></i>${text} <strong>${points.filter(r=>r.severity===key&&r.status!=='menunggu_verifikasi').length}</strong></li>`).join('')}<li><i class="map-ai-dot" aria-hidden="true"></i>Menunggu verifikasi <strong>${points.filter(r=>r.status==='menunggu_verifikasi').length}</strong></li></ul>`;
}
const pointsOf=d=>list(d).filter(r=>r&&pub.includes(r.status)&&idOf(r.id)).map(r=>({...r,position:positionOf(r.lat,r.lng)})).filter(r=>r.position);
function reportPopup(ctx, point) {
  const root=document.createElement('div');root.className='map-report-popup';
  const line=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;root.append(el);return el;};
  line('strong',point.title||'Laporan jalan');
  line('p',`Jenis: ${point.damage_type||'Belum diketahui'} · ${mapSeverity(point)}`);
  line('p',`Status: ${label(point.status)}`);
  if(point.status==='menunggu_verifikasi'){line('p','Deteksi awal AI; belum diperiksa relawan.');return root;}
  line('p',point.description||'Tidak ada deskripsi.');
  if(!point.has_image){line('p','Laporan ini tidak memiliki foto.');return root;}
  const photo=line('p',user?'Memuat foto…':'Masuk untuk melihat foto laporan.');
  if(!user)return root;
  const controller=new AbortController(); let url;
  const close=()=>{controller.abort();if(url){URL.revokeObjectURL(url);url=null;}};
  root.addEventListener('trafis-popup-close',close,{once:true});ctx.dispose(close);
  api(`/reports/${idOf(point.id)}/image`,{signal:controller.signal,image:true}).then(blob=>{
    if(controller.signal.aborted)return;
    url=URL.createObjectURL(blob);const img=new Image();img.alt='Foto kerusakan jalan';
    img.addEventListener('error',()=>{photo.textContent='Foto tidak dapat ditampilkan.';});
    img.src=url;photo.replaceChildren(img);
  }).catch(()=>{if(!controller.signal.aborted)photo.textContent='Foto tidak dapat dimuat.';});
  return root;
}
async function mountMap(ctx,el,options,fallback){
  let instance;
  const unavailable=()=>{if(!ctx.active)return;instance?.destroy();instance=null;el.innerHTML=fallback;options.onUnavailable?.();};
  instance=await TrafisMaps.mount(el,{...options,popup:options.points&&options.popups!==false?(point=>reportPopup(ctx,point)):undefined,onTileFailure:unavailable});
  if(!ctx.active||!el.isConnected){instance?.destroy();return null;}
  if(instance)ctx.dispose(()=>instance?.destroy());else unavailable();
  return instance;
}
async function dashboard(ctx){
  ctx.put(`<div class="stack">${heading('Beranda',`Halo, ${esc(user.name||user.username||'pengguna')}`,'Pantau laporan kondisi jalan di sekitarmu.')}
  <section class="hero"><div class="hero-copy"><h2>Temukan jalan rusak?</h2><p>Ambil foto dan tandai lokasi kerusakan untuk membuat laporan.</p></div>${btn(`${icon('camera')} Buat Laporan Foto`,'new-report','light')}</section>
  <section class="panel"><div class="stats-head"><h2>Ringkasan kondisi jalan</h2><span class="hint" id="total-reports"></span></div><p class="hint">Jumlah laporan menurut tingkat kerusakan, bukan persentase jalan.</p><div id="conditions">${notice('Memuat jumlah laporan…')}</div></section>
  <div class="dashboard-grid"><section class="panel"><div class="panel-heading"><h2>Pratinjau peta</h2>${tab('Buka peta →','map')}</div><div class="map-surface preview" id="preview-map">${placeholder('Memuat peta','Menyiapkan titik laporan publik…')}</div></section><section class="panel"><div class="panel-heading"><h2>Laporan terbaru</h2>${tab('Riwayat →','history')}</div><div id="recent-reports">${notice('Memuat laporan…')}</div></section></div></div>`);
  await Promise.all([reports(ctx.signal).then(data=>{
    if(!ctx.active)return;
    $('#total-reports').textContent=`${data.length} laporan dapat dilihat`;
    const unknown=data.filter(r=>!Object.hasOwn(sev,r.severity)).length;
    $('#conditions').innerHTML=`<dl class="stats">${Object.entries(sev).map(([key,text])=>`<div class="stat"><dt><i class="dot ${key}"></i>${text}</dt><dd>${data.filter(r=>r.severity===key).length}</dd></div>`).join('')}</dl>${unknown?`<p class="hint">${unknown} laporan belum dinilai.</p>`:''}`;
    $('#recent-reports').innerHTML=rows(data.slice(0,5),'Belum ada laporan yang dapat dilihat.');
  }).catch(e=>{if(ctx.active){$('#conditions').innerHTML=errorBox(e,true);$('#recent-reports').innerHTML=errorBox(e);}}),
  api('/reports/map/data',{signal:ctx.signal}).then(d=>{if(!ctx.active)return;const points=pointsOf(d),el=$('#preview-map');if(!points.length){el.innerHTML=placeholder('Belum ada titik publik','Laporan terverifikasi dan deteksi awal AI akan muncul di sini.');return;}return mountMap(ctx,el,{points},placeholder('Peta interaktif tidak tersedia',`${points.length} titik publik. Buka peta untuk melihat daftarnya.`));}).catch(()=>{if(ctx.active)$('#preview-map').innerHTML=placeholder('Titik laporan gagal dimuat','Buka halaman Peta untuk mencoba lagi.');})]);
}
const option=(v,t,s)=>`<option value="${v}"${v===s?' selected':''}>${t}</option>`;
async function mapPage(ctx){
  ctx.put(`<div class="stack">${user?'':`<div>${tab('← Masuk','login')}</div>`}${heading('Peta publik','Peta kondisi jalan','Pin ungu adalah deteksi awal AI yang menunggu verifikasi. Warna pin lainnya menunjukkan tingkat kerusakan yang telah diperiksa.')}<section class="panel filters" aria-label="Filter peta"><label>Status<select name="map-status">${option('','Semua status',filters.status)}${pub.map(v=>option(v,label(v),filters.status)).join('')}</select></label><label>Tingkat kerusakan<select name="map-severity">${option('','Semua tingkat',filters.severity)}${Object.entries(sev).map(([v,t])=>option(v,t,filters.severity)).join('')}</select></label></section><div id="map-results">${notice('Memuat titik laporan…')}</div></div>`);
  for(const key of ['status','severity'])$(`[name=map-${key}]`).addEventListener('change',e=>{filters[key]=e.target.value;selected='';go('map',{},true,false);queueMicrotask(()=>$(`[name=map-${key}]`)?.focus());});
  const query=new URLSearchParams(Object.entries(filters).filter(([,v])=>v));let points;
  try{points=pointsOf(await api(`/reports/map/data${query.size?`?${query}`:''}`,{signal:ctx.signal})).filter(r=>(!filters.status||r.status===filters.status)&&(!filters.severity||r.severity===filters.severity));}
  catch(e){if(ctx.active)$('#map-results').innerHTML=errorBox(e,true);return;}
  if(!ctx.active)return;
  mapState={points,instance:null};
  $('#map-results').innerHTML=`<div class="map-grid"><section class="panel stack"><div><h2>Lokasi kerusakan</h2><p class="hint">Ketuk pin atau pilih laporan dari daftar.</p>${mapLegend(points)}</div><div id="public-map" class="map-surface">${points.length?placeholder('Memuat peta','Daftar titik sudah dapat digunakan.'):placeholder('Tidak ada titik yang cocok','Coba ubah filter untuk melihat laporan lain.')}</div><div id="point-detail" class="selected-point" aria-live="polite" hidden></div></section><section class="panel"><div class="panel-heading"><h2>Titik laporan</h2><span class="hint">${points.length} titik</span></div>${rows(points,'Tidak ada laporan dengan filter ini.','select-point')}</section></div>`;
  if(selected)selectPoint(selected);
  if(points.length){const instance=await mountMap(ctx,$('#public-map'),{points,select:selectPoint,onUnavailable:()=>{if(ctx.active&&mapState)mapState.instance=null;}},placeholder('Peta interaktif tidak tersedia','Pilih titik dari daftar untuk melihat lokasi dan status.'));if(ctx.active){mapState.instance=instance;if(selected)selectPoint(selected);}}
}
function selectPoint(id, open=true){
  id=idOf(id);const point=mapState?.points.find(r=>idOf(r.id)===id);if(!point)return;
  selected=id;const el=$('#point-detail');el.hidden=false;
  el.innerHTML=`<h3>${esc(point.title||'Tanpa judul')}</h3><div class="report-meta">${badge(point.status)}<span>${mapSeverity(point)}</span></div><p>${esc(point.damage_type||'Jenis belum diketahui')}${point.description?' · '+esc(point.description):''}</p><p class="hint">${coords(point.position)}</p>${point.status==='menunggu_verifikasi'?'<p class="hint">Deteksi awal AI; belum diperiksa relawan.</p>':`<div class="actions">${btn(user?'Lihat detail':'Masuk untuk lihat detail',user?'detail':'login-for-detail','',`data-id="${id}"`)}</div>`}`;
  document.querySelectorAll('[data-action=select-point]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.id===id)));if(open){mapState.instance?.openPoint(id);el.scrollIntoView({block:'nearest'});}
}
async function listPage(ctx,title,section,desc,filter){
  ctx.put(`<div class="stack">${heading(section,title,desc)}<section class="panel" id="list-page">${notice('Memuat laporan…')}</section></div>`);
  try{const data=await reports(ctx.signal);if(ctx.active)$('#list-page').innerHTML=rows(data.filter(filter),'Belum ada laporan.');}catch(e){if(ctx.active)$('#list-page').innerHTML=errorBox(e,true);}
}
function historyPage(ctx){const own=user.role==='masyarakat',id=String(user.id);return listPage(ctx,own?'Laporan saya':'Riwayat laporan','Riwayat','Lihat status dan perkembangan laporan.',r=>!own||String(r.user_id)===id);}
function priorityInfo(r){
  const p=r.review_priority;
  if(!p)return '';
  const context={active_lane:'Dilaporkan di lajur aktif',roadside:'Dilaporkan di tepi jalan',unknown:'Konteks lokasi belum diketahui'};
  return `<span class="priority-label"><strong>${esc(p.label)}</strong> · ${esc(context[r.road_context]||context.unknown)}<br>${esc(p.reason)}</span>`;
}
async function queue(ctx,v){
  if(!v)return listPage(ctx,'Penanganan laporan','Admin','Pilih laporan untuk meninjau detail dan memperbarui status.',()=>true);
  ctx.put(`<div class="stack">${heading('Relawan','Prioritas verifikasi','Saran urutan pemeriksaan, bukan skor risiko atau keputusan otomatis.')}
    <section class="panel stack"><label>Urutkan antrean<select id="queue-sort"><option value="priority">Prioritas pemeriksaan</option><option value="time">Waktu masuk · tertua dulu</option></select></label><div id="queue-list">${notice('Memuat laporan…')}</div></section></div>`);
  try {
    const data=(await reports(ctx.signal)).filter(r=>r.status==='menunggu_verifikasi');
    if(!ctx.active)return;
    const sort=$('#queue-sort');
    const show=()=>{
      const order=[...data].sort((a,b)=>(sort.value==='priority'?((a.review_priority?.rank??1)-(b.review_priority?.rank??1)):0)||Number(a.id)-Number(b.id));
      $('#queue-list').innerHTML=rows(order,'Belum ada laporan untuk diverifikasi.','detail',true);
    };
    sort.addEventListener('change',show);show();
  } catch(e){if(ctx.active)$('#queue-list').innerHTML=errorBox(e,true);}
}
function profile(ctx){ctx.put(`<div class="stack form-narrow">${heading('Akun','Profil','Informasi akun TRAFIS Anda.')}<section class="panel stack"><h2>${esc(user.name||user.username)}</h2><dl class="facts">${[['Nama pengguna',user.username],['Peran',roles[user.role]],['Email',user.email],['Telepon',user.phone]].map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v||'—')}</dd></div>`).join('')}</dl><div>${btn('Keluar','logout','danger')}</div></section></div>`);}
function actions(r){
  if(user?.role==='relawan'&&r.status==='menunggu_verifikasi')return [['terverifikasi','Verifikasi'],['ditolak','Tolak']];
  if(user?.role==='admin'&&r.status==='terverifikasi')return [['sedang_ditangani','Mulai penanganan']];
  if(user?.role==='admin'&&r.status==='sedang_ditangani')return [['selesai','Tandai selesai']];return [];
}
function aiPanel(r){
  let ai;
  try { ai=JSON.parse(r.ai_recommendation); } catch { return ''; }
  if(ai?.method!=='yolov8_onnx')return '';
  return `<section class="notice"><strong>Estimasi AI · ${esc(ai.model)}</strong>${ai.state==='estimated'?`<p>${esc(ai.damage_type)} · ${level(ai.severity)}<br>Skor deteksi model: ${esc(ai.confidence)}%</p>`:''}<p>${esc(ai.recommendation)}</p><small>${esc(ai.disclaimer)}</small></section>`;
}
function reviewLocation(r){
  const position=positionOf(r.lat,r.lng);
  return `<section class="stack"><h2>Lokasi untuk verifikasi</h2><p class="hint">Pin biru menandai titik dari pelapor. Deteksi awal AI dapat tampil di peta publik sebelum diverifikasi.</p>${position?`<div id="review-map" class="map-surface preview">${placeholder('Memuat peta',coords(position))}</div>`:notice('Koordinat tidak tersedia.')}</section>`;
}
async function detail(ctx){
  const id=ctx.id;ctx.put(`<div class="stack">${back()}${notice('Memuat detail laporan…')}</div>`);let d;
  if(!user){ctx.put(`<div class="stack">${back()}${heading(`Laporan #${id}`,'Masuk untuk lihat detail','Peta publik tetap dapat dilihat tanpa akun.')}<div>${btn('Masuk','login-for-detail','primary',`data-id="${id}"`)}</div></div>`);return;}
  try{d=await api(`/reports/${id}`,{signal:ctx.signal});if(idOf(d?.report?.id)!==id)throw new Error('Detail laporan tidak tersedia.');}catch(e){ctx.put(`<div class="stack">${back()}<div>${errorBox(e,true)}</div></div>`);return;}
  if(!ctx.active)return;
  const r=report=d.report,changes=actions(r),logs=Array.isArray(d.history)?[...d.history].sort((a,b)=>Number(b.id)-Number(a.id)||String(b.created_at).localeCompare(String(a.created_at))):[];
  ctx.put(`<div class="stack">${back()}${heading(`Laporan #${id}`,esc(r.title||'Tanpa judul'))}<div class="details-grid"><section class="panel stack">${badge(r.status)}${r.image_path||r.has_image||r.image_url?`<div id="photo">${notice('Memuat foto…')}</div>`:notice('Tidak ada foto pada laporan ini.')}${r.description?`<p class="description">${esc(r.description)}</p>`:''}<dl class="facts"><div><dt>Titik lokasi</dt><dd>${coords(positionOf(r.lat,r.lng))}</dd></div><div><dt>Kondisi</dt><dd>${level(r.severity)}</dd></div><div><dt>Tanggal laporan</dt><dd>${day(r.created_at,true)}</dd></div></dl>${r.reject_reason?`<p class="notice error"><strong>Alasan penolakan:</strong> ${esc(r.reject_reason)}</p>`:''}${aiPanel(r)}${r.review_priority?`<div class="notice">${priorityInfo(r)}</div>${reviewLocation(r)}`:''}${changes.some(([s])=>s==='terverifikasi')?`<label>Tingkat akhir (relawan)<select id="review-severity"><option value="">Pilih tingkat</option>${Object.entries(sev).map(([v,t])=>option(v,t,r.severity)).join('')}</select></label>`:''}${changes.length?`<div class="actions">${changes.map(([s,l])=>btn(l,'moderate',s==='ditolak'?'danger':'primary',`data-status="${s}"`)).join('')}</div><p id="moderation-status" class="notice" role="status" hidden></p>`:''}</section><section class="panel stack"><h2>Linimasa status</h2>${logs.length?`<ol class="timeline">${logs.map(l=>`<li><h3>${label(l.new_status)}</h3><time>${day(l.created_at,true)}</time>${l.note?`<p class="hint">${esc(l.note)}</p>`:''}</li>`).join('')}</ol>`:notice(`Belum ada riwayat perubahan. Status saat ini: ${label(r.status)}.`)}</section></div></div>
  ${changes.some(([s])=>s==='ditolak')?`<dialog id="reject-dialog" class="panel" aria-labelledby="reject-title"><form id="reject-form" class="stack"><h2 id="reject-title">Tolak laporan</h2><label>Alasan penolakan<textarea name="reason" required maxlength="500"></textarea></label><p id="reject-error" class="notice error" role="alert" hidden></p><div class="actions">${btn('Batal','close-rejection')}<button type="submit" class="btn danger">Tolak laporan</button></div></form></dialog>`:''}`);
  $('#reject-form')?.addEventListener('submit',e=>{e.preventDefault();const reason=new FormData(e.currentTarget).get('reason').trim();if(reason)update('ditolak',reason);else{$('#reject-error').hidden=false;$('#reject-error').textContent='Masukkan alasan penolakan.';}});
  const reviewMap=$('#review-map'),position=positionOf(r.lat,r.lng);
  if(reviewMap&&position)void mountMap(ctx,reviewMap,{points:[{...r,position,severity:'picker'}],popups:false},placeholder('Peta tidak tersedia',coords(position)));
  const photo=$('#photo');if(!photo)return;
  try{const blob=await api(`/reports/${id}/image`,{signal:ctx.signal,image:true});if(!ctx.active)return;const url=URL.createObjectURL(blob),im=new Image();ctx.dispose(()=>URL.revokeObjectURL(url));im.alt='Foto kondisi jalan pada laporan';im.className='report-image';im.addEventListener('error',()=>{if(ctx.active)photo.innerHTML=notice('Foto tidak dapat ditampilkan.');});im.src=url;photo.replaceChildren(im);}catch{if(ctx.active)photo.innerHTML=notice('Foto tidak dapat dimuat.');}
}
async function update(status,reason){
  if(saving||!report||!actions(report).some(([s])=>status===s)||(status==='ditolak'&&!reason))return;
  const turn=screen,buttons=[...document.querySelectorAll('[data-action=moderate],#reject-form button')],msg=$(reason?'#reject-error':'#moderation-status');
  const severity=$('#review-severity')?.value;
  if(status==='terverifikasi'&&!severity){msg.hidden=false;msg.classList.add('error');msg.textContent='Pilih tingkat akhir sebelum memverifikasi.';return;}
  saving=true;buttons.forEach(b=>b.disabled=true);msg.hidden=false;msg.classList.remove('error');msg.textContent='Menyimpan perubahan…';
  const note=reason||({terverifikasi:'Diverifikasi oleh relawan',sedang_ditangani:'Penanganan dimulai',selesai:'Penanganan selesai'})[status];
  try{await api(`/reports/${idOf(report.id)}`,{method:'PUT',body:{status,note,...(status==='terverifikasi'?{severity}:{}),...(reason?{reject_reason:reason}:{})}});if(turn===screen){$('#reject-dialog')?.close();toast('Status laporan diperbarui.');go(current.page,current,true);}}
  catch(e){if(turn===screen){msg.classList.add('error');msg.textContent=e.message;}}finally{saving=false;buttons.forEach(b=>b.disabled=false);}
}
function formPage(ctx){return TrafisReportForm(ctx,{$,btn,heading,back,icon,notice,mountMap,placeholder,positionOf,coords,api,complete(d){lastAi=d?.ai??null;confirmation=idOf(d?.report?.id??d?.id);if(confirmation)go('report-confirmation',{id:confirmation},true);else{toast('Laporan terkirim. Buka Riwayat untuk melihatnya.');go('history',{},true);}}});}
function confirmed(ctx){ctx.put(`<section class="panel stack form-narrow">${heading('Laporan terkirim','Terima kasih atas laporannya',lastAi?.state==='estimated'?'Deteksi awal AI tampil di peta publik dengan status Menunggu verifikasi.':'Laporan masuk ke antrean verifikasi dan belum tampil di peta publik.')}${lastAi?aiPanel({ai_recommendation:JSON.stringify(lastAi)}):''}<div class="actions">${btn('Lihat laporan','detail','primary',`data-id="${ctx.id}"`)}${lastAi?.state==='estimated'?tab('Buka peta publik','map'):''}${tab('Ke Beranda','dashboard')}</div></section>`);}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-action]');if(!b||b.disabled)return;const {action,page,id,status}=b.dataset;
  switch(action){case 'home':go(user?'dashboard':'login');break;case 'navigate':go(page);break;case 'back':go(current.from||landing(),{},true);break;case 'retry':go(current.page,current,true);break;case 'detail':go('report-detail',{id,from:current.page==='report-confirmation'?'history':current.page});break;case 'login-for-detail':loginTarget=idOf(id);go('login');break;case 'select-point':selectPoint(id);break;case 'new-report':go('report-form',{from:'dashboard'});break;case 'logout':logout(b);break;case 'moderate':if(status==='ditolak')$('#reject-dialog')?.showModal();else update(status);break;case 'close-rejection':$('#reject-dialog')?.close();break;}
});
addEventListener('popstate',e=>{const r=e.state?.page?e.state:fromHash();go(r.page,r,true);});
(async()=>{
  if(token){try{const account=await api('/auth/me',{signal:AbortSignal.timeout(8000)});if(!account?.id||!Object.hasOwn(roles,account.role))throw new Error('Sesi tidak valid.');user=account;}catch(e){if(current)return;if([401,403].includes(e.status))forget();else{token=null;toast('Sesi tidak dapat diverifikasi. Silakan masuk kembali.');}}}
  const r=fromHash();go(r.page||home(),history.state?.page===r.page?history.state:r,true,false);
})();
