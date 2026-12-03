// =============================================================
// CarBlueprint – személyautó (2 tengely, 4 kerék) felülnézeti váz
//
// Ugyanaz a vizuális nyelv és viewBox (450×800), mint a TruckBlueprint:
// a kerekek, kapszulák, LED-pontok és a touch-kezelés a blueprintCore
// megosztott elemeiből. Pozíciókódok: FL, FR, RL, RR.
//
// Props: { tires, colorMode, vehicleType, selectedId, onTirePress }
// =============================================================

import { useState } from "react";
import { View } from "react-native";
import Svg, { Circle, Line, Path, Rect } from "react-native-svg";
import {
  ACC, getTireDisplayStatus, LINE, LW, SOFT,
  TireCapsule, TireSVG, TireTouchOverlays,
} from "./blueprintCore";
import { t as i18nT } from "i18next";
import { liveLabels } from "../../../lib/positionLabel";

// Tengely-Y: első 250, hátsó 590 (a kerék-Y = tengely − TH/2)
export const POSITIONS = {
  FL: { x: 106, y: 221 },
  FR: { x: 320, y: 221 },
  RL: { x: 106, y: 561 },
  RR: { x: 320, y: 561 },
};

const CAPSULE_POSITIONS = {
  FL: { x: 54,  y: 241 },
  FR: { x: 350, y: 241 },
  RL: { x: 54,  y: 581 },
  RR: { x: 350, y: 581 },
};

// Feliratok a pillanatnyi nyelven (FIX-67)
export const LABELS = liveLabels(["FL", "FR", "RL", "RR"]);

// Demo-adat, ha nincs valódi jármű (vehicleId)
export const DEMO_TIRES = {
  FL: { id: "FL", position: LABELS.FL, status: "good",    pressure: 2.5, tread: 6.5 },
  FR: { id: "FR", position: LABELS.FR, status: "good",    pressure: 2.4, tread: 6.2 },
  RL: { id: "RL", position: LABELS.RL, status: "warning", pressure: 2.1, tread: 3.4 },
  RR: null, // szándékosan üres – szürke kerék
};

export const typeLabel = () => i18nT("tires.typeCar");

const CarBlueprint = ({ tires, colorMode, vehicleType, selectedId, onTirePress }) => {
  const [layout, setLayout] = useState({ width: 0, height: 0 });

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setLayout(e.nativeEvent.layout)}>
      <Svg viewBox="0 0 450 800" preserveAspectRatio="xMidYMid meet" style={{ width: "100%", height: "100%" }}>

        {/* KAROSSZÉRIA */}
        <Path
          d="M176 120 Q225 96 274 120 Q312 138 312 190 L312 640 Q312 692 268 704 Q225 714 182 704 Q138 692 138 640 L138 190 Q138 138 176 120 Z"
          stroke={LINE} strokeWidth={LW} fill="none" strokeLinejoin="round" strokeLinecap="round"
        />
        {/* Motorháztető-él és csomagtartó-él */}
        <Path d="M152 300 Q225 282 298 300" stroke={SOFT} strokeWidth={LW} fill="none" strokeLinecap="round" />
        <Path d="M152 560 Q225 578 298 560" stroke={SOFT} strokeWidth={LW} fill="none" strokeLinecap="round" />

        {/* SZÉLVÉDŐ + HÁTSÓ ABLAK + TETŐ */}
        <Path
          d="M162 318 Q225 300 288 318 L278 366 Q225 354 172 366 Z"
          stroke={ACC} strokeWidth={LW * 0.65} fill="rgba(57,230,255,0.038)" strokeLinejoin="round"
        />
        <Path
          d="M172 506 Q225 518 278 506 L288 546 Q225 562 162 546 Z"
          stroke={ACC} strokeWidth={LW * 0.65} fill="rgba(57,230,255,0.038)" strokeLinejoin="round"
        />
        <Rect x="176" y="378" width="98" height="116" rx="10" stroke={SOFT} strokeWidth={LW} fill="none" />
        <Line x1="225" y1="384" x2="225" y2="488" stroke={SOFT} strokeWidth={LW * 0.65} />

        {/* TÜKRÖK */}
        <Rect x="122" y="330" width="16" height="10" rx="3" stroke={SOFT} strokeWidth={LW} fill="none" />
        <Rect x="312" y="330" width="16" height="10" rx="3" stroke={SOFT} strokeWidth={LW} fill="none" />

        {/* LÁMPÁK */}
        <Rect x="160" y="128" width="30" height="8" rx="4" stroke={ACC} strokeWidth={LW * 0.65} fill="none" />
        <Rect x="260" y="128" width="30" height="8" rx="4" stroke={ACC} strokeWidth={LW * 0.65} fill="none" />
        <Rect x="160" y="690" width="30" height="7" rx="3" stroke={SOFT} strokeWidth={LW * 0.65} fill="none" />
        <Rect x="260" y="690" width="30" height="7" rx="3" stroke={SOFT} strokeWidth={LW * 0.65} fill="none" />

        {/* KÖZÉPVONAL */}
        <Line x1="225" y1="150" x2="225" y2="290" stroke={SOFT} strokeWidth={LW * 0.65} strokeDasharray="5 6" />
        <Line x1="225" y1="574" x2="225" y2="680" stroke={SOFT} strokeWidth={LW * 0.65} strokeDasharray="5 6" />

        {/* ELSŐ (KORMÁNYZOTT) TENGELY */}
        <Line x1="138" y1="250" x2="312" y2="250" stroke={SOFT} strokeWidth={LW} strokeDasharray="5 6" />
        <Line x1="130" y1="250" x2="138" y2="250" stroke={LINE} strokeWidth={LW * 1.7} strokeLinecap="round" />
        <Line x1="312" y1="250" x2="320" y2="250" stroke={LINE} strokeWidth={LW * 1.7} strokeLinecap="round" />
        <Circle cx="225" cy="250" r="4" stroke={ACC} strokeWidth={LW * 0.65} fill="none" />

        {/* HÁTSÓ TENGELY */}
        <Line x1="130" y1="590" x2="320" y2="590" stroke={LINE} strokeWidth={LW * 1.7} strokeLinecap="round" />
        <Circle cx="225" cy="590" r="14" stroke={LINE} strokeWidth={LW * 1.7} fill="none" />
        <Circle cx="225" cy="590" r="3"  fill={ACC} />

        {/* KEREKEK */}
        {Object.entries(POSITIONS).map(([id, pos]) => (
          <TireSVG
            key={id}
            pos={pos}
            isSelected={selectedId === id}
            displayStatus={getTireDisplayStatus(tires[id], colorMode, vehicleType)}
          />
        ))}

        {/* ADATKAPSZULÁK */}
        {Object.entries(CAPSULE_POSITIONS).map(([id, cp]) => (
          <TireCapsule key={`cap-${id}`} cp={cp} tire={tires[id]} colorMode={colorMode} vehicleType={vehicleType} />
        ))}
      </Svg>

      {/* TOUCH OVERLAY-EK */}
      <TireTouchOverlays positions={POSITIONS} layout={layout} onPress={onTirePress} />
    </View>
  );
};

export default CarBlueprint;
