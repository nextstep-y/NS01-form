const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const c={document:{querySelector:()=>({}),body:{hasAttribute:()=>true}}};
vm.createContext(c);
for(const name of ['profile-data','profile-details','profile','app'])
  vm.runInContext(fs.readFileSync(__dirname+'/'+name+'.js','utf8'),c);
const m={joints:[1,2,3,4,5,6,7],xs:[0,1,2,3,4,5,6],zDesign:Array(7).fill(100),
  stage4Design:Array(7).fill(100),zAs:Array(7).fill(100),zFinalBefore:[],zFinalAfter:[],
  zUponBefore:[null,100,100.012,null,100.016,100,null],zUponAfter:[null,100,100.021,null,100.019,100,null]};
m.uponXs=m.xs.slice();
const v=c.profileUpon(m,'before');
assert(v.deflection.every(x=>x===null));
assert(v.elevation.every(x=>x===null));
assert.equal(v.upon[2],100.012);
assert(!c.renderProfiles(m,'P905-906','before','BC').includes('UPON − AS CAST'));
for(const z of [m.zUponBefore,m.zUponAfter])z[0]=z[6]=100;
assert(Math.abs(c.profileUpon(m,'before').deflection[2]-12)<1e-6);
assert.equal(v.elevation[3],null);
assert.equal(v.elevation[0],null);
const render=key=>c.renderProfiles(m,'P905-906',key,'BC');
assert(render('before').includes('100.012'));
assert(!render('before').includes('100.021'));
assert(render('after').includes('100.021'));
assert.equal(render('both').match(/UPON − AS CAST/g).length,2);
assert(!render('both').includes('NaN'));
m.hasUponLayout=true;m.uponJointCount=4;m.uponXs=[0,2,4,6];m.zAs=[];
assert(render('after').includes('100.021'));
assert(!render('after').includes('UPON − AS CAST'));
assert(!render('after').includes('UPON − DESIGN'));
m.zUponAfter[3]=100;
assert(render('after').includes('UPON − DESIGN'));

// Unequal spacing and non-linear Design. Each stage must use its own ends.
const p={joints:[1,2,3],xs:[100,102,110],zDesign:[100,100.2,100.5],zAs:[99.95,100.15,100.45]};
const final=[100.010,100.244,100.530];
const profile=()=>c.profileValues(p,'P905-906',final);
assert(Math.abs(profile().survey[1]-.030)<1e-9);
assert(Math.abs(profile().actual[1]-30)<1e-9);
p.zAs=[];
assert(Math.abs(profile().survey[1]-.030)<1e-9);
assert(profile().actual.every(v=>v===null));
assert(c.designProfile(final,p.zDesign,[1,2,1]).every(v=>v===null));
assert(c.designProfile([null,100.244,100.53],p.zDesign,p.xs).every(v=>v===null));
