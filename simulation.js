// Synthetic marshaling replay: invented floor, stores and flows.
function rng(seed){let s=seed>>>0;return()=>{s=(s+0x6D2B79F5)>>>0;let t=s;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296}}
function normal(r){let u=0,v=0;while(!u)u=r();while(!v)v=r();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)}
let DOORS=13, LPD=4, CAP=8, NL=DOORS*LPD, TRUCK=33;
const STORES=[['A','Hyper',72],['B','Hyper',62],['C','Hyper',54],['D','Hyper',46],['E','Super',38],['F','Super',32],['G','Super',27],['H','Super',23],['I','Super',19],['J','Proximity',16],['K','Proximity',13],['L','Proximity',11],['M','Proximity',9],['N','Proximity',7],['O','Proximity',6],['P','Proximity',5]].map((s,i)=>({id:i,name:'Store '+s[0],type:s[1],mean:s[2]}));
const doorOf=l=>Math.floor(l/LPD);
function makeDay(seed,mult){
  const r=rng(seed), trucks=[], pallets=[];
  STORES.forEach(st=>{
    const v=Math.max(2,Math.round(st.mean*mult*Math.exp(0.28*normal(r)-0.04)));
    const nt=Math.ceil(v/TRUCK); let left=v;
    for(let k=0;k<nt;k++){
      const n=Math.ceil(left/(nt-k)); left-=n;
      const u=r(); const dep= u<0.2? 480+r()*240 : u<0.6? 720+r()*360 : 1080+r()*330; // 14-18h,18-24h,00-05:30
      const t={id:trucks.length,store:st.id,dep:Math.round(dep),n};
      trucks.push(t);
      for(let p=0;p<n;p++){ // arrivals 30..420 min before departure, skewed to afternoon
        let a=dep-30-Math.pow(r(),0.7)*390; a=Math.max(5+r()*60,a);
        pallets.push({truck:t.id,store:st.id,arr:Math.round(a),dep:t.dep});
      }
    }
  });
  pallets.sort((a,b)=>a.arr-b.arr);
  return {trucks,pallets};
}
// home-lane layouts
function homesToday(seed){ // scattered, sized for a below-average day, every lane owned by some store
  const r=rng(seed), owner=new Array(NL).fill(-1);
  const need=STORES.map(s=>Math.max(1,Math.round(s.mean*0.55/CAP)));
  const lanes=[...Array(NL).keys()].sort(()=>r()-0.5);
  let i=0; STORES.forEach((s,k)=>{for(let j=0;j<need[k];j++)owner[lanes[i++]]=k});
  while(i<NL){owner[lanes[i++]]=Math.floor(r()*STORES.length)} // leftovers to random stores
  return owner;
}
function homesBlock(full){ // contiguous blocks by size; full=true gives all lanes away (fixed re-slot)
  const owner=new Array(NL).fill(-1);
  let need=STORES.map(s=>Math.max(1,Math.ceil(s.mean*0.75/CAP)));
  if(full){const tot=need.reduce((a,b)=>a+b,0);need=need.map(n=>Math.floor(n*NL/tot));let k=0;while(need.reduce((a,b)=>a+b,0)<NL){need[k%need.length]++;k++}}
  // interleave big and small stores along the dock so blocks sit next to some free lanes
  let l=0; STORES.forEach((s,k)=>{for(let j=0;j<need[k];j++)owner[l++]=k; if(!full) l+= (k%2?1:0)});
  return owner;
}
function run(policy,day,opts={}){
  const R=opts.radius||2;
  const owner= policy==='today'?homesToday(7): policy==='reslot'?homesBlock(true): policy==='hybrid'?homesBlock(true): new Array(NL).fill(-1);
  const occ=Array.from({length:NL},()=>new Array(CAP).fill(null)); // slot -> pallet idx
  const truckLanes={}; // dynamic: lanes reserved per truck
  const homeDoor=STORES.map((s,k)=>{const ls=owner.map((o,i)=>o===k?i:-1).filter(i=>i>=0);return ls.length?doorOf(ls[Math.floor(ls.length/2)]):null});
  const out=day.pallets.map(p=>({...p}));
  const departs=[...day.trucks].sort((a,b)=>a.dep-b.dep); let di=0;
  const free=l=>occ[l].indexOf(null);
  const laneLoad=l=>occ[l].filter(x=>x!==null).length;
  const laneEmpty=l=>laneLoad(l)===0;
  const reserved=new Set();
  function release(t){for(let l=0;l<NL;l++)for(let s=0;s<CAP;s++){const q=occ[l][s];if(q!==null&&out[q].truck===t.id)occ[l][s]=null} if(truckLanes[t.id]){truckLanes[t.id].forEach(l=>reserved.delete(l))}}
  const nearestWithRoom=(from,ok)=>{for(let d=0;d<NL;d++){for(const l of [from-d,from+d]){if(l>=0&&l<NL&&free(l)>=0&&ok(l))return l}}return -1};
  out.forEach((p,idx)=>{
    while(di<departs.length&&departs[di].dep<=p.arr){release(departs[di]);di++}
    let planned=-1, lane=-1, kind='home';
    if(policy==='dynamic'){
      // system reserves lanes per truck: keep using the truck's lane while it has room, else take the empty lane at the least-busy door
      const tl=truckLanes[p.truck]||(truckLanes[p.truck]=[]);
      let l=tl.find(x=>free(x)>=0);
      if(l===undefined){
        let best=-1,bs=1e9;
        for(let c=0;c<NL;c++){ if(!laneEmpty(c)||reserved.has(c))continue;
          const d=doorOf(c); let busy=0; for(let j=0;j<LPD;j++)busy+=laneLoad(d*LPD+j);
          const near= tl.length? Math.abs(doorOf(tl[0])-d)*3:0; const sc=busy+near+ (c%LPD)*0.1;
          if(sc<bs){bs=sc;best=c} }
        l=best; if(l>=0){tl.push(l);reserved.add(l)}
      }
      planned=l; lane=l; kind='system';
      if(l<0){planned=-1;lane=nearestWithRoom(Math.floor(r0()*NL),()=>true);kind='spill'}
    } else {
      const homes=owner.map((o,i)=>o===p.store?i:-1).filter(i=>i>=0);
      // stick with a home lane already holding this truck if it has room
      let l=homes.find(h=>free(h)>=0&&occ[h].some(q=>q!==null&&out[q].truck===p.truck));
      if(l===undefined) l=homes.find(h=>free(h)>=0);
      planned=homes[0]; if(l!==undefined){lane=l;planned=l;kind='home'}
      else if(policy==='hybrid'){
        const hd=homeDoor[p.store];
        // system overflow: lane already holding this truck's overflow, else an empty unowned or empty lane within R doors
        let c=-1;
        for(let x=0;x<NL;x++){if(Math.abs(doorOf(x)-hd)<=R&&free(x)>=0&&occ[x].some(q=>q!==null&&out[q].truck===p.truck)){c=x;break}}
        if(c<0){let bd=1e9;for(let x=0;x<NL;x++){const dd=Math.abs(doorOf(x)-hd);if(dd<=R&&laneEmpty(x)&&!reserved.has(x)&&dd<bd){bd=dd;c=x}} if(c>=0)reserved.add(c), (truckLanes[p.truck]=truckLanes[p.truck]||[]).push(c)}
        if(c>=0){lane=c;planned=c;kind='system'}
      }
      if(lane<0){ // operator spills to nearest lane with room
        lane=nearestWithRoom(planned,()=>true); kind='spill';
      }
    }
    if(lane<0){p.lane=-1;p.kind='aisle';return}
    const s=free(lane); occ[lane][s]=idx; p.lane=lane;p.slot=s;p.kind=kind;p.planned=planned;
  });
  // metrics
  const m={pallets:out.length,spill:0,displacedH:0,system:0,travel:0};
  const truckDoor={};
  day.trucks.forEach(t=>{const ps=out.filter(p=>p.truck===t.id&&p.lane>=0);const cnt={};ps.forEach(p=>{const d=doorOf(p.lane);cnt[d]=(cnt[d]||0)+1});const e=Object.entries(cnt).sort((a,b)=>b[1]-a[1]);t._door=e.length?+e[0][0]:0;truckDoor[t.id]=t._door});
  out.forEach(p=>{ if(p.kind==='spill'||p.kind==='aisle'){m.spill++;m.displacedH+=(p.dep-p.arr)/60} if(p.kind==='system')m.system++; if(p.lane>=0)m.travel+=Math.abs(doorOf(p.lane)-truckDoor[p.truck]); p.loadDoor=truckDoor[p.truck]});
  m.travel/=out.length;
  const storeDoor=STORES.map((s,k)=>{const cnt={};out.filter(p=>p.store===k&&p.lane>=0).forEach(p=>{const d=doorOf(p.lane);cnt[d]=(cnt[d]||0)+1});const e=Object.entries(cnt).sort((a,b)=>b[1]-a[1]);return e.length?+e[0][0]:null});
  return {pallets:out,metrics:m,storeDoor,owner,trucks:day.trucks.map(t=>({id:t.id,store:t.store,dep:t.dep,n:t.n,door:truckDoor[t.id]}))};
}
let _r=rng(99); function r0(){return _r()}

