import { NextResponse } from "next/server";
import WebSocket from "ws";

export const dynamic = "force-dynamic";

const AISSTREAM_API_KEY = process.env.AISSTREAM_API_KEY;

// Global shipping lane bounding boxes — aisstream format: [[minLat, minLon], [maxLat, maxLon]]
const CONFLICT_BOXES = [
  { name: "Red Sea", box: [[10, 32], [30, 45]] },
  { name: "Persian Gulf", box: [[22, 50], [27, 65]] },
  { name: "Black Sea", box: [[40, 27], [47, 42]] },
  { name: "Eastern Mediterranean", box: [[30, 25], [42, 37]] },
  { name: "South China Sea", box: [[5, 105], [26, 122]] },
  { name: "Gulf of Aden", box: [[10, 42], [17, 55]] },
  { name: "Western Mediterranean", box: [[35, -6], [46, 18]] },
  { name: "North Atlantic", box: [[40, -75], [62, -5]] },
  { name: "North Sea / Baltic", box: [[50, -5], [66, 30]] },
  { name: "Indian Ocean", box: [[-10, 50], [25, 82]] },
  { name: "Arabian Sea", box: [[10, 55], [26, 78]] },
  { name: "Strait of Malacca", box: [[-6, 95], [8, 110]] },
  { name: "East China Sea", box: [[25, 118], [38, 130]] },
  { name: "North Pacific", box: [[30, 130], [55, 180]] },
  { name: "Caribbean", box: [[10, -88], [28, -60]] },
  { name: "Gulf of Guinea", box: [[-5, -20], [15, 15]] },
];

export interface NavalVessel {
  mmsi: string;
  name: string;
  latitude: number;
  longitude: number;
  heading: number;
  speed: number;
  course: number;
  shipType: number;
  shipTypeName: string;
  status: number;
  region: string;
  flag?: string;
}

interface VesselCache {
  vessels: NavalVessel[];
  timestamp: number;
}

let vesselCache: VesselCache | null = null;
const CACHE_TTL = 10 * 60 * 1000; // 10 minutes
let isRefreshing = false;

// AIS ship type to human-readable name
function getShipTypeName(type: number): string {
  if (type >= 20 && type <= 29) return "Wing in Ground";
  if (type >= 30 && type <= 39) {
    const fishing: Record<number, string> = { 30: "Fishing", 31: "Towing", 32: "Towing Large", 33: "Dredging", 34: "Diving", 35: "Military", 36: "Sailing", 37: "Pleasure Craft" };
    return fishing[type] || "Fishing/Special";
  }
  if (type >= 40 && type <= 49) return "High Speed Craft";
  if (type === 50) return "Pilot Vessel";
  if (type === 51) return "Search & Rescue";
  if (type === 52) return "Tug";
  if (type === 53) return "Port Tender";
  if (type === 55) return "Law Enforcement";
  if (type === 58) return "Medical Transport";
  if (type === 60) return "Passenger";
  if (type >= 61 && type <= 69) return "Passenger";
  if (type === 70) return "Cargo";
  if (type >= 71 && type <= 79) return "Cargo";
  if (type === 80) return "Tanker";
  if (type >= 81 && type <= 89) return "Tanker";
  if (type === 35) return "Military";
  if (type >= 90 && type <= 99) return "Other";
  return "Unknown";
}

// In conflict zones, any named vessel broadcasting AIS is strategically relevant.
// aisstream already pre-filters by bounding box, so everything here is in a hot zone.
function isHighInterest(speed: number, name: string): boolean {
  const trimmed = (name || "").trim();
  if (!trimmed || trimmed === "Unknown" || trimmed.startsWith("@")) return false;
  // Military-named vessels always included even at anchor
  if (/\b(HMS|USS|HMAS|INS|CNS|PNS|RFS|RNS|HNLMS|FNS|BNS|KRI|TCG|ROS)\b/.test(trimmed.toUpperCase())) return true;
  // Any named vessel that is underway
  return speed >= 0.2;
}

