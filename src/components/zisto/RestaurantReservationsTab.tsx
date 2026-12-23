import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { supabase } from "../../lib/supabase";

type TableRow = {
  id: string; business_id: string; name: string; area: string;
  shape: "circle" | "square" | "rect"; capacity: number;
  position_x: number; position_y: number; width_px: number; height_px: number;
  rotation: number; is_active: boolean; sort_order: number;
};
type ReservationRow = {
  id: string; business_id: string; customer_name: string; customer_phone: string | null;
  party_size: number; starts_at: string; ends_at: string; status: string; notes: string | null;
};
type AssignmentRow = { reservation_id: string; table_id: string; starts_at: string; ends_at: string; released_at: string | null };
type Props = {
  businessId: string;
  view: "table_map" | "reservation_stats" | "reservation_calendar";
  onNfcCardCreated?: (card: unknown) => void;
  onNfcCardUpdated?: (card: unknown) => void;
  onNfcCardDeleted?: (cardId: string) => void;
};

const statusLabel: Record<string, string> = {
  pending: "Σε αναμονή", confirmed: "Επιβεβαιωμένη", seated: "Καθισμένοι",
  completed: "Ολοκληρώθηκε", cancelled: "Ακυρώθηκε", no_show: "Δεν εμφανίστηκαν", waitlist: "Αναμονή",
};
const activeStatuses = ["pending", "confirmed", "seated"];
const weekStart = (d: Date) => { const x = new Date(d); x.setHours(0,0,0,0); x.setDate(x.getDate() - ((x.getDay()+6)%7)); return x; };
const iso = (d: Date) => d.toISOString();