// ---------- UI ----------
const COLORS=['#2f6fd0','#e8743b','#1e9e6e','#8e5bd6','#d64590','#13a3b8','#b58a1b','#5a6f2b','#c0392b','#3b4cc0','#e05f7d','#2c8c99','#9b6a3c','#7a7f2a','#6d4aa8','#4f7f5f'];
const TABS=[
 {key:'today',label:'Today: fixed lanes',rule:'Each store owns a few home lanes, scattered over the floor and sized for an ordinary day. When a home lane is full, the operator puts the pallet in the nearest lane with room, usually another store\'s home, which then pushes that store\'s pallets further out.'},
 {key:'reslot',label:'Fixed, re-slotted monthly',rule:'Home lanes are re-learned every month: each store gets a block of adjacent lanes sized to its volume. Better than today, but when a block is full the operator still spills the pallet by judgment.'},
 {key:'dynamic',label:'Fully dynamic',rule:'No store owns any lane. For every truck the system picks empty lanes at the least busy door. Hardly anything is spilled, but stores are staged at a different door every day, so routines and the floor\'s memory are lost.'},
 {key:'hybrid',label:'Recommended hybrid',rule:'Each store keeps its re-learned home lanes. Only the pallets that do not fit are placed by the system, in an empty lane within the door limit of the store\'s home door. Most pallets stay where people expect them, and almost nothing is spilled.'}
];

