import {useEffect,useRef,useState} from "react"
import {supabase} from "../../lib/supabase"
import {BellRing,Menu,Volume2} from "lucide-react"

const stations={k:"Κουζίνα",m:"Μπαρ",r:"Reception"}
type Station=keyof typeof stations
const sections=Object.keys(stations) as Station[]
const names=["Club sandwich","Σαλάτα Καίσαρα","Τοστ αβοκάντο","Cappuccino","Λεμονάδα","Νερό"]
type Item={id:string,name:string,cents:number,station:"k"|"m",qty:number}
type FoodMenu={revision:number,entries:Item[]}
type Ticket={id:string,guest:string,room:string,note:string,items:(number|Item)[],created:string,changed:string,closed:string,v:number,total:number,k:number,m:number,r:number}
const btn="rounded-xl bg-[#222] px-4 py-3 text-sm font-bold text-white disabled:opacity-40"
const input="w-full rounded-xl border border-black/15 bg-white p-3"
function lines(o:Ticket,s:Station){
 return snapshot(o).filter(x=>s==="r"||x.station===s).map(x=>x.qty+" × "+x.name)
}
function snapshot(o:Partial<Ticket>):Item[]{
 return (o.items||[]).flatMap<Item>((q,i)=>typeof q==="number"?q?[{qty:q,name:names[i],id:"v"+i,cents:0,station:i<3?"k":"m"}]:[]:[q])
}
function ring(ctx:AudioContext){
 for(const [i,hz] of [784,988,1175].entries()){
  const osc=ctx.createOscillator(),gain=ctx.createGain(),t=ctx.currentTime+i*.14
  osc.frequency.value=hz;gain.gain.setValueAtTime(.15,t);gain.gain.exponentialRampToValueAtTime(.001,t+.32)
  osc.connect(gain);gain.connect(ctx.destination);osc.start(t);osc.stop(t+.34)
 }
}
type DisplaySession={session:string,station:Station,label:string}
type Terminal={id:string,label:string,station:Station,pending:boolean,online:boolean}
type LogEntry={label:string,action:string,station:Station,happened:string,room?:string}
type Fleet={canManage?:boolean,terminals?:Terminal[],actions?:LogEntry[],offline?:Station[]}
const storageKey="zisto.display.session"
const verbs:Record<string,string>={pair:"Σύνδεση",logout:"Έξοδος",disconnect:"Αποσύνδεση",seen:"Το είδα",ready:"Έτοιμο",edit:"Αλλαγή",deliver:"Παράδοση",cancel:"Ακύρωση",phone:"Τηλεφωνική",stay:"Νέα διαμονή",checkout:"Checkout"}
async function displayCall(p:object){
 const {data,error}=await supabase.rpc("hotel_demo",{p}).abortSignal(AbortSignal.timeout(8500))
 if(error||!data)throw Error("offline")
 return data
}
export function HotelDisplay(){
 const [token,setToken]=useState(()=>localStorage.getItem(storageKey)||"")
 const [session,setSession]=useState<DisplaySession|null>(null)
 const [issue,setIssue]=useState(""),[busy,setBusy]=useState(false)
 function reset(){
  localStorage.removeItem(storageKey);setSession(null);setToken("");setIssue("Η συνεδρία έληξε. Χρειάζεται νέος κωδικός.")
 }
 useEffect(()=>{
  if(!token)return
  let live=true
  async function pulse(){
   try{
    const x=await displayCall({a:"pulse",session:token})
    if(!live)return
    if(x.error)return reset()
    setSession({station:x.station,label:x.label,session:token});setIssue("")
   }catch{if(live)setIssue("Επανασύνδεση…")}
  }
  pulse();const timer=setInterval(pulse,15000)
  window.addEventListener("online",pulse)
  return ()=>{live=false;clearInterval(timer);window.removeEventListener("online",pulse)}
 },[token])
 if(session)return <HotelOrders business="" open menu={()=>{}} show={()=>{}} display={session} exit={reset}/>
 return <main className="grid min-h-screen place-items-center bg-[#F6F6F4] p-5 text-[#222]">
 <form className="grid w-full max-w-sm gap-5 rounded-3xl bg-white p-8 shadow-sm" onSubmit={async e=>{
  e.preventDefault();if(busy||token)return
  const pin=new FormData(e.currentTarget).get("pin")
  setBusy(true)
  try{
   const x=await displayCall({a:"pair",pin})
   if(x.error){setIssue(x.error==="limit"?"Πολλές προσπάθειες. Δοκίμασε σε 5 λεπτά.":"Άκυρος ή ληγμένος κωδικός.");return}
   localStorage.setItem(storageKey,x.session);setToken(x.session);setIssue("")
  }catch{setIssue("Η σύνδεση απέτυχε. Έλεγξε το δίκτυο.")}finally{setBusy(false)}
 }}>
 <b className="text-sm text-[#DC2727]">Zisto / Παραγγελίες</b>
 <h1 className="text-2xl font-black">{token?"Σύνδεση…":"Σύνδεση συσκευής"}</h1>
 {!token&&<><p className="text-sm">Πληκτρολόγησε τον εξαψήφιο κωδικό από τις Συσκευές του ιδιοκτήτη.</p>
 <input name="pin" aria-label="Κωδικός σύνδεσης" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required maxLength={6} placeholder="000000" className={input+" text-center text-3xl tracking-[.25em]"}/>
 <button className={btn} disabled={busy}>Σύνδεση</button></>}
 {issue&&<p role="alert">{issue}</p>}</form></main>
}
function DisplayControls({display,logout}:{display:DisplaySession,logout:()=>void}){
 const [awake,setAwake]=useState(false)
 const [warning,setWarning]=useState("")
 useEffect(()=>{
  let lock:WakeLockSentinel|undefined,live=true
  async function wake(){
   if(document.visibilityState!=="visible"||!navigator.wakeLock||lock&&!lock.released)return
   try{
    const w=await navigator.wakeLock.request("screen")
    if(!live){await w.release();return}
    lock=w;setAwake(true);w.addEventListener("release",()=>{if(live)setAwake(false)})
   }catch{setAwake(false)}
  }
  wake();document.addEventListener("visibilitychange",wake)
  return ()=>{live=false;document.removeEventListener("visibilitychange",wake);lock?.release()}
 },[])
 return <div className="flex flex-wrap items-center gap-4 text-sm">
 <strong className="text-xl">{stations[display.station]}</strong><span>{display.label}</span>
 <span>{awake?"Οθόνη ενεργή":"Χωρίς προστασία αναστολής"}</span>
 <button onClick={async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{setWarning("Δεν υποστηρίζεται πλήρης οθόνη")}}}>Πλήρης οθόνη</button>
 <button onClick={()=>confirm("Έξοδος από τη συσκευή; Θα χρειαστεί νέος κωδικός.")&&logout()}>Έξοδος</button>{warning}</div>
}
function Devices({fleet,run}:{fleet:Fleet,run:(p:object)=>Promise<any>}){
 const [pin,setPin]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("")
 useEffect(()=>{if(!pin)return;const t=setTimeout(()=>setPin(""),300000);return ()=>clearTimeout(t)},[pin])
 async function perform(p:object){
  setBusy(true);setError("")
  try{const x=await run(p);setPin(x.pin||"")}catch{setError("Η ενέργεια δεν ολοκληρώθηκε.")}finally{setBusy(false)}
 }
 return <details className="w-full rounded-2xl bg-white p-4">
 <summary className="cursor-pointer font-bold">Συσκευές · Ρυθμίσεις και δραστηριότητα</summary>
 <p className="my-4">Άνοιξε το <a className="underline" href="https://www.zisto.app/?display" target="_blank" rel="noreferrer">www.zisto.app/?display</a> στη συσκευή προσωπικού. Χρησιμοποίησε ξεχωριστό προφίλ browser χωρίς σύνδεση ιδιοκτήτη. Η συνεδρία ισχύει για 30 ημέρες.</p>
 <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);perform({a:"issue",label:f.get("label"),st:f.get("station")})}}>
 <input required name="label" placeholder="Όνομα συσκευής" maxLength={50} className={input+" max-w-xs"}/>
 <select name="station" aria-label="Τμήμα" className="rounded-xl border p-3">{sections.map(s=><option key={s} value={s}>{stations[s]}</option>)}</select>
 <button disabled={busy} className={btn}>+ Προσθήκη συσκευής</button></form>
 {pin&&<p className="my-4">Κωδικός μίας χρήσης για 5 λεπτά <strong className="text-xl tracking-widest">{pin}</strong></p>}{error}
 {fleet.terminals?.map(t=><div key={t.id} className="flex flex-wrap items-center gap-4 border-b border-black/10 py-3"><strong>{t.label}</strong>{stations[t.station]} · {t.pending?"Αναμονή σύνδεσης":t.online?"Online":"Offline"}
 <button className="ml-auto underline" disabled={busy} onClick={()=>confirm("Λήξη της τρέχουσας σύνδεσης για "+t.label+";")&&perform({a:"disconnect",target:t.id})}>{t.pending?"Ακύρωση κωδικού":"Αποσύνδεση"}</button></div>)}
 <details className="mt-4"><summary className="cursor-pointer">Πρόσφατη δραστηριότητα</summary>
 {fleet.actions?.map((e,i)=><p key={i} className="py-1">{new Date(e.happened).toLocaleString("el-GR")} · {e.label} · {stations[e.station]} · {verbs[e.action]||e.action} {e.room&&" · "+e.room}</p>)}</details></details>
}
export default function HotelOrders({business,open,menu,show,display,exit}:{display?:DisplaySession,exit?:()=>void,business:string,open:boolean,menu:()=>void,show:()=>void}){
 const [station,setStation]=useState<Station>(()=>display?.station||sections.find(s=>s===localStorage.getItem("desk:"+business))||"r")
 const [catalog,setCatalog]=useState<FoodMenu>({revision:0,entries:[]})
 const [rows,setRows]=useState<Ticket[]>([]),[boss,setBoss]=useState(false),[online,setOnline]=useState<Station[]>([])
 const [error,setError]=useState(""),[connected,setConnected]=useState(false),[sound,setSound]=useState(false)
 const [history,setHistory]=useState(false),[room,setRoom]=useState("203"),[url,setUrl]=useState("")
 const [draft,setDraft]=useState<Partial<Ticket>|null>(null),[busy,setBusy]=useState(false)
 const [now,setNow]=useState(Date.now()),audio=useRef<AudioContext|null>(null),seq=useRef(0)
 const [device]=useState(()=>crypto.randomUUID())
 const [fleet,setFleet]=useState<Fleet>({})
 const reception=station==="r"
 async function rpc(p:object){
  if(display){const x=await displayCall({st:display.station,...p,session:display.session});if(x.error){exit?.();throw Error("expired")}return x}
  const {data,error}=await supabase.rpc("hotel_demo",{p:{business,st:station,...p}}).abortSignal(AbortSignal.timeout(8500))
  if(error)throw error
  return data
 }
 async function refresh(){
  const n=++seq.current
  try{
   const data=await rpc({a:"list",device})
   if(n!==seq.current)return
   setFleet(data);setCatalog(data.menu||{revision:0,entries:[]});setConnected(true);setRows(data.rows||[]);setBoss(data.boss);setOnline(data.online||[])
  }catch{if(n===seq.current)setConnected(false)}
 }
 useEffect(()=>{
  let stopped=false,t:number
  async function loop(){await refresh();if(!stopped)t=window.setTimeout(loop,2400)}
  loop()
  const tick=setInterval(()=>setNow(Date.now()),1000)
  const sync=()=>refresh()
  window.addEventListener("online",sync);window.addEventListener("focus",sync)
  return ()=>{stopped=true;seq.current++;clearTimeout(t);clearInterval(tick);window.removeEventListener("online",sync);window.removeEventListener("focus",sync)}
 },[station,business])
 useEffect(()=>()=>{audio.current?.close()},[])
 async function enable(){
  const ctx=audio.current??=new AudioContext()
  ctx.onstatechange=()=>setSound(ctx.state==="running")
  await ctx.resume();setSound(ctx.state==="running");ring(ctx)
 }
 const active=rows.filter(o=>!o.closed)
 const pending=active.filter(o=>o[station]===0)
 const delayed=(o:Ticket)=>now-Date.parse(o.changed)>60000&&(o.k===0||o.m===0)
 const escalation=reception&&active.some(delayed)
 const [unseen,setUnseen]=useState<string[]>([])
 useEffect(()=>{
  setUnseen(previous=>{
   const live=previous.filter(key=>active.some(o=>o.id===key.slice(1)&&o[key[0] as Station]===0))
   return [...new Set([...live,...pending.map(o=>station+o.id)])]
  })
 },[rows,station])
 const offlineKey=reception?fleet.offline?.join(""):""
 useEffect(()=>{if(offlineKey&&sound&&audio.current)ring(audio.current)},[offlineKey,sound])
 const alarm=pending.length>0||escalation||unseen.length>0
 useEffect(()=>{
  if(!alarm||!sound)return
  const play=()=>{if(audio.current)ring(audio.current)}
  play();const t=setInterval(play,3200);return ()=>clearInterval(t)
 },[alarm,sound])
 async function send(a:string,o?:Partial<Ticket>,extra:object={}){
  if(busy)return
  setBusy(true);setError("")
  try{
   const result=await rpc({a,id:o?.id,v:o?.v,room,...extra})
   if(a==="stay")setUrl("https://www.zisto.app/hotel.html#room="+room+"&code="+result)
   if(a==="checkout")setUrl("")
   if(a==="edit"||a==="phone")setDraft(null)
   await refresh()
  }catch{setError("Η ενέργεια δεν επιβεβαιώθηκε. Έλεγξε τη σύνδεση και την τρέχουσα κατάσταση.");await refresh()}
  finally{setBusy(false)}
 }
 const first=pending[0]||(reception?active.find(delayed):undefined)
 if(!open)return first?<aside role="alert" className="fixed bottom-5 right-5 z-40 max-h-[75vh] w-[min(360px,90vw)] overflow-auto rounded-3xl bg-white p-5 shadow-xl">
 <button className="block text-left" onClick={show}><BellRing color="#DC2727"/><strong className="text-xl">Δωμάτιο {first.room} · {first.guest}</strong><p>{stations[station]} · {lines(first,station).join(", ")}</p><p>{first.note}</p></button>
 {first[station]===0?<button disabled={busy} className={btn} onClick={()=>send("seen",first)}>Το είδα</button>:<button className={btn} onClick={show}>Καθυστέρηση · Άνοιγμα</button>}
 {!sound&&<button className="p-3" onClick={enable}>Ενεργοποίηση ήχου</button>}{error}</aside>:null
 const visible=(history&&reception?rows.filter(o=>o.closed).reverse():active).filter(o=>reception||o[station]<2)
 return <div className="min-h-screen bg-[#F6F6F4] text-[#222]">
 <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-black/5 bg-white px-3 py-4 md:px-8">
 {display?<DisplayControls display={display} logout={async()=>{try{await rpc({a:"logout"});exit?.()}catch{setError("Αποτυχία αποσύνδεσης. Δοκίμασε ξανά.")}}}/>:<>
 <button onClick={menu} aria-label="Μενού" className="p-2"><Menu/></button>
 <nav className="flex rounded-2xl bg-[#F6F6F4] p-1">{sections.map(s=><button key={s} onClick={()=>{localStorage.setItem("desk:"+business,s);setStation(s);setHistory(false);setDraft(null);setUrl("")}} className={"rounded-xl px-3 py-2 text-sm font-bold "+(s===station?"bg-[#222] text-white":"")}>{stations[s]} {active.filter(o=>o[s]===0).length||""}</button>)}</nav></>}
 <button onClick={enable} className="flex items-center gap-2 p-2 text-sm"><Volume2 size={18}/>{sound?"Δοκιμή ήχου":"Ενεργοποίηση ήχου"}</button></header>
 <main className="mx-auto max-w-[1640px] p-4 md:p-8">
 <div className="mb-5 flex flex-wrap items-center gap-4 text-sm">
 <b className={connected?"text-emerald-700":"text-red-600"}>{connected?"● Συνδεδεμένο":"Επανασύνδεση…"}</b>
 {!display&&fleet.canManage&&<Devices fleet={fleet} run={async p=>{const x=await rpc(p);await refresh();return x}}/>}
 {reception&&!!fleet.offline?.length&&<p role="alert" className="w-full rounded-xl bg-red-50 p-4 font-bold text-red-700">Χάθηκε η σύνδεση · {fleet.offline.map(s=>stations[s]).join(", ")}</p>}
 {reception&&sections.map(s=><span key={s}>{stations[s]} {online.includes(s)?"● online":"○ εκτός"}</span>)}
 {reception&&<button className={btn} onClick={()=>setHistory(!history)}>{history?"Ενεργές":"Ιστορικό 7 ημερών"}</button>}
 {reception&&boss&&<><button className={btn} onClick={()=>setDraft({room,id:crypto.randomUUID(),items:[]})}>+ Τηλεφωνική</button>
 <details className="w-full"><summary className="cursor-pointer font-bold">Δωμάτια · σύνδεσμος διαμονής</summary>
 <div className="my-3 flex flex-wrap gap-2"><input aria-label="Δωμάτιο" className="w-24 rounded-xl bg-white p-3" value={room} onChange={e=>{setRoom(e.target.value.replace(/\D/g,"").slice(0,4));setUrl("")}}/>
 <button className={btn} disabled={busy||!room} onClick={()=>confirm("Αντικατάσταση συνδέσμου για το "+room+";")&&send("stay")}>Νέος σύνδεσμος 24 ωρών</button>
 <button disabled={busy} onClick={()=>confirm("Λήξη πρόσβασης για το "+room+";")&&send("checkout")}>Checkout</button></div>
 {url&&<><a className="break-all underline" href={url} target="_blank" rel="noreferrer">{url}</a><button className={btn} onClick={()=>navigator.clipboard.writeText(url)}>Αντιγραφή</button></>}</details></>}
 </div>
 {error&&<p role="alert" className="text-red-600">{error}</p>}
 {!first&&unseen.length>0&&<button className={btn} onClick={()=>{setStation(unseen[0][0] as Station);setHistory(false)}}>Επιβεβαίωση · {stations[unseen[0][0] as Station]}</button>}
 {first&&alarm&&<button className="mb-5 flex w-full flex-wrap gap-3 rounded-xl bg-[#DC2727] p-4 text-left font-bold text-white" onClick={()=>setHistory(false)}><BellRing/>{escalation?"Καθυστέρηση άνω των 60″":"Νέα παραγγελία"} · {first?.room} · {first?.guest} · {first&&lines(first,station).join(", ")}</button>}
 {draft&&<form key={draft.id} className="mb-6 grid max-w-lg gap-2 rounded-3xl bg-white p-5" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);send(draft.v?"edit":"phone",draft,{guest:f.get("guest"),room:f.get("room"),note:f.get("note"),revision:catalog.revision,cart:catalog.entries.map(n=>({id:n.id,qty:Number(f.get(n.id))})).filter(n=>n.qty>0)})}}>
 <input name="room" required readOnly={!!draft.v} pattern="[0-9]{1,4}" defaultValue={draft.room} className={input}/><input name="guest" placeholder="Όνομα" required maxLength={60} defaultValue={draft.guest} className={input}/>
 {snapshot(draft).some(x=>!catalog.entries.some(e=>e.id===x.id))&&<p>Προϊόντα εκτός μενού θα αφαιρεθούν με την αποθήκευση.</p>}
 {catalog.entries.map(n=><label key={n.id} className="flex justify-between">{n.name} · {(n.cents/100).toFixed(2)} €<input className="w-20 rounded-lg bg-gray-100 p-1" name={n.id} type="number" min="0" max="10" defaultValue={snapshot(draft).find(x=>x.id===n.id)?.qty||0}/></label>)}
 <input className={input} name="note" maxLength={240} placeholder="Σχόλια" defaultValue={draft.note}/><button className={btn} disabled={busy}>{draft.v?"Αποθήκευση και νέα ειδοποίηση":"Καταχώριση"}</button><button type="button" onClick={()=>setDraft(null)}>Κλείσιμο</button></form>}
 {!visible.length&&<p className="py-24 text-center text-xl text-black/50">{history?"Κενό ιστορικό":"Δεν υπάρχουν εκκρεμείς παραγγελίες"}</p>}
 <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">{visible.map(o=>{
 const age=Math.max(0,Math.floor((now-Date.parse(o.created))/1000))
 return <article key={o.id} className={"flex flex-col gap-4 rounded-3xl bg-white p-6 "+(!o.closed&&o[station]===0?"ring-2 ring-[#DC2727]":"")}>
 <div className="flex justify-between text-sm"><b>{o.closed?(o.closed==="cancelled"?"Ακυρώθηκε":"Παραδόθηκε"):o[station]===0?"ΝΕΑ":o.k===2&&o.m===2?"Έτοιμη":"Σε εξέλιξη"}</b>
 {o.closed?new Date(o.created).toLocaleString("el-GR"):Math.floor(age/60)+":"+String(age%60).padStart(2,"0")}</div>
 <div><h2 className="text-3xl font-black">Δωμάτιο {o.room}</h2><p className="break-words text-lg">{o.guest}</p></div>
 <div className="grow border-t border-black/10 pt-4 text-2xl font-bold">{lines(o,station).map(l=><p key={l}>{l}</p>)}</div>
 {o.note&&<p className="break-words rounded-xl bg-amber-50 p-3 text-lg">{o.note}</p>}
 {reception&&<><b>{o.total} €</b>{(["k","m"] as const).map(s=>lines(o,s).length>0&&<div key={s} className="flex items-center justify-between">{stations[s]} · {["Αναμονή","Ετοιμάζεται","Έτοιμο"][o[s]]}
 {!o.closed&&boss&&o[s]<2&&<button className="underline" disabled={busy} onClick={()=>confirm("Ενέργεια για "+stations[s]+";")&&send(o[s]?"ready":"seen",o,{st:s})}>{o[s]?"Έτοιμο":"Ανάληψη"}</button>}</div>)}</>}
 {!o.closed&&o[station]===0&&<button className={btn+" !bg-[#DC2727]"} disabled={busy} onClick={()=>send("seen",o)}>Το είδα</button>}
 {!reception&&o[station]===1&&<button className={btn} disabled={busy} onClick={()=>send("ready",o)}>Έτοιμο</button>}
 {reception&&boss&&!o.closed&&<div className="flex flex-wrap items-center gap-4 text-sm"><button disabled={busy||!o.r||o.k!==2||o.m!==2} className={btn} onClick={()=>send("deliver",o)}>Παραδόθηκε</button><button onClick={()=>setDraft(o)}>Αλλαγή</button><button disabled={busy} onClick={()=>confirm("Ακύρωση παραγγελίας;")&&send("cancel",o)}>Ακύρωση</button></div>}
 </article>})}</div></main></div>
}