export function RestaurantReservationsTab({ businessId, view, onNfcCardCreated, onNfcCardUpdated, onNfcCardDeleted }: Props) {
  const [tables, setTables] = useState<TableRow[]>([]);
  const [reservations, setReservations] = useState<ReservationRow[]>([]);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<TableRow | null>(null);
  const [week, setWeek] = useState(() => weekStart(new Date()));
  const [adding, setAdding] = useState(false);
  const [nameMissing, setNameMissing] = useState(false);
  const [shakeTick, setShakeTick] = useState(0);
  const [draft, setDraft] = useState({ name: "", area: "Εσωτερικός χώρος", shape: "circle" as TableRow["shape"], capacity: 2 });
  const boardRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!businessId) return;
    setLoading(true); setError("");
    const [t, r, a] = await Promise.all([
      supabase.from("restaurant_tables").select("*").eq("business_id", businessId).eq("is_active", true).order("sort_order"),
      supabase.from("restaurant_reservations").select("*").eq("business_id", businessId).gte("starts_at", iso(new Date(week.getTime()-7*86400000))).lt("starts_at", iso(new Date(week.getTime()+14*86400000))).order("starts_at"),
      supabase.from("restaurant_reservation_table_assignments").select("reservation_id,table_id,starts_at,ends_at,released_at").eq("business_id", businessId).is("released_at", null),
    ]);
    if (t.error || r.error || a.error) setError(t.error?.message || r.error?.message || a.error?.message || "Δεν φορτώθηκαν τα δεδομένα.");
    setTables((t.data || []) as TableRow[]); setReservations((r.data || []) as ReservationRow[]); setAssignments((a.data || []) as AssignmentRow[]);
    setLoading(false);
  }, [businessId, week]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!selected || view !== "table_map") return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(`[data-restaurant-table-id="${selected.id}"]`)) return;
      setSelected(null);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, [selected, view]);
  useEffect(() => {
    const channel = supabase.channel("restaurant-bookings-" + businessId)
      .on("postgres_changes", { event: "*", schema: "public", table: "restaurant_reservations", filter: "business_id=eq." + businessId }, () => { void load(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "restaurant_tables", filter: "business_id=eq." + businessId }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [businessId, load]);

  const saveTable = async (id: string, patch: Partial<TableRow>) => {
    setError("");
    const currentTable = tables.find((table) => table.id === id);
    if (!currentTable) {
      setError("Το τραπέζι δεν βρέθηκε.");
      return;
    }

    const syncPatch: { name?: string; is_active?: boolean } = {};
    if (patch.name !== undefined && patch.name !== currentTable.name) syncPatch.name = patch.name;
    if (patch.is_active !== undefined && patch.is_active !== currentTable.is_active) syncPatch.is_active = patch.is_active;

    if (Object.keys(syncPatch).length) {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error("Η σύνδεσή σου έληξε. Συνδέσου ξανά.");
        const params = new URLSearchParams({
          business_id: businessId,
          current_name: currentTable.name,
        });
        const response = await fetch(`/api/cards?${params.toString()}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify(syncPatch),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.card) {
          throw new Error(result?.error || "Δεν συγχρονίστηκε η κάρτα NFC.");
        }
        onNfcCardUpdated?.(result.card);
      } catch (error) {
        setError(error instanceof Error ? error.message : "Δεν συγχρονίστηκε η κάρτα NFC.");
        return;
      }
    }

    const layoutPatch = { ...patch };
    delete layoutPatch.name;
    delete layoutPatch.is_active;
    if (Object.keys(layoutPatch).length) {
      const { error: updateError } = await supabase
        .from("restaurant_tables")
        .update(layoutPatch)
        .eq("id", id)
        .eq("business_id", businessId);
      if (updateError) {
        setError(updateError.message);
        return;
      }
    }
    setSelected((current) => current?.id === id ? { ...current, ...patch } : current);
    await load();
  };
  const createTable = async () => {
    const cleanName = draft.name.trim();
    if (!cleanName) { setNameMissing(true); setShakeTick(value => value + 1); return; }
    setNameMissing(false);
    setError("");

    let createdCardId: string | null = null;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Η σύνδεσή σου έληξε. Συνδέσου ξανά.");

      const cardResponse = await fetch(
        `/api/cards?business_id=${encodeURIComponent(businessId)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ name: cleanName }),
        },
      );
      const cardResult = await cardResponse.json().catch(() => null);
      if (!cardResponse.ok || !cardResult?.card?.id || !cardResult.card.tracking_url) {
        throw new Error(cardResult?.error || "Δεν δημιουργήθηκε η NFC κάρτα.");
      }

      createdCardId = cardResult.card.id;
      const areaTables = tables.filter(x => x.area === draft.area);
      const { error: tableError } = await supabase.from("restaurant_tables").insert({
        business_id: businessId,
        name: cleanName,
        area: draft.area,
        shape: draft.shape,
        capacity: draft.capacity,
        position_x: 36 + (areaTables.length % 4) * 112,
        position_y: 36 + Math.floor(areaTables.length / 4) * 112,
        sort_order: tables.length,
      });
      if (tableError) {
        await fetch(
          `/api/cards?card_id=${encodeURIComponent(createdCardId)}&business_id=${encodeURIComponent(businessId)}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${session.access_token}` },
          },
        ).catch(() => undefined);
        createdCardId = null;
        throw tableError;
      }

      onNfcCardCreated?.({
        ...cardResult.card,
        landing_page_name: cardResult.card.landing_page_name ?? null,
        location_name: cardResult.card.location_name ?? null,
        analytics: cardResult.card.analytics ?? {
          total_taps: 0,
          menu_opens: 0,
          review_clicks: 0,
          unique_visitors: 0,
          last_used_at: null,
        },
      });
      setAdding(false);
      setDraft({ name: "", area: draft.area, shape: "circle", capacity: 2 });
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Δεν δημιουργήθηκε το τραπέζι.");
    }
  };
  const removeTable = async (table: TableRow) => {
    setError("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Η σύνδεσή σου έληξε. Συνδέσου ξανά.");
      const params = new URLSearchParams({
        business_id: businessId,
        current_name: table.name,
      });
      const response = await fetch(`/api/cards?${params.toString()}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.success !== true || !result?.deleted_id) {
        throw new Error(result?.error || "Δεν διαγράφηκε το τραπέζι από το NFC.");
      }
      onNfcCardDeleted?.(result.deleted_id);
      setSelected(null);
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Δεν διαγράφηκε το τραπέζι.");
    }
  };
  const moveTable = async (ev: ReactPointerEvent, table: TableRow) => {
    if (!editing || !boardRef.current || ev.button !== 0) return;
    const startX = ev.clientX, startY = ev.clientY, oldX = table.position_x, oldY = table.position_y;
    const target = ev.currentTarget as HTMLElement; target.setPointerCapture(ev.pointerId);
    const move = (e: PointerEvent) => {
      const x = Math.max(0, Math.min(1400, oldX + e.clientX - startX));
      const y = Math.max(0, Math.min(620, oldY + e.clientY - startY));
      target.style.left = x + "px"; target.style.top = y + "px";
    };
    const up = async (e: PointerEvent) => {
      target.removeEventListener("pointermove", move); target.removeEventListener("pointerup", up);
      const x = Math.max(0, Math.min(1400, Math.round(oldX + e.clientX - startX)));
      const y = Math.max(0, Math.min(620, Math.round(oldY + e.clientY - startY)));
      await saveTable(table.id, { position_x: x, position_y: y });
    };
    target.addEventListener("pointermove", move); target.addEventListener("pointerup", up, { once: true });
  };

  const resizeTable = (ev: ReactPointerEvent, table: TableRow, handle: "left" | "right" | "top" | "bottom" | "top-left" | "top-right" | "bottom-left" | "bottom-right") => {
    if (!editing || ev.button !== 0) return;
    ev.preventDefault(); ev.stopPropagation();
    const startX = ev.clientX, startY = ev.clientY;
    const startW = table.width_px, startH = table.height_px, startLeft = table.position_x, startTop = table.position_y;
    const target = (ev.currentTarget as HTMLElement).parentElement;
    if (!target) return;
    const rotation = table.rotation * Math.PI / 180;
    const dx = (e: PointerEvent) => (e.clientX - startX) * Math.cos(rotation) + (e.clientY - startY) * Math.sin(rotation);
    const dy = (e: PointerEvent) => -(e.clientX - startX) * Math.sin(rotation) + (e.clientY - startY) * Math.cos(rotation);
    const compute = (e: PointerEvent) => {
      const x = dx(e), y = dy(e), shift = e.shiftKey;
      let w = startW, h = startH;
      if (shift) {
        const driver = handle.includes("left") || handle.includes("right") ? x / startW : y / startH;
        const outward = handle.includes("left") || handle.includes("top") ? -driver : driver;
        const factor = Math.max(48 / Math.min(startW, startH), Math.min(500 / Math.max(startW, startH), 1 + outward));
        w = Math.round(startW * factor); h = Math.round(startH * factor);
      } else {
        if (handle.includes("left")) w = Math.max(48, Math.min(500, startW - x));
        if (handle.includes("right")) w = Math.max(48, Math.min(500, startW + x));
        if (handle.includes("top")) h = Math.max(48, Math.min(500, startH - y));
        if (handle.includes("bottom")) h = Math.max(48, Math.min(500, startH + y));
      }
      const deltaW = w - startW, deltaH = h - startH;
      const left = startLeft + Math.cos(rotation) * x / 2 - Math.sin(rotation) * y / 2 - deltaW / 2;
      const top = startTop + Math.sin(rotation) * x / 2 + Math.cos(rotation) * y / 2 - deltaH / 2;
      return { w, h, left, top };
    };
    const move = (e: PointerEvent) => { const p = compute(e); target.style.width = p.w + "px"; target.style.height = p.h + "px"; target.style.left = p.left + "px"; target.style.top = p.top + "px"; };
    const up = async (e: PointerEvent) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      const p = compute(e);
      await saveTable(table.id, { width_px: p.w, height_px: p.h, position_x: Math.round(p.left), position_y: Math.round(p.top) });
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up, { once: true });
  };

  const rotateTable = (ev: ReactPointerEvent, table: TableRow) => {
    if (!editing || ev.button !== 0) return;
    ev.preventDefault(); ev.stopPropagation();
    const target = (ev.currentTarget as HTMLElement).parentElement;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    const pointerAngle = (e: PointerEvent) => Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI + 90;
    const startAngle = pointerAngle(ev.nativeEvent);
    const startRotation = table.rotation;
    const move = (e: PointerEvent) => { target.style.transform = "rotate(" + ((startRotation + pointerAngle(e) - startAngle + 360) % 360) + "deg)"; };
    const up = async (e: PointerEvent) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      const rotation = Math.round((startRotation + pointerAngle(e) - startAngle + 360) % 360);
      await saveTable(table.id, { rotation });
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up, { once: true });
  };

  const weekDays = Array.from({ length: 7 }, (_, i) => new Date(week.getTime() + i * 86400000));
  const weekReservations = reservations.filter(r => new Date(r.starts_at) >= week && new Date(r.starts_at) < new Date(week.getTime()+7*86400000) && r.status !== "cancelled");
  const totals = useMemo(() => ({
    week: weekReservations.length,
    pending: weekReservations.filter(r => r.status === "pending").length,
    guests: weekReservations.filter(r => activeStatuses.includes(r.status)).reduce((n,r)=>n+r.party_size,0),
    tables: tables.length,
  }), [weekReservations, tables]);
  const assignedNow = (table: TableRow) => {
    const now = Date.now();
    const a = assignments.find(x => x.table_id === table.id && new Date(x.starts_at).getTime() <= now && new Date(x.ends_at).getTime() > now);
    return a ? reservations.find(r => r.id === a.reservation_id) : undefined;
  };
  const title = view === "table_map" ? "Κάτοψη τραπεζιών" : view === "reservation_calendar" ? "Ημερολόγιο κρατήσεων" : "Στατιστικά κρατήσεων";

  return <section className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div><p className="text-[10px] font-bold uppercase tracking-[.24em] text-[#DC2727]">{view === "table_map" ? "Τραπέζια" : "Κρατήσεις"}</p><h1 className="mt-2 text-3xl font-black tracking-tight">{title}</h1></div>
      {view === "table_map" ? <div className="flex gap-2">
        <button onClick={()=>setEditing(v=>!v)} className={"rounded-full px-5 py-3 text-sm font-bold "+(editing?"bg-[#222] text-white":"bg-white border border-black/10")}>{editing?"Τέλος επεξεργασίας":"Επεξεργασία"}</button>
        {editing && <button onClick={()=>setAdding(true)} className="rounded-full bg-[#DC2727] px-5 py-3 text-sm font-bold text-white">+ Τραπέζι</button>}
      </div> : <div className="flex items-center gap-2"><button onClick={()=>setWeek(new Date(week.getTime()-7*86400000))} className="rounded-full bg-white px-4 py-2">←</button><span className="text-sm font-bold">{week.toLocaleDateString("el-GR",{day:"numeric",month:"short"})} – {new Date(week.getTime()+6*86400000).toLocaleDateString("el-GR",{day:"numeric",month:"short",year:"numeric"})}</span><button onClick={()=>setWeek(new Date(week.getTime()+7*86400000))} className="rounded-full bg-white px-4 py-2">→</button></div>}
    </div>
    {error && <div role="alert" className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">{error}</div>}
    {loading ? <div className="rounded-3xl bg-white p-10 text-sm text-black/50">Φόρτωση δεδομένων…</div> : view === "table_map" ? <>
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap gap-2">{[...new Set(tables.map(t=>t.area))].map(area=><span key={area} className="rounded-full bg-white px-4 py-2 text-xs font-bold">{area}</span>)}{tables.length===0&&<span className="text-sm text-black/45">Δεν έχουν προστεθεί τραπέζια ακόμα. Πάτησε «Επεξεργασία» και μετά «+ Τραπέζι».</span>}</div>{editing&&<span className="text-xs text-black/45">Σύρε το τραπέζι για μετακίνηση · Ctrl+σύρσιμο πλευράς για stretch · Shift+σύρσιμο λαβής για αναλογικό scale · ↻ για περιστροφή</span>}</div>
      <div ref={boardRef} className="relative min-h-[560px] overflow-auto rounded-3xl border border-black/5 bg-white" style={{backgroundImage:"radial-gradient(#00000012 1px, transparent 1px)",backgroundSize:"22px 22px"}}>
        {tables.map(table=>{const booking=assignedNow(table); const picked=selected?.id===table.id; return <button key={table.id} data-restaurant-table-id={table.id} onPointerDown={e=>void moveTable(e,table)} onClick={()=>setSelected(table)} style={{position:"absolute",left:table.position_x,top:table.position_y,width:table.width_px,height:table.height_px,transform:"rotate("+table.rotation+"deg)",touchAction:editing?"none":"auto"}} className={"flex select-none flex-col items-center justify-center border-2 text-center shadow-sm "+(table.shape==="circle"?"rounded-full":"rounded-2xl")+" "+(editing?"border-dashed border-black/25 bg-transparent":"border-[#237A54]/30 "+(booking?"bg-[#F9D7D2] text-[#922]":"bg-[#E7F2EC] text-[#185638]"))+(picked?" ring-2 ring-[#DC2727]":"")}><span style={{transform:"rotate("+(-table.rotation)+"deg)"}} className="flex flex-col items-center"><span className="font-black">{table.name}</span><span className="text-[10px]">{table.capacity} άτομα</span>{booking&&<span className="max-w-full truncate text-[9px]">{new Date(booking.starts_at).toLocaleTimeString("el-GR",{hour:"2-digit",minute:"2-digit"})} · {booking.customer_name}</span>}</span>{editing&&<><span aria-label="Αλλαγή πλάτους" onPointerDown={e=>resizeTable(e,table,"left")} className="absolute -left-2 top-1/2 z-10 h-4 w-4 -translate-y-1/2 rounded-full border-2 border-[#DC2727] bg-white cursor-ew-resize"/><span aria-label="Αλλαγή πλάτους" onPointerDown={e=>resizeTable(e,table,"right")} className="absolute -right-2 top-1/2 z-10 h-4 w-4 -translate-y-1/2 rounded-full border-2 border-[#DC2727] bg-white cursor-ew-resize"/><span aria-label="Αλλαγή ύψους" onPointerDown={e=>resizeTable(e,table,"top")} className="absolute left-1/2 -top-2 z-10 h-4 w-4 -translate-x-1/2 rounded-full border-2 border-[#DC2727] bg-white cursor-ns-resize"/><span aria-label="Αλλαγή ύψους" onPointerDown={e=>resizeTable(e,table,"bottom")} className="absolute left-1/2 -bottom-2 z-10 h-4 w-4 -translate-x-1/2 rounded-full border-2 border-[#DC2727] bg-white cursor-ns-resize"/><span aria-label="Αναλογικό μέγεθος" onPointerDown={e=>resizeTable(e,table,"top-left")} className="absolute -left-2 -top-2 z-10 h-3 w-3 rounded-sm border border-[#DC2727] bg-white cursor-nwse-resize"/><span aria-label="Αναλογικό μέγεθος" onPointerDown={e=>resizeTable(e,table,"top-right")} className="absolute -right-2 -top-2 z-10 h-3 w-3 rounded-sm border border-[#DC2727] bg-white cursor-nesw-resize"/><span aria-label="Αναλογικό μέγεθος" onPointerDown={e=>resizeTable(e,table,"bottom-left")} className="absolute -bottom-2 -left-2 z-10 h-3 w-3 rounded-sm border border-[#DC2727] bg-white cursor-nesw-resize"/><span aria-label="Αναλογικό μέγεθος" onPointerDown={e=>resizeTable(e,table,"bottom-right")} className="absolute -bottom-2 -right-2 z-10 h-3 w-3 rounded-sm border border-[#DC2727] bg-white cursor-nwse-resize"/><span aria-label="Περιστροφή" onPointerDown={e=>rotateTable(e,table)} className="absolute left-1/2 -top-9 z-20 grid h-6 w-6 -translate-x-1/2 place-items-center rounded-full border border-[#DC2727] bg-white text-[#DC2727] cursor-grab">↻</span></>}</button>;
        })}
      </div>
      {selected && <div className="rounded-3xl bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-black">{selected.name}</h2><p className="text-sm text-black/50">{selected.area} · {selected.capacity} άτομα</p></div><div className="flex flex-wrap gap-2">{editing&&<button className="rounded-full bg-black/5 px-4 py-2" onClick={()=>void removeTable(selected)}>Αφαίρεση</button>}<button onClick={()=>setSelected(null)} className="rounded-full bg-black/5 px-4 py-2">Κλείσιμο</button></div></div><div className="mt-4 border-t pt-4"><p className="text-xs font-bold uppercase tracking-wider text-black/40">Κρατήσεις εβδομάδας</p>{assignments.filter(a=>a.table_id===selected.id).map(a=>{const r=reservations.find(x=>x.id===a.reservation_id);return r?<p key={r.id} className="mt-2 text-sm"><b>{new Date(r.starts_at).toLocaleDateString("el-GR",{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}</b> · {r.customer_name} · {r.party_size} άτομα · {statusLabel[r.status]||r.status}</p>:null})}{!assignments.some(a=>a.table_id===selected.id)&&<p className="mt-2 text-sm text-black/45">Δεν υπάρχουν συνδεδεμένες κρατήσεις.</p>}</div></div>}
    </> : view === "reservation_calendar" ? <div className="grid gap-3 md:grid-cols-7">{weekDays.map(day=>{const list=weekReservations.filter(r=>new Date(r.starts_at).toDateString()===day.toDateString()); return <div key={day.toISOString()} className="min-h-48 rounded-2xl bg-white p-4"><p className="mb-3 text-xs font-black uppercase">{day.toLocaleDateString("el-GR",{weekday:"short",day:"numeric",month:"short"})}</p>{list.length===0?<p className="text-xs text-black/35">Χωρίς κράτηση</p>:list.map(r=><article key={r.id} className="mb-2 rounded-xl bg-[#F6F6F4] p-3"><p className="text-sm font-black">{new Date(r.starts_at).toLocaleTimeString("el-GR",{hour:"2-digit",minute:"2-digit"})} · {r.customer_name}</p><p className="mt-1 text-xs">{r.party_size} άτομα · {statusLabel[r.status]||r.status}</p>{activeStatuses.includes(r.status)&&<button onClick={async()=>{const {error:e}=await supabase.from("restaurant_reservations").update({status:r.status==="pending"?"confirmed":"seated"}).eq("id",r.id).eq("business_id",businessId);if(e)setError(e.message);else await load();}} className="mt-2 text-xs font-bold text-[#DC2727]">{r.status==="pending"?"Επιβεβαίωση":"Σήμανση ως καθισμένοι"}</button>}</article>)}</div>})}</div> : <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[{label:"Κρατήσεις εβδομάδας",value:totals.week},{label:"Σε αναμονή",value:totals.pending},{label:"Καλύψεις επισκεπτών",value:totals.guests},{label:"Ενεργά τραπέζια",value:totals.tables}].map(x=><div key={x.label} className="rounded-3xl bg-white p-6"><p className="text-xs font-bold uppercase tracking-wider text-black/40">{x.label}</p><p className="mt-4 text-4xl font-black">{x.value}</p></div>)}</div>}
    {adding&&<div className="fixed inset-0 z-[100] grid place-items-center bg-black/40 p-4"><style>{`@keyframes restaurant-popup-shake{0%,100%{transform:translateX(0)}20%,60%{transform:translateX(-9px)}40%,80%{transform:translateX(9px)}}`}</style><form key={shakeTick} onSubmit={e=>{e.preventDefault();void createTable();}} style={nameMissing?{animation:"restaurant-popup-shake .42s ease-in-out"}:undefined} className="w-full max-w-md space-y-4 rounded-3xl bg-white p-6"><h2 className="text-xl font-black">Νέο τραπέζι</h2><label className="block text-sm font-bold">Όνομα<input autoFocus value={draft.name} onChange={e=>{setDraft({...draft,name:e.target.value});if(e.target.value.trim())setNameMissing(false);}} placeholder={nameMissing?"Συμπλήρωσε το όνομα του τραπεζιού":"π.χ. Τραπέζι 1"} aria-invalid={nameMissing} className={"mt-1 w-full rounded-xl border p-3 font-normal outline-none transition-colors "+(nameMissing?"border-red-500 bg-red-50 placeholder:text-red-500 focus:ring-2 focus:ring-red-300":"border-black/15")}/>{nameMissing&&<span className="mt-1 block text-xs font-semibold text-red-600">Το όνομα είναι υποχρεωτικό.</span>}</label><label className="block text-sm font-bold">Χώρος<select value={draft.area} onChange={e=>setDraft({...draft,area:e.target.value})} className="mt-1 w-full rounded-xl border p-3 font-normal"><option>Εσωτερικός χώρος</option><option>Εξωτερικός χώρος</option></select></label><div className="grid grid-cols-2 gap-3"><label className="text-sm font-bold">Σχήμα<select value={draft.shape} onChange={e=>setDraft({...draft,shape:e.target.value as TableRow["shape"]})} className="mt-1 w-full rounded-xl border p-3 font-normal"><option value="circle">Κύκλος</option><option value="square">Τετράγωνο</option><option value="rect">Ορθογώνιο</option></select></label><label className="text-sm font-bold">Θέσεις<input type="number" min="1" max="40" value={draft.capacity} onChange={e=>setDraft({...draft,capacity:+e.target.value})} className="mt-1 w-full rounded-xl border p-3 font-normal"/></label></div><div className="flex justify-end gap-2"><button type="button" onClick={()=>setAdding(false)} className="rounded-full bg-black/5 px-4 py-2">Άκυρο</button><button className="rounded-full bg-[#DC2727] px-5 py-2 font-bold text-white">Αποθήκευση</button></div></form></div>}
  </section>;
}