let tab=0, radius=2, mult=1, t=0, playing=false, speed=6, cur=null, cmp=null;
const $=id=>document.getElementById(id);
$('tabs').innerHTML=TABS.map((x,i)=>`<button class="tab${i?'':' on'}" data-i="${i}"><span class="n">${i+1}</span>${x.label}</button>`).join('');
function segOn(el,btn){[...el.children].forEach(b=>b.classList.toggle('on',b===btn))}
$('tabs').onclick=e=>{const b=e.target.closest('.tab');if(!b)return;tab=+b.dataset.i;[...$('tabs').children].forEach(x=>x.classList.toggle('on',x===b));recompute(false)};
$('radius').onclick=e=>{const b=e.target.closest('button');if(!b)return;radius=+b.dataset.r;segOn($('radius'),b);recompute(true)};
$('day').onclick=e=>{const b=e.target.closest('button');if(!b)return;mult=+b.dataset.m;segOn($('day'),b);recompute(true)};
$('speed').onclick=e=>{const b=e.target.closest('button');if(!b)return;speed=+b.dataset.s;segOn($('speed'),b)};
$('play').onclick=()=>{if(t>=1440)t=0;playing=!playing;$('play').textContent=playing?'Pause':'Play'};
$('end').onclick=()=>{t=1440;playing=false;$('play').textContent='Play';draw()};
$('time').oninput=e=>{t=+e.target.value;draw()};

const cache={};
function sim(key,m,r){const id=key+m+r;if(cache[id])return cache[id];
  const y=makeDay(11,m), d=makeDay(12,m); _r=rng(99); const a=run(key,y,{radius:r}); _r=rng(99); const b=run(key,d,{radius:r});
  const moved=b.storeDoor.map((x,k)=>x!=null&&a.storeDoor[k]!=null&&Math.abs(x-a.storeDoor[k])>2);
  return cache[id]={...b,moved,yDoor:a.storeDoor}}
