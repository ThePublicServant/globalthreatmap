"use client";

import { useMapStore } from "@/stores/map-store";
import { Shield, Flame, Plane, Zap, Radiation, Anchor } from "lucide-react";

export function MapControls() {
  const {
    showMilitaryBases,
    toggleMilitaryBases,
    showFireDetections,
    toggleFireDetections,
    fireDetections,
    fireDetectionsLoading,
    showMilitaryFlights,
    toggleMilitaryFlights,
    militaryFlights,
    militaryFlightsLoading,
    flightFilter,
    setFlightFilter,
    showEarthquakes,
    toggleEarthquakes,
    earthquakes,
    earthquakesLoading,
    showNuclearFacilities,
    toggleNuclearFacilities,
    nuclearFacilities,
    nuclearFacilitiesLoading,
    showNavalVessels,
    toggleNavalVessels,
    navalVessels,
    navalVesselsLoading,
    vesselFilter,
    setVesselFilter,
  } = useMapStore();

  const confirmedFlights = militaryFlights.filter(
    (f) => f.confidence === "high" || f.confidence === "medium"
  );

  const warships = navalVessels.filter(
    (v) =>
      v.shipTypeName === "Military" ||
      /\b(HMS|USS|HMAS|INS|CNS|PNS|RFS|RNS|HNLMS|FNS|BNS|KRI|TCG|ROS)\b/.test(
        v.name.toUpperCase()
      )
  );

  return (
    <div className="absolute bottom-20 left-6 z-10 flex flex-col items-start gap-2">
      {/* Aircraft */}
      <div className="flex items-center gap-2">
        <button
          onClick={toggleMilitaryFlights}
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-lg transition-all duration-200 ${
            showMilitaryFlights
              ? "bg-sky-600 text-white hover:bg-sky-700 shadow-sky-600/30"
              : "bg-card/90 text-foreground hover:bg-card border border-border/50"
          } backdrop-blur-md`}
          title={showMilitaryFlights ? "Hide Aircraft" : "Show Aircraft"}
        >
          {militaryFlightsLoading ? (
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
          ) : (
            <Plane className="h-4 w-4" />
          )}
        </button>

        {showMilitaryFlights && (
          <div className="flex gap-1">
            <button
              onClick={() => setFlightFilter("all")}
              className={`rounded-full px-2.5 py-1 text-[11px] font-mono transition-all backdrop-blur-md ${
                flightFilter === "all"
                  ? "bg-sky-600 text-white shadow-sky-600/30 shadow"
                  : "bg-card/90 text-muted-foreground border border-border/50 hover:bg-card"
              }`}
              title="Show all tracked aircraft"
            >
              All {militaryFlights.length}
            </button>
            <button
              onClick={() => setFlightFilter("confirmed")}
              className={`rounded-full px-2.5 py-1 text-[11px] font-mono transition-all backdrop-blur-md ${
                flightFilter === "confirmed"
                  ? "bg-sky-600 text-white shadow-sky-600/30 shadow"
                  : "bg-card/90 text-muted-foreground border border-border/50 hover:bg-card"
              }`}
              title="Show only high/medium confidence military aircraft"
            >
              Military {confirmedFlights.length}
            </button>
          </div>
        )}
      </div>

      {/* Fires */}
      <button
        onClick={toggleFireDetections}
        className={`flex h-10 w-10 items-center justify-center rounded-full shadow-lg transition-all duration-200 ${
          showFireDetections
            ? "bg-orange-600 text-white hover:bg-orange-700 shadow-orange-600/30"
            : "bg-card/90 text-foreground hover:bg-card border border-border/50"
        } backdrop-blur-md`}
        title={showFireDetections ? `Hide Fires (${fireDetections.length})` : "Show Fire Detections"}
      >
        {fireDetectionsLoading ? (
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : (
          <Flame className="h-4 w-4" />
        )}
      </button>

      {/* Earthquakes */}
      <button
        onClick={toggleEarthquakes}
        className={`flex h-10 w-10 items-center justify-center rounded-full shadow-lg transition-all duration-200 ${
          showEarthquakes
            ? "bg-yellow-600 text-white hover:bg-yellow-700 shadow-yellow-600/30"
            : "bg-card/90 text-foreground hover:bg-card border border-border/50"
        } backdrop-blur-md`}
        title={showEarthquakes ? `Hide Earthquakes (${earthquakes.length})` : "Show Earthquakes"}
      >
        {earthquakesLoading ? (
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : (
          <Zap className="h-4 w-4" />
        )}
      </button>

      {/* Nuclear */}
      <button
        onClick={toggleNuclearFacilities}
        className={`flex h-10 w-10 items-center justify-center rounded-full shadow-lg transition-all duration-200 ${
          showNuclearFacilities
            ? "bg-yellow-500 text-black hover:bg-yellow-400 shadow-yellow-500/30"
            : "bg-card/90 text-foreground hover:bg-card border border-border/50"
        } backdrop-blur-md`}
        title={showNuclearFacilities ? `Hide Nuclear Sites (${nuclearFacilities.length})` : "Show Nuclear Facilities"}
      >
        {nuclearFacilitiesLoading ? (
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : (
          <Radiation className="h-4 w-4" />
        )}
      </button>

      {/* Vessels */}
      <div className="flex items-center gap-2">
        <button
          onClick={toggleNavalVessels}
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-lg transition-all duration-200 ${
            showNavalVessels
              ? "bg-cyan-600 text-white hover:bg-cyan-700 shadow-cyan-600/30"
              : "bg-card/90 text-foreground hover:bg-card border border-border/50"
          } backdrop-blur-md`}
          title={showNavalVessels ? "Hide Vessels" : "Show Vessels"}
        >
          {navalVesselsLoading ? (
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
          ) : (
            <Anchor className="h-4 w-4" />
          )}
        </button>

        {showNavalVessels && (
          <div className="flex gap-1">
            <button
              onClick={() => setVesselFilter("all")}
              className={`rounded-full px-2.5 py-1 text-[11px] font-mono transition-all backdrop-blur-md ${
                vesselFilter === "all"
                  ? "bg-cyan-600 text-white shadow-cyan-600/30 shadow"
                  : "bg-card/90 text-muted-foreground border border-border/50 hover:bg-card"
              }`}
              title="Show all vessels"
            >
              All {navalVessels.length}
            </button>
            <button
              onClick={() => setVesselFilter("warships")}
              className={`rounded-full px-2.5 py-1 text-[11px] font-mono transition-all backdrop-blur-md ${
                vesselFilter === "warships"
                  ? "bg-cyan-600 text-white shadow-cyan-600/30 shadow"
                  : "bg-card/90 text-muted-foreground border border-border/50 hover:bg-card"
              }`}
              title="Show warships only"
            >
              Warships {warships.length}
            </button>
          </div>
        )}
      </div>

      {/* Military Bases */}
      <button
        onClick={toggleMilitaryBases}
        className={`flex h-10 w-10 items-center justify-center rounded-full shadow-lg transition-all duration-200 ${
          showMilitaryBases
            ? "bg-primary text-primary-foreground hover:bg-primary/90 shadow-primary/30"
            : "bg-card/90 text-foreground hover:bg-card border border-border/50"
        } backdrop-blur-md`}
        title={showMilitaryBases ? "Hide Military Bases" : "Show Military Bases"}
      >
        <Shield className="h-4 w-4" />
      </button>
    </div>
  );
}
