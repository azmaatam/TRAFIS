'use strict';
const TrafisMaps = (() => {
  const levels = { berat: 'Berat', sedang: 'Sedang', ringan: 'Ringan' };
  const icon = level => L.divIcon({className: `trafis-pin trafis-pin--${Object.hasOwn(levels,level)||['picker','ai'].includes(level)?level:'unknown'}`, html:'<svg viewBox="0 0 28 34" width="28" height="34" aria-hidden="true"><path d="M14 32C11 28 2 19 2 13a12 12 0 1 1 24 0c0 6-9 15-12 19Z"/><circle cx="14" cy="13" r="4"/></svg>', iconSize:[28,34], iconAnchor:[14,32], popupAnchor:[0,-29]});
  async function mount(host, {points=[],select,picker,popup,onTileFailure}={}) {
    if (!host.isConnected || !window.L) return null;
    let map, observer, timeout, destroyed=false;
    function destroy(){
      if(destroyed)return; destroyed=true;
      clearTimeout(timeout); observer?.disconnect(); map?.remove();
      host.classList.remove('map-live'); host.replaceChildren();
    }
    try {
      host.replaceChildren();
      map=L.map(host,{scrollWheelZoom:false,doubleClickZoom:!picker,maxZoom:19})
        .setView(points[0]?.position||[-6.2,106.85],points.length?13:11);
      map.attributionControl.setPrefix(false);
      host.classList.add('map-live');
      if(points.length>1)map.fitBounds(points.map(p=>p.position),{padding:[30,30],maxZoom:16});
      const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
        maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      });
      let loaded=false;
      const fail=()=>{if(!destroyed&&!loaded)onTileFailure?.();};
      tiles.on('tileload',()=>{loaded=true;clearTimeout(timeout);});
      tiles.on('load',()=>{if(!loaded)setTimeout(fail,0);});
      timeout=setTimeout(fail,10000); tiles.addTo(map);
      let width=host.clientWidth, height=host.clientHeight;
      observer=new ResizeObserver(()=>{
        if(destroyed || (width===host.clientWidth && height===host.clientHeight))return;
        width=host.clientWidth; height=host.clientHeight;
        map.invalidateSize({pan:false}); map.closePopup();
      }); observer.observe(host);
      const markers=new Map(); let pin;
      const choose=value=>{const {lat,lng}=L.latLng(value).wrap();picker({lat,lng});};
      function setPosition(value,pan=true){
        if(!value){pin?.remove();return;}
        if(!pin){pin=L.marker(value,{icon:icon('picker'),draggable:true,title:'Lokasi laporan'});pin.on('dragend',()=>choose(pin.getLatLng()));}
        pin.setLatLng(value).addTo(map);if(pan)map.panTo(value);
      }
      if(picker)map.on('click',e=>choose(e.latlng));
      for(const point of points){
        const marker=L.marker(point.position,{icon:icon(point.status==='menunggu_verifikasi'&&point.severity!=='picker'?'ai':point.severity),title:`${point.title||'Laporan'} · ${point.status==='menunggu_verifikasi'?'Menunggu verifikasi':levels[point.severity]||'Belum dinilai'}`}).addTo(map);
        markers.set(String(point.id),marker);
        if(popup)marker.bindPopup(()=>popup(point),{maxWidth:240,maxHeight:230});
        if(select)marker.on('click',()=>select(point.id,false));
      }
      if(popup)map.on('popupclose',event=>event.popup.getContent()?.dispatchEvent(new Event('trafis-popup-close')));
      return {setPosition,openPoint(id){markers.get(String(id))?.openPopup();},destroy};
    } catch {destroy();return null;}
  }
  return {mount};
})();
