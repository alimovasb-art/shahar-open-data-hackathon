"use client";

import dynamic from "next/dynamic";

// MapLibre and deck.gl touch window/WebGL on import, so the map is client-only.
const MapApp = dynamic(() => import("./MapApp"), {
  ssr: false,
  loading: () => <div className="boot" aria-busy="true" />,
});

export default function ClientMap() {
  return <MapApp />;
}
