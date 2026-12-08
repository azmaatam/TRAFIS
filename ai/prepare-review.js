'use strict';
const fs=require('node:fs');
const path=require('node:path');
const sharp=require('sharp');
async function main(){
 const root=process.argv[2];if(!root)throw Error('Gunakan: node ai/prepare-review.js <direktori dataset>');
 const output=path.join(root,'review');fs.mkdirSync(output,{recursive:true});
 const index=path.join(output,'label-review.csv');if(fs.existsSync(index))throw Error('Lembar label sudah ada. Tidak ditimpa.');
 const ids=new Set(), rows=[];
 for(const file of fs.readdirSync(root).filter(n=>/^(India|Japan)_\d+\.jpg$/.test(n)).sort()){
  const src=path.join(root,file), group=path.basename(file,'.jpg'), meta=await sharp(src).metadata();
  const lines=fs.readFileSync(path.join(root,group+'.txt'),'utf8').trim().split(/\r?\n/);
  for(const [i,line] of lines.entries()){
   const [cls,x,y,w,h]=line.trim().split(/\s+/).map(Number);
   if(cls!==3)continue;
   if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)throw Error('Kotak tidak valid: '+file);
   const id=`${group}_box${i+1}`;
   const left=Math.max(0,Math.floor((x-w*.65)*meta.width)),top=Math.max(0,Math.floor((y-h*.65)*meta.height));
   const right=Math.min(meta.width,Math.ceil((x+w*.65)*meta.width)),bottom=Math.min(meta.height,Math.ceil((y+h*.65)*meta.height));
   await sharp(src).extract({left,top,width:right-left,height:bottom-top}).jpeg().toFile(path.join(output,id+'.jpg'));
   if(ids.has(id))throw Error('ID ganda');ids.add(id);
   rows.push([id,id+'.jpg',file,group,i+1,'','','',''].join(','));
  }
 }
 if(!rows.length)throw Error('Tidak ada anotasi lubang.');
 fs.writeFileSync(index,'id,crop,source_photo,group_id,annotation_line,label_a,label_b,label_final,alasan\n'+rows.join('\n')+'\n',{flag:'wx'});
 console.log(`${rows.length} potongan siap ditinjau; tidak ada label otomatis.`);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
