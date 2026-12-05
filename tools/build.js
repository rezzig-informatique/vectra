/* Build dist/vectra.html (single offline file) from src/. Original code, MIT licence. */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const RANGES = {
  arabic: 'U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0898-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC',
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+2074,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
};
const FAMS = [['Cairo', 'cairo'], ['Tajawal', 'tajawal'], ['Amiri', 'amiri'], ['Noto Naskh Arabic', 'noto-naskh-arabic']];
const faces = [];
for (const [fam, f] of FAMS) for (const w of [400, 700]) for (const s of ['arabic', 'latin']) {
  const file = path.join(root, 'assets/fonts', `${f}-${s}-${w}-normal.woff2`);
  faces.push({ family: fam, weight: w, range: RANGES[s], b64: fs.readFileSync(file).toString('base64') });
}
const fontsJs = `(function(root){var F=${JSON.stringify(faces)};
root.VX=root.VX||{};root.VX.fontCSS=function(fams){return F.filter(function(f){return fams.indexOf(f.family)>=0}).map(function(f){return "@font-face{font-family:'"+f.family+"';font-weight:"+f.weight+";src:url(data:font/woff2;base64,"+f.b64+") format('woff2');unicode-range:"+f.range+"}"}).join('')};})(typeof globalThis!=='undefined'?globalThis:this);`;
const woff = {};
for (const [fam, f] of FAMS) for (const w of [400, 700]) for (const sc of ['arabic', 'latin']) {
  const k = `${f}-${sc}-${w}-normal`; woff[k] = fs.readFileSync(path.join(root, 'assets/fonts-woff', k + '.woff')).toString('base64');
}
const hbJs = rd('vendor/harfbuzz/hb.iife.js') + `\n;(function(r){r.VX=r.VX||{};r.VX.hbWasm="${fs.readFileSync(path.join(root, 'vendor/harfbuzz/harfbuzz.wasm')).toString('base64')}";r.VX.fontWoff=${JSON.stringify(woff)};})(typeof globalThis!=='undefined'?globalThis:this);`;
const js = ['src/core/geom.js', 'src/core/boolean.js', 'src/core/offset.js', 'src/core/trace.js', 'src/core/model.js', 'src/core/svgio.js', 'src/core/cutexport.js'].map(rd).join('\n') + '\n' + hbJs + '\n' + rd('src/core/textpath.js') + '\n' + fontsJs + '\n' + rd('src/app/app.js');
if (/<\/script/i.test(js)) throw new Error('script end tag in js');
let html = rd('src/app/index.html').replace('/*__CSS__*/', () => rd('src/app/style.css')).replace('/*__JS__*/', () => js);
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/vectra.html'), html);
fs.mkdirSync(path.join(root, 'electron/app'), { recursive: true });
fs.writeFileSync(path.join(root, 'electron/app/vectra.html'), html);
console.log('dist/vectra.html', (html.length / 1024).toFixed(0) + ' KB');
