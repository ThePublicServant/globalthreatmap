"use client";

import { useState, useEffect } from "react";
import { useEvents } from "@/hooks/use-events";
import { Header } from "@/components/header";
import { Sidebar } from "@/components/sidebar";
import { ThreatMap } from "@/components/map/threat-map";
import { TimelineScrubber } from "@/components/map/timeline-scrubber";
import { MapControls } from "@/components/map/map-controls";
import { WelcomeModal } from "@/components/welcome-modal";
import { SignInPanel } from "@/components/auth";
import { ThreatMarketsPanel, THREAT_MARKETS_PANEL_HEIGHT } from "@/components/threat-markets-panel";

const WELCOME_DISMISSED_KEY = "globalthreatmap_welcome_dismissed";

export default function Home() {
  const [showWelcome, setShowWelcome] = useState(false);
  const { isLoading, refresh } = useEvents({
    autoRefresh: true,
    refreshInterval: 300000, // 5 minutes
  });

  useEffect(() => {
    const dismissed = localStorage.getItem(WELCOME_DISMISSED_KEY);
    if (!dismissed) {
      setShowWelcome(true);
    }
  }, []);

  return (
    <div className="flex h-screen flex-col" style={{ paddingBottom: THREAT_MARKETS_PANEL_HEIGHT }}>
      <Header
        onRefresh={refresh}
        isLoading={isLoading}
        onShowHelp={() => setShowWelcome(true)}
      />
      <div className="flex flex-1 overflow-hidden">
        <div className="relative flex-1">
          <ThreatMap />
          <TimelineScrubber />
          <MapControls />
          {/* LIVE data indicator */}
          <div className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2 flex items-center gap-2 rounded-full border border-red-500/30 bg-black/65 px-4 py-1.5 backdrop-blur-sm">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
            </span>
            <span className="font-mono text-xs font-bold tracking-[0.2em] text-red-400">LIVE</span>
            <span className="border-l border-zinc-700 pl-2 font-mono text-[10px] text-zinc-500">ADS-B · AIS · GDELT</span>
          </div>
        </div>
        <Sidebar />
      </div>
      <WelcomeModal open={showWelcome} onOpenChange={setShowWelcome} />
      <SignInPanel />
      <ThreatMarketsPanel />
    </div>
  );
}
