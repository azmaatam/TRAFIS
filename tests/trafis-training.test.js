const test=require('node:test');
const assert=require('node:assert/strict');
const {fit,score,overlaps}=require('../ai/train-patches');
test('trained weights separate simple visual features and can be reloaded',()=>{
 const model=JSON.parse(JSON.stringify(fit([{x:[0],y:0},{x:[1],y:0},{x:[8],y:1},{x:[9],y:1}])));
 assert(score(model,[0])<0.5);assert(score(model,[9])>0.5);
});
test('background patches may not overlap annotated damage',()=>{
 const a={left:0,top:0,width:10,height:10};
 assert(overlaps(a,{...a,left:9}));assert(!overlaps(a,{...a,left:10}));
});
