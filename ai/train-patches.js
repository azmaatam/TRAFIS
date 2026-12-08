'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const sharp=require('sharp');
const SIZE=32, BINS=8;
const sigmoid=z=>1/(1+Math.exp(-z));
const overlaps=(a,b)=>a.left<b.left+b.width&&b.left<a.left+a.width&&a.top<b.top+b.height&&b.top<a.top+a.height;
async function features(file,box){
 let image=sharp(file);if(box) image=image.extract(box);
 const pixels=await image.resize(SIZE,SIZE,{fit:'fill'}).greyscale().removeAlpha().raw().toBuffer();
 const values=Array(16*BINS).fill(0);
 for(let y=1;y<SIZE-1;y++)for(let x=1;x<SIZE-1;x++){
  const k=y*SIZE+x,dx=pixels[k+1]-pixels[k-1],dy=pixels[k+SIZE]-pixels[k-SIZE];
  const bin=Math.min(BINS-1,Math.floor(((Math.atan2(dy,dx)+Math.PI)%Math.PI)*BINS/Math.PI));
  values[(Math.floor(y/8)*4+Math.floor(x/8))*BINS+bin]+=Math.hypot(dx,dy);
 }
 for(let i=0;i<values.length;i+=BINS){const norm=Math.hypot(...values.slice(i,i+BINS))+1e-4;for(let k=i;k<i+BINS;k++)values[k]/=norm;}
 return values;
}
function fit(rows){
 const n=rows[0].x.length,weights=Array(n).fill(0);let bias=0;
 const positives=rows.filter(r=>r.y===1).length,negatives=rows.length-positives;
 if(!positives||!negatives)throw Error('Dua kelas diperlukan.');
 for(let t=0;t<500;t++){
  const dw=weights.map(w=>.02*w);let db=0;
  for(const {x,y} of rows){const e=(sigmoid(x.reduce((v,a,i)=>v+a*weights[i],bias))-y)/(2*(y?positives:negatives));db+=e;x.forEach((v,i)=>dw[i]+=e*v);}
  weights.forEach((_,i)=>weights[i]-=.25*dw[i]);bias-=.25*db;
 }
 return {format:'trafis-hog-logistic-v1',threshold:.5,weights,bias};
}
function score(model,x){
 if(model.format!=='trafis-hog-logistic-v1'||model.weights.length!==x.length)throw Error('Format model tidak cocok.');
 return sigmoid(x.reduce((v,a,i)=>v+a*model.weights[i],model.bias));
}
function box(x,y,w,h,W,H){
 const left=Math.max(0,Math.floor((x-w/2)*W)),top=Math.max(0,Math.floor((y-h/2)*H));
 return {left,top,width:Math.min(W,Math.ceil((x+w/2)*W))-left,height:Math.min(H,Math.ceil((y+h/2)*H))-top};
}
async function sample(folder){
 const rows=[]; const hashes=new Set();
 for(const name of fs.readdirSync(folder).filter(n=>/^(India|Japan)_\d+\.jpg$/.test(n)).sort()){
  const file=path.join(folder,name), country=name.split('_')[0];
  const hash=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  if(hashes.has(hash))throw Error('Foto duplikat: '+name); hashes.add(hash);
  const {width:W,height:H}=await sharp(file).metadata();
  const labels=fs.readFileSync(file.replace(/\.jpg$/,'.txt'),'utf8').trim().split(/\r?\n/).filter(Boolean).map(l=>{
   const [c,...r]=l.trim().split(/\s+/).map(Number);
   return {c,b:box(...r,W,H)};
  }).filter(({b})=>b.width>=8&&b.height>=8);
  const positives=labels.filter(({c})=>c===3);
  for(const {b} of positives)rows.push({name,country,y:1,x:await features(file,b)});
  const seen=new Set();
  for(const {b} of positives){
   const candidates=[.65,.8,.5,.35,.2,.95].flatMap(y=>[.5,.25,.75,.1,.9].map(x=>({left:Math.round(x*(W-b.width)),top:Math.round(y*(H-b.height)),width:b.width,height:b.height})));
   const bg=candidates.find(a=>!labels.some(({b})=>overlaps(a,b))&&!seen.has(JSON.stringify(a)));
   if(bg){seen.add(JSON.stringify(bg));rows.push({name,country,y:0,x:await features(file,bg)});}
  }
 }
 return rows;
}
function evaluate(model,rows){
 const sums={tp:0,tn:0,fp:0,fn:0};
 for(const {x,y} of rows){const pred=score(model,x)>=model.threshold;sums[y?(pred?'tp':'fn'):(pred?'fp':'tn')]++;}
 const {tp,tn,fp,fn}=sums;
 return {patches:rows.length,photos:new Set(rows.map(r=>r.name)).size,...sums,accuracy:(tp+tn)/rows.length,recall:tp/(tp+fn),precision:tp+fp?tp/(tp+fp):null};
}
async function main(){
 const [mode,arg,extra]=process.argv.slice(2);
 if(mode==='predict'){
  if(!arg||!extra)throw Error('predict <model.json> <foto-potongan>');
  const model=JSON.parse(fs.readFileSync(arg,'utf8')),value=score(model,await features(extra));
  console.log(JSON.stringify({score:value,prediction:value>=model.threshold?'mirip_lubang':'latar',note:'Masukan harus berupa potongan foto; tidak mengukur tingkat kerusakan.'},null,2));return;
 }
 if(mode!=='train'||!arg||!extra)throw Error('train <folder-dataset> <folder-output>');
 const rows=await sample(arg);
 const validation=['India','Japan'].map(heldOut=>{
  const train=rows.filter(r=>r.country!==heldOut),test=rows.filter(r=>r.country===heldOut);
  if(!train.length||!test.length)throw Error('Kedua kelompok negara diperlukan.');
  return {heldOut,trainingPhotos:new Set(train.map(r=>r.name)).size,...evaluate(fit(train),test)};
 });
 const model=fit(rows);
 fs.mkdirSync(extra,{recursive:true});
 const metrics={validation,training:{photos:new Set(rows.map(r=>r.name)).size,patches:rows.length},warning:'Uji potongan foto dengan kotak dari anotasi; latar adalah potongan tanpa kotak, belum diperiksa manusia. Bukan metrik deteksi gambar penuh atau tingkat kerusakan. Model akhir memakai seluruh foto; angka laporan berasal dari dua model lipatan terpisah.'};
 for(const [file,value] of [['model.json',model],['metrics.json',metrics]])fs.writeFileSync(path.join(extra,file),JSON.stringify(value,null,2)+'\n');
 console.log(JSON.stringify(metrics,null,2));
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={fit,score,overlaps,features};
