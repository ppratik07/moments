"use client";

import { useRef } from "react";
import { usePathname } from "next/navigation";
import TawkMessengerReact from "@tawk.to/tawk-messenger-react";

const TawkChat = () => {
  const propertyId = process.env.NEXT_PUBLIC_TAWKTO_PROPERTY_ID;
  const widgetId = process.env.NEXT_PUBLIC_TAWKTO_WIDGET_ID;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tawkMessengerRef = useRef<any>(null);

  // Keep shared spaces and photo booths immersive, and their private links away from third parties.
  const isPrivateLink = /^\/(s|booth)\//.test(usePathname() ?? "");

  const handleMinimize = () => {
    tawkMessengerRef.current?.minimize();
  };

  if (isPrivateLink || !propertyId?.trim() || !widgetId?.trim()) {
    return null;
  }

  return (
    <div className="h-0">
      <TawkMessengerReact
        propertyId={propertyId}
        widgetId={widgetId}
        ref={tawkMessengerRef}
        onLoad={() => {}}
        onBeforeLoad={() => {}}
        onStatusChange={() => {}}
      />
      <button onClick={handleMinimize}></button>
    </div>
  );
};

export default TawkChat;
