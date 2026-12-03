// useReduceMotion – a rendszer „Mozgás csökkentése" beállítása (élőben követve)
import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

export const useReduceMotion = () => {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((v) => { if (active) setReduce(!!v); })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.("reduceMotionChanged", (v) => setReduce(!!v));
    return () => { active = false; sub?.remove?.(); };
  }, []);
  return reduce;
};
