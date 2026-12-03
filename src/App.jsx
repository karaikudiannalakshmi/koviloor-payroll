import { useState, useMemo, useEffect, useRef, Component } from "react";
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "firebase/auth";
import { getDatabase, ref, get, set } from "firebase/database";

// ── Firebase config ───────────────────────────────────────────────
const firebaseConfig = {
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain:        "koviloor-madalayam-payroll.firebaseapp.com",
  databaseURL:       "https://koviloor-madalayam-payroll-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId:         "koviloor-madalayam-payroll",
  storageBucket:     "koviloor-madalayam-payroll.firebasestorage.app",
  appId:             import.meta.env.VITE_FIREBASE_APP_ID,
};
const firebaseApp = initializeApp(firebaseConfig);
const fbAuth = getAuth(firebaseApp);
const fbDb   = getDatabase(firebaseApp);

// ── Firebase SDK read/write (replaces REST API) ───────────────────
const fbGet = async () => {
  try {
    const snap = await get(ref(fbDb, "/"));
    return snap.exists() ? snap.val() : null;
  } catch(e) { console.error("FB read:", e); return null; }
};
const fbSet = async (val) => {
  try {
    await set(ref(fbDb, "/"), val);
  } catch(e) { console.error("FB write:", e); }
};

// ── Auth ──────────────────────────────────────────────────────────
const ROLE_MAP = {
  "koviloormadalayam@gmail.com": "operator",
  "slnaiyar@gmail.com":          "admin",
};
const getSess = ()=>{ try{return localStorage.getItem("kv_sess")||null;}catch{return null;} };
const setSess = r=>{ try{r?localStorage.setItem("kv_sess",r):localStorage.removeItem("kv_sess");}catch{} };

