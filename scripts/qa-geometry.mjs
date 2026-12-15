import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
const d = JSON.parse(await readFile('public/data/city.json','utf8'));
const inRing=(x,z,r)=>{let ins=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const xi=r[i][0],zi=r[i][1],xj=r[j][0],zj=r[j][1];if((zi>z)!==(zj>z)&&x<(xj-xi)*(z-zi)/(zj-zi)+xi)ins=!ins;}return ins;};
const inPoly=(x,z,w)=>inRing(x,z,w.p)&&!(w.h||[]).some(h=>inRing(x,z,h));
const rivers=d.rivers; console.log('rivers:', rivers.map(r=>`${r.n}: ${r.center.length} pts, half ${Math.min(...r.half).toFixed(0)}..${Math.max(...r.half).toFixed(0)}m`).join(' | '));
const waterByName = { '长江': d.water.filter(w=>w.n==='长江'), '青弋江': d.water.filter(w=>w.n==='青弋江') };
for (const r of rivers) {
  let bad=0, total=0;
  for (let i=2;i<r.center.length-2;i+=6) {
    const [cx,cz]=r.center[i]; const half=r.half[i]; const p0=r.center[i-1], p1=r.center[i+1]; let tx=p1[0]-p0[0], tz=p1[1]-p0[1]; const l=Math.hypot(tx,tz)||1; tx/=l; tz/=l;
    for (const frac of [-0.6,-0.45,-0.3,0,0.3,0.45,0.6]) {
      const x=cx + -tz*frac*half, z=cz + tx*frac*half; total++;
      const inside = waterByName[r.n].some(w=>inPoly(x,z,w));
      if (!inside) { bad++; if (bad<4) console.log('  outside:', r.n, 'idx', i, 'frac', frac, Math.round(x), Math.round(z), 'half', half.toFixed(0)); }
    }
  }
  console.log(`${r.n}: lane samples ${total}, outside water ${bad}`);
}
for (const mo of d.monorails) {
  console.log(`\n${mo.name}: pts ${mo.pts.length}, length ${mo.length}, tunnels ${mo.tunnels.filter(Boolean).length}/${mo.tunnels.length}, end`, mo.pts[mo.pts.length-1], 'stations', mo.stations.length);
  console.log(' stations:', mo.stations.map(s=>`${s.n}@${s.x},${s.z}${s.underground?'(U)':''}`).join(' | '));
}
// station node probe for missing terminus
const dir='scripts/.cache-osm'; const parser=new XMLParser({ignoreAttributes:false,attributeNamePrefix:'@_',parseTagValue:false,parseAttributeValue:false,trimValues:true,isArray:(n)=>['node','way','relation','nd','member','tag'].includes(n)});
const found={};
for (const f of (await readdir(dir)).filter(f=>f.endsWith('.osm'))) {
  const doc=parser.parse(await readFile(path.join(dir,f),'utf8')).osm;
  for (const n of doc.node||[]) { const t={}; for(const x of n.tag||[]) t[x['@_k']]=x['@_v']; if ((t.station==='monorail'||t.monorail==='yes') && /万春|海晏|政务/.test(t.name||'')) found[n['@_id']]={name:t.name,railway:t.railway,pt:t.public_transport,network:t.network,lat:n['@_lat'],lon:n['@_lon']}; }
}
console.log('\nTerminus nodes probe:', JSON.stringify(found));
// buildings in water check
let bw=0; for (const b of d.buildings) { const xs=b.p.map(p=>p[0]),zs=b.p.map(p=>p[1]); const cx=xs.reduce((a,c)=>a+c,0)/xs.length, cz=zs.reduce((a,c)=>a+c,0)/zs.length; if (d.water.some(w=>inPoly(cx,cz,w))) bw++; }
console.log('buildings with center inside water:', bw, '/', d.buildings.length);
// traffic route stats
console.log('traffic corridors', d.trafficRoutes.length, 'total km', (d.trafficRoutes.reduce((s,r)=>s+r.len,0)/1000).toFixed(1), 'railRoutes', d.railRoutes.map(r=>`${r.n}:${(r.len/1000).toFixed(1)}km`).join(', '));
