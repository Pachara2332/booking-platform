"use client";

import "leaflet/dist/leaflet.css";
import { useActionState, useEffect, useRef, useState } from "react";
import type { CircleMarker, Map as LeafletMap } from "leaflet";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { updateShopLocation } from "../actions";

type Location = { contact_name: string | null; latitude: number | null; longitude: number | null } | null;

export function ShopLocationForm({ slug, location }: { slug: string; location: Location }) {
  const [state, action] = useActionState<ActionState, FormData>(updateShopLocation, {});
  const [position, setPosition] = useState<[number, number] | null>(location?.latitude != null && location.longitude != null ? [location.latitude, location.longitude] : null);
  const mapElement = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<CircleMarker | null>(null);
  const initialPosition = useRef(position);

  useEffect(() => {
    let disposed = false;
    void import("leaflet").then((L) => {
      if (disposed || !mapElement.current) return;
      const initial = initialPosition.current;
      const map = L.map(mapElement.current).setView(initial ?? [13.7563, 100.5018], initial ? 16 : 6);
      mapRef.current = map;
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap contributors", maxZoom: 19 }).addTo(map);
      const marker = L.circleMarker(initial ?? [0, 0], { radius: 9 });
      markerRef.current = marker;
      if (initial) marker.addTo(map);
      map.on("click", (event) => {
        const next: [number, number] = [event.latlng.lat, event.latlng.lng];
        marker.setLatLng(next).addTo(map);
        setPosition(next);
      });
    });
    return () => { disposed = true; mapRef.current?.remove(); mapRef.current = null; markerRef.current = null; };
  }, []);

  return <form action={action} className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
    <input type="hidden" name="slug" value={slug} />
    <h2 className="text-xl font-bold">ตำแหน่งและผู้ติดต่อร้าน</h2>
    <Field label="ชื่อผู้ติดต่อร้าน" name="contactName" hint="แสดงให้ลูกค้าเห็นใน LINE"><input id="contactName" name="contactName" maxLength={100} defaultValue={location?.contact_name ?? ""} className={inputClass} /></Field>
    <p className="text-base text-zinc-600">เลื่อนแผนที่แล้วแตะตำแหน่งร้าน เพื่อให้ลูกค้าเปิดแผนที่นำทางได้</p>
    <div ref={mapElement} className="h-80 w-full rounded-xl border border-zinc-200" aria-label="แผนที่เลือกตำแหน่งร้าน" />
    <input type="hidden" name="latitude" value={position?.[0] ?? ""} />
    <input type="hidden" name="longitude" value={position?.[1] ?? ""} />
    <p className="text-sm text-zinc-600">{position ? `ตำแหน่งที่เลือก ${position[0].toFixed(6)}, ${position[1].toFixed(6)}` : "ยังไม่ได้เลือกตำแหน่ง"}</p>
    {position && <button type="button" className="w-fit text-sm text-blue-700 underline" onClick={() => { markerRef.current?.remove(); setPosition(null); }}>ล้างตำแหน่ง</button>}
    <div className="flex flex-wrap items-center gap-3"><SubmitButton>บันทึกตำแหน่ง</SubmitButton><FormMessage state={state} /></div>
  </form>;
}