async function refreshVesselCache(): Promise<void> {
  if (!AISSTREAM_API_KEY || isRefreshing) return;
  isRefreshing = true;

  try {
    const vessels = new Map<string, NavalVessel>();

    await new Promise<void>((resolve) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket("wss://stream.aisstream.io/v0/stream");
      } catch {
        resolve();
        return;
      }

      const timeout = setTimeout(() => {
        ws.close();
        resolve();
      }, 20_000); // collect for 20 seconds

      ws.on("open", () => {
        ws.send(JSON.stringify({
          APIKey: AISSTREAM_API_KEY,
          BoundingBoxes: CONFLICT_BOXES.map((z) => z.box),
          FilterMessageTypes: ["PositionReport", "ShipStaticData", "ExtendedClassBPositionReport"],
        }));
      });

      ws.on("message", (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          const type = msg.MessageType;
          const meta = msg.MetaData || {};

          if (type === "PositionReport") {
            const pos = msg.Message?.PositionReport;
            if (!pos) return;
            const mmsi = String(pos.UserID || meta.MMSI || "");
            if (!mmsi) return;

            const lat = pos.Latitude ?? meta.latitude_dd;
            const lon = pos.Longitude ?? meta.longitude_dd;
            if (lat == null || lon == null) return;

            const speed = pos.Sog ?? 0;
            const name = (meta.ShipName || "Unknown").trim();

            if (!isHighInterest(speed, name)) return;

            // Ship type unknown from PositionReport — ShipStaticData will enrich it
            const shipType = 0;

            // Find which conflict zone this vessel is in
            const region = CONFLICT_BOXES.find(
              (z) => lat >= z.box[0][0] && lat <= z.box[1][0] && lon >= z.box[0][1] && lon <= z.box[1][1]
            )?.name || "Unknown";

            vessels.set(mmsi, {
              mmsi,
              name,
              latitude: lat,
              longitude: lon,
              heading: pos.TrueHeading ?? pos.Cog ?? 0,
              speed: Math.round((speed ?? 0) * 10) / 10,
              course: pos.Cog ?? 0,
              shipType,
              shipTypeName: getShipTypeName(shipType),
              status: pos.NavigationalStatus ?? 0,
              region,
            });
          } else if (type === "ShipStaticData") {
            const stat = msg.Message?.ShipStaticData;
            if (!stat) return;
            const mmsi = String(stat.UserID || meta.MMSI || "");
            if (!mmsi || !vessels.has(mmsi)) return;
            const existing = vessels.get(mmsi)!;
            const newName = (stat.Name || stat.CallSign || existing.name || "Unknown").trim();
            const newType = stat.Type ?? existing.shipType;
            if (!isHighInterest(existing.speed, newName)) {
              vessels.delete(mmsi);
              return;
            }
            vessels.set(mmsi, {
              ...existing,
              name: newName || existing.name,
              shipType: newType,
              shipTypeName: getShipTypeName(newType),
            });
          }
        } catch {
          // malformed message, skip
        }
      });

      ws.on("error", () => {
        clearTimeout(timeout);
        resolve();
      });

      ws.on("close", () => {
        clearTimeout(timeout);
        resolve();
      });
    });

    vesselCache = {
      vessels: Array.from(vessels.values()),
      timestamp: Date.now(),
    };
    console.log(`[naval] Cache refreshed: ${vesselCache.vessels.length} vessels`);
  } catch (err) {
    console.error("[naval] Refresh error:", err);
  } finally {
    isRefreshing = false;
  }
}

// Kick off on module load and refresh every 10 minutes
if (AISSTREAM_API_KEY) {
  setTimeout(refreshVesselCache, 5_000);
  setInterval(refreshVesselCache, CACHE_TTL);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const forceRefresh = searchParams.get("refresh") === "1";

  if (!AISSTREAM_API_KEY) {
    return NextResponse.json({
      vessels: [],
      count: 0,
      error: "AISSTREAM_API_KEY not configured — get a free key at aisstream.io",
      timestamp: new Date().toISOString(),
    });
  }

  if (forceRefresh || !vesselCache || Date.now() - vesselCache.timestamp >= CACHE_TTL) {
    refreshVesselCache(); // non-blocking
  }

  if (!vesselCache) {
    return NextResponse.json({
      vessels: [],
      count: 0,
      loading: true,
      timestamp: new Date().toISOString(),
    });
  }

  return NextResponse.json({
    vessels: vesselCache.vessels,
    count: vesselCache.vessels.length,
    regions: CONFLICT_BOXES.map((z) => z.name),
    cached: true,
    loading: isRefreshing,
    timestamp: new Date(vesselCache.timestamp).toISOString(),
  });
}