function recompute(keepTime){
  $('ruletext').textContent=TABS[tab].rule; $('radiusBox').style.display=TABS[tab].key==='hybrid'?'':'none';
  cur=sim(TABS[tab].key,mult,radius);
  const all=TABS.map(x=>sim(x.key,mult,radius));
  const mx=Math.max(1,...all.map(s=>s.metrics.displacedH));
  $('cmp1').innerHTML=all.map((s,i)=>`<div class="row${i===tab?' on':''}"><span>${TABS[i].label}</span><div><div class="bar" style="width:${Math.max(1,100*s.metrics.displacedH/mx)}%"></div></div><span style="text-align:right">${Math.round(s.metrics.displacedH)}</span></div>`).join('');
  $('cmp2').innerHTML=all.map((s,i)=>{const n=s.moved.filter(Boolean).length;return `<div class="row${i===tab?' on':''}"><span>${TABS[i].label}</span><div><div class="bar" style="width:${Math.max(1,100*n/16)}%"></div></div><span style="text-align:right">${n}</span></div>`}).join('');
  if(!keepTime&&false)t=0; draw();
}
// ---------- drawing ----------
const cv=$('cv'), g=cv.getContext('2d');
const L={x0:30,top:62,doorW:88,laneW:18,laneGap:3,slotH:24,prepY:330};
function laneX(l){const d=doorOf(l),j=l%LPD;return L.x0+d*L.doorW+8+j*(L.laneW+L.laneGap)}
function slotY(s){return L.top+30+(CAP-1-s)*L.slotH}
function hex2rgba(h,a){const n=parseInt(h.slice(1),16);return `rgba(${n>>16},${n>>8&255},${n&255},${a})`}
function fmt(m){const h=Math.floor((m/60+6)%24),mm=Math.floor(m%60);return String(h).padStart(2,'0')+':'+String(mm).padStart(2,'0')}
function draw(){
  if(!cur)return;
  const W=cv.width,H=cv.height; g.clearRect(0,0,W,H);
  g.font='600 12px system-ui,Segoe UI,Arial'; g.textAlign='center';
  // building
  g.fillStyle='#fff';g.strokeStyle='#cfd6e0';g.lineWidth=1.5;g.fillRect(L.x0-14,L.top,DOORS*L.doorW+20,L.prepY+30-L.top);g.strokeRect(L.x0-14,L.top,DOORS*L.doorW+20,L.prepY+30-L.top);
  // doors and trucks
  const loading={};cur.trucks.forEach(tr=>{if(t>=tr.dep-40&&t<tr.dep)loading[tr.door]=tr});
  for(let d=0;d<DOORS;d++){const x=L.x0+d*L.doorW;
    g.fillStyle='#9aa5b5';g.fillRect(x+8,L.top-6,L.doorW-22,6);
    g.fillStyle='#5b6474';g.fillText('Door '+(d+1),x+L.doorW/2-6,L.top+18);
    const tr=loading[d]; if(tr){const c=COLORS[tr.store];g.fillStyle=c;g.fillRect(x+10,L.top-50,L.doorW-26,38);g.fillStyle='#fff';g.font='600 10.5px system-ui,Arial';g.fillText(STORES[tr.store].name.replace('Store ',''),x+L.doorW/2-6,L.top-34);g.fillText('loading',x+L.doorW/2-6,L.top-21);g.font='600 12px system-ui,Segoe UI,Arial'}
  }
  // lanes with home tint
  for(let l=0;l<NL;l++){const x=laneX(l);const o=cur.owner[l];
    g.fillStyle=o>=0?hex2rgba(COLORS[o],.13):'#f1f3f6';g.fillRect(x,L.top+28,L.laneW,CAP*L.slotH+4);
    if(o>=0){g.fillStyle=hex2rgba(COLORS[o],.85);g.fillRect(x,L.top+28+CAP*L.slotH+4,L.laneW,3)}}
  // prep area
  g.fillStyle='#eef1f6';g.fillRect(L.x0-6,L.prepY-28,DOORS*L.doorW+4,50);
  g.fillStyle='#5b6474';g.fillText('Picking by stock (PBS)',L.x0+DOORS*L.doorW*0.25,L.prepY+2);g.fillText('Picking by line (PBL)',L.x0+DOORS*L.doorW*0.75,L.prepY+2);
  g.fillStyle='#8a93a3';g.font='11px system-ui,Arial';g.fillText('Pallets arrive from preparation',L.x0+DOORS*L.doorW*0.5,L.prepY+16);
  // pallets
  let arrived=0,spill=0,sys=0,dh=0,trav=0,placed=0;
  cur.pallets.forEach((p,i)=>{
    if(p.arr>t)return; arrived++;
    const out=(p.kind==='spill'||p.kind==='aisle'); if(out){spill++;dh+=(Math.min(t,p.dep)-p.arr)/60} if(p.kind==='system')sys++;
    if(p.lane>=0){placed++;trav+=Math.abs(doorOf(p.lane)-p.loadDoor)}
    if(t>=p.dep||p.lane<0)return;
    const c=COLORS[p.store];let x=laneX(p.lane)+2,y=slotY(p.slot)+1;
    const k=(t-p.arr)/14; if(k<1){const sx=L.x0+(i%2?0.75:0.25)*DOORS*L.doorW+((i*37)%120-60),sy=L.prepY-30;const e=k*k*(3-2*k);x=sx+(x-sx)*e;y=sy+(y-sy)*e}
    g.fillStyle=c;g.fillRect(x,y,L.laneW-4,L.slotH-3);
    if(p.kind==='spill'){g.strokeStyle='#d64545';g.lineWidth=2.2;g.setLineDash([]);g.strokeRect(x-1,y-1,L.laneW-2,L.slotH-1)}
    else if(p.kind==='system'&&TABS[tab].key!=='dynamic'){g.strokeStyle='#e0a100';g.lineWidth=2;g.setLineDash([3,2]);g.strokeRect(x-1,y-1,L.laneW-2,L.slotH-1);g.setLineDash([])}
  });
  // store key along the right
  g.textAlign='left';g.font='11px system-ui,Arial';
  STORES.forEach((s,k)=>{const x=L.x0+DOORS*L.doorW+16,y=L.top+4+k*18;g.fillStyle=COLORS[k];g.fillRect(x,y,11,11);g.fillStyle='#1d2330';g.fillText(s.name.replace('Store ','')+' · '+s.type,x+16,y+10);
    if(t>=1440&&cur.moved[k]){g.fillStyle='#d64545';g.fillText('moved',x+92,y+10)}});
  g.textAlign='center';
  // KPIs
  $('k1').textContent=arrived;$('k2').textContent=spill;$('k3').textContent=dh.toFixed(0);
  $('k4').textContent=arrived?Math.round(100*sys/arrived)+'%':'0%';
  $('k5').textContent=t>=1440?cur.moved.filter(Boolean).length+' of 16':'–';
  $('k6').textContent=placed?(trav/placed).toFixed(2):'0';
  $('clock').textContent=t>=1440?'06:00 +1':fmt(t);$('time').value=t;
}
let last=performance.now();
function loop(now){const dt=(now-last)/1000;last=now;if(playing){t=Math.min(1440,t+dt*speed*10);if(t>=1440){playing=false;$('play').textContent='Play'}draw()}requestAnimationFrame(loop)}
requestAnimationFrame(loop);
// tooltip
cv.addEventListener('mousemove',e=>{const r=cv.getBoundingClientRect(),sx=cv.width/r.width,mx=(e.clientX-r.left)*sx,my=(e.clientY-r.top)*sx;
  let hit=-1;for(let l=0;l<NL;l++){const x=laneX(l);if(mx>=x&&mx<=x+L.laneW&&my>=L.top+28&&my<=L.top+28+CAP*L.slotH+8){hit=l;break}}
  const tip=$('tip');if(hit<0){tip.style.display='none';return}
  const ps=cur.pallets.filter(p=>p.lane===hit&&p.arr<=t&&t<p.dep);const o=cur.owner[hit];
  const by={};ps.forEach(p=>by[STORES[p.store].name]=(by[STORES[p.store].name]||0)+1);
  tip.innerHTML=`<b>Door ${doorOf(hit)+1}, lane ${hit%LPD+1}</b><br>${o>=0?'Home lane of '+STORES[o].name:'No owner'}<br>${ps.length} of ${CAP} pallets${ps.length?': '+Object.entries(by).map(([k,v])=>k+' '+v).join(', '):''}`;
  tip.style.display='block';tip.style.left=(e.clientX+14)+'px';tip.style.top=(e.clientY+10)+'px'});
cv.addEventListener('mouseleave',()=>$('tip').style.display='none');
recompute(false);

