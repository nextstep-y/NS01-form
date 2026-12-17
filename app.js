const SHEET_ID = "1V4wHyGdhULg2g4vWgg0HlspuscWNcq-lHuJIrdTF5_g";
const COLORS = {
  "Design":"#111111",
  "Stage 0 - As Cast":"#737373",
  "Stage 1 - After Stitching":"#D97700",
  "Stage 2 - After Stressing":"#168331",
  "Final Alignment - Before Joint Check":"#7C3AED",
  "Final Alignment - After Joint Check":"#0057D9",
  "Upon Completion - Before Joint Check":"#008A99",
  "Upon Completion - After Joint Check":"#D81B60"
};
const state = { point:"BC", span:"", spans:[], sourceLabels:{}, data:null, loadedAt:null, view:"final", revision:"after" };
const $ = (s) => document.querySelector(s);
const tables = $("#tables"), statusBox = $("#status"), errorPanel = $("#errorPanel");
let jsonpSequence = 0;

function gviz(sheet, query){
  return new Promise((resolve,reject)=>{
    const cb = "__gviz_cb_" + (++jsonpSequence);
    const timer = setTimeout(()=>finish(new Error("Google Sheet response timed out.")),25000);
    const script = document.createElement("script");
    const finish = (err,data)=>{
      clearTimeout(timer); delete window[cb]; script.remove();
      err ? reject(err) : resolve(data);
    };
    window[cb] = (payload)=>{
      if(!payload || payload.status === "error") return finish(new Error(payload?.errors?.[0]?.detailed_message || "Google Sheet query failed."));
      finish(null,payload.table);
    };
    const tqx = `out:json;responseHandler:${cb}`;
    script.onerror = ()=>finish(new Error("Unable to connect to Google Sheet."));
    script.src = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?sheet=${encodeURIComponent(sheet)}&headers=1&tqx=${encodeURIComponent(tqx)}&tq=${encodeURIComponent(query)}&_=${Date.now()}`;
    document.head.appendChild(script);
  });
}
function rows(table){ return (table?.rows || []).map(r=>(r.c||[]).map(c=>c ? (c.v ?? null) : null)); }
function normalizeSpan(v){
  const m = String(v||"").toUpperCase().replace(/[–—]/g,'-').match(/(?:^|\b)P?-?\s*(\d+[A-Z]*)\s*(?:-|TO)\s*P?-?\s*(\d+[A-Z]*)/);
  if(!m)return '';
  let a=m[1].replace(/ML$/,''),b=m[2].replace(/ML$/,'');
  const left=a.match(/(NB|SB)$/)?.[1],right=b.match(/(NB|SB)$/)?.[1];
  if(left&&right&&left!==right)return '';
  if(left&&!right)b+=left;if(right&&!left)a+=right;
  return `P${a}-${b}`;
}
function spanCondition(sheet,column,span){
  const labels=state.sourceLabels[sheet]?.get(span);
  if(labels?.size)return [...labels].map(label=>`${column}='${q(label)}'`).join(' or ');
  const [a,b]=span.replace(/^P/,'').split('-'),base=[`P${a}-${b}`,`P-${a}-${b}`,`P${a}-P${b}`,`P-${a}-P-${b}`];
  return [...new Set(base.flatMap(s=>[s,'SPAN '+s,'SPAN LAYOUT '+s]))].map(s=>`${column}='${q(s)}'`).join(' or ');
}
function q(v){ return String(v).replace(/'/g,"\\'"); }
function wirSpanKey(value,bridgeLine=""){
  const span=normalizeSpan(String(value||'').replace(/[–—]/g,'-').replace(/\s+/g,''));
  const m=span.match(/^P(\d+[A-Z]*)-(\d+[A-Z]*)$/);
  if(!m)return "";
  const left=m[1].match(/(NB|SB)$/)?.[1]||'',right=m[2].match(/(NB|SB)$/)?.[1]||'';
  if(left&&right&&left!==right)return "";
  const suffix=left||right, explicit=String(bridgeLine||"").trim().toUpperCase();
  if(explicit&&!['ML','NB','SB'].includes(explicit))return "";
  if(suffix&&explicit&&suffix!==explicit)return "";
  return `P${m[1].replace(/NB$|SB$/,'')}-${m[2].replace(/NB$|SB$/,'')}|${suffix||explicit||'ML'}`;
}
function num(v){
  if(v === null || v === undefined || String(v).trim() === "") return null;
  const n=Number(v); return Number.isFinite(n) ? n : null;
}
function jointNo(v){ const m=String(v||"").match(/(\d+)/); return m ? Number(m[1]) : null; }
function pointParts(v){
  const m=String(v||"").toUpperCase().match(/(\d+)\s*(BW|BC|BE)P?-?(\d+)/);
  return m ? {joint:+m[1],point:m[2],pier:+m[3]} : null;
}
// Same as the Excel number format  0\+000.000  ->  70560.175 shows as 70+560.175
function chainageText(v){
  if(v==null || !Number.isFinite(Number(v))) return "–";
  const n=Number(v), [i,f]=Math.abs(n).toFixed(3).split(".");
  const tail=i.slice(-3).padStart(3,"0"), head=i.length>3 ? i.slice(0,-3) : "0";
  return `${n<0?"-":""}${head}+${tail}.${f}`;
}
function cell(v,d=3){ return v==null || !Number.isFinite(Number(v)) ? "–" : Number(v).toFixed(d); }
function mm(v){ return v==null || !Number.isFinite(Number(v)) ? "–" : Math.abs(Number(v))<0.5 ? "0" : Number(v).toFixed(0); }
function valClass(v){
  if(v==null || !Number.isFinite(Number(v))) return "missing";
  if(v > 38 + 1e-7) return "over";
  if(v < -30 - 1e-7) return "bad";
  return "good";
}
function remark(v){ return v==null ? "–" : v>38+1e-7 ? "Over Camber" : v<-30-1e-7 ? "Sagging" : "Okay"; }

async function loadSpans(){
  const set = new Set();
  const sources=[
    ["Span Layout Design","F"],["As-Cast","F"],["Before Stressing","A"],
    ["After Stressing","A"],["Final Alignment","A"],["Upon Completion of Parapet Works","F"],
    ["UPON DESIGN","F"],["Joint Check Revision Archive","C"]
  ];
  const pages=await Promise.all(sources.map(([sheet,col])=>
    gviz(sheet,`select ${col},count(${col}) where ${col} is not null group by ${col}`)
  ));
  state.sourceLabels={};
  pages.forEach((page,i)=>{const labels=new Map();state.sourceLabels[sources[i][0]]=labels;rows(page).forEach(r=>{const span=normalizeSpan(r[0]);if(!span)return;set.add(span);if(!labels.has(span))labels.set(span,new Set());labels.get(span).add(r[0]);});});
  state.spans = [...set].sort((a,b)=>{
    const pa=parseInt(a.match(/\d+/)?.[0]||0), pb=parseInt(b.match(/\d+/)?.[0]||0);
    return pa-pb || a.localeCompare(b);
  });
  const select=$("#spanSelect"); select.innerHTML=state.spans.map(s=>`<option value="${s}">${s}</option>`).join("");
  state.span = state.spans.includes("P905-906") ? "P905-906" : state.spans[0];
  select.value=state.span;
}
async function loadSpanData(span){
  const tasks = [
    ["design","Span Layout Design",`select A,B,C,D,E,F where ${spanCondition('Span Layout Design','F',span)}`],
    ["ascast","As-Cast",`select A,B,C,D,E,F where ${spanCondition('As-Cast','F',span)}`],
    ["before","Before Stressing",`select A,B,C,D,E where ${spanCondition('Before Stressing','A',span)}`],
    ["after","After Stressing",`select A,B,C,D,E where ${spanCondition('After Stressing','A',span)}`],
    ["final","Final Alignment",`select A,B,C,D,E where ${spanCondition('Final Alignment','A',span)}`],
    ["upon","Upon Completion of Parapet Works",`select A,B,C,D,E,F,G where ${spanCondition('Upon Completion of Parapet Works','F',span)}`],
    ["uponDesign","UPON DESIGN",`select A,B,C,D,E,F where ${spanCondition('UPON DESIGN','F',span)}`],
    ["jointCheckArchive","Joint Check Revision Archive",`select A,B,C,D,E,F,G,H,I,J,K where ${spanCondition('Joint Check Revision Archive','C',span)}`],
    ["wir","WIR",`select A,B,C,D,E,F,G,H,I where A is not null`]
  ];
  const result={};
  result.chainage=await loadChainage();
  for(const [key,sheet,query] of tasks){
    try{ result[key]=rows(await gviz(sheet,query)); }
    catch(err){ result[key]=[]; result[key+"Error"]=err.message; }
  }
  result.wir=(result.wir||[]).filter(r=>wirSpanKey(r[0],r[2])===wirSpanKey(span));
  return result;
}
async function loadChainage(){
  const backup=globalThis.projectChainageFallback;
  if(globalThis.location?.protocol==="file:" && Array.isArray(backup))return backup;
  try{
    const response=await fetch("./project-chainage.json?v=20261030-1",{cache:"no-store"});
    if(response.ok){
      const data=await response.json();
      if(Array.isArray(data)&&data.length)return data;
    }
  }catch(error){console.warn("Chainage file unavailable",error);}
  return Array.isArray(backup)?backup:[];
}
function elevationMap(list){
  const m=new Map();
  list.forEach(r=>{ const p=pointParts(r[1]); if(!p)return;const key=`${p.point}${p.joint}`,v={joint:p.joint,n:num(r[2]),e:num(r[3]),z:num(r[4])},old=m.get(key);
    // Compatible duplicate rows may omit coordinates; do not erase known values.
    if(old&&old.z===v.z)for(const k of ['n','e'])if(v[k]==null||v[k]===0)v[k]=old[k];
    if(v.z==null&&old)return;m.set(key,v);
  });
  return m;
}
function readingMap(list){
  const m=new Map();
  list.forEach(r=>{ const j=jointNo(r[1]), p=String(r[2]||"").toUpperCase(); if(j&&/^(BW|BC|BE)$/.test(p)) m.set(`${p}${j}`,num(r[3])); });
  return m;
}
function alignmentMap(list){
  const m=new Map();
  list.forEach(r=>{const j=jointNo(r[1]),p=String(r[2]||"").toUpperCase();if(j&&/^(BW|BC|BE)$/.test(p))m.set(`${p}${j}`,{joint:j,n:null,e:null,z:num(r[3])});});
  return m;
}
function archiveMap(list,stage,status){
  const m=new Map();
  list.filter(r=>String(r[0]||"").trim()===stage&&String(r[1]||"").trim()===status).forEach(r=>{
    const raw=String(r[3]||"").toUpperCase();
    const p=pointParts(raw), short=raw.match(/(\d+)\s*(BW|BC|BE)/);
    const joint=p?.joint || (short?+short[1]:null), point=p?.point || short?.[2];
    if(joint&&point)m.set(`${point}${joint}`,{joint,n:num(r[4]),e:num(r[5]),z:num(r[6]),date:r[7]||"",wir:r[8]||"",source:r[9]||""});
  });
  return m;
}
function mergedMap(base,override){const m=new Map(base);override.forEach((v,k)=>m.set(k,v));return m;}
function arrayFor(map,joints,point,field=null){
  return joints.map(j=>{const v=map.get(`${point}${j}`);return field ? v?.[field]??null : v??null;});
}
function pierChainageMap(list){
  const m=new Map();
  list.forEach(r=>{
    const id=String(r[0]||"").trim().toUpperCase().match(/^P-?(\d+[A-Z]*)$/)?.[1];
    const km=num(r[1]), e=num(r[2]), n=num(r[3]);
    if(id&&km!=null&&e!=null&&n!=null)m.set(id,{km,e,n});
  });
  return m;
}
function chainage(design,uponDesign,joints,point,span,pierRows){
  const [startId,spanEndId]=String(span||"").replace(/^P/i,"").split("-");
  // Preserve the next-pier reference where present. A skipped pier (P892)
  // has no reference coordinate; use the actual span end (P893) in that case.
  const endId=/^\d+$/.test(startId||"") ? String(Number(startId)+1) : spanEndId;
  const piers=pierChainageMap(pierRows), start=pierReference(piers,startId), end=pierReference(piers,endId)??pierReference(piers,spanEndId);
  const dx=end?.e-start?.e, dy=end?.n-start?.n, length=Math.hypot(dx,dy);
  if(!start||!end||!Number.isFinite(length)||length===0) return joints.map(()=>null);
  return joints.map(j=>{
    const key=`${point}${j}`, primary=design.get(key), fallback=uponDesign.get(key);
    const n=primary?.n??fallback?.n, e=primary?.e??fallback?.e;
    if(n==null||e==null)return null;
    // Excel projects the joint's offset from the start pier onto the
    // start-to-end pier direction, then adds the start pier's kilometre.
    return start.km+((e-start.e)*dx+(n-start.n)*dy)/length;
  });
}
function pierReference(piers,id){
  if(piers.has(id))return piers.get(id);
  const l=piers.get(`${id}L`),r=piers.get(`${id}R`);
  // Paired supports at one station define a transverse pier section.
  // Its midpoint supplies the missing centreline reference, not a new survey point.
  if(l&&r&&Math.abs(l.km-r.km)<0.000001)return {km:l.km,n:(l.n+r.n)/2,e:(l.e+r.e)/2};
  return undefined;
}
// Metres in, millimetres out. Never substitute interior observations for span ends.
function normalized(values,xs,invert=false,count=values.length){
  const out=values.map(()=>null), last=count-1;
  if(last<1 || ![values[0],values[last],xs[0],xs[last]].every(Number.isFinite))return out;
  const dx=xs[last]-xs[0];
  if(!dx)return out;
  for(let i=0;i<count;i++){
    if(!Number.isFinite(values[i])||!Number.isFinite(xs[i]))continue;
    const t=(xs[i]-xs[0])/dx;
    if(t<0||t>1)continue;
    const chord=values[0]+(values[last]-values[0])*t;
    out[i]=i===0||i===last?0:(values[i]-chord)*(invert?-1000:1000);
  }
  return out;
}
function designProfile(levels,design,xs,count=design.length){
  return normalized(diff(levels,design),xs,false,count);
}
// Relative chord calculations do not require an absolute project chainage.
// Use only surveyed design coordinates; never infer equal joint spacing.
function normalizationDistances(design,uponDesign,joints,point,xs){
  if(xs.filter(v=>v!=null).length>=2)return xs;
  const coords=joints.map(j=>{const p=design.get(`${point}${j}`),q=uponDesign.get(`${point}${j}`);return {n:p?.n??q?.n,e:p?.e??q?.e};});
  const valid=coords.filter(p=>p.n!=null&&p.e!=null);
  if(valid.length<2)return xs;
  const a=valid[0],b=valid[valid.length-1],dn=b.n-a.n,de=b.e-a.e,L=Math.hypot(dn,de);
  if(!L)return xs;
  return coords.map(p=>p.n==null||p.e==null?null:((p.n-a.n)*dn+(p.e-a.e)*de)/L);
}
function diff(a,b){ return a.map((v,i)=>v==null||b[i]==null?null:v-b[i]); }
function buildModel(data){
  const isCis=normalizeSpan(state.span)==='P1120-1121';
  const design=elevationMap(data.design), ascast=elevationMap(data.ascast), uponDesign=elevationMap(data.uponDesign);
  const stitching=readingMap(data.before), stressing=readingMap(data.after);
  const finalCurrent=alignmentMap(data.final), uponCurrent=elevationMap(data.upon);
  const finalBefore=archiveMap(data.jointCheckArchive,"Final Alignment","Before Joint Check");
  const finalAfter=mergedMap(finalCurrent,archiveMap(data.jointCheckArchive,"Final Alignment","After Joint Check"));
  const uponBefore=archiveMap(data.jointCheckArchive,"Upon Completion of Parapet Works","Before Joint Check");
  const uponAfter=mergedMap(uponCurrent,archiveMap(data.jointCheckArchive,"Upon Completion of Parapet Works","After Joint Check"));
  const all=[...design.values(),...ascast.values(),...uponDesign.values(),...finalBefore.values(),...finalAfter.values(),...uponBefore.values(),...uponAfter.values()];
  [...stitching.keys(),...stressing.keys()].forEach(k=>all.push({joint:+k.match(/\d+/)[0]}));
  const designMax=Math.max(0,...[...design.values()].map(x=>x.joint||0));
  const uponDesignMax=Math.max(0,...[...uponDesign.values()].map(x=>x.joint||0));
  const max=designMax || uponDesignMax || Math.max(0,...all.map(x=>x.joint||0)), joints=Array.from({length:max},(_,i)=>i+1);
  // A separate Upon layout may number different stations identically.
  const baseGeometry=designMax?design:uponDesign;
  const xs=chainage(baseGeometry,new Map(),joints,state.point,state.span,data.chainage||[]);
  const relativeXs=normalizationDistances(baseGeometry,new Map(),joints,state.point,xs);
  const zDesign=arrayFor(design,joints,state.point,"z");
  const zAs=arrayFor(ascast,joints,state.point,"z"), zStitching=arrayFor(stitching,joints,state.point), zStressing=arrayFor(stressing,joints,state.point);
  const zFinalBefore=arrayFor(finalBefore,joints,state.point,"z"), zFinalAfter=arrayFor(finalAfter,joints,state.point,"z");
  const special=data.uponDesign.length>0, stage4Design=arrayFor(special?uponDesign:design,joints,state.point,"z");
  const uponXs=special?chainage(uponDesign,new Map(),joints,state.point,state.span,data.chainage||[]):xs;
  const uponRelativeXs=special?normalizationDistances(uponDesign,new Map(),joints,state.point,uponXs):relativeXs;
  const uponJointCount=special?Math.max(0,...[...uponDesign.values()].map(p=>p.joint||0)):joints.length;
  const finalUsesUpon=isCis&&special;
  const finalJointCount=finalUsesUpon?uponJointCount:joints.length;
  const finalXs=finalUsesUpon?uponXs:xs;
  const finalDistances=finalUsesUpon?uponRelativeXs:relativeXs;
  const finalDesign=finalUsesUpon?arrayFor(uponDesign,joints,state.point,"z"):zDesign;
  const zUponBefore=arrayFor(uponBefore,joints,state.point,"z"), zUponAfter=arrayFor(uponAfter,joints,state.point,"z");
  const n0=designProfile(zAs,zDesign,relativeXs);
  // Staff readings increase downwards; CIS entries are already elevations.
  const stressingProfile=readings=>designProfile(isCis?readings:readings.map(v=>v==null?null:-v),zDesign,relativeXs);
  const n1=stressingProfile(zStitching), n2=stressingProfile(zStressing);
  const nDesign=zDesign.map(v=>v==null?null:0);
  const finalProfile=z=>designProfile(z,finalDesign,finalDistances,finalJointCount);
  const uponProfile=z=>designProfile(z,stage4Design,uponRelativeXs,uponJointCount);
  const nFinalBefore=finalProfile(zFinalBefore), nFinalAfter=finalProfile(zFinalAfter);
  const nUponBefore=uponProfile(zUponBefore), nUponAfter=uponProfile(zUponAfter);
  return {isCis,joints,xs,relativeXs,uponXs,uponRelativeXs,hasUponLayout:special,uponJointCount,finalUsesUpon,finalJointCount,finalXs,finalDesign,zDesign,zAs,zStitching,zStressing,stage4Design,zFinalBefore,zFinalAfter,zUponBefore,zUponAfter,
    n0,n1,n2,nDesign,nFinalBefore,nFinalAfter,nUponBefore,nUponAfter,d01:diff(n1,n0),d12:diff(n2,n1),
    finalBeforeAvailable:zFinalBefore.some(v=>v!=null),uponBeforeAvailable:zUponBefore.some(v=>v!=null),
    finalAfterAvailable:zFinalAfter.some(v=>v!=null),uponAfterAvailable:zUponAfter.some(v=>v!=null),
    finalBeforeVsDesign:diff(zFinalBefore,finalDesign).map(v=>v==null?null:v*1000),
    finalAfterVsDesign:diff(zFinalAfter,finalDesign).map(v=>v==null?null:v*1000),
    uponBeforeVsDesign:diff(zUponBefore,stage4Design).map(v=>v==null?null:v*1000),
    uponAfterVsDesign:diff(zUponAfter,stage4Design).map(v=>v==null?null:v*1000),
    finalCorrection:diff(zFinalAfter,zFinalBefore).map(v=>v==null?null:v*1000),
    uponCorrection:diff(zUponAfter,zUponBefore).map(v=>v==null?null:v*1000)};
}
function reportLabel(label){
  if(!/Before Joint Check|After Joint Check/.test(label))return label;
  const printed=state.revision==='both'?label.replace('Before Joint Check','Original').replace('After Joint Check','Current'):label.replace(/\s*[-·—]?\s*(Before|After) Joint Check/g,'');
  return `<span class="screen-only-label">${label}</span><span class="print-only-label">${printed}</span>`;
}
function rowHtml(label,values,formatter=mm,kind="data",remarks=false){
  return `<tr class="${kind}"><th>${reportLabel(label)}</th>${values.map(v=>{
    const cls=remarks?valClass(v):(v==null?"missing":"");
    return `<td class="${cls}">${remarks?remark(v):formatter(v)}</td>`;
  }).join("")}</tr>`;
}
function tableSection(title,model,rowsDef,{wir="",unit="mm"}={}){
  const h=rowHtml("Joint No.",model.joints,v=>String(v),"meta");
  const ch=rowHtml("Chainage (m)",model.xs,chainageText,"meta");
  return `<section class="stage"><div class="stage-title"><span>${title}</span>${wir?`<span class="wir"><b>WIR No.</b>${wir}</span>`:""}<span class="unit">unit : ${unit}</span></div><div class="grid-wrap"><table class="data-grid"><tbody>${h}${ch}${rowsDef.map(r=>rowHtml(r[0],r[1],r[2]||mm,r[3]||"data",r[4]||false)).join("")}</tbody></table></div></section>`;
}
function wirText(rows,stage){
  const matches=(rows||[]).filter(r=>String(r[1]||"").trim()===stage&&String(r[3]||"").trim());
  const items=[];
  matches.forEach(r=>{
    const line=String(r[2]||"ML").trim(), number=String(r[3]||"").trim();
    const label=line && line!=="ML" ? `${line}: ${number}` : number;
    if(!items.includes(label))items.push(label);
  });
  return items.length ? items.join(" / ") : "Not available";
}
function renderTables(m){
  const both=state.revision==="both", before=state.revision==="before";
  if(state.view==="comparison"||state.view==="profile"){tables.innerHTML="";return;}
  const parts=[];
  const finalModel={...m,joints:m.joints.slice(0,m.finalJointCount),xs:m.finalXs.slice(0,m.finalJointCount)};
  const finalRowsFor=rows=>rows.map(r=>[r[0],r[1].slice(0,m.finalJointCount),...r.slice(2)]);
  parts.push(tableSection("STAGE 0 - AS CAST DATA (ITD Internal Data only)",m,[["Actual",m.n0]]));
  parts.push(tableSection("STAGE 1 - After Stitching",m,[["Actual",m.n1]],{wir:wirText(state.data?.wir,"Stage 1")}));
  parts.push(tableSection("Comparison (Stage 0 - Stage 1)",m,[["Stage 0 - As Cast",m.n0],["Stage 1 - After Stitching",m.n1],["Diff.",m.d01]]));
  parts.push(tableSection("STAGE 2 - After Stressing",m,[["Actual",m.n2]],{wir:wirText(state.data?.wir,"Stage 2")}));
  parts.push(tableSection("Deflection due to stressing (Stage 2 - Stage 1)",m,[["Stage 1 - After Stitching",m.n1],["Stage 2 - After Stressing",m.n2],["Diff. (mm)",m.d12],["Remark*",m.d12,null,"remark",true]]));
  if(state.view==="final"){
    const rows=[["Design",m.finalDesign,v=>cell(v,3)]];
    if(before||both)rows.push(["Final Alignment - Before Joint Check",m.zFinalBefore,v=>cell(v,3)]);
    if(!before||both)rows.push(["Final Alignment - After Joint Check",m.zFinalAfter,v=>cell(v,3)]);
    if(both)rows.push(["Joint Check Correction (mm)",m.finalCorrection]);
    const delta=before?m.finalBeforeVsDesign:m.finalAfterVsDesign;
    rows.push(["Diff. from Design (mm)",delta],["Remark*",delta,null,"remark",true]);
    parts.push(tableSection("STAGE 3 - FINAL ALIGNMENT",finalModel,finalRowsFor(rows),{wir:wirText(state.data?.wir,"Stage 3"),unit:"m / mm"}));
  }else{
    const finalRows=[["Design",m.finalDesign,v=>cell(v,3)]];
    if(before||both)finalRows.push(["Final Alignment - Before Joint Check",m.zFinalBefore,v=>cell(v,3)]);
    if(!before||both)finalRows.push(["Final Alignment - After Joint Check",m.zFinalAfter,v=>cell(v,3)]);
    if(both)finalRows.push(["Joint Check Correction (mm)",m.finalCorrection]);
    const finalDelta=before?m.finalBeforeVsDesign:m.finalAfterVsDesign;
    finalRows.push(["Diff. from Design (mm)",finalDelta],["Remark*",finalDelta,null,"remark",true]);
    parts.push(tableSection("STAGE 3 - FINAL ALIGNMENT",finalModel,finalRowsFor(finalRows),{wir:wirText(state.data?.wir,"Stage 3"),unit:"m / mm"}));
    const rows=[["Design",m.stage4Design,v=>cell(v,3)]];
    if(before||both)rows.push(["Upon Completion - Before Joint Check",m.zUponBefore,v=>cell(v,3)]);
    if(!before||both)rows.push(["Upon Completion - After Joint Check",m.zUponAfter,v=>cell(v,3)]);
    if(both)rows.push(["Joint Check Correction (mm)",m.uponCorrection]);
    const delta=before?m.uponBeforeVsDesign:m.uponAfterVsDesign;
    rows.push(["Diff. from Design (mm)",delta],["Remark*",delta,null,"remark",true]);
    const uponModel={...m,joints:m.joints.slice(0,m.uponJointCount),xs:m.uponXs.slice(0,m.uponJointCount)};
    parts.push(tableSection("STAGE 4 - UPON COMPLETION OF PARAPET WORKS",uponModel,rows.map(r=>[r[0],r[1].slice(0,m.uponJointCount),...r.slice(2)]),{wir:wirText(state.data?.wir,"Stage 4"),unit:"m / mm"}));
  }
  tables.innerHTML=parts.join("");
}
function renderBridge(joints){
  const width=1000, left=28, right=972, ys=[42,70,98], labels=["BW","BC","BE"];
  const x=i=>joints.length<=1?width/2:left+(right-left)*i/(joints.length-1);
  let svg=`<svg viewBox="0 0 ${width} 118" role="img" aria-label="${joints.length} joint span layout with BW, BC and BE survey points">`;
  svg+=`<line class="schematic-edge" x1="${left}" y1="24" x2="${right}" y2="24"/>`;
  ys.forEach(y=>svg+=`<line class="schematic-line" x1="${left}" y1="${y}" x2="${right}" y2="${y}"/>`);
  joints.forEach((j,i)=>{
    const xx=x(i);
    svg+=`<text class="joint-label" x="${xx}" y="14" text-anchor="middle">JOINT ${j}</text><line class="schematic-edge" x1="${xx}" y1="24" x2="${xx}" y2="106"/>`;
    ys.forEach((y,k)=>svg+=`<circle class="survey-dot" cx="${xx}" cy="${y}" r="4"/><text class="point-label" x="${xx+6}" y="${y-3}">${j}${labels[k]}</text>`);
  });
  svg+=`<line class="schematic-edge" x1="${left}" y1="106" x2="${right}" y2="106"/></svg>`;
  $("#miniBridge").innerHTML=svg;
}
function verticalAxis(vals,choice){
  if(choice==="auto"){
    const lo=Math.min(-30,...vals),hi=Math.max(38,...vals),pad=Math.max(8,(hi-lo)*.12);
    return {min:Math.floor((lo-pad)/10)*10,max:Math.ceil((hi+pad)/10)*10,ticks:6};
  }
  const requested=Number(choice)||100;
  const peak=Math.max(0,...vals.map(Math.abs));
  const max=peak>requested+1e-7?Math.ceil(peak*1.05/10)*10:requested;
  return {min:-max,max,ticks:10,expanded:max>requested};
}
function renderChart(m){
  const svg=$("#chart"), W=1000,H=330,p={l:58,r:22,t:20,b:42};
  let series=[["Design",m.nDesign,false],["Stage 0 - As Cast",m.n0,false],["Stage 1 - After Stitching",m.n1,false],["Stage 2 - After Stressing",m.n2,false]];
  if(state.revision!=="after")series.push(["Final Alignment - Before Joint Check",m.nFinalBefore,true],["Upon Completion - Before Joint Check",m.nUponBefore,true]);
  if(state.revision!=="before")series.push(["Final Alignment - After Joint Check",m.nFinalAfter,false],["Upon Completion - After Joint Check",m.nUponAfter,false]);
  const vals=series.flatMap(s=>s[1]).filter(v=>v!=null&&Number.isFinite(v));
  const {min,max,ticks,expanded}=verticalAxis(vals,$("#verticalScale").value);
  $("#scaleInfo").textContent=(expanded?"Expanded to fit data: ":"Range: ")+min+" to +"+max+" mm";
  const chainageAxis=m.xs.length>1&&m.xs.every(Number.isFinite)&&m.xs.at(-1)>m.xs[0]&&m.uponXs.slice(0,m.uponJointCount).every(Number.isFinite);
  const allXs=chainageAxis?[...m.xs,...m.finalXs,...m.uponXs].filter(v=>v!=null):[];
  const xMin=Math.min(...allXs),xMax=Math.max(...allXs);
  const x=(i,coords=m.xs)=>p.l+(W-p.l-p.r)*(chainageAxis?(coords[i]-xMin)/(xMax-xMin):(m.joints.length<=1?0:i/(m.joints.length-1))), y=v=>p.t+(H-p.t-p.b)*(max-v)/(max-min);
  let html="";
  for(let i=0;i<=ticks;i++){const v=min+(max-min)*i/ticks,yy=y(v);html+=`<line class="${v===0?'axis':'gridline'}" x1="${p.l}" y1="${yy}" x2="${W-p.r}" y2="${yy}"/><text class="axis-text" x="${p.l-8}" y="${yy+4}" text-anchor="end">${mm(v)}</text>`;}
  html+=`<line class="axis" x1="${p.l}" y1="${p.t}" x2="${p.l}" y2="${H-p.b}"/><line class="axis" x1="${p.l}" y1="${H-p.b}" x2="${W-p.r}" y2="${H-p.b}"/>`;
  m.joints.forEach((j,i)=>html+=`<text class="axis-text" x="${x(i)}" y="${H-p.b+20}" text-anchor="middle">${chainageAxis?chainageText(m.xs[i]):j}</text>`);
  html+=`<text class="axis-text" x="${W/2}" y="${H-5}" text-anchor="middle">${chainageAxis?'Project Chainage (m)':'Joint No.'}</text><text class="axis-text" transform="translate(14 ${H/2}) rotate(-90)" text-anchor="middle">Normalized value (mm)</text>`;
  series.forEach(([name,data,dashed])=>{
    const coords=name.startsWith('Final Alignment')?m.finalXs:name.startsWith('Upon Completion')?m.uponXs:m.xs;
    let segment=[];
    const flush=()=>{if(segment.length>1)html+=`<polyline class="series-line" stroke="${COLORS[name]}" ${dashed?'stroke-dasharray="9 6"':''} points="${segment.join(" ")}"/>`;segment=[];};
    data.forEach((v,i)=>{if(v==null||chainageAxis&&coords[i]==null){flush();return;}segment.push(`${x(i,coords)},${y(v)}`);html+=`<circle class="series-dot" fill="${COLORS[name]}" cx="${x(i,coords)}" cy="${y(v)}" r="3.3"/>`;});flush();
  });
  svg.innerHTML=html;
  $("#legend").innerHTML=series.map(([name,,dashed])=>`<span><i class="${dashed?'dashed':''}" style="border-color:${COLORS[name]}"></i>${reportLabel(name)}</span>`).join("");
}
function render(){
  const m=buildModel(state.data), [a,b]=state.span.replace("P","").split("-");
  document.querySelectorAll('[data-stressing-note]').forEach(p=>p.classList.toggle('hidden',m.isCis));
  $('#stage3Note').textContent=m.isCis?'CIS span: Before/After Stressing retain the original 11 sections. Final Alignment and Upon use 9 common target sections. Final BW/BE elevations are interpolated from paired As-built/Design cross-sections; BC uses direct observations. The comparison graph uses project chainage to align the different section layouts.':'Stage 3: Erected span is supported on permanent bearings and UGP is already cast. The actual elevations are presented.';
  $("#pierFrom").textContent=`P-${a}`;$("#pierTo").textContent=`P-${b}`;
  renderTables(m);renderBridge(m.joints);
  const chartSection=$("#chartSection");chartSection.classList.toggle("hidden",state.view!=="comparison");
  if(state.view==="comparison")renderChart(m);
  const profiles=$("#profileCharts");
  profiles.classList.toggle("hidden",state.view!=="profile");
  $("#report").classList.toggle("profile-view",state.view==="profile");
  if(state.view==="profile")profiles.innerHTML=renderProfiles(m,state.span,state.revision,state.point);
  document.querySelectorAll("[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view===state.view));
  document.querySelectorAll("[data-revision]").forEach(b=>b.classList.toggle("active",b.dataset.revision===state.revision));
  const available=[m.finalAfterAvailable,m.uponAfterAvailable,m.finalBeforeAvailable,m.uponBeforeAvailable].filter(Boolean).length;
  const missing=[];if(!m.finalBeforeAvailable)missing.push("Final Before");if(!m.uponBeforeAvailable)missing.push("Upon Before");
  statusBox.className=`status ${missing.length?"warning":"ok"}`;
  statusBox.textContent=`Live data · ${state.point} · ${available}/4 Joint Check datasets available · ${missing.length?"pending: "+missing.join(", "):"all revisions available"} · updated ${state.loadedAt.toLocaleString()}`;
  const issues=Object.entries(state.data).filter(([k,v])=>k.endsWith('Error')&&v).map(([k,v])=>`${k.slice(0,-5)}: ${v}`);
  if(m.xs.filter(v=>v!=null).length<2)issues.push(m.zDesign.some(v=>v!=null)?'Project chainage reference unavailable. Relative values use actual design coordinates; absolute chainage is left blank.':'Design coordinates unavailable: normalized stage values cannot be calculated. Survey records have not been deleted.');
  errorPanel.textContent=issues.join(' · ');errorPanel.classList.toggle('hidden',!issues.length);
}
function printFileName(){
  const work={
    final:"Final-Alignment",
    upon:"Upon-Completion-of-Parapet-Works",
    comparison:"Comparison-and-Graph",profile:"Profile-Layout-4"
  }[state.view] || "Camber-Deflection";
  const revision={before:"Original",after:"Current",both:"Original-and-Current"}[state.revision];
  return `${state.span}_${work}_${state.point}_${revision}`;
}
function printReport(){
  const originalTitle=document.title;
  document.title=printFileName();
  window.addEventListener("afterprint",()=>{document.title=originalTitle;},{once:true});
  window.print();
}
let refreshSequence=0;
async function refresh(){
  const request=++refreshSequence,span=state.span;
  errorPanel.classList.add("hidden");statusBox.className="status loading";statusBox.textContent="Loading live data from Google Sheet...";
  tables.innerHTML='';
  $("#profileCharts").innerHTML="";
  try{const data=await loadSpanData(span);if(request!==refreshSequence||span!==state.span)return;state.data=data;state.loadedAt=new Date();render();}
  catch(err){if(request!==refreshSequence)return;statusBox.className="status warning";statusBox.textContent="Data could not be refreshed.";errorPanel.textContent=err.message;errorPanel.classList.remove("hidden");}
}
async function init(){
  const reportDate=new Date();
  $("#dateField").textContent=`${reportDate.toLocaleDateString("en-US",{month:"long"})} ${reportDate.getDate()} ${reportDate.getFullYear()}`;
  $("#printBtn").addEventListener("click",printReport);$("#refreshBtn").addEventListener("click",refresh);
  $("#spanSelect").addEventListener("change",e=>{state.span=e.target.value;refresh();});
  const scale=$("#verticalScale");
  try{
    const saved=localStorage.getItem("camber.verticalScale");
    if(Array.from(scale.options).some(o=>o.value===saved))scale.value=saved;
  }catch{}
  scale.addEventListener("change",()=>{
    try{localStorage.setItem("camber.verticalScale",scale.value);}catch{}
    if(state.data&&state.view==="comparison")renderChart(buildModel(state.data));
  });
  document.querySelectorAll("[data-point]").forEach(btn=>btn.addEventListener("click",()=>{
    document.querySelectorAll("[data-point]").forEach(b=>b.classList.toggle("active",b===btn));state.point=btn.dataset.point;render();
  }));
  document.querySelectorAll("[data-view]").forEach(btn=>btn.addEventListener("click",()=>{state.view=btn.dataset.view;render();}));
  document.querySelectorAll("[data-revision]").forEach(btn=>btn.addEventListener("click",()=>{state.revision=btn.dataset.revision;render();}));
  try{await loadSpans();await refresh();}catch(err){statusBox.className="status warning";statusBox.textContent="Unable to load the span list.";errorPanel.textContent=err.message;errorPanel.classList.remove("hidden");}
}
if(!document.body.hasAttribute('data-monitor'))init();

