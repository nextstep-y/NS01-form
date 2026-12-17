// Profile table elevations are in metres; deflection is in millimetres.
function profileValues(m,span,final){
  const n=m.joints.length, pier=span.slice(1).split('-')[0];
  const curve=profileCurves[profileTypes[pier]];
  const calc=curve?.length===n ? curve : null;
  const series=z=>designProfile(m.joints.map((_,i)=>z[i]),m.zDesign,m.relativeXs||m.xs,n);
  const asCast=series(m.zAs), finalSurvey=series(final);
  const metres=v=>v==null?null:v/1000;
  return {cast:asCast.map(metres),survey:finalSurvey.map(metres),calc,actual:diff(finalSurvey,asCast)};
}
function profileUpon(m,key){
  const z=key==='before'?m.zUponBefore:m.zUponAfter;
  const upon=m.joints.map((_,i)=>Number.isFinite(z?.[i])?z[i]:null);
  const xs=m.uponRelativeXs||m.uponXs;
  const offsets=designProfile(upon,m.stage4Design,xs,upon.length);
  const cast=designProfile(m.joints.map((_,i)=>m.zAs[i]),m.stage4Design,xs,upon.length);
  return {upon,elevation:offsets.map(v=>v==null?null:v/1000),deflection:diff(offsets,cast)};
}
function profileSvg(title,lines,n,height,xs){
  const W=2200,top=58,bottom=height-63,step=(W-44)/n;
  const values=lines.flatMap(l=>l[2]||[]).filter(Number.isFinite);
  const lo=Math.min(0,...values),hi=Math.max(0,...values);
  const raw=(hi-lo||1)/6,base=10**Math.floor(Math.log10(raw));
  const tick=[1,2,2.5,5,10].find(v=>v*base>=raw)*base;
  const low=Math.floor(lo/tick+1e-9),high=hi===lo?1:Math.ceil(hi/tick-1e-9);
  const y=v=>top+(bottom-top)*(high-v/tick)/(high-low);
  let svg='<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 '+W+' '+height+'" role="img" aria-label="'+title+'" style="display:block;margin:10px 0;break-inside:avoid;font-family:Calibri,Arial,sans-serif"><rect width="100%" height="100%" fill="white" stroke="#bfbfbf" stroke-width="2"/>';
  const label=(x,y,t,size,bold=false)=>'<text x="'+x+'" y="'+y+'" fill="#595959" font-size="'+size+'" font-weight="'+(bold?700:400)+'" text-anchor="middle">'+t+'</text>';
  svg+=label(W/2,40,title,37);
  for(let i=low;i<=high;i++)svg+='<path d="M22 '+y(i*tick)+' H2178" stroke="#d9d9d9" stroke-width="1.2"/>';
  const length=xs[n-1]-xs[0];
  const scaled=length>0&&xs.slice(0,n).every(Number.isFinite);
  const x=i=>22+step/2+step*(scaled?(n-1)*(xs[i]-xs[0])/length:i);
  for(let i=0;i<n;i++)svg+=label(x(i),y(0)+20,i+1,15);
  const dot=(a,b,r)=>'<circle cx="'+a+'" cy="'+b+'" r="'+r+'" fill="black"/>';
  lines.forEach(([name,color,data],k)=>{
    if(!data?.some(Number.isFinite))return;
    let path='',dots='';
    data.forEach((v,i)=>{
      if(!Number.isFinite(v))return;
      const a=x(i),b=y(v);
      if(!Number.isFinite(data[i-1]))path+='M'+a+' '+b;
      else if(!k)path+=' L'+a+' '+b;
      else{
        const prev=y(data[i-1]),left=Number.isFinite(data[i-2])?y(data[i-2]):prev;
        const right=Number.isFinite(data[i+1])?y(data[i+1]):b;
        const dx=x(i)-x(i-1);
        path+=' C'+(a-dx*2/3)+' '+(prev+(b-left)/6)+' '+(a-dx/3)+' '+(b-(right-prev)/6)+' '+a+' '+b;
      }
      if(k===0||k===3||i!==16)dots+=dot(a,b,k?3.4:4.7);
    });
    const lx=W/2+(k-(lines.length-1)/2)*320-92,ly=height-23;
    svg+='<path d="'+path+' M'+lx+' '+ly+' h46" fill="none" stroke="'+color+'" stroke-width="3" stroke-linejoin="round"/>'+dots+dot(lx+23,ly,4)+label(lx+55+name.length*5.8,ly+7,name,21,true);
  });
  return svg+'</svg>';
}
function renderProfiles(m,span,revision,point){
  // A dedicated SDL design may have sections different from the original casting layout.
  if(m.hasUponLayout){
    const n=m.uponJointCount;
    const align=arr=>m.uponXs.slice(0,n).map(x=>{
      const i=m.xs.findIndex(t=>Number.isFinite(t)&&Number.isFinite(x)&&Math.abs(t-x)<0.001);
      return i<0?null:arr[i];
    });
    m={...m,joints:Array.from({length:n},(_,i)=>i+1),zDesign:m.stage4Design.slice(0,n),
      relativeXs:m.uponRelativeXs||m.uponXs,
      zAs:align(m.zAs),zFinalBefore:m.finalUsesUpon?m.zFinalBefore:align(m.zFinalBefore),
      zFinalAfter:m.finalUsesUpon?m.zFinalAfter:align(m.zFinalAfter),finalUsesUpon:false};
  }
  const choices=revision==='both'?['before','after']:[revision];
  return choices.map(key=>{
    const n=m.joints.length;
    const {cast,survey,calc,actual}=profileValues(m,span,key==='before'?m.zFinalBefore:m.zFinalAfter);
    const {upon,elevation,deflection}=profileUpon(m,key);
    const design=['DESIGN','#00B050',Array(n).fill(0)];
    const missing=[];
    if(!cast.some(Number.isFinite))missing.push('As Cast or Design reference missing');
    if(!survey.some(Number.isFinite))missing.push(m.finalUsesUpon?'Different joint layouts':'Final Survey or endpoint reference missing');
    if(upon.some(Number.isFinite)&&!elevation.some(Number.isFinite))missing.push('Upon: raw levels only — check both end joints, Design and distances');
    if(!calc)missing.push('No matching calculation for this span type');
    return '<div class="pf-page">'+(choices.length>1?'<strong>'+(key==='before'?'Original':'Current')+'</strong>':'')+
      profileReport(m,span,key,point,{cast,survey,calc,actual,upon})+
      profileSvg('ELEVATION CURVE',[design,['AS CAST','#FFC000',cast],['FINAL SURVEY','#FF0000',survey],['UPON − DESIGN','#7030a0',elevation]],n,290,m.relativeXs||m.xs)+
      profileSvg('CAMBER/DEFLECTION CURVE',[design,['CALCULATION','#0000FF',calc],['ACTUAL','#FF6699',actual],['UPON − AS CAST','#7030a0',deflection]],n,284,m.relativeXs||m.xs)+
      (missing.length?'<small>'+missing.join(' · ')+'</small>':'')+
      '<div class="pf-notes">Note 1) B and C are normalized to Design using each stage’s own end offsets and actual distances. D is the raw Upon level. Curves require both end joints; see Stage 3/4 for raw differences.<br>Note 2) Calculation reference: NSCR-ITD-N03-ZWD-TDC-ST-000020 (100 days).<br>Note 3) Calculated deflection includes self-weight, prestress and creep, before SDL.</div></div>';
  }).join('');
}
