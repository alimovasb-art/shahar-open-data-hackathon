// QA preview: writes a self-contained HTML (inline data, plain SVG) to the path given as argv[2].
import fs from 'node:fs'; import path from 'node:path'; import { OUT } from './lib.mjs';
const rd = (p) => JSON.parse(fs.readFileSync(path.join(OUT, p)));
const country = rd('geo/country.json'); const extraRegion = process.argv[3] || 'samarkand';
const data = { country, tk: rd('geo/regions/1726.json'), tkx: rd('geo/regions/1726.extra.json'), poi: rd('poi/1726.json'), fp: rd('footprints/1726.json'),
  all: country.features.flatMap((r) => rd(`geo/regions/${r.properties.id}.json`).features), reg: rd(`geo/regions/${extraRegion}.json`) };
const html = `<!doctype html><meta charset="utf-8"><style>body{font:12px sans-serif;margin:8px}svg{border:1px solid #ccc;display:block;margin-bottom:8px;background:#f7f5ef}</style>
<h3>country.json (regions) + all districts (thin)</h3><div id=a></div><h3>regions/1726.json + POIs (school blue, kindergarten orange, clinic green, hospital red); hatched = New Tashkent extra</h3><div id=b></div>
<h3>regions/${extraRegion}.json</h3><div id=d></div><h3>Footprints zoom (Chilonzor centre)</h3><div id=c></div>
<script>const D=${JSON.stringify(data)};
const COL={school:'#2563eb',kindergarten:'#f59e0b',clinic:'#16a34a',hospital:'#dc2626'};
function draw(el,W,layers,bbox,labels){const k=Math.cos((bbox[1]+bbox[3])/2*Math.PI/180);const sx=W/((bbox[2]-bbox[0])*k);const H=Math.round((bbox[3]-bbox[1])*sx);
const P=c=>((c[0]-bbox[0])*k*sx).toFixed(1)+','+((bbox[3]-c[1])*sx).toFixed(1);let s='<svg width='+W+' height='+H+'>';
for(const L of layers){for(const f of L.fc.features){const g=f.geometry;if(g.type=='Point'){const p=P(g.coordinates).split(',');s+='<circle cx='+p[0]+' cy='+p[1]+' r='+(L.r||2)+' fill='+COL[f.properties.kind]+' />';continue}
const polys=g.type=='Polygon'?[g.coordinates]:g.coordinates;let d='';for(const p of polys)for(const r of p)d+='M'+r.map(P).join('L')+'Z';
s+='<path d="'+d+'" fill="'+(typeof L.fill=='function'?L.fill(f):L.fill)+'" fill-rule=evenodd stroke="'+L.stroke+'" stroke-width='+(L.w||1)+' fill-opacity='+(L.op??0.5)+' />'}}
for(const L of layers)if(L.label)for(const f of L.fc.features){const p=P(f.properties.center).split(',');s+='<text x='+p[0]+' y='+p[1]+' text-anchor=middle font-size=10>'+f.properties.id+'</text>'}
el.innerHTML=s+'</svg>'}
const hue=f=>'hsl('+(f.properties.id.split('').reduce((a,c)=>a*31+c.charCodeAt(0),7)%360)+',55%,70%)';
const bb=fc=>fc.features.reduce((b,f)=>[Math.min(b[0],f.properties.bbox[0]),Math.min(b[1],f.properties.bbox[1]),Math.max(b[2],f.properties.bbox[2]),Math.max(b[3],f.properties.bbox[3])],[180,90,-180,-90]);
draw(a,1400,[{fc:D.country,fill:hue,stroke:'#333',w:1.5,label:1},{fc:{features:D.all},fill:'none',stroke:'#555',w:0.4}],bb(D.country));
draw(b,1400,[{fc:{features:D.country.features.filter(f=>f.properties.id=='1726')},fill:'#ddd',stroke:'#000',w:2,op:0.4},{fc:D.tkx,fill:'#f0f',stroke:'#a0a',op:0.15},{fc:D.tk,fill:hue,stroke:'#222',w:1.2,label:1},{fc:D.poi,r:2.2}],bb(D.country.features.filter(f=>f.properties.id=='1726').length?{features:D.country.features.filter(f=>f.properties.id=='1726')}:D.tk));
draw(d,1100,[{fc:D.reg,fill:hue,stroke:'#222',w:1,label:1}],bb(D.reg));
draw(c,1400,[{fc:D.tk,fill:'#eee',stroke:'#222',w:1},{fc:D.fp,fill:f=>COL[f.properties.kind],stroke:'#000',w:0.5,op:0.6},{fc:D.poi,r:3}],[69.19,41.27,69.23,41.29]);
</script>`;
fs.writeFileSync(process.argv[2], html); console.log('written', process.argv[2], (html.length / 1024).toFixed(0), 'KB');