// ── Helpers ───────────────────────────────────────────────────────
const MONTHS=["","Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const dim=(y,m)=>new Date(y,m,0).getDate();
const dow=(y,m,d)=>new Date(y,m-1,d).getDay();
const DOW=["Su","Mo","Tu","We","Th","Fr","Sa"];
const r2=n=>Math.round(n*100)/100;
const r5=n=>Math.ceil(n/5)*5;
const fi=n=>Math.abs(Math.round(n*100)/100).toLocaleString("en-IN",{minimumFractionDigits:0,maximumFractionDigits:2});
const fv=v=>parseFloat(v||0)||0;

// ── Statutory rules (PF / ESI) ────────────────────────────────────
const PF_RATE=0.12;          // employee PF share
const ESI_RATE=0.0075;       // employee ESI share
const ESI_ER_RATE=0.0325;    // employer ESI share
// Salary = 70% Basic + 30% HRA. PF and ESI are calculated on the 70% Basic only.
// Rules change by month so that old months are never recalculated:
//   up to Oct 2026 : 70% Basic, NO PF ceiling, NO ESI salary limit   (as originally filed)
//   from Nov 2026  : 70% Basic, PF wage ceiling Rs 25,000, ESI only if salary <= Rs 21,000
const NEW_RULES_FROM={y:2026,m:11};
const rulesFor=(y,m)=>(y*12+m>=NEW_RULES_FROM.y*12+NEW_RULES_FROM.m)
  ?{basicPct:0.70,pfCap:25000,esiLimit:21000}
  :{basicPct:0.70,pfCap:Infinity,esiLimit:Infinity};
const pfWageOf=(sal,R)=>Math.min(r2(sal*R.basicPct),R.pfCap);
const esiSalaryOf=(emp,baseSal)=>emp.daily?baseSal:fv(emp.rate);   // monthly/fixed staff: contract salary decides eligibility
const esiOkOf=(emp,baseSal,R)=>esiSalaryOf(emp,baseSal)<=R.esiLimit;

// ── Styles ────────────────────────────────────────────────────────
const T={maroon:"#6b1a1a",maroonD:"#4a0e0e",maroonL:"#8b2a2a",saffron:"#d4780a",saffronL:"#f0a030",saffronPale:"#fdf3e3",goldL:"#e8c06a",cream:"#fef9f0",border:"#e8d5b0",muted:"#8a7060",text:"#2d1a0e",bg:"#f5efe3",success:"#1a6b3a",danger:"#8b1a1a",white:"#ffffff",blue:"#1a3d6b",blueL:"#dde8ff",green:"#1a5a3a",greenL:"#ddf5e8"};
const thS={background:T.maroon,color:"white",padding:"7px 10px",fontSize:11,fontWeight:700,textAlign:"center",whiteSpace:"nowrap"};
const tdS={padding:"6px 10px",fontSize:13,borderBottom:`1px solid ${T.border}`,textAlign:"right",color:T.text};
const tdL={padding:"6px 10px",fontSize:13,borderBottom:`1px solid ${T.border}`,textAlign:"left",color:T.text};
const inp=(w)=>({padding:"6px 10px",border:`1px solid ${T.border}`,borderRadius:6,fontSize:13,outline:"none",color:T.text,background:T.white,width:w||"100%",boxSizing:"border-box",fontFamily:"inherit"});
const card={background:T.white,borderRadius:12,boxShadow:"0 2px 12px rgba(107,26,26,0.08)",marginBottom:16,overflow:"hidden"};
const sec={padding:"12px 18px",background:T.maroon,color:"white",fontSize:14,fontWeight:700,display:"flex",alignItems:"center",justifyContent:"space-between"};
const btn=(bg,fg="#fff",sm)=>({padding:sm?"5px 10px":"7px 15px",borderRadius:6,border:"none",cursor:"pointer",fontSize:sm?11:12,fontWeight:700,background:bg,color:fg,fontFamily:"inherit"});

// ── Default Data ──────────────────────────────────────────────────
const D0={
  year:new Date().getFullYear(), month:new Date().getMonth()+1,
  depts:[], emps:[], att:{},ot:{},adv:{},loan:{},pf:{},esi:{},dbAcc:"",nid:1,ndid:1,
};

// ── Error Boundary ────────────────────────────────────────────────
class EB extends Component {
  constructor(p){super(p);this.state={err:null};}
  static getDerivedStateFromError(e){return{err:e?.message||"Error"};}
  render(){
    if(this.state.err)return(
      <div style={{padding:32,fontFamily:"Georgia,serif",background:"#fdf3e3",minHeight:"100vh",color:"#6b1a1a"}}>
        <div style={{fontSize:40}}>🛕</div>
        <div style={{fontWeight:700,fontSize:18,margin:"8px 0"}}>Koviloor Madalayam</div>
        <div style={{background:"#fde8e8",border:"2px solid #8b1a1a",borderRadius:8,padding:16,fontSize:13,marginBottom:16}}><b>Error:</b> {this.state.err}</div>
        <button onClick={()=>{localStorage.clear();window.location.reload();}} style={{padding:"10px 20px",background:"#6b1a1a",color:"white",border:"none",borderRadius:6,fontSize:14,cursor:"pointer",fontWeight:700}}>🔄 Reload</button>
      </div>
    );
    return this.props.children;
  }
}

// ══════════════════════════════════════════════════════════════════
// MAIN APP
// ══════════════════════════════════════════════════════════════════
export default function App(){return <EB><Main/></EB>;}

function Main(){
  const [role,setRole]=useState(null);
  const [authReady,setAuthReady]=useState(false);
  const [tab,setTab]=useState("att");
  const [deptId,setDeptId]=useState(null);
  const [d,setD]=useState(D0);
  const [loading,setLoading]=useState(true);
  const [toast,setToast]=useState("");
  const importRef=useRef();

  const showToast=m=>{setToast(m);setTimeout(()=>setToast(""),3000);};

  const isMonthEnd = ()=>{ const today=new Date(); return today.getFullYear()===year && today.getMonth()+1===month && today.getDate()>=28; };

  const lastWrite=useRef(0);

  useEffect(()=>{
    return onAuthStateChanged(fbAuth, (firebaseUser) => {
      if (firebaseUser) {
        const email = firebaseUser.email?.toLowerCase() || "";
        const assignedRole = ROLE_MAP[email] || "operator";
        setSess(assignedRole);
        setRole(assignedRole);
      } else {
        setSess(null);
        setRole(null);
      }
      setAuthReady(true);
    });
  },[]);

  const handleLogin = async (email, password) => {
    await signInWithEmailAndPassword(fbAuth, email.trim().toLowerCase(), password);
  };
  const handleLogout = async () => {
    try { await signOut(fbAuth); } catch(e) { console.error("SignOut:",e); }
    setSess(null); setRole(null);
  };

  useEffect(()=>{
    if(!authReady || !role) return;
    fbGet().then(val=>{
      if(val && typeof val==="object"){
        const migrated = {...val};
        const y = val.year || 2026;
        const m = val.month || 3;
        const mk = `${y}_${m}`;
        let needsSave = false;
        if(val.emps && !val[`emps_${mk}`]) { migrated[`emps_${mk}`]=val.emps; needsSave=true; }
        if(val.att  && Object.keys(val.att).length>0  && !val[`att_${mk}`]) { migrated[`att_${mk}`]=val.att;   delete migrated.att;  needsSave=true; }
        if(val.ot   && Object.keys(val.ot).length>0   && !val[`ot_${mk}`])  { migrated[`ot_${mk}`]=val.ot;    delete migrated.ot;   needsSave=true; }
        if(val.adv  && Object.keys(val.adv).length>0  && !val[`adv_${mk}`]) { migrated[`adv_${mk}`]=val.adv;  delete migrated.adv;  needsSave=true; }
        if(val.loan && Object.keys(val.loan).length>0 && !val[`loan_${mk}`]){ migrated[`loan_${mk}`]=val.loan; delete migrated.loan; needsSave=true; }
        if(val.pf   && Object.keys(val.pf).length>0   && !val[`pf_${mk}`])  { migrated[`pf_${mk}`]=val.pf;   delete migrated.pf;   needsSave=true; }
        if(val.esi  && Object.keys(val.esi).length>0  && !val[`esi_${mk}`]) { migrated[`esi_${mk}`]=val.esi;  delete migrated.esi;  needsSave=true; }
        setD({...D0,...migrated});
        if(needsSave) fbSet(migrated);
      }
      setLoading(false);
    });
  },[authReady, role]);

  useEffect(()=>{
    if(!authReady || !role) return;
    const t=setInterval(()=>{
      if(Date.now()-lastWrite.current < 3000) return;
      fbGet().then(val=>{
        if(val && typeof val==="object") setD({...D0,...val});
      });
    },2000);
    return ()=>clearInterval(t);
  },[authReady, role]);

  const write=(patchOrFn)=>{
    setD(prev=>{
      const next=typeof patchOrFn==='function'?patchOrFn(prev):{...prev,...patchOrFn};
      lastWrite.current=Date.now();
      fbSet(next);
      return next;
    });
  };

  const {year,month,depts,emps,dbAcc,nid,ndid}=d;
  const activeDept=deptId||(depts[0]?.id||null);
  const nd=dim(year,month);
  const days=Array.from({length:nd},(_,i)=>i+1);
  const mkey=`${year}_${month}`;

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(()=>{
    if(emps && emps.length>0 && !d[`emps_${mkey}`]){
      write({[`emps_${mkey}`]:emps});
    }
  },[mkey]);

  const monthEmps = d[`emps_${mkey}`] || emps;

  const [showCF,setShowCF]=useState(false);

  const carryForward=()=>{
    const nm=month===12?1:month+1;
    const ny=month===12?year+1:year;
    const nmkey=`${ny}_${nm}`;

    const empsNext=emps;
    
    const lnBalCF=e=>{
      const ln=(d[`loan_${mkey}`]||{})[e.id]||{};
      const total=r2(fv(ln.ob)+fv(ln.given));
      return r2(total-Math.min(fv(ln.emi),total));
    };
    const loanCurr=d[`loan_${mkey}`]||{};
    const nlNext={};
    monthEmps.forEach(e=>{
      const ln=loanCurr[e.id]||{};
      const bal=lnBalCF(e);
      const emi=r2(fv(ln.emi));
      if(bal>0||emi>0){
        if(bal>0){
          nlNext[e.id]={ob:bal,given:"",emi:emi||""};
        } else if(emi>0){
          nlNext[e.id]={ob:0,given:"",emi:""};
        }
      }
    });

    const pfCurr=d[`pf_${mkey}`]||{};
    const esiCurr=d[`esi_${mkey}`]||{};
    const pfNext={};const esiNext={};
    monthEmps.forEach(e=>{
      if(pfCurr[e.id]) pfNext[e.id]=pfCurr[e.id];
      if(esiCurr[e.id]) esiNext[e.id]=esiCurr[e.id];
    });

    const cfPayload={
      [`loan_${nmkey}`]:nlNext,
      [`pf_${nmkey}`]:pfNext,
      [`esi_${nmkey}`]:esiNext,
    };
    if(!d[`emps_${nmkey}`]) cfPayload[`emps_${nmkey}`]=monthEmps;

    write(cfPayload);
    setShowCF(false);
    showToast(`✅ All data carried forward to ${MONTHS[nm]} ${ny}`);
  };

  const mattObj=d[`att_${mkey}`]||{};
  const motObj=d[`ot_${mkey}`]||{};
  const adv=d[`adv_${mkey}`]||{};
  const loan=d[`loan_${mkey}`]||{};
  const pf=d[`pf_${mkey}`]||{};
  const esi=d[`esi_${mkey}`]||{};
  const ga=(eid,day)=>{const v=mattObj[`${eid}_${day}`];return v===undefined?null:v;};
  const sa=(eid,day,v)=>write(prev=>({...prev,[`att_${mkey}`]:{...(prev[`att_${mkey}`]||{}),[`${eid}_${day}`]:v}}));
  const got=(eid,day)=>motObj[`${eid}_${day}`]??"";
  const sot=(eid,day,v)=>write(prev=>({...prev,[`ot_${mkey}`]:{...(prev[`ot_${mkey}`]||{}),[`${eid}_${day}`]:v}}));

  const settle=useMemo(()=>monthEmps.map(emp=>{
    const isFixed=!!emp.fixed;
    const isDaily=!!emp.daily;
    const dr=isDaily?emp.rate:emp.rate/24;
    let dw2=0;
    days.forEach(day=>{const v=ga(emp.id,day);if(v!==null&&v!==undefined)dw2+=fv(v);});
    const otH=days.reduce((s,day)=>{const h=fv(got(emp.id,day));return s+(isNaN(h)?0:h);},0);
    const baseSal=isFixed?r2(emp.rate):r2(dr*dw2);
    const otPay=isFixed?0:r2(otH*(dr/8));
    const gross=r2(baseSal+otPay);
    const advEntries=Array.isArray(adv[emp.id])?adv[emp.id]:[];
    const advAmt=r2(advEntries.reduce((s,x)=>s+fv(x.amount),0));   // advance = full amount deducted this month, never carried forward
    const ln=loan[emp.id]||{};
    const lnOB=r2(fv(ln.ob)),lnGiven=r2(fv(ln.given));
    const lnEmi=r2(fv(ln.emi));
    const lnTotal=r2(lnOB+lnGiven);
    const lnDed=r2(Math.min(lnEmi,lnTotal));
    const lnBal=r2(lnTotal-lnDed);
    const R = rulesFor(year,month);
    const pfWage = emp.pfEsi ? pfWageOf(baseSal,R) : 0;
    const esiOk  = emp.pfEsi ? esiOkOf(emp,baseSal,R) : true;
    const pfAmt  = emp.pfEsi ? r2(pfWage * PF_RATE) : r2(fv(pf[emp.id]));
    const esiAmt = emp.pfEsi ? (esiOk ? r2(r2(baseSal * R.basicPct) * ESI_RATE) : 0) : r2(fv(esi[emp.id]));
    const basicPart=r2(baseSal*R.basicPct), hraPart=r2(baseSal-basicPart);
    const rentAmt=r2(fv(emp.rent));
    const totalDed=r2(advAmt+lnDed+pfAmt+esiAmt+rentAmt);
    return {emp,daysWorked:r2(dw2),otHours:r2(otH),baseSal,otPay,gross,basicPart,hraPart,advAmt,lnOB,lnGiven,lnEmi,lnDed,lnBal,pfWage,esiOk,pfAmt,esiAmt,rentAmt,totalDed,net:r5(gross-totalDed)};
  }),[monthEmps,d,adv,loan,pf,esi,nd,year,month]);

  const exportData=()=>{
    const b=new Blob([JSON.stringify(d,null,2)],{type:"application/json"});
    const a=document.createElement("a");a.href=URL.createObjectURL(b);
    a.download=`Koviloor_${MONTHS[month]}_${year}.json`;a.click();
    showToast("✅ Exported");
  };
  const importData=e=>{
    const f=e.target.files[0];if(!f)return;
    const r=new FileReader();
    r.onload=ev=>{try{const imp=JSON.parse(ev.target.result);write(imp);showToast("✅ Imported");}catch{showToast("❌ Invalid file");}};
    r.readAsText(f);e.target.value="";
  };

  const ALL_TABS=[{id:"att",icon:"📅",label:"Attendance"},{id:"salary",icon:"💰",label:"Salary"},{id:"adv",icon:"💳",label:"Advance"},{id:"ded",icon:"📋",label:"Loans (EMI)"},{id:"pfesi",icon:"🏛",label:"PF & ESI"},{id:"rice",icon:"🍚",label:"Rice"},{id:"payslip",icon:"🧾",label:"Payslips"},{id:"bank",icon:"🏦",label:"Bank Upload"},{id:"emps",icon:"👥",label:"Employees"},{id:"depts",icon:"🏛️",label:"Departments"}];
  const TABS=role==="admin"?ALL_TABS:ALL_TABS.filter(t=>t.id==="att");
  const safeTab=TABS.find(t=>t.id===tab)?tab:"att";

  return(
    <div style={{fontFamily:"Georgia,serif",background:T.bg,minHeight:"100vh",fontSize:14}}>
      {loading&&<div style={{position:"fixed",inset:0,background:"rgba(74,14,14,0.75)",zIndex:9999,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:12}}>
        <div style={{fontSize:48}}>🛕</div>
        <div style={{color:"white",fontSize:16,fontWeight:700}}>Koviloor Madalayam</div>
        <div style={{color:"rgba(255,255,255,0.7)",fontSize:12,fontFamily:"sans-serif"}}>Loading from cloud…</div>
      </div>}
      {isMonthEnd()&&<div style={{background:"#7b3f00",color:"white",padding:"8px 20px",textAlign:"center",fontSize:12,fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center",gap:10}}>
        ⚠️ Month ending soon! Please export your data before changing to next month.
        <button onClick={exportData} style={{background:"#fbd38d",color:"#7b3f00",border:"none",borderRadius:5,padding:"3px 12px",fontWeight:800,cursor:"pointer",fontSize:12}}>⬇ Export Now</button>
      </div>}
      {toast&&<div style={{position:"fixed",top:16,left:"50%",transform:"translateX(-50%)",background:toast.startsWith("✅")?T.success:T.danger,color:"white",padding:"10px 24px",borderRadius:8,fontWeight:700,fontSize:13,zIndex:9998,pointerEvents:"none"}}>{toast}</div>}
      <input ref={importRef} type="file" accept=".json" onChange={importData} style={{display:"none"}}/>

      {/* Header */}
      <div style={{background:`linear-gradient(135deg,${T.maroonD},${T.maroon},${T.maroonL})`,color:"white",padding:"12px 20px",boxShadow:"0 4px 16px rgba(107,26,26,0.4)"}}>
        <div style={{display:"flex",alignItems:"center",gap:14,flexWrap:"wrap"}}>
          <div style={{fontSize:32}}>🛕</div>
          <div style={{flex:1}}>
            <div style={{fontSize:18,fontWeight:700}}>Koviloor Madalayam</div>
            <div style={{fontSize:10,opacity:0.65,letterSpacing:"0.1em",marginTop:2,fontFamily:"sans-serif"}}>STAFF SALARY MANAGEMENT</div>
          </div>
          <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
            {role==="admin"&&<>
              <select value={month} onChange={e=>write({month:+e.target.value})} style={{padding:"5px 10px",borderRadius:5,border:"none",background:"rgba(255,255,255,0.12)",color:"white",fontSize:13,fontWeight:600,cursor:"pointer"}}>
                {MONTHS.slice(1).map((m,i)=><option key={i} value={i+1} style={{background:T.maroon}}>{m}</option>)}
              </select>
              <input type="number" value={year} onChange={e=>write({year:+e.target.value})} style={{width:68,padding:"5px 8px",borderRadius:5,border:"none",background:"rgba(255,255,255,0.12)",color:"white",fontSize:13,textAlign:"center"}}/>
              <div style={{width:1,height:22,background:"rgba(255,255,255,0.2)"}}/>
              <button onClick={exportData} style={{...btn("rgba(212,120,10,0.4)",T.saffronL,true),border:"1px solid rgba(212,120,10,0.5)"}}>⬇ Export</button>
              <button onClick={()=>importRef.current.click()} style={{...btn("rgba(255,255,255,0.1)","rgba(255,255,255,0.8)",true),border:"1px solid rgba(255,255,255,0.2)"}}>⬆ Import</button>
              <button onClick={()=>setShowCF(true)} style={{...btn("rgba(26,93,0,0.5)","#90ff70",true),border:"1px solid rgba(90,200,50,0.5)",fontWeight:800}}>🔄 Carry Fwd</button>
              <div style={{width:1,height:22,background:"rgba(255,255,255,0.2)"}}/>
            </>}
            <div style={{padding:"4px 10px",borderRadius:6,background:"rgba(255,255,255,0.1)",border:"1px solid rgba(255,255,255,0.2)",fontSize:11,fontWeight:700,color:role==="admin"?T.saffronL:"#a5d8ff",fontFamily:"sans-serif"}}>
              {role==="admin"?"🔐 ADMIN":"👤 OPERATOR"}
            </div>
            <button onClick={handleLogout} style={btn(T.danger,"white",true)}>⏏ Logout</button>
          </div>
        </div>
        <div style={{display:"flex",gap:6,marginTop:10,flexWrap:"wrap",alignItems:"center"}}>
          <span style={{fontSize:10,color:"rgba(255,255,255,0.5)",fontFamily:"sans-serif"}}>DEPT:</span>
          {depts.map(dept=>(
            <button key={dept.id} onClick={()=>setDeptId(dept.id)} style={{padding:"4px 14px",borderRadius:20,border:`2px solid ${activeDept===dept.id?"rgba(255,255,255,0.8)":"rgba(255,255,255,0.2)"}`,background:activeDept===dept.id?"rgba(255,255,255,0.2)":"transparent",color:"white",cursor:"pointer",fontSize:12,fontWeight:activeDept===dept.id?700:400,fontFamily:"sans-serif"}}>
              {dept.name}
            </button>
          ))}
        </div>
      </div>

      {/* Tabs */}
      <div style={{background:T.maroonL,display:"flex",overflowX:"auto",borderBottom:`3px solid ${T.saffron}`}}>
        {TABS.map(t=>(
          <button key={t.id} onClick={()=>setTab(t.id)} style={{padding:"10px 16px",border:"none",cursor:"pointer",whiteSpace:"nowrap",fontSize:13,background:safeTab===t.id?T.cream:"transparent",color:safeTab===t.id?T.maroon:"rgba(255,255,255,0.8)",fontWeight:safeTab===t.id?700:400,borderBottom:safeTab===t.id?`3px solid ${T.saffron}`:"3px solid transparent",display:"flex",alignItems:"center",gap:5,fontFamily:"sans-serif",marginBottom:-3}}>
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div style={{padding:16,maxWidth:1600,margin:"0 auto"}}>
        {safeTab==="att"    &&<AttTab {...{emps:monthEmps,depts,activeDept,days,year,month,ga,sa,got,sot,role,att:mattObj,mkey,write,isOperator:role==="operator"}}/>}
        {safeTab==="salary" &&role==="admin"&&<SalaryTab {...{settle,depts,activeDept,month,year}}/>}
        {safeTab==="adv"    &&role==="admin"&&<AdvanceTab {...{emps:monthEmps,depts,activeDept,adv,month,year,showToast,write}}/>}
        {safeTab==="ded"    &&role==="admin"&&<DedTab {...{emps:monthEmps,depts,activeDept,adv,loan,month,year,showToast,write,d}}/>}
        {safeTab==="pfesi"  &&role==="admin"&&<PFESITab {...{settle,depts,activeDept,month,year,pf,esi,write,d,mkey,emps:monthEmps,showToast}}/>}
        {safeTab==="rice"   &&role==="admin"&&<RiceTab {...{emps:monthEmps,depts,activeDept,days,year,month,ga}}/>}
        {safeTab==="payslip"&&role==="admin"&&<PayslipTab {...{settle,depts,activeDept,month,year}}/>}
        {safeTab==="bank"   &&role==="admin"&&<BankTab {...{settle,depts,activeDept,month,year,dbAcc,write,d}}/>}
        {safeTab==="emps"   &&role==="admin"&&<EmpsTab {...{emps,depts,activeDept,nid,write,d}}/>}
        {safeTab==="depts"  &&role==="admin"&&<DeptsTab {...{depts,emps,ndid,write,d,setDeptId}}/>}
      </div>
      {!authReady && (
        <div style={{position:"fixed",inset:0,zIndex:9999,background:T.maroonD,display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",gap:16}}>
          <div style={{width:36,height:36,border:"3px solid rgba(255,255,255,0.2)",borderTop:`3px solid ${T.saffron}`,borderRadius:"50%",animation:"spin 0.8s linear infinite"}}/>
          <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
        </div>
      )}

      {/* ── Global Carry Forward Dialog ── */}
      {showCF&&(()=>{
        const nm=month===12?1:month+1;
        const ny=month===12?year+1:year;
        return(
        <div style={{position:"fixed",inset:0,background:"rgba(10,40,10,0.75)",zIndex:300,display:"flex",alignItems:"center",justifyContent:"center"}}>
          <div style={{background:T.white,borderRadius:14,padding:30,width:460,maxWidth:"95vw",boxShadow:"0 20px 60px rgba(0,0,0,0.4)"}}>
            <div style={{textAlign:"center",fontSize:40,marginBottom:8}}>🔄</div>
            <div style={{fontWeight:800,fontSize:16,color:T.maroon,textAlign:"center",marginBottom:4}}>
              Carry Forward to {MONTHS[nm]} {ny}
            </div>
            <div style={{fontSize:12,color:T.muted,textAlign:"center",marginBottom:16}}>
              Currently viewing: {MONTHS[month]} {year}
            </div>
            <div style={{fontSize:13,color:"#333",background:"#f0fae8",border:"1px solid #b8e0a0",padding:16,borderRadius:10,lineHeight:2.2,marginBottom:20}}>
              ✅ <b>All Employees</b> — carried to {MONTHS[nm]} {ny}<br/>
              ✅ <b>Loans</b> — closing balance → opening balance · EMI retained<br/>
              ✅ <b>Advances</b> — unrecovered balance → B/F entry<br/>
              ✅ <b>PF &amp; ESI</b> — carried as-is<br/>
              <span style={{color:T.danger,fontWeight:700}}>⚠ Export / download your data before proceeding</span>
            </div>
            <div style={{display:"flex",gap:10,justifyContent:"center"}}>
              <button onClick={()=>setShowCF(false)} style={btn("#e8d5b0",T.text)}>Cancel</button>
              <button onClick={carryForward} style={{...btn("#1a5a00","white"),fontWeight:800,fontSize:14,padding:"10px 28px"}}>
                ✅ Carry Forward → {MONTHS[nm]} {ny}
              </button>
            </div>
          </div>
        </div>
        );
      })()}
      {authReady && !role && <LoginModal onLogin={handleLogin}/>}
    </div>
  );
}

// ── LOGIN ─────────────────────────────────────────────────────────
function LoginModal({onLogin}){
  const [email,setEmail]=useState("");
  const [pass,setPass]=useState("");
  const [err,setErr]=useState("");
  const [showP,setShowP]=useState(false);
  const [loading,setLoading]=useState(false);

  const go=async()=>{
    if(!email.trim()||!pass.trim()){setErr("Enter email and password.");return;}
    setLoading(true); setErr("");
    try {
      await onLogin(email, pass);
    } catch(e) {
      if(e.code==="auth/invalid-credential"||e.code==="auth/wrong-password"||e.code==="auth/user-not-found"){
        setErr("Invalid email or password.");
      } else if(e.code==="auth/too-many-requests"){
        setErr("Too many attempts. Please wait.");
      } else {
        setErr("Sign-in failed. Check your connection.");
      }
      setLoading(false);
    }
  };

  return(
    <div style={{position:"fixed",inset:0,zIndex:9999,background:`linear-gradient(160deg,${T.maroonD},${T.maroon},${T.saffron})`,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
      <div style={{width:"100%",maxWidth:400}}>
        <div style={{textAlign:"center",marginBottom:28}}>
          <div style={{fontSize:56,marginBottom:8}}>🛕</div>
          <div style={{fontSize:22,fontWeight:700,color:"white"}}>Koviloor Madalayam</div>
          <div style={{fontSize:11,color:"rgba(255,255,255,0.55)",letterSpacing:"0.12em",marginTop:4,fontFamily:"sans-serif"}}>STAFF SALARY MANAGEMENT</div>
        </div>
        <div style={{background:"rgba(255,255,255,0.08)",borderRadius:14,padding:24,border:"1px solid rgba(255,255,255,0.15)"}}>
          <div style={{marginBottom:14}}>
            <label style={{display:"block",fontSize:10,color:"rgba(255,255,255,0.55)",fontWeight:700,letterSpacing:"0.08em",marginBottom:5,fontFamily:"sans-serif"}}>EMAIL</label>
            <input type="email" value={email} onChange={e=>{setEmail(e.target.value);setErr("");}} onKeyDown={e=>e.key==="Enter"&&go()} placeholder="you@example.com" disabled={loading} autoComplete="email"
              style={{...inp(),background:"rgba(255,255,255,0.1)",border:"1px solid rgba(255,255,255,0.2)",color:"white",padding:"9px 12px",fontSize:14}}/>
          </div>
          <div style={{marginBottom:20}}>
            <label style={{display:"block",fontSize:10,color:"rgba(255,255,255,0.55)",fontWeight:700,letterSpacing:"0.08em",marginBottom:5,fontFamily:"sans-serif"}}>PASSWORD</label>
            <div style={{position:"relative"}}>
              <input type={showP?"text":"password"} value={pass} onChange={e=>{setPass(e.target.value);setErr("");}} onKeyDown={e=>e.key==="Enter"&&go()} placeholder="Password" disabled={loading}
                style={{...inp(),background:"rgba(255,255,255,0.1)",border:"1px solid rgba(255,255,255,0.2)",color:"white",padding:"9px 38px 9px 12px",fontSize:14}}/>
              <button type="button" onClick={()=>setShowP(p=>!p)} style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",background:"none",border:"none",cursor:"pointer",fontSize:15,color:"rgba(255,255,255,0.5)",padding:0}}>{showP?"🙈":"👁"}</button>
            </div>
          </div>
          {err&&<div style={{background:"rgba(139,26,26,0.35)",borderRadius:6,padding:"8px 12px",color:"#ffaaaa",fontSize:12,fontWeight:600,marginBottom:14,textAlign:"center"}}>{err}</div>}
          <button type="button" onClick={go} disabled={loading}
            style={{width:"100%",padding:12,borderRadius:8,border:"none",cursor:"pointer",background:`linear-gradient(90deg,${T.saffron},${T.saffronL})`,color:T.maroonD,fontWeight:800,fontSize:15,fontFamily:"Georgia,serif",opacity:loading?0.7:1}}>
            {loading?"Signing in…":"Sign In →"}
          </button>
          <p style={{textAlign:"center",fontSize:10,color:"rgba(255,255,255,0.3)",marginTop:14,marginBottom:0,fontFamily:"sans-serif"}}>Contact administrator to reset password</p>
        </div>
      </div>
    </div>
  );
}

// ── ATTENDANCE ────────────────────────────────────────────────────
// att and mkey are now passed as explicit props so markAll/clrAll work correctly
function AttTab({emps,depts,activeDept,days,year,month,ga,sa,got,sot,role,att,mkey,write,isOperator}){
  const [mode,setMode]=useState("att");
  const de=emps.filter(e=>e.deptId===activeDept && (isOperator ? !e.fixed : true));
  const dept=depts.find(d=>d.id===activeDept);
  // markAll / clrAll now use 'att' prop (was: mattObj — undefined in this scope)
  const markAll=eid=>write(prev=>{const u={...(prev[`att_${mkey}`]||{})};days.forEach(d=>{u[`${eid}_${d}`]=1;});return{...prev,[`att_${mkey}`]:u};});
  const clrAll=eid=>write(prev=>{const u={...(prev[`att_${mkey}`]||{})};days.forEach(d=>{u[`${eid}_${d}`]=0;});return{...prev,[`att_${mkey}`]:u};});
  return(
    <div style={card}>
      <div style={sec}>
        <span>📅 {mode==="att"?"Attendance":"OT / Partial"} — {dept?.name} — {MONTHS[month]} {year}</span>
        <div style={{display:"flex",gap:6}}>
          <button type="button" onClick={()=>setMode("att")} style={btn(mode==="att"?T.saffron:T.maroonL,mode==="att"?T.maroonD:"white",true)}>📅 Attendance</button>
          {!isOperator&&<button type="button" onClick={()=>setMode("ot")} style={btn(mode==="ot"?T.saffron:T.maroonL,mode==="ot"?T.maroonD:"white",true)}>⏱ OT / Partial</button>}
        </div>
      </div>
      <div style={{padding:"8px 14px",background:T.saffronPale,borderBottom:`1px solid ${T.border}`,fontSize:11,color:T.muted,fontFamily:"sans-serif"}}>
        {mode==="att"?"💡 Click = ✓ Present · again = ½ Half Day · again = ✗ Absent · again = Clear.":"💡 Enter OT hours. Paid at Daily Rate ÷ 8 per hour."}
      </div>
      {de.length===0?<div style={{padding:32,textAlign:"center",color:T.muted}}>No employees in this department.</div>:(
        <div style={{overflowX:"auto"}}>
          <table style={{borderCollapse:"collapse",minWidth:"100%"}}>
            <thead><tr>
              <th style={{...thS,textAlign:"left",minWidth:160,position:"sticky",left:0,zIndex:2}}>Employee</th>
              <th style={{...thS,minWidth:50}}>{mode==="att"?"Days":"Hrs"}</th>
              {days.map(d=>{const dw=dow(year,month,d);return <th key={d} style={{...thS,background:T.maroon,minWidth:mode==="att"?28:46,padding:"3px 1px"}}><div style={{fontSize:8,opacity:0.7}}>{DOW[dw]}</div><div style={{fontSize:11}}>{d}</div></th>;})}
            </tr></thead>
            <tbody>{de.map((emp,ei)=>{
              const dW=days.reduce((s,d)=>{const v=ga(emp.id,d);return s+(v!==null&&v!==undefined?fv(v):0);},0);
              const tH=days.reduce((s,d)=>{const h=fv(got(emp.id,d));return s+(isNaN(h)?0:h);},0);
              const rb=ei%2===0?T.white:"#fdf5e8";
              return <tr key={emp.id}>
                <td style={{...tdL,background:rb,position:"sticky",left:0,zIndex:1,fontWeight:600}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:6}}>
                    <span>{emp.name}{emp.fixed&&<span style={{marginLeft:5,background:"#fef3c7",color:"#92400e",padding:"1px 6px",borderRadius:8,fontSize:9,fontWeight:700}}>FIXED</span>}{emp.daily&&<span style={{marginLeft:5,background:"#dcfce7",color:"#14532d",padding:"1px 6px",borderRadius:8,fontSize:9,fontWeight:700}}>DAILY</span>}</span>
                    {mode==="att"&&role==="admin"&&<div style={{display:"flex",gap:3}}>
                      <button type="button" onClick={()=>markAll(emp.id)} style={{...btn(T.success,"white",true),padding:"2px 6px",fontSize:10}}>All</button>
                      <button type="button" onClick={()=>clrAll(emp.id)} style={{...btn("#e8d5b0",T.text,true),padding:"2px 6px",fontSize:10}}>Clr</button>
                    </div>}
                  </div>
                </td>
                <td style={{...tdS,background:rb,fontWeight:700,color:T.maroon}}>{emp.fixed?"Fixed":mode==="att"?dW.toFixed(1):tH.toFixed(1)}</td>
                {days.map(d=>{
                  const dw=dow(year,month,d);
                  if(mode==="att"){
                    const v=ga(emp.id,d);
                    const cyc=()=>{if(v===null||v===undefined)sa(emp.id,d,1);else if(v===1)sa(emp.id,d,0.5);else if(v===0.5)sa(emp.id,d,0);else sa(emp.id,d,null);};
                    return <td key={d} onClick={cyc} style={{textAlign:"center",padding:"4px 1px",background:v===1?"#d4f0e4":v===0.5?"#fef3cd":v===0?"#fde8e8":rb,cursor:"pointer",borderLeft:`1px solid ${T.border}`,fontWeight:700,fontSize:11,userSelect:"none",minWidth:28}}>
                      {v===1?"✓":v===0.5?"½":v===0?"✗":""}
                    </td>;
                  }else{
                    const val=got(emp.id,d);const num=fv(val);
                    return <td key={d} style={{padding:"2px 1px",background:rb,borderLeft:`1px solid ${T.border}`}}>
                      {<input type="number" step="0.5" value={val} onChange={e=>sot(emp.id,d,e.target.value)} placeholder="0" style={{...inp(44),textAlign:"center",fontSize:11,padding:"3px 2px",background:num>0?"#edf7f2":"white"}}/>}
                    </td>;
                  }
                })}
              </tr>;
            })}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ── SALARY ────────────────────────────────────────────────────────
function SalaryTab({settle,depts,activeDept,month,year}){
  const dept=depts.find(d=>d.id===activeDept);
  const rows=settle.filter(s=>s.emp.deptId===activeDept);
  const printSalary=()=>{
    const w=window.open("","_blank","width=1100,height=800");
    const tot=(fn)=>rows.reduce((s,r)=>s+fn(r),0);
    w.document.write(`<!DOCTYPE html><html><head><title>Salary Statement</title><style>
      body{font-family:Arial,sans-serif;margin:0;padding:20px;font-size:12px;color:#111;}
      h2{margin:0;font-size:16px;} .sub{font-size:11px;color:#666;margin-top:3px;}
      .hdr{background:#6b1a1a;color:white;padding:12px 18px;border-radius:6px 6px 0 0;display:flex;justify-content:space-between;align-items:center;}
      table{width:100%;border-collapse:collapse;margin-top:0;}
      th{background:#4a0e0e;color:white;padding:7px 8px;text-align:center;font-size:11px;white-space:nowrap;}
      th.left{text-align:left;}
      td{padding:6px 8px;text-align:right;border-bottom:1px solid #eee;font-size:11px;}
      td.left{text-align:left;}
      tr:nth-child(even){background:#fdf5e8;}
      tfoot td{background:#6b1a1a;color:white;font-weight:800;padding:8px;}
      .sign{margin-top:40px;display:flex;justify-content:space-between;font-size:11px;color:#666;}
      @media print{button{display:none!important;} body{padding:10px;}}
    </style></head><body>
    <div class="hdr">
      <div><h2>Salary Statement — ${dept?.name}</h2><div class="sub">${MONTHS[month]} ${year} &nbsp;|&nbsp; ${rows.length} staff &nbsp;|&nbsp; Basis: 24 working days/month</div></div>
      <button onclick="window.print()" style="background:#d4780a;color:white;border:none;padding:8px 18px;border-radius:5px;cursor:pointer;font-weight:700;">🖨️ Print</button>
    </div>
    <table>
      <thead><tr>
        <th class="left">#</th><th class="left">Employee</th><th>Rate</th><th>Days</th>
        <th>Basic</th><th>OT</th><th>Gross</th>
        <th>Advance</th><th>Loan</th><th>PF</th><th>ESI</th><th>Rent</th><th>Net Pay</th>
      </tr></thead>
      <tbody>${rows.map((s,i)=>`<tr>
        <td class="left">${i+1}</td><td class="left"><b>${s.emp.name}</b></td>
        <td>₹${fi(s.emp.rate)}</td><td>${s.daysWorked}</td>
        <td>₹${fi(s.baseSal)}</td><td>${s.otPay>0?`₹${fi(s.otPay)}`:"—"}</td>
        <td><b>₹${fi(s.gross)}</b></td>
        <td>${s.advAmt>0?`₹${fi(s.advAmt)}`:"—"}</td>
        <td>${s.lnDed>0?`₹${fi(s.lnDed)}`:"—"}</td>
        <td>${s.pfAmt>0?`₹${fi(s.pfAmt)}`:"—"}</td>
        <td>${s.esiAmt>0?`₹${fi(s.esiAmt)}`:"—"}</td>
        <td>${s.rentAmt>0?`₹${fi(s.rentAmt)}`:"—"}</td>
        <td><b>₹${fi(s.net)}</b></td>
      </tr>`).join("")}</tbody>
      <tfoot><tr>
        <td colspan="4" class="left">TOTAL — ${rows.length} staff</td>
        <td>₹${fi(tot(r=>r.baseSal))}</td><td>₹${fi(tot(r=>r.otPay))}</td>
        <td>₹${fi(tot(r=>r.gross))}</td>
        <td>₹${fi(tot(r=>r.advAmt))}</td><td>₹${fi(tot(r=>r.lnDed))}</td>
        <td>₹${fi(tot(r=>r.pfAmt))}</td><td>₹${fi(tot(r=>r.esiAmt))}</td>
        <td>₹${fi(tot(r=>r.rentAmt))}</td>
        <td>₹${fi(tot(r=>r.net))}</td>
      </tr></tfoot>
    </table>
    <div class="sign">
      <span>Prepared by: ___________________</span>
      <span>Verified by: ___________________</span>
      <span>Authorised by: ___________________</span>
    </div>
    </body></html>`);
    w.document.close();
  };
  const printDed=()=>{
    const w=window.open("","_blank","width=1000,height=800");
    w.document.write(`<!DOCTYPE html><html><head><title>Deductions Report</title><style>
      body{font-family:Arial,sans-serif;margin:0;padding:20px;font-size:12px;color:#111;}
      h2{margin:0;font-size:15px;} h3{font-size:13px;margin:20px 0 6px;color:#4a0e0e;border-bottom:2px solid #4a0e0e;padding-bottom:4px;}
      .hdr{background:#1a3d6b;color:white;padding:12px 18px;border-radius:6px 6px 0 0;display:flex;justify-content:space-between;align-items:center;}
      .sub{font-size:11px;color:#aac4ff;margin-top:3px;}
      table{width:100%;border-collapse:collapse;margin-bottom:24px;}
      th{padding:7px 8px;text-align:center;font-size:11px;white-space:nowrap;}
      th.left{text-align:left;}
      td{padding:6px 8px;text-align:right;border-bottom:1px solid #eee;font-size:11px;}
      td.left{text-align:left;}
      td.nil{color:#bbb;}
      tr:nth-child(even) td{background:#f8f8ff;}
      .pf-hdr th{background:#1a3d6b;color:white;}
      .oth-hdr th{background:#4a2800;color:white;}
      tfoot td{font-weight:800;background:#dde;border-top:2px solid #999;padding:8px;}
      tfoot.oth td{background:#f5e8d0;border-top:2px solid #a07040;}
      .sign{margin-top:48px;display:flex;justify-content:space-between;font-size:11px;color:#666;}
      @media print{button{display:none!important;} body{padding:8px;} h3{margin-top:14px;}}
    </style></head><body>
    <div class="hdr">
      <div><h2>Deductions Report — ${dept?.name}</h2><div class="sub">${MONTHS[month]} ${year} &nbsp;|&nbsp; ${rows.length} staff</div></div>
      <button onclick="window.print()" style="background:#d4780a;color:white;border:none;padding:8px 18px;border-radius:5px;cursor:pointer;font-weight:700;">🖨️ Print</button>
    </div>
    <h3>🏛 Section 1 — PF &amp; ESI Deductions</h3>
    <table>
      <thead class="pf-hdr"><tr>
        <th class="left">#</th><th class="left">Employee</th>
        <th>Gross Earned</th><th>PF Wages (70% Basic)</th><th>PF @ 12%</th><th>ESI @ 0.75%</th><th>Total PF+ESI</th>
      </tr></thead>
      <tbody>${rows.map((s,i)=>{
        const basis=s.pfWage;
        return`<tr>
          <td class="left">${i+1}</td><td class="left"><b>${s.emp.name}</b>${s.emp.pfEsi?'':' <span style="font-size:9px;color:#999;">(not eligible)</span>'}</td>
          <td>₹${fi(s.baseSal)}</td>
          <td>${s.pfAmt>0?`₹${fi(basis)}`:'<span class="nil">—</span>'}</td>
          <td>${s.pfAmt>0?`₹${fi(s.pfAmt)}`:'<span class="nil">—</span>'}</td>
          <td>${s.esiAmt>0?`₹${fi(s.esiAmt)}`:'<span class="nil">—</span>'}</td>
          <td>${(s.pfAmt+s.esiAmt)>0?`<b>₹${fi(s.pfAmt+s.esiAmt)}</b>`:'<span class="nil">—</span>'}</td>
        </tr>`;}).join("")}
      </tbody>
      <tfoot><tr>
        <td colspan="2" class="left">TOTAL (${rows.filter(s=>s.pfAmt>0||s.esiAmt>0).length} eligible staff)</td>
        <td>₹${fi(rows.reduce((s,r)=>s+r.baseSal,0))}</td>
        <td>₹${fi(rows.reduce((s,r)=>s+r.pfWage,0))}</td>
        <td>₹${fi(rows.reduce((s,r)=>s+r.pfAmt,0))}</td>
        <td>₹${fi(rows.reduce((s,r)=>s+r.esiAmt,0))}</td>
        <td>₹${fi(rows.reduce((s,r)=>s+r.pfAmt+r.esiAmt,0))}</td>
      </tr></tfoot>
    </table>
    <h3>💳 Section 2 — Loan, Advance &amp; Rent Deductions</h3>
    <table>
      <thead class="oth-hdr"><tr>
        <th class="left">#</th><th class="left">Employee</th>
        <th>Loan OB</th><th>Loan EMI</th><th>Loan Balance</th><th>Advance</th><th>Rent</th><th>Total Ded.</th>
      </tr></thead>
      <tbody>${rows.map((s,i)=>`<tr>
        <td class="left">${i+1}</td><td class="left"><b>${s.emp.name}</b></td>
        <td>${s.lnOB>0?`₹${fi(s.lnOB)}`:'<span class="nil">—</span>'}</td>
        <td>${s.lnDed>0?`₹${fi(s.lnDed)}`:'<span class="nil">—</span>'}</td>
        <td>${s.lnBal>0?`₹${fi(s.lnBal)}`:'<span class="nil">—</span>'}</td>
        <td>${s.advAmt>0?`₹${fi(s.advAmt)}`:'<span class="nil">—</span>'}</td>
        <td>${s.rentAmt>0?`₹${fi(s.rentAmt)}`:'<span class="nil">—</span>'}</td>
        <td>${(s.lnDed+s.advAmt+s.rentAmt)>0?`<b>₹${fi(s.lnDed+s.advAmt+s.rentAmt)}</b>`:'<span class="nil">—</span>'}</td>
      </tr>`).join("")}
      </tbody>
      <tfoot class="oth"><tr>
        <td colspan="2" class="left">TOTAL</td>
        <td>₹${fi(rows.reduce((s,r)=>s+r.lnOB,0))}</td>
        <td>₹${fi(rows.reduce((s,r)=>s+r.lnDed,0))}</td>
        <td>₹${fi(rows.reduce((s,r)=>s+r.lnBal,0))}</td>
        <td>₹${fi(rows.reduce((s,r)=>s+r.advAmt,0))}</td>
        <td>₹${fi(rows.reduce((s,r)=>s+r.rentAmt,0))}</td>
        <td>₹${fi(rows.reduce((s,r)=>s+r.lnDed+r.advAmt+r.rentAmt,0))}</td>
      </tr></tfoot>
    </table>
    <div class="sign">
      <span>Prepared by: ___________________</span>
      <span>Verified by: ___________________</span>
      <span>Authorised by: ___________________</span>
    </div>
    </body></html>`);
    w.document.close();
  };
  return(
    <div style={card}>
      <div style={sec}>
        <span>💰 Salary Statement — {dept?.name} — {MONTHS[month]} {year}</span>
        <div style={{display:"flex",gap:8}}>
          <button onClick={printSalary} style={btn(T.maroon,"white",true)}>🖨️ Print Statement</button>
          <button onClick={printDed} style={btn("#1a3d6b","white",true)}>🖨️ Print Deductions</button>
        </div>
      </div>
      <div style={{overflowX:"auto"}}>
        <table style={{borderCollapse:"collapse",width:"100%"}}>
          <thead><tr>
            <th style={{...thS,textAlign:"left"}}>Employee</th><th style={thS}>Rate</th><th style={thS}>Days</th>
            <th style={thS}>Basic</th><th style={thS}>OT</th><th style={{...thS,background:T.success}}>Gross</th>
            <th style={thS}>Advance</th><th style={thS}>Loan</th>
            <th style={{...thS,background:T.blue}}>PF</th><th style={{...thS,background:T.green}}>ESI</th>
            <th style={{...thS,background:"#5a2d00"}}>Rent</th>
            <th style={{...thS,background:T.saffron,color:T.maroonD}}>Net Pay</th>
          </tr></thead>
          <tbody>{rows.map((s,i)=>(
            <tr key={s.emp.id} style={{background:i%2===0?T.white:"#fdf5e8"}}>
              <td style={tdL}><b>{s.emp.name}</b></td><td style={tdS}>₹{fi(s.emp.rate)}</td>
              <td style={{...tdS,fontWeight:700,color:T.maroon}}>{s.daysWorked}</td>
              <td style={tdS}>₹{fi(s.baseSal)}</td>
              <td style={{...tdS,color:s.otPay>0?T.success:T.muted}}>₹{fi(s.otPay)}</td>
              <td style={{...tdS,fontWeight:700,color:T.success}}>₹{fi(s.gross)}</td>
              <td style={{...tdS,color:s.advAmt>0?T.danger:T.muted}}>₹{fi(s.advAmt)}</td>
              <td style={{...tdS,color:s.lnDed>0?T.danger:T.muted}}>₹{fi(s.lnDed)}</td>
              <td style={{...tdS,color:s.pfAmt>0?T.blue:T.muted}}>₹{fi(s.pfAmt)}</td>
              <td style={{...tdS,color:s.esiAmt>0?T.green:T.muted}}>₹{fi(s.esiAmt)}</td>
              <td style={{...tdS,color:s.rentAmt>0?"#7a3d00":T.muted}}>₹{fi(s.rentAmt)}</td>
              <td style={{...tdS,fontWeight:800,fontSize:14,color:s.net<0?T.danger:T.maroon}}>₹{fi(s.net)}</td>
            </tr>
          ))}</tbody>
          <tfoot><tr style={{background:T.maroon,color:"white"}}>
            <td colSpan={3} style={{...tdL,color:"white",fontWeight:700}}>TOTAL — {rows.length} staff</td>
            <td style={{...tdS,color:T.saffronL,fontWeight:800}}>₹{fi(rows.reduce((s,r)=>s+r.baseSal,0))}</td>
            <td style={{...tdS,color:T.saffronL,fontWeight:800}}>₹{fi(rows.reduce((s,r)=>s+r.otPay,0))}</td>
            <td style={{...tdS,color:"#90ee90",fontWeight:800}}>₹{fi(rows.reduce((s,r)=>s+r.gross,0))}</td>
            <td style={{...tdS,color:"#ffaaaa",fontWeight:800}}>₹{fi(rows.reduce((s,r)=>s+r.advAmt,0))}</td>
            <td style={{...tdS,color:"#ffaaaa",fontWeight:800}}>₹{fi(rows.reduce((s,r)=>s+r.lnDed,0))}</td>
            <td style={{...tdS,color:"#aac4ff",fontWeight:800}}>₹{fi(rows.reduce((s,r)=>s+r.pfAmt,0))}</td>
            <td style={{...tdS,color:"#90eeda",fontWeight:800}}>₹{fi(rows.reduce((s,r)=>s+r.esiAmt,0))}</td>
            <td style={{...tdS,color:"#ffcc88",fontWeight:800}}>₹{fi(rows.reduce((s,r)=>s+r.rentAmt,0))}</td>
            <td style={{...tdS,color:T.goldL,fontWeight:900,fontSize:15}}>₹{fi(rows.reduce((s,r)=>s+r.net,0))}</td>
          </tr></tfoot>
        </table>
      </div>
    </div>
  );
}

// ── DEDUCTIONS ────────────────────────────────────────────────────
// ── ADVANCE TAB (deducted in full in the month entered; no carry-forward) ──
function AdvanceTab({emps,depts,activeDept,adv,month,year,showToast,write}){
  const mkey=`${year}_${month}`;
  const de=emps.filter(e=>e.deptId===activeDept);
  const dept=depts.find(x=>x.id===activeDept);
  const defDate=()=>{
    const t=new Date();
    if(t.getFullYear()===year&&t.getMonth()+1===month) return t.toISOString().slice(0,10);
    return `${year}-${String(month).padStart(2,"0")}-01`;
  };
  const [form,setForm]=useState({});
  const entriesOf=eid=>Array.isArray(adv[eid])?adv[eid]:[];
  const totalOf=eid=>r2(entriesOf(eid).reduce((s,x)=>s+fv(x.amount),0));
  const fo=eid=>({date:defDate(),amount:"",note:"",...(form[eid]||{})});
  const setF=(eid,k,v)=>setForm(p=>({...p,[eid]:{...fo(eid),[k]:v}}));
  const save=(eid,entries)=>write(prev=>({...prev,[`adv_${mkey}`]:{...(prev[`adv_${mkey}`]||{}),[eid]:entries}}));
  const add=eid=>{
    const f=fo(eid);
    if(!(fv(f.amount)>0)){showToast("⚠️ Enter the advance amount");return;}
    save(eid,[...entriesOf(eid),{date:f.date,amount:fv(f.amount),note:f.note||""}]);
    setForm(p=>({...p,[eid]:undefined}));
    showToast("✅ Advance added");
  };
  const del=(eid,idx)=>save(eid,entriesOf(eid).filter((_,i)=>i!==idx));
  const grand=r2(de.reduce((s,e)=>s+totalOf(e.id),0));
  return(
    <div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14,flexWrap:"wrap",gap:8}}>
        <div style={{fontSize:13,color:T.muted}}>Advance — <b style={{color:T.maroon}}>{dept?.name}</b> — {MONTHS[month]} {year}</div>
        <div style={{fontSize:12,color:T.muted,fontStyle:"italic"}}>Advance is deducted in full from this month's salary. It is not carried forward. For multi-month recovery use the Loans (EMI) tab.</div>
      </div>
      <div style={card}>
        <div style={{...sec,background:"#6b4a00"}}>
          <span>💳 Salary Advance — deducted this month</span>
          <span style={{fontSize:12,fontWeight:700}}>Total ₹{fi(grand)}</span>
        </div>
        <div style={{overflowX:"auto"}}><table style={{borderCollapse:"collapse",width:"100%"}}>
          <thead><tr>
            <th style={{...thS,textAlign:"left",background:"#6b4a00",minWidth:130}}>Employee</th>
            <th style={{...thS,textAlign:"left",background:"#6b4a00",minWidth:200}}>Advances this month</th>
            <th style={{...thS,background:"#6b4a00",minWidth:360}}>Add advance (date · amount · note)</th>
            <th style={{...thS,background:"#6b4a00",minWidth:110}}>Deducted</th>
          </tr></thead>
          <tbody>{de.map((e,i)=>{
            const rb=i%2===0?T.white:"#fdf8f0";const ents=entriesOf(e.id);const f=fo(e.id);const tot=totalOf(e.id);
            return <tr key={e.id}>
              <td style={{...tdL,background:rb}}><b>{e.name}</b></td>
              <td style={{...tdL,background:rb,fontSize:12}}>
                {ents.length===0?<span style={{color:T.muted}}>—</span>:ents.map((x,j)=>(
                  <div key={j} style={{display:"flex",alignItems:"center",gap:6,marginBottom:2}}>
                    <span style={{color:T.muted}}>{x.date}</span><b style={{color:T.danger}}>₹{fi(x.amount)}</b>
                    {x.note?<span style={{color:T.muted}}>· {x.note}</span>:null}
                    <button onClick={()=>del(e.id,j)} title="Delete" style={{...btn(T.danger,"white",true),padding:"1px 6px"}}>✕</button>
                  </div>))}
              </td>
              <td style={{...tdS,background:rb,textAlign:"left"}}>
                <div style={{display:"flex",gap:6}}>
                  <input type="date" value={f.date} onChange={ev=>setF(e.id,"date",ev.target.value)} style={{...inp(135),padding:"5px 6px"}}/>
                  <input type="number" value={f.amount} onChange={ev=>setF(e.id,"amount",ev.target.value)} placeholder="₹ amount" style={{...inp(90),textAlign:"right",padding:"5px 7px"}}/>
                  <input type="text" value={f.note} onChange={ev=>setF(e.id,"note",ev.target.value)} placeholder="note" style={{...inp(90),padding:"5px 7px"}}/>
                  <button onClick={()=>add(e.id)} style={btn(T.maroon,"#fff",true)}>+ Add</button>
                </div>
              </td>
              <td style={{...tdS,background:rb,fontWeight:800,color:tot>0?T.danger:T.muted}}>{tot>0?`₹${fi(tot)}`:"—"}</td>
            </tr>;
          })}</tbody>
          <tfoot><tr style={{background:"#6b4a00",color:"white"}}>
            <td style={{...tdL,color:"white",fontWeight:700}}>TOTAL</td><td></td><td></td>
            <td style={{...tdS,color:"#ffb8b8",fontWeight:800}}>₹{fi(grand)}</td>
          </tr></tfoot>
        </table></div>
      </div>
    </div>
  );
}

function DedTab({emps,depts,activeDept,adv,loan,month,year,showToast,write,d}){
  const mkey=`${year}_${month}`;
  const de=emps.filter(e=>e.deptId===activeDept);
  const dept=depts.find(x=>x.id===activeDept);
  const lnBal=e=>{
    const ln=loan[e.id]||{};
    const total=r2(fv(ln.ob)+fv(ln.given));
    return r2(total-Math.min(fv(ln.emi),total));
  };

  const NI=(val,onChange,w=95)=>(
    <input type="number" value={val??""} onChange={onChange} placeholder="0" style={{...inp(w),textAlign:"right",padding:"5px 7px"}}/>
  );
  return(
    <div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14,flexWrap:"wrap",gap:8}}>
      <div style={{fontSize:13,color:T.muted}}>Loans (EMI) — <b style={{color:T.maroon}}>{dept?.name}</b> — {MONTHS[month]} {year}</div>
        <div style={{fontSize:12,color:T.muted,fontStyle:"italic"}}>Loan balances are carried to next month with 🔄 Carry Fwd. Advances are entered in the Advance tab and are never carried forward.</div>
      </div>

      <div style={card}>
        <div style={{...sec,background:"#3d2200"}}>
          <span>🏦 Loan Ledger</span>
          <span style={{fontSize:11,opacity:0.7,fontWeight:400}}>Balance = OP Bal + Given − EMI · Auto-deducts monthly till zero</span>
        </div>
        <div style={{overflowX:"auto"}}><table style={{borderCollapse:"collapse",width:"100%"}}>
          <thead><tr>
            <th style={{...thS,textAlign:"left",background:"#3d2200",minWidth:130}}>Employee</th>
            <th style={{...thS,background:"#5a3400",minWidth:110}}>OP Balance</th>
            <th style={{...thS,background:"#1a5a00",minWidth:110}}>Given Now</th>
            <th style={{...thS,background:"#5a1a6b",minWidth:110}}>Monthly EMI</th>
            <th style={{...thS,background:"#1a3d6b",minWidth:120}}>Balance</th>
          </tr></thead>
          <tbody>{de.map((e,i)=>{
            const ln=loan[e.id]||{};const bal=lnBal(e);const rb=i%2===0?T.white:"#fdf8f0";
            const tot=r2(fv(ln.ob)+fv(ln.given));
            const actualDed=r2(Math.min(fv(ln.emi),tot));
            const isCapped=actualDed<fv(ln.emi)&&fv(ln.emi)>0&&tot>0;
            return <tr key={e.id}>
              <td style={{...tdL,background:rb}}><b>{e.name}</b></td>
              <td style={{...tdS,padding:"5px 8px",background:rb}}>{NI(ln.ob,ev=>write({[`loan_${mkey}`]:{...loan,[e.id]:{...(loan[e.id]||{}),ob:ev.target.value}}}))} </td>
              <td style={{...tdS,padding:"5px 8px",background:i%2===0?"#f0fae8":"#e8f5d8"}}>{NI(ln.given,ev=>write({[`loan_${mkey}`]:{...loan,[e.id]:{...(loan[e.id]||{}),given:ev.target.value}}}))} </td>
              <td style={{...tdS,padding:"5px 8px",background:i%2===0?"#f5eefa":"#ede0f5"}}>
                {tot===0
                  ? <span style={{color:T.muted,fontSize:12}}>—</span>
                  : <>{NI(ln.emi,ev=>write({[`loan_${mkey}`]:{...loan,[e.id]:{...(loan[e.id]||{}),emi:ev.target.value}}}))}
                    {isCapped&&<span style={{fontSize:9,color:"#d4780a",display:"block",marginTop:2}}>↑ last EMI: ₹{fi(actualDed)}</span>}</>
                }
              </td>
              <td style={{...tdS,fontWeight:800,fontSize:14,color:bal>0?T.danger:bal<0?"#1a5a00":T.muted}}>
                {bal>0?`₹${fi(bal)}`:bal<0?<span style={{color:T.success,fontSize:12}}>Cleared+₹{fi(-bal)}</span>:"—"}
              </td>
            </tr>;
          })}</tbody>
          <tfoot><tr style={{background:"#3d2200",color:"white"}}>
            <td style={{...tdL,color:"white",fontWeight:700}}>TOTAL</td>
            <td style={{...tdS,color:T.saffronL,fontWeight:700}}>₹{fi(de.reduce((s,e)=>s+fv((loan[e.id]||{}).ob),0))}</td>
            <td style={{...tdS,color:"#b8ffb8",fontWeight:700}}>₹{fi(de.reduce((s,e)=>s+fv((loan[e.id]||{}).given),0))}</td>
            <td style={{...tdS,color:"#ddaaff",fontWeight:700}}>₹{fi(de.reduce((s,e)=>s+fv((loan[e.id]||{}).emi),0))}</td>
            <td style={{...tdS,color:"#aac4ff",fontWeight:800}}>₹{fi(de.reduce((s,e)=>s+lnBal(e),0))}</td>
          </tr></tfoot>
        </table></div>
      </div>

    </div>
  );
}

// ── PF & ESI TAB ──────────────────────────────────────────────────
function PFESITab({settle,depts,activeDept,month,year,pf,esi,write,d,mkey,emps,showToast}){
  const pfRows=settle.filter(s=>s.emp.pfEsi&&s.gross>0);
  const allRows=settle.filter(s=>s.emp.pfEsi);
  const [extFile,setExtFile]=useState(null);
  const [mergeResult,setMergeResult]=useState(null);
  const [uanEdits,setUanEdits]=useState({});
  const [uanImportResult,setUanImportResult]=useState(null);
  const [acctResult,setAcctResult]=useState(null);
  const extRef=useRef();
  const uanImportRef=useRef();
  const uanForceRef=useRef();
  const acctUploadRef=useRef();

  const importAcctNumbers=(file)=>{
    const loadXLSX=()=>{
      const XLSX=window.XLSX;
      const reader=new FileReader();
      reader.onload=e=>{
        const wb=XLSX.read(e.target.result,{type:"array",raw:true});
        const ws=wb.Sheets[wb.SheetNames[0]];
        const data=XLSX.utils.sheet_to_json(ws,{header:1,defval:null,raw:true});
        if(data.length<2){showToast("File appears empty");return;}
        let hdrRowIdx=0;
        for(let i=0;i<Math.min(5,data.length);i++){
          if(data[i].some(h=>String(h||"").toLowerCase().includes("name"))){hdrRowIdx=i;break;}
        }
        const hdrRow=data[hdrRowIdx].map(h=>String(h||"").toLowerCase());
        const nameCol=hdrRow.findIndex(h=>h.includes("name"));
        const uanCol=hdrRow.findIndex(h=>h.includes("uan")||h.includes("pf"));
        const esiCol=hdrRow.findIndex(h=>h.includes("esi"));
        if(nameCol<0){showToast("❌ No 'Name' column found in header row");return;}
        const norm=s=>String(s||"").toLowerCase().replace(/[^a-z]/g,"");
        const fileRows=[];
        data.slice(hdrRowIdx+1).forEach(row=>{
          const name=String(row[nameCol]||"").trim();
          const uan=uanCol>=0?String(row[uanCol]||"").replace(/,/g,"").trim():"";
          const esino=esiCol>=0?String(row[esiCol]||"").replace(/,/g,"").trim():"";
          if(name) fileRows.push({name,uan,esino,normName:norm(name)});
        });
        const details=[];
        let saved=0,notFound=0;
        const updatedEmps=emps.map(emp=>{
          const en=norm(emp.name);
          const enWords=emp.name.toLowerCase().split(/\s+/).filter(w=>w.length>=5);
          let match=null;
          if(emp.uan) match=fileRows.find(r=>r.uan===emp.uan);
          if(!match) match=fileRows.find(r=>r.normName===en);
          if(!match&&enWords.length>0) match=fileRows.find(r=>enWords.every(w=>r.normName.includes(w)));
          if(match){
            const newUan=(match.uan&&/^\d{10,12}$/.test(match.uan))?match.uan:emp.uan||"";
            const newEsi=match.esino||emp.esino||"";
            const changed=(newUan!==emp.uan)||(newEsi!==(emp.esino||""));
            details.push({ourName:emp.name,extName:match.name,uan:newUan||"—",esino:newEsi||"—",status:changed?"saved":"same"});
            if(changed){saved++;return {...emp,uan:newUan,esino:newEsi};}
            return emp;
          } else {
            details.push({ourName:emp.name,extName:"—",uan:"—",esino:"—",status:"notfound"});
            notFound++;
            return emp;
          }
        });
        write({emps:updatedEmps,[`emps_${mkey}`]:updatedEmps});
        setAcctResult({saved,notFound,details:details.filter(d=>d.status!=="same")});
        showToast(`✅ Account numbers updated for ${saved} employees`);
      };
      reader.readAsArrayBuffer(file);
    };
    if(window.XLSX) loadXLSX();
    else{const s=document.createElement("script");s.src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";s.onload=loadXLSX;document.head.appendChild(s);}
  };

  const importUANs=(file,forceOverwrite=false)=>{
    const loadXLSX=()=>{
      const XLSX=window.XLSX;
      const reader=new FileReader();
      reader.onload=e=>{
        const wb=XLSX.read(e.target.result,{type:"array",raw:true});
        const ws=wb.Sheets[wb.SheetNames[0]];
        const data=XLSX.utils.sheet_to_json(ws,{header:1,defval:null,raw:true});
        const norm=s=>String(s||"").toLowerCase().replace(/[^a-z]/g,"");
        const byUan={};const byName={};
        data.forEach(row=>{
          const uan=String(row[0]||"").replace(/,/g,"").trim();
          const name=String(row[1]||"").trim();
          if(uan&&name&&/^\d{10,12}$/.test(uan)){byUan[uan]={uan,name};byName[norm(name)]={uan,name};}
        });
        const details=[];let saved=0,skipped=0,notFound=0;
        const updatedEmps=emps.map(emp=>{
          if(!emp.pfEsi) return emp;
          let match=null;
          if(!forceOverwrite&&emp.uan&&byUan[emp.uan]) match=byUan[emp.uan];
          if(!match){const en=norm(emp.name);if(byName[en])match=byName[en];}
          if(!match){
            const ourWords=emp.name.toLowerCase().split(/\s+/).filter(w=>w.length>=5);
            if(ourWords.length>0){const key=Object.keys(byName).find(k=>ourWords.every(w=>k.includes(w)));if(key)match=byName[key];}
          }
          if(match){
            const sameUan=emp.uan&&emp.uan===match.uan;
            if(sameUan&&!forceOverwrite){details.push({ourName:emp.name,extName:match.name,uan:match.uan,status:"existing"});skipped++;return emp;}
            else{details.push({ourName:emp.name,extName:match.name,uan:match.uan,status:"saved"});saved++;return {...emp,uan:match.uan};}
          } else {details.push({ourName:emp.name,extName:"—",uan:"—",status:"notfound"});notFound++;return emp;}
        });
        write({emps:updatedEmps,[`emps_${mkey}`]:updatedEmps});
        setUanImportResult({saved,skipped,notFound,details,forced:forceOverwrite});
        showToast(`✅ UAN import done — ${saved} saved, ${skipped} unchanged, ${notFound} not found`);
      };
      reader.readAsArrayBuffer(file);
    };
    if(window.XLSX)loadXLSX();
    else{const s=document.createElement("script");s.src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";s.onload=loadXLSX;document.head.appendChild(s);}
  };

  const totGross=pfRows.reduce((s,r)=>s+r.baseSal,0);
  const totBasis=pfRows.reduce((s,r)=>s+r.pfWage,0);
  const totPF=pfRows.reduce((s,r)=>s+r.pfAmt,0);
  const totESI=pfRows.reduce((s,r)=>s+r.esiAmt,0);
  // on-screen view: only the department currently selected
  const vPf=pfRows.filter(s=>s.emp.deptId===activeDept);
  const vAll=allRows.filter(s=>s.emp.deptId===activeDept);
  const vGross=vPf.reduce((s,r)=>s+r.baseSal,0);
  const vBasis=vPf.reduce((s,r)=>s+r.pfWage,0);
  const vPFt=vPf.reduce((s,r)=>s+r.pfAmt,0);
  const vESI=vPf.reduce((s,r)=>s+r.esiAmt,0);

  const norm=s=>s?s.toLowerCase().replace(/[^a-z]/g,""):"";

  const loadExtFile=(file)=>{
    const loadXLSX=()=>{
      const XLSX=window.XLSX;
      const reader=new FileReader();
      reader.onload=e=>{
        const rawWb=XLSX.read(e.target.result,{type:"array",cellFormula:true,bookVBA:true});
        const sheetName=rawWb.SheetNames[0];
        const ws=rawWb.Sheets[sheetName];
        const data=XLSX.utils.sheet_to_json(ws,{header:1,defval:null,raw:true});
        const blankRows=[];
        data.forEach((row,idx)=>{
          const uan=row[0];const name=row[1];const gross=row[2];
          if(uan&&name&&(gross===null||gross===0||gross===""||gross===undefined)){
            blankRows.push({rowIdx:idx,uan:String(uan),name:String(name).trim()});
          }
        });
        setExtFile({name:file.name,sheetName,data,blankRows,rawWb});
        setMergeResult(null);
      };
      reader.readAsArrayBuffer(file);
    };
    if(window.XLSX){loadXLSX();}
    else{const s=document.createElement("script");s.src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";s.onload=loadXLSX;document.head.appendChild(s);}
  };

  const doMerge=()=>{
    if(!extFile)return;
    const matched=[],unmatched=[],notInExt=[];
    const ourMap={};
    allRows.forEach(s=>{ourMap[norm(s.emp.name)]=s;});
    const mergedData=extFile.data.map(r=>[...r]);
    extFile.blankRows.forEach(br=>{
      const bn=norm(br.name);
      const bnWords=br.name.trim().toLowerCase().split(/\s+/).filter(w=>w.length>2);
      let our=ourMap[bn];
      if(!our){
        const keys=Object.keys(ourMap);
        const key=keys.find(k=>bnWords.some(w=>w.length>=4&&k.includes(w)));
        if(key)our=ourMap[key];
      }
      if(our){
        const basis=Math.round(our.pfWage);const epsBasis=Math.min(basis,15000);
        const epf=Math.round(basis*PF_RATE);const eps=Math.round(epsBasis*0.0833);const diff=epf-eps;
        const ncp=our.daysWorked===0?26:0;
        mergedData[br.rowIdx]=[br.uan,br.name,Math.round(our.baseSal),basis,epsBasis,basis,epf,eps,diff,ncp,0];
        matched.push({rowIdx:br.rowIdx,extName:br.name,ourName:our.emp.name,gross:Math.round(our.baseSal),pf:epf,empId:our.emp.id,extUan:br.uan,existingUan:our.emp.uan||""});
      } else {unmatched.push(br.name);}
    });
    const allExtNames=extFile.data.filter(row=>row[0]&&row[1]).map(row=>norm(String(row[1])));
    allRows.forEach(s=>{
      const sn=norm(s.emp.name);
      const snWords=s.emp.name.trim().toLowerCase().split(/\s+/).filter(w=>w.length>2);
      const found=allExtNames.some(en=>en===sn||snWords.some(w=>w.length>=4&&en.includes(w)));
      if(!found) notInExt.push(s.emp.name);
    });
    setMergeResult({matched,unmatched,notInExt,mergedData});
    const initUans={};
    matched.forEach(m=>{if(!m.existingUan&&m.extUan)initUans[m.empId]=m.extUan;});
    setUanEdits(initUans);
  };

  const downloadMerged=()=>{
    if(!mergeResult||!extFile?.rawWb)return;
    const XLSX=window.XLSX;const wb=extFile.rawWb;const ws=wb.Sheets[extFile.sheetName];
    mergeResult.matched.forEach(m=>{const cellAddr=XLSX.utils.encode_cell({r:m.rowIdx,c:2});ws[cellAddr]={t:"n",v:m.gross};});
    const fname=extFile.name.replace(/\.xlsx?$/i,`_Consolidated_${MONTHS[month]}_${year}.xlsx`);
    XLSX.writeFile(wb,fname);
  };

  const saveUANs=(emps)=>{
    const updated=emps.map(e=>uanEdits[e.id]?{...e,uan:uanEdits[e.id]}:e);
    write({emps:updated,[`emps_${mkey}`]:updated});
    showToast(`✅ UAN saved for ${Object.keys(uanEdits).length} employees`);
  };

  const printPF=()=>{
    const w=window.open("","_blank","width=1100,height=800");
    w.document.write(`<!DOCTYPE html><html><head><title>PF Register</title><style>
      body{font-family:Arial,sans-serif;margin:0;padding:20px;font-size:11px;}
      h2{margin:0;font-size:15px;}
      .hdr{background:#1a3d6b;color:white;padding:12px 18px;border-radius:6px 6px 0 0;display:flex;justify-content:space-between;align-items:center;}
      .sub{font-size:10px;color:#aac4ff;margin-top:3px;}
      table{width:100%;border-collapse:collapse;margin-top:0;}
      th{background:#1a3d6b;color:white;padding:6px 7px;text-align:center;font-size:10px;white-space:nowrap;}
      th.left{text-align:left;}
      td{padding:5px 7px;border-bottom:1px solid #eee;text-align:right;font-size:11px;}
      td.left{text-align:left;}
      td.dept{font-size:9px;color:#888;}
      tr:nth-child(even) td{background:#f0f5ff;}
      tfoot td{background:#1a3d6b;color:white;font-weight:800;padding:7px;}
      .sign{margin-top:40px;display:flex;justify-content:space-between;font-size:11px;color:#666;}
      @media print{button{display:none!important;}}
    </style></head><body>
    <div class="hdr">
      <div><h2>🏛 PF Register — Koviloor Madalayam</h2>
      <div class="sub">${MONTHS[month]} ${year} &nbsp;|&nbsp; ${pfRows.length} eligible staff &nbsp;|&nbsp; All Departments Combined</div></div>
      <button onclick="window.print()" style="background:#d4780a;color:white;border:none;padding:8px 18px;border-radius:5px;cursor:pointer;font-weight:700;">🖨️ Print</button>
    </div>
    <table>
      <thead><tr>
        <th class="left">#</th><th class="left">Employee</th><th class="left">Dept</th>
        <th>Gross Earned</th><th>PF Wages (70% Basic)</th><th>PF @ 12%</th>
        <th>Ee Share (8.33%)</th><th>Er Share (3.67%)</th>
      </tr></thead>
      <tbody>${allRows.map((s,i)=>{
        const basis=s.pfWage;const ee=r2(Math.min(basis,15000)*0.0833);const er=r2(s.pfAmt-ee);
        const dept=depts.find(d=>d.id===s.emp.deptId);
        return`<tr>
          <td class="left">${i+1}</td><td class="left"><b>${s.emp.name}</b></td><td class="left dept">${dept?.name||""}</td>
          <td>${s.baseSal>0?`₹${fi(s.baseSal)}`:'<span style="color:#bbb">Absent</span>'}</td>
          <td>${basis>0?`₹${fi(basis)}`:"—"}</td><td>${s.pfAmt>0?`₹${fi(s.pfAmt)}`:"—"}</td>
          <td>${ee>0?`₹${fi(ee)}`:"—"}</td><td>${er>0?`₹${fi(er)}`:"—"}</td>
        </tr>`;}).join("")}
      </tbody>
      <tfoot><tr>
        <td colspan="3" class="left">TOTAL — ${pfRows.length} staff</td>
        <td>₹${fi(totGross)}</td><td>₹${fi(totBasis)}</td><td>₹${fi(totPF)}</td>
        <td>₹${fi(pfRows.reduce((s,r)=>s+r2(Math.min(r.pfWage,15000)*0.0833),0))}</td>
        <td>₹${fi(pfRows.reduce((s,r)=>s+r2(r.pfAmt-r2(Math.min(r.pfWage,15000)*0.0833)),0))}</td>
      </tr></tfoot>
    </table>
    <div class="sign"><span>Prepared by: ___________________</span><span>Verified by: ___________________</span><span>Authorised by: ___________________</span></div>
    </body></html>`);
    w.document.close();
  };

  const downloadXLS=()=>{
    const script=document.createElement("script");
    script.src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
    script.onload=()=>{
      const XLSX=window.XLSX;
      const header=["UAN","Member Name","Gross Wages","EPF Wages","EPS Wages","EDLI Wages","EPF Contribution due","EPS Contribution due","EPF EPS Diff","NCP Days","Refund of Advances"];
      const dataRows=allRows.map(s=>{
        const basis=Math.round(s.pfWage);
        const epsBasis=Math.min(basis,15000);const epf=Math.round(basis*PF_RATE);const eps=Math.round(epsBasis*0.0833);
        return [s.emp.uan||"",s.emp.name,Math.round(s.baseSal),basis,epsBasis,basis,epf,eps,epf-eps,s.daysWorked===0?26:0,0];
      });
      const ws=XLSX.utils.aoa_to_sheet([header,...dataRows]);
      ws["!cols"]=[{wch:15},{wch:30},{wch:12},{wch:12},{wch:12},{wch:12},{wch:18},{wch:18},{wch:14},{wch:10},{wch:18}];
      const wb2=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb2,ws,"PF Upload");
      XLSX.writeFile(wb2,`PF_Upload_${MONTHS[month]}_${year}.xlsx`);
    };
    document.head.appendChild(script);
  };

  const downloadESIXLS=()=>{
    const loadXLSX=()=>{
      const XLSX=window.XLSX;
      const title=[`ESI ${MONTHS[month].toUpperCase()}-${year}`,...Array(9).fill(null)];
      const header=["S.No","Name","Designation","ESI NUMBER","Fixed Salary","Loss of Pay","Net Salary","Wages","ESI 0.75%","ESI 3.25%"];
      const dataRows=[];let sno=1,totFixed=0,totLop=0,totNet=0,totBasic=0,totEE=0,totER=0;
      const deptGroups={};
      allRows.filter(s=>s.esiOk).forEach(s=>{const dname=depts.find(d=>d.id===s.emp.deptId)?.name||"Other";if(!deptGroups[dname])deptGroups[dname]=[];deptGroups[dname].push(s);});
      Object.entries(deptGroups).forEach(([dname,emps])=>{
        dataRows.push([dname,...Array(9).fill(null)]);
        emps.forEach(s=>{
          const fixed=r2(fv(s.emp.rate));const net=s.emp.fixed?fixed:r2(s.baseSal);const lop=r2(fixed-net);
          const basic=r2(net*rulesFor(year,month).basicPct);const ee=r2(basic*ESI_RATE);const er=r2(basic*ESI_ER_RATE);
          dataRows.push([sno,s.emp.name,"",s.emp.esino||"",fixed,lop||null,net,basic,ee,er]);
          totFixed+=fixed;totLop+=lop;totNet+=net;totBasic+=basic;totEE+=ee;totER+=er;sno++;
        });
      });
      dataRows.push(["TOTAL",null,null,null,r2(totFixed),r2(totLop),r2(totNet),r2(totBasic),r2(totEE),r2(totER)]);
      dataRows.push(Array(10).fill(null));dataRows.push(Array(10).fill(null));
      dataRows.push([`Employees Contribution 0.75%   =`,null,null,`RS. ${Math.round(totEE)}`,...Array(6).fill(null)]);
      dataRows.push(Array(10).fill(null));
      dataRows.push([`Employers Contribution: 3.25%  =`,null,null,`RS. ${Math.round(totER)}`,...Array(6).fill(null)]);
      dataRows.push(Array(10).fill(null));
      dataRows.push([`Total ESI Amt                  =`,null,null,`RS. ${Math.round(totEE+totER)}`,...Array(6).fill(null)]);
      const ws=XLSX.utils.aoa_to_sheet([title,header,...dataRows]);
      ws["!cols"]=[{wch:6},{wch:32},{wch:18},{wch:14},{wch:14},{wch:12},{wch:12},{wch:12},{wch:12},{wch:12}];
      const wb2=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb2,ws,`ESI-${MONTHS[month].substr(0,3)}'${String(year).substr(2)}`);
      XLSX.writeFile(wb2,`ESI_Upload_${MONTHS[month]}_${year}.xlsx`);
    };
    if(window.XLSX) loadXLSX();
    else{const s=document.createElement("script");s.src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";s.onload=loadXLSX;document.head.appendChild(s);}
  };

  const printESI=()=>{
    const w=window.open("","_blank","width=1100,height=800");
    const esiCalc=allRows.filter(s=>s.esiOk).map(s=>{
      const fixed=r2(fv(s.emp.rate));const net=s.emp.fixed?fixed:r2(s.baseSal);const lop=r2(fixed-net);
      const basis=r2(net*rulesFor(year,month).basicPct);const ee=r2(basis*ESI_RATE);const er=r2(basis*ESI_ER_RATE);
      return {...s,fixed,lop,net,basis,ee,er};
    });
    const totFixed=esiCalc.reduce((s,r)=>s+r.fixed,0),totLop=esiCalc.reduce((s,r)=>s+r.lop,0),totNet=esiCalc.reduce((s,r)=>s+r.net,0);
    const totBasis=esiCalc.reduce((s,r)=>s+r.basis,0),totEE=esiCalc.reduce((s,r)=>s+r.ee,0),totER=esiCalc.reduce((s,r)=>s+r.er,0);
    w.document.write(`<!DOCTYPE html><html><head><title>ESI Register</title><style>
      body{font-family:Arial,sans-serif;margin:0;padding:20px;font-size:11px;}
      h2{margin:0;font-size:15px;}
      .hdr{background:#145214;color:white;padding:12px 18px;border-radius:6px 6px 0 0;display:flex;justify-content:space-between;align-items:center;}
      .sub{font-size:10px;color:#a8e6a8;margin-top:3px;}
      table{width:100%;border-collapse:collapse;margin-top:0;}
      th{background:#145214;color:white;padding:6px 7px;text-align:center;font-size:10px;white-space:nowrap;}
      th.left{text-align:left;}
      td{padding:5px 7px;border-bottom:1px solid #eee;text-align:right;font-size:11px;}
      td.left{text-align:left;} td.dept{font-size:9px;color:#888;}
      tr:nth-child(even) td{background:#f0fff0;}
      tfoot td{background:#145214;color:white;font-weight:800;padding:7px;}
      .summary{margin-top:18px;background:#f0fff0;border:1px solid #86efac;border-radius:6px;padding:14px 20px;display:flex;gap:40px;}
      .sbox{text-align:center;} .sbox .lbl{font-size:9px;color:#145214;font-weight:700;text-transform:uppercase;} .sbox .val{font-size:16px;font-weight:900;color:#145214;}
      .sign{margin-top:40px;display:flex;justify-content:space-between;font-size:11px;color:#666;}
      .note{margin-top:12px;font-size:10px;color:#888;font-style:italic;}
      @media print{button{display:none!important;}}
    </style></head><body>
    <div class="hdr">
      <div><h2>🏥 ESI Register — Koviloor Madalayam</h2>
      <div class="sub">${MONTHS[month]} ${year} &nbsp;|&nbsp; ${allRows.length} eligible staff &nbsp;|&nbsp; All Departments</div></div>
      <button onclick="window.print()" style="background:#d4780a;color:white;border:none;padding:8px 18px;border-radius:5px;cursor:pointer;font-weight:700;">🖨️ Print</button>
    </div>
    <table>
      <thead><tr>
        <th class="left">#</th><th class="left">Employee</th><th class="left">Dept</th><th class="left">ESI No.</th>
        <th>Fixed Salary</th><th>Loss of Pay</th><th>Net Salary</th><th>ESI Wages</th><th>EE @ 0.75%</th><th>ER @ 3.25%</th><th>Total ESI</th>
      </tr></thead>
      <tbody>${esiCalc.map((s,i)=>{
        const dept=depts.find(d=>d.id===s.emp.deptId);
        return`<tr>
          <td class="left">${i+1}</td><td class="left"><b>${s.emp.name}</b></td>
          <td class="left dept">${dept?.name||""}</td>
          <td class="left" style="font-family:monospace;font-size:10px;">${s.emp.esino||'<span style="color:#bbb">—</span>'}</td>
          <td>₹${fi(s.fixed)}</td>
          <td style="color:${s.lop>0?"#c00":"#bbb"}">${s.lop>0?`₹${fi(s.lop)}`:"—"}</td>
          <td>₹${fi(s.net)}</td><td>${s.basis>0?`₹${fi(s.basis)}`:"—"}</td>
          <td style="color:#145214;font-weight:700;">${s.ee>0?`₹${fi(s.ee)}`:"—"}</td>
          <td style="color:#1a5a8b;font-weight:700;">${s.er>0?`₹${fi(s.er)}`:"—"}</td>
          <td><b>${(s.ee+s.er)>0?`₹${fi(r2(s.ee+s.er))}`:"—"}</b></td>
        </tr>`;}).join("")}
      </tbody>
      <tfoot><tr>
        <td colspan="4" class="left">TOTAL — ${allRows.length} staff</td>
        <td>₹${fi(r2(totFixed))}</td><td>₹${fi(r2(totLop))}</td><td>₹${fi(r2(totNet))}</td>
        <td>₹${fi(r2(totBasis))}</td><td>₹${fi(r2(totEE))}</td><td>₹${fi(r2(totER))}</td><td>₹${fi(r2(totEE+totER))}</td>
      </tr></tfoot>
    </table>
    <div class="summary">
      <div class="sbox"><div class="lbl">Employee Contribution (0.75%)</div><div class="val">₹${fi(r2(totEE))}</div></div>
      <div class="sbox"><div class="lbl">Employer Contribution (3.25%)</div><div class="val">₹${fi(r2(totER))}</div></div>
      <div class="sbox"><div class="lbl">Total ESI Payable</div><div class="val" style="color:#145214;font-size:20px;">₹${fi(r2(totEE+totER))}</div></div>
    </div>
    <div class="note">* Loss of Pay = (Fixed Salary ÷ 24) × days absent. ESI computed on Net Salary after LOP.</div>
    <div class="sign"><span>Prepared by: ___________________</span><span>Verified by: ___________________</span><span>Authorised by: ___________________</span></div>
    </body></html>`);
    w.document.close();
  };

  return(
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <div style={card}>
        <div style={{...sec,background:"#1a3d6b"}}>
          <span>🏛 PF &amp; ESI Register — {depts.find(x=>x.id===activeDept)?.name||""} — {MONTHS[month]} {year}</span>
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            <button onClick={printPF} style={btn("#1a3d6b","white",true)}>🖨️ Print PF Register</button>
            <button onClick={downloadXLS} style={btn(T.saffron,T.maroonD,true)}>⬇️ PF Upload XLS</button>
            <button onClick={printESI} style={btn("#145214","white",true)}>🖨️ Print ESI Register</button>
            <button onClick={downloadESIXLS} style={btn("#1a6b1a","white",true)}>⬇️ ESI Upload XLS</button>
          </div>
        </div>
        <div style={{padding:"12px 16px",display:"flex",gap:12,flexWrap:"wrap"}}>
          {[{label:"Eligible Staff",val:vPf.length,unit:"employees",bg:"#e8f0ff",tc:"#1a3d6b"},{label:"Total Gross",val:`₹${fi(vGross)}`,bg:"#fdf5e8",tc:T.maroon},{label:"PF Wages (70% Basic)",val:`₹${fi(vBasis)}`,bg:"#edf5ff",tc:"#1a3d6b"},{label:"Total PF (12%)",val:`₹${fi(vPFt)}`,bg:"#dbeafe",tc:"#1e3a8a"},{label:"Total ESI (0.75%)",val:`₹${fi(vESI)}`,bg:"#dcfce7",tc:"#14532d"},{label:"Grand Total",val:`₹${fi(vPFt+vESI)}`,bg:"#1a3d6b",tc:"white"}].map(x=>(
            <div key={x.label} style={{background:x.bg,borderRadius:8,padding:"10px 16px",textAlign:"center",minWidth:110}}>
              <div style={{fontSize:9,color:x.tc==="white"?"#aac4ff":T.muted,fontWeight:700,textTransform:"uppercase"}}>{x.label}</div>
              <div style={{fontSize:18,fontWeight:900,color:x.tc,marginTop:2}}>{x.val}</div>
            </div>
          ))}
        </div>
        <div style={{padding:"0 16px 12px"}}>
          <div style={{fontSize:11,color:T.muted,fontWeight:700,marginBottom:6}}>BY DEPARTMENT</div>
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            {depts.filter(dp=>dp.id===activeDept).map(dept=>{
              const dr=vPf.filter(s=>s.emp.deptId===dept.id);
              if(dr.length===0)return null;
              return <div key={dept.id} style={{background:T.saffronPale,border:`2px solid ${dept.color}`,borderRadius:6,padding:"5px 12px",fontSize:11}}>
                <b style={{color:dept.color}}>{dept.name}</b> · {dr.length} staff · PF ₹{fi(dr.reduce((s,r)=>s+r.pfAmt,0))} · ESI ₹{fi(dr.reduce((s,r)=>s+r.esiAmt,0))}
              </div>;
            })}
          </div>
        </div>
        <div style={{overflowX:"auto"}}>
          <table style={{borderCollapse:"collapse",width:"100%"}}>
            <thead><tr>
              <th style={{...thS,textAlign:"left",background:"#1a3d6b",minWidth:30}}>#</th>
              <th style={{...thS,textAlign:"left",background:"#1a3d6b",minWidth:150}}>Employee</th>
              <th style={{...thS,textAlign:"left",background:"#1a3d6b",minWidth:110}}>Dept</th>
              <th style={{...thS,background:"#2d3d6b"}}>Gross</th>
              <th style={{...thS,background:"#2d3d6b"}}>PF Wages (70% Basic)</th>
              <th style={{...thS,background:"#1a5a8b"}}>PF (12%)</th>
              <th style={{...thS,background:"#1a5a8b"}}>Ee (8.33%)</th>
              <th style={{...thS,background:"#1a5a8b"}}>Er (3.67%)</th>
              <th style={{...thS,background:"#145214"}}>ESI (0.75%)</th>
              <th style={{...thS,background:"#6b1a1a"}}>Total</th>
            </tr></thead>
            <tbody>{vAll.map((s,i)=>{
              const basis=s.pfWage;const ee=r2(Math.min(basis,15000)*0.0833);const er=r2(s.pfAmt-ee);
              const dept=depts.find(d=>d.id===s.emp.deptId);
              return <tr key={s.emp.id} style={{background:i%2===0?T.white:"#f0f5ff"}}>
                <td style={{...tdS,color:T.muted}}>{i+1}</td>
                <td style={tdL}><b>{s.emp.name}</b></td>
                <td style={{...tdL,fontSize:11,color:T.muted}}>{dept?.name}</td>
                <td style={{...tdS,color:s.baseSal>0?T.maroon:"#bbb"}}>{s.baseSal>0?`₹${fi(s.baseSal)}`:"Absent"}</td>
                <td style={{...tdS,color:"#2d3d6b"}}>{basis>0?`₹${fi(basis)}`:"—"}</td>
                <td style={{...tdS,color:"#1a5a8b",fontWeight:700}}>{s.pfAmt>0?`₹${fi(s.pfAmt)}`:"—"}</td>
                <td style={{...tdS,color:"#1a5a8b"}}>{ee>0?`₹${fi(ee)}`:"—"}</td>
                <td style={{...tdS,color:"#1a5a8b"}}>{er>0?`₹${fi(er)}`:"—"}</td>
                <td style={{...tdS,color:"#145214",fontWeight:700}}>{s.esiAmt>0?`₹${fi(s.esiAmt)}`:(s.emp.pfEsi&&!s.esiOk?<span style={{fontSize:10,color:T.muted}}>No ESI (&gt;21,000)</span>:"—")}</td>
                <td style={{...tdS,fontWeight:800,color:T.maroon}}>{(s.pfAmt+s.esiAmt)>0?`₹${fi(s.pfAmt+s.esiAmt)}`:"—"}</td>
              </tr>;
            })}</tbody>
            <tfoot><tr style={{background:"#1a3d6b"}}>
              <td colSpan={3} style={{...tdL,color:"white",fontWeight:700}}>TOTAL — {vPf.length} eligible staff</td>
              <td style={{...tdS,color:"#ffd080",fontWeight:800}}>₹{fi(vGross)}</td>
              <td style={{...tdS,color:"#aac4ff",fontWeight:800}}>₹{fi(vBasis)}</td>
              <td style={{...tdS,color:"#60a5fa",fontWeight:800}}>₹{fi(vPFt)}</td>
              <td style={{...tdS,color:"#60a5fa",fontWeight:800}}>₹{fi(vPf.reduce((s,r)=>s+r2(Math.min(r.pfWage,15000)*0.0833),0))}</td>
              <td style={{...tdS,color:"#60a5fa",fontWeight:800}}>₹{fi(vPf.reduce((s,r)=>s+r2(r.pfAmt-r2(Math.min(r.pfWage,15000)*0.0833)),0))}</td>
              <td style={{...tdS,color:"#86efac",fontWeight:800}}>₹{fi(vESI)}</td>
              <td style={{...tdS,color:T.saffronL,fontWeight:900,fontSize:14}}>₹{fi(vPFt+vESI)}</td>
            </tr></tfoot>
          </table>
        </div>
      </div>

      <div style={card}>
        <div style={{...sec,background:"#4a2800"}}>
          <span>📋 Upload PF & ESI Account Numbers</span>
          <span style={{fontSize:11,opacity:0.7,fontWeight:400}}>Excel with Name · UAN · ESI Number → saves both to employee master</span>
        </div>
        <div style={{padding:16}}>
          <div style={{fontSize:12,color:T.muted,marginBottom:10}}>Upload an Excel file with columns: <b>Name</b>, <b>UAN</b>, <b>ESI Number</b> (any column order).</div>
          <div style={{fontSize:11,color:T.muted,background:T.saffronPale,padding:10,borderRadius:6,marginBottom:14}}><b>Expected format:</b> Row 1 = headers, Row 2+ = data. App matches employees by name.</div>
          <div style={{display:"flex",gap:12,alignItems:"center",flexWrap:"wrap",marginBottom:14}}>
            <input ref={acctUploadRef} type="file" accept=".xlsx,.xls,.csv" style={{display:"none"}}
              onChange={e=>{if(e.target.files[0])importAcctNumbers(e.target.files[0]);e.target.value="";}}/>
            <button onClick={()=>acctUploadRef.current.click()} style={{...btn("#4a2800","white"),fontSize:13}}>📂 Upload Account Numbers File</button>
            {acctResult&&<div style={{fontSize:12,fontWeight:700,color:acctResult.saved>0?"#14532d":"#7f1d1d"}}>✅ {acctResult.saved} employees updated · {acctResult.notFound} not matched</div>}
          </div>
          {acctResult&&acctResult.details.length>0&&(
            <table style={{borderCollapse:"collapse",width:"100%",fontSize:11}}>
              <thead><tr>
                <th style={{...thS,textAlign:"left",background:"#4a2800"}}>Our Employee</th>
                <th style={{...thS,textAlign:"left",background:"#4a2800"}}>Matched As</th>
                <th style={{...thS,background:"#1a3d6b",minWidth:130}}>UAN</th>
                <th style={{...thS,background:"#145214",minWidth:130}}>ESI Number</th>
                <th style={{...thS,background:"#4a2800"}}>Status</th>
              </tr></thead>
              <tbody>{acctResult.details.map((d,i)=>(
                <tr key={i} style={{background:i%2===0?T.white:"#fdf8f0"}}>
                  <td style={tdL}><b>{d.ourName}</b></td>
                  <td style={{...tdL,color:T.muted,fontSize:10}}>{d.extName}</td>
                  <td style={{...tdS,fontFamily:"monospace",color:"#1a3d6b"}}>{d.uan||"—"}</td>
                  <td style={{...tdS,fontFamily:"monospace",color:"#145214"}}>{d.esino||"—"}</td>
                  <td style={{...tdS,fontWeight:700,color:d.status==="saved"?"#14532d":d.status==="notfound"?"#7f1d1d":T.muted}}>
                    {d.status==="saved"?"✅ Updated":d.status==="notfound"?"❌ Not found":"—"}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </div>

      <div style={card}>
        <div style={{...sec,background:"#1a3d6b"}}>
          <span>🔑 Import UANs from Consolidated File</span>
          <span style={{fontSize:11,opacity:0.7,fontWeight:400}}>Upload the consolidated Trust PF file → matches our employees by name → saves UANs</span>
        </div>
        <div style={{padding:16}}>
          <div style={{fontSize:12,color:T.muted,marginBottom:12}}>Upload the final consolidated Trust PF file. The app will scan all rows, match employees by name, and save UAN numbers.</div>
          <div style={{display:"flex",gap:12,alignItems:"center",flexWrap:"wrap",marginBottom:16}}>
            <input ref={uanImportRef} type="file" accept=".xlsx,.xls" style={{display:"none"}}
              onChange={e=>{if(e.target.files[0])importUANs(e.target.files[0],false);e.target.value="";}}/>
            <input ref={uanForceRef} type="file" accept=".xlsx,.xls" style={{display:"none"}}
              onChange={e=>{if(e.target.files[0])importUANs(e.target.files[0],true);e.target.value="";}}/>
            <button onClick={()=>uanImportRef.current.click()} style={{...btn("#1a3d6b","white"),fontSize:13}}>📂 Upload Consolidated PF File</button>
            <button onClick={()=>uanForceRef.current.click()} style={{...btn("#7f1d1d","white",true),fontSize:12}}>🔄 Force Re-import (overwrite existing UANs)</button>
            {uanImportResult&&<div style={{fontSize:12,color:uanImportResult.forced?"#7f1d1d":"#14532d",fontWeight:700}}>
              {uanImportResult.forced?"🔄":"✅"} {uanImportResult.saved} UANs saved · {uanImportResult.skipped} unchanged · {uanImportResult.notFound} not matched
            </div>}
          </div>
          {uanImportResult&&uanImportResult.details.length>0&&(
            <table style={{borderCollapse:"collapse",width:"100%",fontSize:11}}>
              <thead><tr>
                <th style={{...thS,textAlign:"left",background:"#1a3d6b"}}>Our Employee</th>
                <th style={{...thS,textAlign:"left",background:"#1a3d6b"}}>Matched in file as</th>
                <th style={{...thS,background:"#1a3d6b"}}>UAN</th>
                <th style={{...thS,background:"#1a3d6b"}}>Status</th>
              </tr></thead>
              <tbody>{uanImportResult.details.map((d,i)=>(
                <tr key={i} style={{background:i%2===0?T.white:"#f0f5ff"}}>
                  <td style={tdL}><b>{d.ourName}</b></td>
                  <td style={{...tdL,color:T.muted}}>{d.extName}</td>
                  <td style={{...tdS,fontFamily:"monospace"}}>{d.uan}</td>
                  <td style={{...tdS,color:d.status==="saved"?"#14532d":d.status==="existing"?"#1a3d6b":"#7f1d1d",fontWeight:700}}>
                    {d.status==="saved"?"✅ Saved":d.status==="existing"?"✓ Already had":d.status==="notfound"?"❌ Not found":""}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </div>

      <div style={card}>
        <div style={{...sec,background:"#2d4a1a"}}>
          <span>🔀 Consolidate with Other Institution's PF File</span>
          <span style={{fontSize:11,opacity:0.7,fontWeight:400}}>Upload their Excel → app fills blanks from our payroll → download merged file</span>
        </div>
        <div style={{padding:16}}>
          <div style={{display:"flex",gap:12,alignItems:"center",flexWrap:"wrap",marginBottom:16}}>
            <input ref={extRef} type="file" accept=".xlsx,.xls" style={{display:"none"}}
              onChange={e=>{if(e.target.files[0])loadExtFile(e.target.files[0]);}}/>
            <button onClick={()=>extRef.current.click()} style={{...btn("#2d4a1a","white"),fontSize:13}}>📂 Upload Institution Excel</button>
            {extFile&&<div style={{fontSize:12,color:"#2d4a1a",fontWeight:700}}>✅ {extFile.name} — {extFile.blankRows.length} blank rows found</div>}
          </div>
          {extFile&&extFile.blankRows.length>0&&!mergeResult&&(
            <div style={{marginBottom:14}}>
              <div style={{fontSize:11,fontWeight:700,color:T.muted,marginBottom:6}}>Blank rows in uploaded file ({extFile.blankRows.length} employees):</div>
              <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:12}}>
                {extFile.blankRows.map((br,i)=>(<span key={i} style={{background:"#fff3cd",border:"1px solid #f0c040",borderRadius:5,padding:"2px 8px",fontSize:11}}>{br.name}</span>))}
              </div>
              <button onClick={doMerge} style={{...btn("#1a5a00","white"),fontWeight:800,fontSize:13}}>🔀 Match &amp; Merge with Our Payroll</button>
            </div>
          )}
          {mergeResult&&(
            <div>
              <div style={{display:"flex",gap:10,flexWrap:"wrap",marginBottom:14}}>
                <div style={{background:"#dcfce7",border:"1px solid #86efac",borderRadius:8,padding:"10px 16px",textAlign:"center"}}><div style={{fontSize:10,color:"#14532d",fontWeight:700}}>MATCHED</div><div style={{fontSize:22,fontWeight:900,color:"#14532d"}}>{mergeResult.matched.length}</div></div>
                <div style={{background:"#fee2e2",border:"1px solid #fca5a5",borderRadius:8,padding:"10px 16px",textAlign:"center"}}><div style={{fontSize:10,color:"#7f1d1d",fontWeight:700}}>NOT MATCHED</div><div style={{fontSize:22,fontWeight:900,color:"#7f1d1d"}}>{mergeResult.unmatched.length}</div></div>
                <div style={{background:"#fff3cd",border:"1px solid #f0c040",borderRadius:8,padding:"10px 16px",textAlign:"center"}}><div style={{fontSize:10,color:"#7a5c00",fontWeight:700}}>OUR STAFF NOT IN THEIR FILE</div><div style={{fontSize:22,fontWeight:900,color:"#7a5c00"}}>{mergeResult.notInExt.length}</div></div>
                <button onClick={downloadMerged} style={{...btn("#1a3d6b","white"),fontWeight:800,fontSize:14,alignSelf:"center",padding:"12px 24px"}}>⬇️ Download Consolidated Excel</button>
              </div>
              {mergeResult.matched.length>0&&(
                <div style={{marginBottom:10}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
                    <div style={{fontSize:11,fontWeight:700,color:"#14532d"}}>✅ Matched & filled ({mergeResult.matched.length} employees):</div>
                    <button onClick={()=>saveUANs(emps)} style={{...btn("#1a3d6b","white",true),fontSize:12}}>💾 Save UANs to Employee Master</button>
                  </div>
                  <table style={{borderCollapse:"collapse",width:"100%",fontSize:11}}>
                    <thead><tr>
                      <th style={{...thS,textAlign:"left",background:"#14532d"}}>Name in their file</th>
                      <th style={{...thS,textAlign:"left",background:"#14532d"}}>Our Employee</th>
                      <th style={{...thS,background:"#14532d"}}>Gross</th>
                      <th style={{...thS,background:"#14532d"}}>PF</th>
                      <th style={{...thS,background:"#1a3d6b",minWidth:150}}>UAN</th>
                    </tr></thead>
                    <tbody>{mergeResult.matched.map((m,i)=>(
                      <tr key={i} style={{background:i%2===0?"#f0faf4":"white"}}>
                        <td style={tdL}>{m.extName}</td><td style={tdL}>{m.ourName}</td>
                        <td style={tdS}>₹{fi(m.gross)}</td><td style={tdS}>₹{fi(m.pf)}</td>
                        <td style={{...tdS,padding:"4px 6px"}}>
                          {m.existingUan
                            ? <span style={{fontFamily:"monospace",color:"#14532d",fontWeight:700}}>{m.existingUan} ✓</span>
                            : <input type="text" value={uanEdits[m.empId]||m.extUan||""} onChange={e=>setUanEdits(p=>({...p,[m.empId]:e.target.value}))} placeholder="Enter UAN"
                                style={{...inp(140),fontFamily:"monospace",fontSize:11,padding:"3px 6px",background:uanEdits[m.empId]?"#e8f5e9":"#fff8dc"}}/>
                          }
                        </td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
              {mergeResult.unmatched.length>0&&(<div style={{marginBottom:10}}>
                <div style={{fontSize:11,fontWeight:700,color:"#7f1d1d",marginBottom:4}}>❌ Could not match — fill manually in downloaded file:</div>
                <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>{mergeResult.unmatched.map((n,i)=>(<span key={i} style={{background:"#fee2e2",border:"1px solid #fca5a5",borderRadius:5,padding:"2px 8px",fontSize:11}}>{n}</span>))}</div>
              </div>)}
              {mergeResult.notInExt.length>0&&(<div>
                <div style={{fontSize:11,fontWeight:700,color:"#7a5c00",marginBottom:4}}>⚠️ Our employees not found in their file:</div>
                <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>{mergeResult.notInExt.map((n,i)=>(<span key={i} style={{background:"#fff3cd",border:"1px solid #f0c040",borderRadius:5,padding:"2px 8px",fontSize:11}}>{n}</span>))}</div>
              </div>)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── PAYSLIPS ──────────────────────────────────────────────────────
function PayslipTab({settle,depts,activeDept,month,year}){
  const [sel,setSel]=useState(null);
  const dept=depts.find(d=>d.id===activeDept);
  const rows=settle.filter(s=>s.emp.deptId===activeDept);
  const disp=sel===null?rows:rows.filter(s=>s.emp.id===sel);
  const printSlip=s=>{
    const w=window.open("","_blank","width=600,height=760");
    w.document.write(`<!DOCTYPE html><html><head><title>Payslip</title><style>body{font-family:Georgia,serif;margin:0;padding:20px;background:#fef9f0;color:#2d1a0e;font-size:13px;}.hdr{background:#6b1a1a;color:white;padding:14px 18px;border-radius:8px 8px 0 0;display:flex;justify-content:space-between;align-items:center;}.hdr h2{margin:0;font-size:15px;}.sub{font-size:10px;opacity:.65;margin-top:3px;}.badge{background:#d4780a;color:#4a0e0e;padding:4px 12px;border-radius:5px;font-weight:800;font-size:12px;}.body{border:2px solid #e8d5b0;border-top:none;border-radius:0 0 8px 8px;padding:16px;background:white;}.sec{font-size:10px;font-weight:700;color:#8a7060;letter-spacing:.08em;text-transform:uppercase;margin:12px 0 6px;}.row{display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid #f5efe3;font-size:12px;}.lbl{color:#8a7060;}.val{font-weight:600;}.tot{display:flex;justify-content:space-between;font-weight:800;font-size:14px;padding:8px 0;border-top:2px solid #e8d5b0;margin-top:4px;}.net{background:#fdf3e3;border:2px solid #d4780a;border-radius:8px;padding:14px 18px;display:flex;justify-content:space-between;align-items:center;margin-top:14px;}.netlbl{font-weight:700;font-size:15px;}.netval{font-weight:900;font-size:26px;color:#6b1a1a;}.grid{display:grid;grid-template-columns:1fr 1fr;gap:0 20px;}.footer{margin-top:12px;font-size:10px;color:#8a7060;text-align:center;border-top:1px dashed #e8d5b0;padding-top:8px;}@media print{button{display:none!important;}}</style></head><body>
    <div class="hdr"><div><h2>🛕 Koviloor Madalayam</h2><div class="sub">${dept?.name} · ${s.emp.name} · ${MONTHS[month]} ${year}</div></div><div class="badge">${s.daysWorked} Days</div></div>
    <div class="body">
      <div class="sec">Earnings</div>
      <div class="grid"><div><div class="row"><span class="lbl">Basic 70% (${s.daysWorked}d)</span><span class="val">₹${fi(s.basicPart)}</span></div><div class="row"><span class="lbl">HRA 30%</span><span class="val">₹${fi(s.hraPart)}</span></div></div><div><div class="row"><span class="lbl">OT Pay</span><span class="val">${s.otPay>0?"₹"+fi(s.otPay):"Nil"}</span></div></div></div>
      <div class="tot"><span>Gross</span><span style="color:#1a6b3a">₹${fi(s.gross)}</span></div>
      <div class="sec">Deductions</div>
      <div class="grid"><div><div class="row"><span class="lbl">Advance</span><span class="val">−₹${fi(s.advAmt)}</span></div><div class="row"><span class="lbl">Loan Deduction</span><span class="val">−₹${fi(s.lnDed)}</span></div>${s.lnBal>0?`<div class="row"><span class="lbl" style="font-size:11px">Loan Balance c/f</span><span class="val" style="font-size:11px">₹${fi(s.lnBal)}</span></div>`:""}</div><div><div class="row"><span class="lbl">PF</span><span class="val">−₹${fi(s.pfAmt)}</span></div><div class="row"><span class="lbl">ESI</span><span class="val">−₹${fi(s.esiAmt)}</span></div>${s.rentAmt>0?`<div class="row"><span class="lbl">Accommodation Rent</span><span class="val">−₹${fi(s.rentAmt)}</span></div>`:""}</div></div>
      <div class="tot"><span>Total Deductions</span><span style="color:#8b1a1a">−₹${fi(s.totalDed)}</span></div>
      <div class="net"><span class="netlbl">NET SALARY</span><span class="netval">₹${fi(s.net)}</span></div>
      <div class="footer">Koviloor Madalayam · ${dept?.name} · ${MONTHS[month]} ${year}</div>
    </div><br/><button onclick="window.print()" style="padding:10px 24px;background:#6b1a1a;color:white;border:none;border-radius:6px;cursor:pointer;font-size:13px;font-weight:700;">🖨️ Print / Save PDF</button>
    </body></html>`);w.document.close();
  };
  return(
    <div>
      <div style={{...card,marginBottom:12}}>
        <div style={sec}><span>🧾 Payslips — {dept?.name} — {MONTHS[month]} {year}</span><button onClick={()=>disp.forEach(s=>printSlip(s))} style={btn(T.saffron,T.maroonD,true)}>🖨️ Print All</button></div>
        <div style={{padding:"8px 14px",display:"flex",gap:6,flexWrap:"wrap"}}>
          <button onClick={()=>setSel(null)} style={btn(sel===null?T.maroon:"#e8d5b0",sel===null?"white":T.text,true)}>All</button>
          {rows.map(s=><button key={s.emp.id} onClick={()=>setSel(s.emp.id)} style={btn(sel===s.emp.id?T.maroonL:"#e8d5b0",sel===s.emp.id?"white":T.text,true)}>{s.emp.name}</button>)}
        </div>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(310px,1fr))",gap:14}}>
        {disp.map(s=>(
          <div key={s.emp.id} style={{...card,marginBottom:0,border:`2px solid ${T.border}`}}>
            <div style={{background:T.maroon,color:"white",padding:"10px 16px",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div><div style={{fontWeight:700,fontSize:14}}>{s.emp.name}</div><div style={{fontSize:10,opacity:0.6,marginTop:1}}>{dept?.name} · {MONTHS[month]} {year}</div></div>
              <div style={{display:"flex",gap:6,alignItems:"center"}}>
                <div style={{background:T.saffron,color:T.maroonD,borderRadius:5,padding:"3px 9px",fontWeight:800,fontSize:12}}>{s.daysWorked}d</div>
                <button onClick={()=>printSlip(s)} style={{...btn("rgba(255,255,255,0.15)","white",true),padding:"3px 8px"}}>🖨️</button>
              </div>
            </div>
            <div style={{padding:14}}>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"0 12px",marginBottom:10}}>
                <div>
                  <div style={{fontSize:10,fontWeight:700,color:T.success,marginBottom:5}}>EARNINGS</div>
                  {[{l:`Basic 70% (${s.daysWorked}d)`,v:s.basicPart},{l:"HRA 30%",v:s.hraPart},{l:"OT Pay",v:s.otPay}].map(x=>(
                    <div key={x.l} style={{display:"flex",justifyContent:"space-between",fontSize:12,marginBottom:3,paddingBottom:3,borderBottom:`1px solid ${T.border}`}}>
                      <span style={{color:T.muted}}>{x.l}</span><span style={{fontWeight:600}}>₹{fi(x.v)}</span>
                    </div>
                  ))}
                  <div style={{display:"flex",justifyContent:"space-between",fontSize:13,fontWeight:800,paddingTop:3}}><span>Gross</span><span style={{color:T.success}}>₹{fi(s.gross)}</span></div>
                </div>
                <div>
                  <div style={{fontSize:10,fontWeight:700,color:T.danger,marginBottom:5}}>DEDUCTIONS</div>
                  {[{l:"Advance",v:s.advAmt,c:T.danger},{l:"Loan",v:s.lnDed,c:T.danger},{l:"PF",v:s.pfAmt,c:T.blue},{l:"ESI",v:s.esiAmt,c:T.green},{l:"Rent",v:s.rentAmt,c:"#7a3d00"}].map(x=>(
                    <div key={x.l} style={{display:"flex",justifyContent:"space-between",fontSize:12,marginBottom:3,paddingBottom:3,borderBottom:`1px solid ${T.border}`}}>
                      <span style={{color:T.muted}}>{x.l}</span><span style={{fontWeight:600,color:x.v>0?x.c:T.muted}}>−₹{fi(x.v)}</span>
                    </div>
                  ))}
                  {s.lnBal>0&&<div style={{fontSize:10,color:T.muted,marginTop:2}}>Loan c/f: ₹{fi(s.lnBal)}</div>}
                </div>
              </div>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",background:T.saffronPale,border:`1px solid ${T.border}`,borderRadius:7,padding:"10px 14px"}}>
                <span style={{fontWeight:700,fontSize:13,color:T.maroon}}>NET SALARY</span>
                <span style={{fontWeight:900,fontSize:20,color:s.net<0?T.danger:T.maroon}}>₹{fi(s.net)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── BANK UPLOAD ───────────────────────────────────────────────────
function BankTab({settle,depts,activeDept,month,year,dbAcc,write,d}){
  const dept=depts.find(dd=>dd.id===activeDept);
  const deptDbAcc=d[`dbAcc_${activeDept}`]||"";
  const commonDepts=depts.filter(dd=>!dd.separateBank);
  const commonRows=settle.filter(s=>commonDepts.some(dd=>dd.id===s.emp.deptId)&&s.net>0&&s.emp.acc);
  const deptRows=settle.filter(s=>s.emp.deptId===activeDept&&s.net>0&&s.emp.acc);
  const deptTotal=deptRows.reduce((s,r)=>s+r.net,0);
  const commonTotal=commonRows.reduce((s,r)=>s+r.net,0);

  const buildXLS=(rows,debitAcc,filename)=>{
    const script=document.createElement("script");
    script.src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
    script.onload=()=>{
      const XLSX=window.XLSX;
      const narr=`Salary ${MONTHS[month].substr(0,3)}${String(year).substr(2)}`;
      const header=["Transaction type \n(Within Bank (WIB)/\nNEFT (NFT)/\nRTGS (RTG)/\nIMPS (IFC))","Amount (₹)\n(Should not be more than 15 digit including decimals and paise)","Debit Account no\nShould be exactly 12 digit","IFSC (Always 11 character alphanumeric and 5th character always 0 (zero)) (For ICICI bank accounts keep it blank)","Beneficiary Account No (Max length for other bank 34 character alphanumeric and for ICICI Bank 12 digit number )","Beneficiary Name (Max length 32 Character) (No Special Character is allowed but Space is allowed)","Remarks for Client\n(should not be more than 21 characters)","Remarks for Beneficiary\n(should not be more than 30 characters)"];
      const dataRows=rows.map(s=>{
        const txnType=(!s.emp.ifsc||s.emp.ifsc.toUpperCase().startsWith("ICIC"))?"WIB":"NFT";
        const ifsc=txnType==="WIB"?"":s.emp.ifsc;
        const bName=s.emp.name.substring(0,32).replace(/[^a-zA-Z0-9 ]/g,"");
        return [txnType,Math.round(s.net),debitAcc,ifsc,s.emp.acc,bName,narr,narr];
      });
      const ws=XLSX.utils.aoa_to_sheet([header,...dataRows]);
      ws["!cols"]=[{wch:18},{wch:20},{wch:20},{wch:30},{wch:34},{wch:32},{wch:22},{wch:30}];
      const wb2=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb2,ws,"Sheet1");
      XLSX.writeFile(wb2,filename,{bookType:"xls"});
    };
    document.head.appendChild(script);
  };

  return(
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <RefundCard {...{settle,depts,month,year,d}}/>
      <div style={card}>
        <div style={{...sec,background:"#1a3d6b"}}>
          <span>🏦 Combined Bank Upload — {MONTHS[month]} {year}</span>
          <span style={{fontSize:11,opacity:0.7}}>All departments sharing common account</span>
        </div>
        <div style={{padding:14,display:"flex",gap:14,alignItems:"flex-end",flexWrap:"wrap"}}>
          <div>
            <label style={{display:"block",fontSize:10,color:T.muted,fontWeight:700,marginBottom:3}}>COMMON DEBIT ACCOUNT</label>
            <input value={d[`dbAcc_common`]||""} onChange={e=>write({dbAcc_common:e.target.value})} style={{...inp(220),fontFamily:"monospace"}} placeholder="Shared institution account number"/>
          </div>
          <button onClick={()=>buildXLS(commonRows,d[`dbAcc_common`]||"",`PAB_Combined_${MONTHS[month]}_${year}.xls`)} style={{...btn("#1a3d6b","white"),fontSize:13,fontWeight:800}}>⬇️ Download Combined XLS</button>
          <div style={{marginLeft:"auto",background:"#e8f0ff",border:"1px solid #b0c4f0",borderRadius:8,padding:"10px 18px",textAlign:"center"}}>
            <div style={{fontSize:10,color:T.muted,fontWeight:700}}>COMBINED TOTAL</div>
            <div style={{fontSize:22,fontWeight:900,color:"#1a3d6b"}}>₹{fi(commonTotal)}</div>
            <div style={{fontSize:11,color:T.muted}}>{commonRows.length} employees · {commonDepts.length} depts</div>
          </div>
        </div>
        <div style={{padding:"0 14px 10px"}}>
          <div style={{fontSize:11,color:T.muted,marginBottom:6}}>Included departments:</div>
          <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
            {commonDepts.map(dd=>{
              const cnt=settle.filter(s=>s.emp.deptId===dd.id&&s.net>0&&s.emp.acc).length;
              const tot=settle.filter(s=>s.emp.deptId===dd.id).reduce((s,r)=>s+r.net,0);
              return <div key={dd.id} style={{background:T.saffronPale,border:`2px solid ${dd.color}`,borderRadius:6,padding:"4px 10px",fontSize:11}}>
                <b style={{color:dd.color}}>{dd.name}</b> · {cnt} staff · ₹{fi(tot)}
              </div>;
            })}
          </div>
        </div>
      </div>

      <div style={card}>
        <div style={sec}>
          <span>🏦 {dept?.name} — {MONTHS[month]} {year}</span>
          {dept?.separateBank&&<span style={{background:"#dbeafe",color:"#1a3d6b",padding:"2px 8px",borderRadius:6,fontSize:11,fontWeight:700}}>Separate Account</span>}
        </div>
        <div style={{padding:14,display:"flex",gap:14,alignItems:"flex-end",flexWrap:"wrap"}}>
          <div>
            <label style={{display:"block",fontSize:10,color:T.muted,fontWeight:700,marginBottom:3}}>DEBIT ACCOUNT — {dept?.name}</label>
            <input value={deptDbAcc} onChange={e=>write({[`dbAcc_${activeDept}`]:e.target.value})} style={{...inp(220),fontFamily:"monospace"}} placeholder="Department account number"/>
          </div>
          <button onClick={()=>buildXLS(deptRows,deptDbAcc,`PAB_${dept?.name.replace(/[^a-zA-Z0-9]/g,"_")}_${MONTHS[month]}_${year}.xls`)} style={{...btn(T.saffron,T.maroonD),fontSize:13}}>⬇️ Download {dept?.name} XLS</button>
          <div style={{marginLeft:"auto",background:T.saffronPale,border:`1px solid ${T.border}`,borderRadius:8,padding:"10px 18px",textAlign:"center"}}>
            <div style={{fontSize:10,color:T.muted,fontWeight:700}}>DEPT TOTAL</div>
            <div style={{fontSize:22,fontWeight:900,color:T.maroon}}>₹{fi(deptTotal)}</div>
            <div style={{fontSize:11,color:T.muted}}>{deptRows.length} employees</div>
          </div>
        </div>
        <div style={{overflowX:"auto"}}>
          <table style={{borderCollapse:"collapse",width:"100%"}}>
            <thead><tr>
              <th style={{...thS,textAlign:"left"}}>Employee</th>
              <th style={{...thS,textAlign:"left"}}>Dept</th>
              <th style={{...thS,textAlign:"left"}}>Txn</th>
              <th style={{...thS,textAlign:"left"}}>Account No.</th>
              <th style={{...thS,textAlign:"left"}}>IFSC</th>
              <th style={thS}>Net Pay</th>
            </tr></thead>
            <tbody>{settle.filter(s=>s.emp.deptId===activeDept).map((s,i)=>{
              const txnType=(!s.emp.ifsc||s.emp.ifsc.toUpperCase().startsWith("ICIC"))?"WIB":"NFT";
              return(<tr key={s.emp.id} style={{background:i%2===0?T.white:"#fdf5e8"}}>
                <td style={tdL}><b>{s.emp.name}</b></td>
                <td style={{...tdL,fontSize:11,color:T.muted}}>{depts.find(dd=>dd.id===s.emp.deptId)?.name}</td>
                <td style={{...tdS,fontWeight:700,color:txnType==="WIB"?T.blue:T.green}}>{txnType}</td>
                <td style={{...tdL,fontFamily:"monospace",fontSize:12}}>{s.emp.acc||<span style={{color:T.muted,fontStyle:"italic"}}>Not set</span>}</td>
                <td style={{...tdL,fontFamily:"monospace",fontSize:12}}>{s.emp.ifsc||"—"}</td>
                <td style={{...tdS,fontWeight:700,color:s.net>0?T.maroon:T.muted}}>₹{fi(s.net)}</td>
              </tr>);
            })}</tbody>
          </table>
        </div>
      </div>
    </div>
  );
}


// ── RICE REGISTER ─────────────────────────────────────────────────
// 0.5 kg per day of attendance (full day = 0.5 kg, half day = 0.25 kg, absent = 0)
const RICE_PER_DAY_KG=0.5;
function RiceTab({emps,depts,activeDept,days,year,month,ga}){
  const dept=depts.find(x=>x.id===activeDept);
  const rows=emps.filter(e=>e.rice&&e.deptId===activeDept);
  const allRice=emps.filter(e=>e.rice);
  const kg=(e,day)=>{const v=ga(e.id,day);return v==null?0:fv(v)*RICE_PER_DAY_KG;};
  const empDays=e=>days.reduce((s,day)=>s+(ga(e.id,day)==null?0:fv(ga(e.id,day))),0);
  const empKg=e=>r2(empDays(e)*RICE_PER_DAY_KG);
  const dayKg=day=>rows.reduce((s,e)=>s+kg(e,day),0);
  const deptTotal=r2(rows.reduce((s,e)=>s+empKg(e),0));
  const grandTotal=r2(allRice.reduce((s,e)=>s+empKg(e),0));
  const fk=n=>n>0?(Math.round(n*100)/100).toString():"—";
  const cellStyle=v=>v===1?{bg:"#edf7f2",c:"#145a32"}:v===0.5?{bg:"#fff3e0",c:"#c97838"}:{bg:"",c:T.muted};

  const printRice=()=>{
    const w=window.open("","_blank","width=1200,height=800");
    w.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"/><title>Rice Register</title><style>
      body{font-family:Arial,sans-serif;margin:0;padding:16px;font-size:10px;color:#111;}
      h2{margin:0;font-size:15px;} .sub{font-size:10px;color:#666;margin:3px 0 10px;}
      table{border-collapse:collapse;width:100%;font-size:9px;}
      th{background:#6b1a1a;color:white;padding:4px 3px;text-align:center;border:1px solid #4a0e0e;}
      th.left,td.left{text-align:left;} td{padding:3px 2px;border:1px solid #ddd;text-align:center;}
      td.tot{font-weight:800;background:#fdf3e3;} tfoot td{background:#6b1a1a;color:white;font-weight:800;}
      .sign{margin-top:36px;display:flex;justify-content:space-between;font-size:11px;color:#666;}
      @media print{button{display:none!important;}}
    </style></head><body>
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <div><h2>🍚 Rice Register — ${dept?.name||""}</h2><div class="sub">${MONTHS[month]} ${year} · ${RICE_PER_DAY_KG} kg per day of attendance · ${rows.length} staff</div></div>
      <button onclick="window.print()" style="background:#d4780a;color:white;border:none;padding:8px 18px;border-radius:5px;cursor:pointer;font-weight:700;">🖨️ Print</button>
    </div>
    <table><thead><tr><th class="left">#</th><th class="left">Employee</th><th>Days</th>${days.map(d=>`<th>${d}</th>`).join("")}<th>Total kg</th></tr></thead>
    <tbody>${rows.map((e,i)=>`<tr><td class="left">${i+1}</td><td class="left"><b>${e.name}</b></td><td>${empDays(e)}</td>${days.map(d=>`<td>${ga(e.id,d)==null||fv(ga(e.id,d))===0?"":fk(kg(e,d))}</td>`).join("")}<td class="tot">${fk(empKg(e))}</td></tr>`).join("")}</tbody>
    <tfoot><tr><td class="left" colspan="3">TOTAL kg</td>${days.map(d=>`<td>${dayKg(d)>0?fk(dayKg(d)):""}</td>`).join("")}<td>${fk(deptTotal)}</td></tr></tfoot></table>
    <div class="sign"><span>Prepared by: ___________________</span><span>Issued by: ___________________</span><span>Authorised by: ___________________</span></div>
    </body></html>`);
    w.document.close();
  };

  return(
    <div style={card}>
      <div style={sec}>
        <span>🍚 Rice Register — {dept?.name} — {MONTHS[month]} {year}</span>
        <button onClick={printRice} style={btn(T.saffron,T.maroonD,true)}>🖨️ Print</button>
      </div>
      <div style={{padding:"12px 16px",display:"flex",gap:12,flexWrap:"wrap"}}>
        {[{l:"Eligible Staff (this dept)",v:rows.length},{l:"Rice — this dept",v:`${fk(deptTotal)} kg`},{l:"Rice — all departments",v:`${fk(grandTotal)} kg`,dark:true}].map(x=>(
          <div key={x.l} style={{background:x.dark?T.maroon:T.saffronPale,borderRadius:8,padding:"10px 16px",textAlign:"center",minWidth:130}}>
            <div style={{fontSize:9,color:x.dark?T.goldL:T.muted,fontWeight:700,textTransform:"uppercase"}}>{x.l}</div>
            <div style={{fontSize:18,fontWeight:900,color:x.dark?"white":T.maroon,marginTop:2}}>{x.v}</div>
          </div>
        ))}
      </div>
      <div style={{padding:"6px 16px 10px",fontSize:11,color:T.muted,fontFamily:"sans-serif"}}>💡 {RICE_PER_DAY_KG} kg for a full day · {RICE_PER_DAY_KG/2} kg for a half day · nothing for absent. Tick <b>Rice Eligible</b> in the Employees tab.</div>
      {rows.length===0?<div style={{padding:32,textAlign:"center",color:T.muted}}>No rice-eligible employees in this department.</div>:(
        <div style={{overflowX:"auto"}}>
          <table style={{borderCollapse:"collapse",minWidth:"100%"}}>
            <thead><tr>
              <th style={{...thS,textAlign:"left",minWidth:150,position:"sticky",left:0,zIndex:2}}>Employee</th>
              <th style={thS}>Days</th>
              {days.map(day=><th key={day} style={{...thS,minWidth:30,padding:"3px 1px"}}><div style={{fontSize:8,opacity:0.7}}>{DOW[dow(year,month,day)]}</div><div style={{fontSize:11}}>{day}</div></th>)}
              <th style={{...thS,background:T.saffron,color:T.maroonD}}>Total kg</th>
            </tr></thead>
            <tbody>{rows.map((e,i)=>{
              const rb=i%2===0?T.white:"#fdf5e8";
              return <tr key={e.id}>
                <td style={{...tdL,background:rb,position:"sticky",left:0,zIndex:1,fontWeight:600}}>{e.name}</td>
                <td style={{...tdS,background:rb,fontWeight:700,color:T.maroon,textAlign:"center"}}>{empDays(e)}</td>
                {days.map(day=>{const v=ga(e.id,day);const st=cellStyle(v);return <td key={day} style={{textAlign:"center",padding:"4px 1px",background:st.bg||rb,color:st.c,fontSize:11,fontWeight:700,borderLeft:`1px solid ${T.border}`}}>{v==null||fv(v)===0?"":fk(kg(e,day))}</td>;})}
                <td style={{...tdS,background:T.saffronPale,fontWeight:900,color:T.maroon,textAlign:"center"}}>{fk(empKg(e))}</td>
              </tr>;
            })}</tbody>
            <tfoot><tr style={{background:T.maroon,color:"white"}}>
              <td style={{...tdL,color:"white",fontWeight:700,background:T.maroon,position:"sticky",left:0}} colSpan={2}>TOTAL kg</td>
              {days.map(day=><td key={day} style={{...tdS,color:T.goldL,fontWeight:700,fontSize:10,textAlign:"center",padding:"4px 1px"}}>{dayKg(day)>0?fk(dayKg(day)):""}</td>)}
              <td style={{...tdS,color:T.goldL,fontWeight:900,textAlign:"center"}}>{fk(deptTotal)}</td>
            </tr></tfoot>
          </table>
        </div>
      )}
    </div>
  );
}


// ── PF / ESI EXCESS-DEDUCTION REFUND (Nov 2026 correction) ─────────
// November 2026 salary was paid with PF/ESI on the FULL salary (PF ceiling 25,000, ESI limit 21,000).
// The correct basis is 70% Basic. The difference deducted in excess is refunded through this bank file.
const PAID_RULES={basicPct:1,pfCap:25000,esiLimit:21000};
function RefundCard({settle,depts,month,year,d}){
  const [incEsi,setIncEsi]=useState(true);
  const [mode,setMode]=useState("NEFT");
  const [pdate,setPdate]=useState(()=>{const t=new Date();return `${String(t.getDate()).padStart(2,"0")}-${String(t.getMonth()+1).padStart(2,"0")}-${t.getFullYear()}`;});
  if(!(year===2026&&month===11)) return null;   // one-off correction: only November 2026 was paid on the full-salary basis
  const rows=settle.filter(s=>s.emp.pfEsi).map(s=>{
    const paidPf=r2(pfWageOf(s.baseSal,PAID_RULES)*PF_RATE);
    const paidEsi=esiOkOf(s.emp,s.baseSal,PAID_RULES)?r2(r2(s.baseSal*PAID_RULES.basicPct)*ESI_RATE):0;
    const exPf=Math.max(0,r2(paidPf-s.pfAmt));
    const exEsi=incEsi?Math.max(0,r2(paidEsi-s.esiAmt)):0;
    return {s,paidPf,paidEsi,exPf,exEsi,refund:Math.round(exPf+exEsi)};
  }).filter(r=>r.refund>0);
  const withAcc=rows.filter(r=>r.s.emp.acc);
  const total=rows.reduce((t,r)=>t+r.refund,0);
  const accOf=(emp)=>{const dp=depts.find(x=>x.id===emp.deptId);return (dp?.separateBank?d[`dbAcc_${emp.deptId}`]:d.dbAcc_common)||"";};
  const download=()=>{
    const go=()=>{
      const XLSX=window.XLSX;
      const hdr=["PYMT_PROD_TYPE_CODE","PYMT_MODE","DEBIT_ACC_NO","BNF_NAME","BENE_ACC_NO","BENE_IFSC","AMOUNT","DEBIT_NARR","CREDIT_NARR","MOBILE_NUM","EMAIL_ID","REMARK","PYMT_DATE","REF_NO","ADDL_INFO1","ADDL_INFO2","ADDL_INFO3","ADDL_INFO4","ADDL_INFO5"];
      const narr=`PF refund ${MONTHS[month]} ${year}`;
      const data=withAcc.map(r=>{
        const e=r.s.emp;const icici=(e.ifsc||"").toUpperCase().startsWith("ICIC");
        return ["PAB_VENDOR",icici?"WIB":mode,accOf(e),(e.bankName||e.name).replace(/[^a-zA-Z0-9 ]/g,"").substring(0,32),String(e.acc),e.ifsc||"",r.refund,"",narr,"","","",pdate,"","","","","",""];
      });
      const ws=XLSX.utils.aoa_to_sheet([hdr,...data]);
      data.forEach((_,i)=>["C","E","F"].forEach(c=>{const cell=ws[`${c}${i+2}`];if(cell){cell.t="s";cell.z="@";}}));
      const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Sheet1");
      XLSX.writeFile(wb,`PF_Refund_${MONTHS[month]}_${year}.xls`,{bookType:"xls"});
    };
    if(window.XLSX)go();
    else{const sc=document.createElement("script");sc.src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";sc.onload=go;document.head.appendChild(sc);}
  };
  return(
    <div style={card}>
      <div style={{...sec,background:"#7a4a00"}}>
        <span>↩ PF / ESI Excess Deduction Refund — {MONTHS[month]} {year}</span>
        <span style={{fontSize:11,opacity:0.8,fontWeight:400}}>Paid on full salary → correct basis 70% Basic</span>
      </div>
      <div style={{padding:14,display:"flex",gap:14,alignItems:"flex-end",flexWrap:"wrap",borderBottom:`1px solid ${T.border}`}}>
        <label style={{display:"flex",alignItems:"center",gap:6,fontSize:12,fontWeight:700,color:T.maroon,cursor:"pointer"}}>
          <input type="checkbox" checked={incEsi} onChange={e=>setIncEsi(e.target.checked)}/> Include ESI excess
        </label>
        <div><label style={{display:"block",fontSize:10,color:T.muted,fontWeight:700,marginBottom:3}}>PAYMENT MODE (non-ICICI)</label>
          <select value={mode} onChange={e=>setMode(e.target.value)} style={inp(110)}>{["NEFT","IMPS","RTGS","FT"].map(m=><option key={m}>{m}</option>)}</select></div>
        <div><label style={{display:"block",fontSize:10,color:T.muted,fontWeight:700,marginBottom:3}}>PAYMENT DATE (DD-MM-YYYY)</label>
          <input value={pdate} onChange={e=>setPdate(e.target.value)} style={inp(130)}/></div>
        <button onClick={download} disabled={withAcc.length===0} style={{...btn("#7a4a00","white"),fontWeight:800,fontSize:13,opacity:withAcc.length?1:0.4}}>⬇️ Download Refund XLS</button>
        <div style={{marginLeft:"auto",background:T.saffronPale,border:`1px solid ${T.border}`,borderRadius:8,padding:"10px 18px",textAlign:"center"}}>
          <div style={{fontSize:10,color:T.muted,fontWeight:700}}>TOTAL REFUND</div>
          <div style={{fontSize:22,fontWeight:900,color:T.maroon}}>₹{fi(total)}</div>
          <div style={{fontSize:11,color:T.muted}}>{rows.length} employees</div>
        </div>
      </div>
      {rows.length===0?<div style={{padding:24,textAlign:"center",color:T.muted}}>No excess deduction found for this month.</div>:(
        <div style={{overflowX:"auto"}}><table style={{borderCollapse:"collapse",width:"100%"}}>
          <thead><tr>
            <th style={{...thS,textAlign:"left"}}>Employee</th><th style={{...thS,textAlign:"left"}}>Dept</th>
            <th style={thS}>PF deducted</th><th style={thS}>PF correct</th><th style={{...thS,background:T.blue}}>PF excess</th>
            <th style={thS}>ESI deducted</th><th style={thS}>ESI correct</th><th style={{...thS,background:T.green}}>ESI excess</th>
            <th style={{...thS,background:T.saffron,color:T.maroonD}}>Refund</th><th style={{...thS,textAlign:"left"}}>Account</th>
          </tr></thead>
          <tbody>{rows.map((r,i)=>(
            <tr key={r.s.emp.id} style={{background:i%2===0?T.white:"#fdf5e8"}}>
              <td style={tdL}><b>{r.s.emp.name}</b></td>
              <td style={{...tdL,fontSize:11,color:T.muted}}>{depts.find(x=>x.id===r.s.emp.deptId)?.name}</td>
              <td style={tdS}>₹{fi(r.paidPf)}</td><td style={tdS}>₹{fi(r.s.pfAmt)}</td><td style={{...tdS,fontWeight:700,color:T.blue}}>₹{fi(r.exPf)}</td>
              <td style={tdS}>₹{fi(r.paidEsi)}</td><td style={tdS}>₹{fi(r.s.esiAmt)}</td><td style={{...tdS,fontWeight:700,color:T.green}}>{incEsi?`₹${fi(r.exEsi)}`:"—"}</td>
              <td style={{...tdS,fontWeight:900,color:T.maroon}}>₹{fi(r.refund)}</td>
              <td style={{...tdL,fontFamily:"monospace",fontSize:12}}>{r.s.emp.acc||<span style={{color:T.danger,fontSize:11}}>⚠ No account</span>}</td>
            </tr>))}
          </tbody>
          <tfoot><tr style={{background:"#7a4a00",color:"white"}}>
            <td colSpan={4} style={{...tdL,color:"white",fontWeight:700}}>TOTAL</td>
            <td style={{...tdS,color:"#aac4ff",fontWeight:800}}>₹{fi(rows.reduce((t,r)=>t+r.exPf,0))}</td><td colSpan={2}></td>
            <td style={{...tdS,color:"#90eeda",fontWeight:800}}>₹{fi(rows.reduce((t,r)=>t+r.exEsi,0))}</td>
            <td style={{...tdS,color:T.goldL,fontWeight:900}}>₹{fi(total)}</td><td></td>
          </tr></tfoot>
        </table></div>
      )}
      <div style={{padding:"8px 14px",fontSize:11,color:T.muted,fontFamily:"sans-serif"}}>Debit account is taken from the Bank Upload account entered for each employee's department (combined account unless the department has a separate account). ICICI accounts go as WIB.</div>
    </div>
  );
}

// ── EMPLOYEES ─────────────────────────────────────────────────────
function EmpsTab({emps,depts,activeDept,nid,write,d}){
  const dept=depts.find(x=>x.id===activeDept);
  const de=emps.filter(e=>e.deptId===activeDept);
  const [ed,setEd]=useState(null);
  const [xferEmp,setXferEmp]=useState(null); // {emp, newDeptId}
  const {year,month}=d;
  const mkey=`${year}_${month}`;

  // ── Scan all month snapshots for employees missing from live master ──
  const lostEmps=useMemo(()=>{
    const currentIds=new Set(emps.map(e=>e.id));
    const lost={};
    Object.keys(d).forEach(key=>{
      if(!key.startsWith('emps_'))return;
      const snap=d[key];
      if(!Array.isArray(snap))return;
      snap.forEach(emp=>{
        if(!currentIds.has(emp.id)&&!lost[emp.id]){
          // Only surface employees whose deptId matches a known dept
          if(depts.some(dd=>dd.id===emp.deptId)){
            lost[emp.id]={...emp,_foundIn:key};
          }
        }
      });
    });
    return Object.values(lost);
  },[emps,d,depts]);

  const restoreEmp=(emp)=>{
    const {_foundIn,...clean}=emp;
    const newEmps=[...emps,clean];
    write({emps:newEmps,[`emps_${mkey}`]:newEmps});
  };

  const saveEmp=()=>{
    if(!ed.name.trim()||!ed.rate)return;
    let newEmps,newNid=nid;
    if(ed.id===0){newEmps=[...emps,{...ed,id:nid,deptId:activeDept}];newNid=nid+1;}
    else newEmps=emps.map(e=>e.id===ed.id?{...ed}:e);
    write({emps:newEmps,nid:newNid,[`emps_${mkey}`]:newEmps});setEd(null);
  };

  // ── Transfer employee to a new dept, retroactively preserving history ──
  const doTransfer=()=>{
    if(!xferEmp?.newDeptId)return;
    const {emp,newDeptId}=xferEmp;
    const oldDeptId=emp.deptId;
    // Update live master with new dept
    const newEmps=emps.map(e=>e.id===emp.id?{...e,deptId:newDeptId}:e);
    const patch={emps:newEmps,[`emps_${mkey}`]:newEmps};
    // For every past month that has NO frozen snapshot, create one now using the OLD dept.
    // This prevents those months from falling back to live emps (which has the new dept).
    for(let i=1;i<=24;i++){
      let bm=month-i,by=year;
      while(bm<=0){bm+=12;by--;}
      const bmkey=`${by}_${bm}`;
      if(!d[`emps_${bmkey}`]){
        // Freeze this past month with old dept for the transferred employee
        patch[`emps_${bmkey}`]=newEmps.map(e=>e.id===emp.id?{...e,deptId:oldDeptId}:e);
      }
    }
    write(patch);
    setXferEmp(null);
  };

  return(
    <div style={card}>

      {/* ── Transfer Dialog ── */}
      {xferEmp&&(
        <div style={{position:"fixed",inset:0,background:"rgba(74,14,14,0.7)",zIndex:300,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
          <div style={{background:T.white,borderRadius:14,padding:28,width:460,maxWidth:"95vw",boxShadow:"0 20px 60px rgba(0,0,0,0.4)"}}>
            <div style={{textAlign:"center",fontSize:36,marginBottom:8}}>🔄</div>
            <div style={{fontWeight:800,fontSize:16,color:T.maroon,textAlign:"center",marginBottom:4}}>Transfer Employee</div>
            <div style={{fontSize:13,color:T.muted,textAlign:"center",marginBottom:16}}>
              Moving <b style={{color:T.text}}>{xferEmp.emp.name}</b> from <b style={{color:T.danger}}>{depts.find(dd=>dd.id===xferEmp.emp.deptId)?.name}</b>
            </div>
            <div style={{marginBottom:14}}>
              <label style={{display:"block",fontSize:10,color:T.muted,fontWeight:700,marginBottom:4}}>TRANSFER TO DEPARTMENT</label>
              <select value={xferEmp.newDeptId||""} onChange={e=>setXferEmp(p=>({...p,newDeptId:e.target.value}))} style={inp()}>
                <option value="">— Select destination department —</option>
                {depts.filter(dd=>dd.id!==xferEmp.emp.deptId).map(dd=>(
                  <option key={dd.id} value={dd.id}>{dd.name}</option>
                ))}
              </select>
            </div>
            <div style={{background:"#fff8e8",border:"1px solid #e0c060",borderRadius:8,padding:12,fontSize:12,color:"#5a4000",lineHeight:1.8,marginBottom:18}}>
              ⚠️ <b>Effective from {MONTHS[month]} {year}.</b><br/>
              All earlier months will remain in <b>{depts.find(dd=>dd.id===xferEmp.emp.deptId)?.name}</b>.<br/>
              Past months without a saved snapshot will be pinned retroactively to preserve correct history.
            </div>
            <div style={{display:"flex",gap:10,justifyContent:"center"}}>
              <button onClick={()=>setXferEmp(null)} style={btn("#e8d5b0",T.text)}>Cancel</button>
              <button onClick={doTransfer} disabled={!xferEmp.newDeptId}
                style={{...btn("#1a5a00","white"),fontWeight:800,fontSize:13,padding:"8px 22px",opacity:xferEmp.newDeptId?1:0.4}}>
                ✅ Confirm Transfer → {xferEmp.newDeptId?depts.find(dd=>dd.id===xferEmp.newDeptId)?.name:""}
              </button>
            </div>
          </div>
        </div>
      )}

      <div style={sec}><span>👥 Employees — {dept?.name}</span><button onClick={()=>setEd({id:0,deptId:activeDept,name:"",rate:"",rent:"",uan:"",esino:"",fixed:false,daily:false,pfEsi:false,rice:false,bankName:"",acc:"",ifsc:""})} style={btn(T.saffron,T.maroonD,true)}>+ Add</button></div>

      {/* ── Lost Employee Recovery ── */}
      {lostEmps.length>0&&(
        <div style={{padding:14,background:"#fff8e8",borderBottom:`2px solid ${T.saffron}`}}>
          <div style={{fontWeight:800,color:"#5a3000",fontSize:13,marginBottom:6}}>
            ⚠️ {lostEmps.length} Employee(s) Found in Past Records but Missing from Current List
          </div>
          <div style={{fontSize:11,color:"#7a5000",marginBottom:10}}>
            These employees appear in earlier month snapshots but are not in the current employee master. They may have been accidentally deleted. Click ↩ Restore to bring them back.
          </div>
          {lostEmps.map(emp=>{
            const empDept=depts.find(dd=>dd.id===emp.deptId);
            const foundMonth=emp._foundIn.replace('emps_','').replace('_',' Month ');
            return(
              <div key={emp.id} style={{display:"flex",alignItems:"center",gap:10,marginBottom:6,padding:"8px 12px",background:"white",borderRadius:6,border:"1px solid #e0c060",flexWrap:"wrap"}}>
                <div style={{fontWeight:700,fontSize:13,flex:1,minWidth:140}}>{emp.name}</div>
                <div style={{fontSize:11,color:T.muted}}>Dept: <b>{empDept?.name||emp.deptId}</b></div>
                <div style={{fontSize:11,color:T.muted}}>Last seen in: {foundMonth}</div>
                <div style={{fontSize:11,color:T.muted}}>Rate: ₹{fi(emp.rate)}</div>
                <button onClick={()=>restoreEmp(emp)} style={{...btn(T.maroon,"white",true),padding:"5px 14px"}}>↩ Restore</button>
              </div>
            );
          })}
        </div>
      )}

      {ed&&<div style={{padding:16,background:T.saffronPale,borderBottom:`1px solid ${T.border}`}}>
        <div style={{fontWeight:700,color:T.maroon,marginBottom:12,fontSize:13}}>{ed.id===0?"New Employee":"Edit Employee"}</div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(180px,1fr))",gap:10}}>
          {[{l:"Full Name*",k:"name",t:"text",ph:"Employee name"},{l:ed.daily?"Daily Wage Rate (₹)*":"Monthly Rate (₹)*",k:"rate",t:"number",ph:ed.daily?"e.g. 400 per day":"e.g. 15000"},{l:"Accommodation Rent (₹)",k:"rent",t:"number",ph:"e.g. 500 or 0"},{l:"UAN (PF Portal)",k:"uan",t:"text",ph:"12-digit UAN number"},{l:"ESI Number",k:"esino",t:"text",ph:"ESI registration number"},{l:"Bank Name",k:"bankName",t:"text",ph:"Name on account"},{l:"Account No.",k:"acc",t:"text",ph:"Account number"},{l:"IFSC Code",k:"ifsc",t:"text",ph:"e.g. SBIN0001234"}].map(f=>(
            <div key={f.k}><label style={{display:"block",fontSize:10,color:T.muted,fontWeight:700,marginBottom:3}}>{f.l}</label><input type={f.t} value={ed[f.k]} onChange={e=>setEd(p=>({...p,[f.k]:e.target.value}))} placeholder={f.ph} style={inp()}/></div>
          ))}
          <div style={{display:"flex",flexDirection:"column",gap:8,marginTop:16}}>
            <div style={{display:"flex",alignItems:"center",gap:8}}>
              <input type="checkbox" id="fixedChk" checked={!!ed.fixed} onChange={e=>setEd(p=>({...p,fixed:e.target.checked,daily:false}))} style={{width:16,height:16,cursor:"pointer"}}/>
              <label htmlFor="fixedChk" style={{fontSize:12,fontWeight:700,color:T.maroon,cursor:"pointer"}}>Fixed Salary (full pay regardless of attendance)</label>
            </div>
            <div style={{display:"flex",alignItems:"center",gap:8}}>
              <input type="checkbox" id="dailyChk" checked={!!ed.daily} onChange={e=>setEd(p=>({...p,daily:e.target.checked,fixed:false}))} style={{width:16,height:16,cursor:"pointer"}}/>
              <label htmlFor="dailyChk" style={{fontSize:12,fontWeight:700,color:"#1a4d00",cursor:"pointer"}}>Daily Wage (rate = per day · paid only for days present)</label>
            </div>
            <div style={{display:"flex",alignItems:"center",gap:8}}>
              <input type="checkbox" id="pfEsiChk" checked={!!ed.pfEsi} onChange={e=>setEd(p=>({...p,pfEsi:e.target.checked}))} style={{width:16,height:16,cursor:"pointer"}}/>
              <label htmlFor="pfEsiChk" style={{fontSize:12,fontWeight:700,color:"#1a3d6b",cursor:"pointer"}}>
                PF &amp; ESI Eligible
                {ed.pfEsi && ed.rate && <span style={{marginLeft:6,fontSize:11,color:T.muted,fontWeight:400}}>
                  {(()=>{const R=rulesFor(year,month);return <>PF: ₹{Math.round(pfWageOf(fv(ed.rate),R)*PF_RATE)} · ESI: {fv(ed.rate)<=R.esiLimit?`₹${Math.round(fv(ed.rate)*R.basicPct*ESI_RATE)}`:"not eligible (> ₹21,000)"}</>;})()}
                </span>}
              </label>
            </div>
            <div style={{display:"flex",alignItems:"center",gap:8}}>
              <input type="checkbox" id="riceChk" checked={!!ed.rice} onChange={e=>setEd(p=>({...p,rice:e.target.checked}))} style={{width:16,height:16,cursor:"pointer"}}/>
              <label htmlFor="riceChk" style={{fontSize:12,fontWeight:700,color:"#7a4a00",cursor:"pointer"}}>
                🍚 Rice Eligible <span style={{fontWeight:400,color:T.muted,fontSize:11}}>(0.5 kg per day of attendance)</span>
              </label>
            </div>
          </div>
        </div>
        <div style={{display:"flex",gap:8,marginTop:12}}>
          <button onClick={saveEmp} style={btn(T.maroon)}>💾 Save</button>
          <button onClick={()=>setEd(null)} style={btn("#e8d5b0",T.text)}>Cancel</button>
        </div>
      </div>}

      <table style={{borderCollapse:"collapse",width:"100%"}}>
        <thead><tr>
          <th style={{...thS,textAlign:"left"}}>Name</th>
          <th style={thS}>Type</th>
          <th style={thS}>Rate/Month</th>
          <th style={thS}>Daily Rate</th>
          <th style={thS}>Rent Ded.</th>
          <th style={{...thS,textAlign:"left"}}>Account</th>
          <th style={{...thS,textAlign:"left"}}>IFSC</th>
          <th style={thS}>Actions</th>
        </tr></thead>
        <tbody>{de.map((e,i)=>(
          <tr key={e.id} style={{background:i%2===0?T.white:"#fdf5e8"}}>
            <td style={tdL}><b>{e.name}</b></td>
            <td style={{...tdS}}>
              <div style={{display:"flex",flexDirection:"column",gap:2,alignItems:"center"}}>
                {e.fixed
                  ? <span style={{background:"#fef3c7",color:"#92400e",padding:"2px 8px",borderRadius:10,fontSize:11,fontWeight:700}}>Fixed</span>
                  : e.daily
                  ? <span style={{background:"#dcfce7",color:"#14532d",padding:"2px 8px",borderRadius:10,fontSize:11,fontWeight:700}}>Daily Wage</span>
                  : <span style={{background:"#e8f0eb",color:"#1a3d2b",padding:"2px 8px",borderRadius:10,fontSize:11,fontWeight:700}}>Attendance</span>}
                {e.pfEsi && <span style={{background:"#dbeafe",color:"#1e3a8a",padding:"2px 8px",borderRadius:10,fontSize:10,fontWeight:700}}>PF+ESI</span>}
                {e.rice && <span style={{background:"#fef3c7",color:"#7a4a00",padding:"2px 8px",borderRadius:10,fontSize:10,fontWeight:700}}>🍚 Rice</span>}
              </div>
            </td>
            <td style={tdS}>₹{fi(e.rate)}</td>
            <td style={tdS}>{e.fixed?"—":e.daily?<span style={{color:"#14532d",fontWeight:700}}>₹{fi(e.rate)}/day</span>:"₹"+fi(e.rate/24)}</td>
            <td style={{...tdS,color:fv(e.rent)>0?T.danger:T.muted}}>{fv(e.rent)>0?`₹${fi(e.rent)}`:"—"}</td>
            <td style={{...tdL,fontFamily:"monospace",fontSize:12}}>{e.acc||"—"}</td>
            <td style={{...tdL,fontFamily:"monospace",fontSize:12}}>{e.ifsc||"—"}</td>
            <td style={{...tdS,padding:"4px 8px"}}>
              <div style={{display:"flex",gap:4,justifyContent:"center"}}>
                <button onClick={()=>setEd({...e})} style={btn(T.maroonL,"white",true)} title="Edit">✏️</button>
                <button onClick={()=>setXferEmp({emp:e,newDeptId:""})} style={btn("#1a3d6b","white",true)} title="Transfer to another department">🔄</button>
                <button onClick={()=>{if(window.confirm(`Remove ${e.name}? This cannot be undone.`))write({emps:emps.filter(x=>x.id!==e.id)});}} style={btn(T.danger,"white",true)} title="Delete">🗑️</button>
              </div>
            </td>
          </tr>
        ))}{de.length===0&&<tr><td colSpan={8} style={{padding:24,textAlign:"center",color:T.muted}}>No employees yet.</td></tr>}</tbody>
      </table>
    </div>
  );
}

// ── DEPARTMENTS ───────────────────────────────────────────────────
function DeptsTab({depts,emps,ndid,write,d,setDeptId}){
  const COLS=["#6b1a1a","#8b4513","#2d6b1a","#1a2d6b","#4a1a6b","#6b4a1a","#1a6b5a","#6b1a4a"];
  const [ed,setEd]=useState(null);
  const saveDept=()=>{
    if(!ed.name.trim())return;
    let newDepts,newNdid=ndid;
    if(!ed.id){const id=`d${ndid}`;newDepts=[...depts,{...ed,id}];newNdid=ndid+1;setDeptId(id);}
    else newDepts=depts.map(x=>x.id===ed.id?{...ed}:x);
    write({depts:newDepts,ndid:newNdid});setEd(null);
  };
  return(
    <div style={card}>
      <div style={sec}><span>🏛️ Departments</span><button onClick={()=>setEd({id:"",name:"",color:COLS[0]})} style={btn(T.saffron,T.maroonD,true)}>+ Add</button></div>
      {ed&&<div style={{padding:16,background:T.saffronPale,borderBottom:`1px solid ${T.border}`}}>
        <div style={{fontWeight:700,color:T.maroon,marginBottom:12,fontSize:13}}>{ed.id?"Edit":"New"} Department</div>
        <div style={{display:"flex",gap:12,flexWrap:"wrap",alignItems:"flex-end"}}>
          <div style={{flex:1,minWidth:180}}><label style={{display:"block",fontSize:10,color:T.muted,fontWeight:700,marginBottom:3}}>NAME*</label><input value={ed.name} onChange={e=>setEd(p=>({...p,name:e.target.value}))} placeholder="Department name" style={inp()}/></div>
          <div><label style={{display:"block",fontSize:10,color:T.muted,fontWeight:700,marginBottom:6}}>COLOUR</label>
            <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>{COLS.map(c=><div key={c} onClick={()=>setEd(p=>({...p,color:c}))} style={{width:28,height:28,borderRadius:6,background:c,cursor:"pointer",border:`3px solid ${ed.color===c?"white":"transparent"}`}}/>)}</div>
          </div>
          <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:2}}>
            <input type="checkbox" id="sepBankChk" checked={!!ed.separateBank} onChange={e=>setEd(p=>({...p,separateBank:e.target.checked}))} style={{width:16,height:16,cursor:"pointer"}}/>
            <label htmlFor="sepBankChk" style={{fontSize:12,fontWeight:700,color:"#1a3d6b",cursor:"pointer"}}>Separate Bank Account<br/><span style={{fontWeight:400,color:T.muted,fontSize:11}}>Excluded from combined upload</span></label>
          </div>
        </div>
        <div style={{display:"flex",gap:8,marginTop:12}}>
          <button onClick={saveDept} style={btn(T.maroon)}>💾 Save</button>
          <button onClick={()=>setEd(null)} style={btn("#e8d5b0",T.text)}>Cancel</button>
        </div>
      </div>}
      <div style={{padding:16,display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(260px,1fr))",gap:12}}>
        {depts.map(dept=>{
          const cnt=emps.filter(e=>e.deptId===dept.id).length;
          return <div key={dept.id} style={{background:T.saffronPale,border:`2px solid ${T.border}`,borderLeft:`5px solid ${dept.color}`,borderRadius:8,padding:14,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <div><div style={{fontWeight:700,fontSize:15,color:T.maroon}}>{dept.name}</div>
              <div style={{fontSize:11,color:T.muted,marginTop:3}}>{cnt} employee{cnt!==1?"s":""}</div>
              {dept.separateBank&&<div style={{fontSize:10,color:"#1a3d6b",fontWeight:700,marginTop:3}}>🏦 Separate Bank Account</div>}
            </div>
            <div style={{display:"flex",gap:6}}>
              <button onClick={()=>setEd({...dept})} style={btn(T.maroonL,"white",true)}>✏️</button>
              <button onClick={()=>{if(emps.some(e=>e.deptId===dept.id)){alert("Remove employees first.");return;}if(window.confirm("Delete?"))write({depts:depts.filter(x=>x.id!==dept.id)});}} style={btn(T.danger,"white",true)}>🗑️</button>
            </div>
          </div>;
        })}
      </div>
    </div>
  );
}
