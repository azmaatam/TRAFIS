const path = require('node:path');
const fs = require('node:fs');
const SIZE = 640;
const labels = ['Retak memanjang', 'Retak melintang', 'Retak kulit buaya', 'Lubang jalan', 'Kerusakan lainnya'];
const defaultModel = path.join(__dirname, '..', 'data', 'trafis-pothole.onnx');
let session, busy = false, nextRetry = 0;
const base = { method: 'yolov8_onnx', model: 'RDD YOLOv8s', disclaimer: 'Estimasi visual dari ukuran kotak dalam foto, bukan ukuran fisik atau penilaian keselamatan. Relawan harus memeriksa hasilnya.' };
const empty = (state, recommendation) => ({ ...base, state, severity: null, damage_type: null, confidence: null, recommendation });

function summarize(data, width, height, left, top) {
  const count = data.length / 9;
  const clamp = (value, max) => Math.max(0, Math.min(value, max));
  let best;
  for (let i = 0; i < count; i++) {
    let category = 0;
    for (let k = 1; k < labels.length; k++) if (data[(k+4)*count+i] > data[(category+4)*count+i]) category = k;
    const score = data[(category+4)*count+i];
    if (!Number.isFinite(score) || score < 0.4 || score > 1 || (best && score <= best.score)) continue;
    const x = data[i]-left, y = data[count+i]-top, w = data[2*count+i], h = data[3*count+i];
    const area = (clamp(x+w/2,width)-clamp(x-w/2,width)) * (clamp(y+h/2,height)-clamp(y-h/2,height)) / (width*height);
    if (w > 0 && h > 0 && area > 0) best = {category,score,area};
  }
  if (!best) return empty('no_detection', 'Tidak ada deteksi yang cukup meyakinkan. Foto tetap harus diperiksa relawan.');
  return { ...base, state: 'estimated', damage_type: labels[best.category],
    severity: best.area >= 0.15 ? 'berat' : best.area >= 0.04 ? 'sedang' : 'ringan',
    confidence: Math.round(best.score*100), box_fraction: best.area,
    recommendation: 'Periksa jenis, luas, dan kedalaman kerusakan sebelum menetapkan tingkatnya.' };
}

async function analyzePhoto(bytes) {
  const filename = process.env.TRAFIS_MODEL_PATH || defaultModel;
  const unavailable = () => empty('unavailable', 'Analisis AI tidak tersedia. Relawan akan menilai foto secara manual.');
  if (busy || Date.now() < nextRetry || !fs.existsSync(filename)) return unavailable();
  busy = true;
  try {
    const ort = require('onnxruntime-node');
    const sharp = require('sharp');
    if (!session) {
      const loaded = await ort.InferenceSession.create(filename, { executionProviders: ['cpu'], intraOpNumThreads: 2, interOpNumThreads: 1 });
      if (String(loaded.inputMetadata[0]?.shape) !== '1,3,640,640' || String(loaded.outputMetadata[0]?.shape) !== '1,9,8400') {
        await loaded.release();
        throw new Error('Unexpected model shape');
      }
      session = loaded;
    }
    const {data,info} = await sharp(bytes, {limitInputPixels: 25_000_000}).autoOrient()
      .resize(SIZE,SIZE,{fit:'inside'}).flatten({background:'#727272'}).toColourspace('srgb').removeAlpha().raw().toBuffer({resolveWithObject:true});
    const {width,height} = info;
    if (width < 64 || height < 64) return empty('unassessable', 'Resolusi foto terlalu kecil untuk penilaian AI.');
    const left = Math.floor((SIZE-width)/2), top = Math.floor((SIZE-height)/2), plane=SIZE*SIZE;
    const input = new Float32Array(3*plane).fill(114/255);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const src=(y*width+x)*3,dst=(y+top)*SIZE+x+left;
      for(let c=0;c<3;c++)input[c*plane+dst]=data[src+c]/255;
    }
    const result = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32',input,[1,3,SIZE,SIZE]) });
    return summarize(result[session.outputNames[0]].data,width,height,left,top);
  } catch {
    if (!session) {
      nextRetry = Date.now()+30000;
      console.warn('TRAFIS AI: model atau runtime tidak dapat dimuat.');
      return unavailable();
    }
    return empty('unassessable','Foto gagal dianalisis. Relawan tetap dapat menilainya.');
  } finally { busy = false; }
}
module.exports = { analyzePhoto, summarize };
