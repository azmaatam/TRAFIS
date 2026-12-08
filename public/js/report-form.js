'use strict';

function TrafisReportForm(ctx, { $, btn, heading, back, icon, notice, mountMap, placeholder, positionOf, coords, api, complete }) {
  const formats = 'image/jpeg,image/png,image/webp';
  ctx.put(`<div class="stack form-narrow">${back()}${heading('Laporan baru', 'Laporkan kondisi jalan', 'Tandai lokasi kerusakan, bukan alamat pribadi. Jika AI mendeteksi kerusakan, titik laporan akan tampil di peta publik sebelum verifikasi.')}
  <form id="report-form" class="stack" enctype="multipart/form-data">
    <fieldset class="panel form-section"><legend class="pill">01 · Foto</legend>
      <div class="photo-zone stack"><p class="hint">Pilih foto JPG, PNG, atau WebP (maksimal 8 MB), atau seret foto ke sini.</p>
        <div class="actions">${btn(`${icon('camera')} Ambil foto`,'camera','primary')}${btn('Pilih dari galeri','gallery')}</div>
        <input id="camera-input" type="file" accept="${formats}" capture="environment" aria-label="Ambil foto dengan kamera belakang" hidden>
        <input id="gallery-input" type="file" accept="${formats}" aria-label="Pilih foto dari galeri" hidden>
      </div>
      <figure class="photo-preview" hidden><img alt="Pratinjau foto laporan"><figcaption class="hint"><span id="photo-name"></span></figcaption>${btn('Hapus foto','clear-photo')}</figure>
      <p id="photo-error" class="notice error" role="alert" hidden></p>
    </fieldset>
    <fieldset class="panel form-section"><legend class="pill">02 · Lokasi</legend>
      <p class="hint">Ketuk peta, geser pin, gunakan GPS, atau masukkan koordinat secara manual.</p>
      <div id="picker-map" class="map-surface picker">${placeholder('Memuat peta', 'Menyiapkan pemilih lokasi…')}</div>
      <div class="actions">${btn(`${icon('pin')} Gunakan GPS`,'gps')}</div>
      <p id="location-label" class="notice" role="status">Belum ada lokasi yang dipilih.</p>
      <p id="gps-status" class="hint" role="status" hidden></p>
      <details class="manual-coordinates"><summary>Masukkan koordinat manual</summary>
        <div class="stack"><div class="coordinates"><label>Lintang<input type="text" inputmode="decimal" name="lat" placeholder="-6.200000"></label><label>Bujur<input type="text" inputmode="decimal" name="lng" placeholder="106.850000"></label></div>
        <div>${btn('Gunakan koordinat ini','manual')}</div><p id="manual-error" class="notice error" role="alert" hidden></p></div>
      </details>
    </fieldset>
    <fieldset class="panel form-section"><legend class="pill">03 · Informasi</legend>
      <label>Judul laporan<input name="title" required minlength="3" maxlength="140" placeholder="Contoh: Lubang di depan sekolah"></label>
      <label>Posisi kerusakan (opsional)<select name="road_context"><option value="unknown">Tidak tahu / tidak yakin</option><option value="active_lane">Di lajur yang dilalui kendaraan</option><option value="roadside">Di tepi atau bahu jalan</option></select></label>
      <p class="hint">Isi hanya jika sudah tahu. Jangan masuk ke lajur untuk mengecek.</p>
      <label>Deskripsi (opsional)<textarea name="description" maxlength="2000" placeholder="Jelaskan kondisi atau patokan lokasi."></textarea></label>
    </fieldset>
    <div><button class="btn primary" type="submit">Kirim laporan</button></div><p id="form-status" class="notice" role="status" hidden></p>
  </form></div>`);
  const form=$('#report-form'), photoInputs=[ $('#camera-input'), $('#gallery-input') ];
  const preview=$('.photo-preview'), img=preview.querySelector('img'), zone=$('.photo-zone');
  const lat=form.elements.lat, lng=form.elements.lng, gpsStatus=$('#gps-status');
  let file, photoSrc, point=null, instance, generation=0;
  const show=(el,text,error=false)=>{el.hidden=!text;el.textContent=text||'';el.classList.toggle('error',error);};
  const clearPhoto=()=>{if(photoSrc)URL.revokeObjectURL(photoSrc);photoSrc=null;file=null;preview.hidden=true;img.removeAttribute('src');photoInputs.forEach(el=>el.value='');};
  ctx.dispose(clearPhoto);
  function previewPhoto(next){
    if(!next)return;
    if(!formats.split(',').includes(next.type)||next.size===0||next.size>8*1024*1024){show($('#photo-error'),'Pilih foto JPG, PNG, atau WebP maksimal 8 MB.',true);return;}
    clearPhoto();show($('#photo-error'),'');file=next;photoSrc=URL.createObjectURL(next);
    img.src=photoSrc;$('#photo-name').textContent=next.name;preview.hidden=false;
  }
  img.addEventListener('error',()=>{if(ctx.active&&file){clearPhoto();show($('#photo-error'),'Foto tidak dapat dibuka. Pilih foto lain.',true);}});
  photoInputs.forEach(el=>el.addEventListener('change',()=>previewPhoto(el.files[0])));
  zone.addEventListener('dragover',e=>{e.preventDefault();zone.classList.add('is-dragging');});
  zone.addEventListener('dragleave',()=>zone.classList.remove('is-dragging'));
  zone.addEventListener('drop',e=>{e.preventDefault();zone.classList.remove('is-dragging');previewPhoto(e.dataTransfer.files[0]);});
  function choose(p,source,pan=true){
    point=positionOf(p.lat,p.lng);if(!point)return;
    generation++;lat.value=point.lat.toFixed(6);lng.value=point.lng.toFixed(6);
    show($('#manual-error'),'');show(gpsStatus,'');
    show($('#location-label'),`${source} · ${coords(point)}`);
    instance?.setPosition(point,pan);
  }
  for(const input of [lat,lng])input.addEventListener('input',()=>{
    generation++;point=null;instance?.setPosition(null);
    show(gpsStatus,'');show($('#location-label'),'Koordinat berubah. Pilih “Gunakan koordinat ini” untuk mengonfirmasi.');
  });
  form.addEventListener('click',async e=>{
    const b=e.target.closest('[data-action]');if(!b||b.disabled)return;
    switch(b.dataset.action){
      case 'camera':photoInputs[0].click();break;
      case 'gallery':photoInputs[1].click();break;
      case 'clear-photo':clearPhoto();show($('#photo-error'),'');break;
      case 'manual':{
        const p=positionOf(lat.value,lng.value);
        if(!p){show($('#manual-error'),'Masukkan lintang −90 sampai 90 dan bujur −180 sampai 180 dengan titik desimal.',true);break;}
        choose(p,'Koordinat manual');break;
      }
      case 'gps': {
        if(!navigator.geolocation){show(gpsStatus,'GPS tidak tersedia. Gunakan peta atau koordinat manual.',true);break;}
        const turn=generation;b.disabled=true;show(gpsStatus,'Mencari lokasi GPS…');
        const finish=callback=>value=>{if(!ctx.active)return;b.disabled=false;if(turn===generation)callback(value);};
        navigator.geolocation.getCurrentPosition(finish(({coords:c})=>{
          const accuracy=c.accuracy;
          if(!Number.isFinite(accuracy)||accuracy<=0||accuracy>100){
            show(gpsStatus,`${Number.isFinite(accuracy)&&accuracy>0?`Perkiraan akurasi: ${Math.ceil(accuracy).toLocaleString('id-ID')} m. `:''}Lokasi perangkat belum cukup presisi; titik laporan tidak diubah. Pilih lokasi yang benar di peta atau gunakan koordinat manual.`,true);
            return;
          }
          choose({lat:c.latitude,lng:c.longitude},'Lokasi perangkat');
          show(gpsStatus,`Perkiraan akurasi: ${Math.ceil(accuracy)} m. Cocokkan pin dengan lokasi kerusakan sebelum mengirim.`);
        }),finish(()=>show(gpsStatus,'Lokasi perangkat tidak didapat. Periksa izin lokasi atau masukkan koordinat manual.',true)),{enableHighAccuracy:true,timeout:15000,maximumAge:0});
        break;
      }

    }
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    const button=form.querySelector('[type=submit]'), feedback=$('#form-status'), title=form.elements.title.value.trim();
    if(button.disabled)return;
    if(!file){show(feedback,'Tambahkan foto sebelum mengirim laporan.',true);return;}
    if(!point){show(feedback,'Pilih dan konfirmasi lokasi sebelum mengirim laporan.',true);return;}
    if(title.length<3){show(feedback,'Masukkan judul minimal 3 karakter.',true);return;}
    const body=new FormData();body.set('title',title);body.set('description',form.elements.description.value.trim());body.set('lat',String(point.lat));body.set('lng',String(point.lng));body.set('image',file,file.name);body.set('road_context',form.elements.road_context.value);
    button.disabled=true;show(feedback,'Mengirim laporan dan menganalisis foto…');
    try{const result=await api('/reports',{method:'POST',body});if(ctx.active)complete(result);}
    catch(e){if(ctx.active){show(feedback,e.message,true);button.disabled=false;}}
  });
  return mountMap(ctx,$('#picker-map'),{picker:p=>choose(p,'Titik peta',false),onUnavailable:()=>{instance=null;}},placeholder('Peta interaktif tidak tersedia','Gunakan GPS atau masukkan koordinat manual di bawah.')).then(map=>{
    if(!ctx.active)return;
    instance=map;if(point)instance?.setPosition(point);
  });
}
