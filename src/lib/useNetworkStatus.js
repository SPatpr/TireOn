// =============================================================
// useNetworkStatus – él-e a hálózat (NetInfo). Terepi offline-jelzéshez.
// A null (ismeretlen internet-elérhetőség) NEM számít offline-nak, hogy
// ne villanjon feleslegesen a banner.
// =============================================================

import NetInfo from "@react-native-community/netinfo";
import { useEffect, useState } from "react";

const isOnline = (s) => !!s?.isConnected && s?.isInternetReachable !== false;

export function useNetworkStatus() {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    let active = true;
    NetInfo.fetch().then((s) => active && setOnline(isOnline(s)));
    const unsub = NetInfo.addEventListener((s) => active && setOnline(isOnline(s)));
    return () => { active = false; unsub(); };
  }, []);

  return online;
}
