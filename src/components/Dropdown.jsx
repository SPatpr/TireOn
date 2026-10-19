// =============================================================
// Dropdown – legördülő választó, platformfüggetlen megjelenéssel.
//
// MIÉRT KELL? A @react-native-picker/picker Androidon legördülő listát ad,
// iOS-en viszont beépített, görgethető KEREKET (UIPickerView) rajzol, ami
// a modálokban helyet foglal és teljesen máshogy néz ki, mint a többi
// mezőnk. Ez a komponens mindkét platformon UGYANAZT adja: egy, a
// szövegmezőkkel egyező kinézetű gombot, amely felnyit egy választólistát.
//
// A lista saját (beágyazott) Modal-ban jelenik meg, hogy a szülő modal
// kártyája vagy annak ScrollView-ja NE vágja le – ez a nyitott lapon
// belüli abszolút pozicionálás tipikus hibája.
//
// Props:
//   items          – [{ label, value }]
//   selectedValue  – az aktuális érték (szám és szöveg is lehet)
//   onValueChange  – (value) => void, az EREDETI típussal tér vissza
//   title?         – a választólap fejléce
//   placeholder?   – ha nincs kiválasztott elem
//   enabled?       – false esetén halvány és nem nyitható
// =============================================================

import { Feather } from "@expo/vector-icons";
import { useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
} from "react-native";

const Dropdown = ({
  items = [],
  selectedValue,
  onValueChange,
  title,
  placeholder = "Válassz…",
  enabled = true,
}) => {
  const [open, setOpen] = useState(false);

  // Szám és szöveg értékek is előfordulnak (pl. tengelyszám), ezért
  // az összehasonlítás szövegesen történik – a visszaadott érték viszont
  // MINDIG az eredeti típus marad.
  const isSame = (a, b) => String(a) === String(b);
  const selected = items.find((i) => isSame(i.value, selectedValue));

  const pick = (value) => {
    setOpen(false);
    onValueChange?.(value);
  };

  return (
    <>
      <TouchableOpacity
        style={[styles.field, !enabled && styles.fieldDisabled]}
        onPress={() => enabled && setOpen(true)}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityValue={{ text: selected?.label ?? placeholder }}
      >
        <Text style={[styles.value, !selected && styles.placeholder]} numberOfLines={1}>
          {selected?.label ?? placeholder}
        </Text>
        <Feather name="chevron-down" size={18} color="#0A2342" />
      </TouchableOpacity>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        {/* A háttérre bökve zár; a lapon belüli bökés nem jut el idáig */}
        <Pressable style={styles.scrim} onPress={() => setOpen(false)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            {title ? <Text style={styles.sheetTitle}>{title}</Text> : null}

            <ScrollView bounces={false} style={styles.list}>
              {items.map((item) => {
                const active = isSame(item.value, selectedValue);
                return (
                  <TouchableOpacity
                    key={String(item.value)}
                    style={[styles.option, active && styles.optionActive]}
                    onPress={() => pick(item.value)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.optionText, active && styles.optionTextActive]}>
                      {item.label}
                    </Text>
                    {active ? <Feather name="check" size={18} color="#0A2342" /> : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
};

export default Dropdown;

const styles = StyleSheet.create({
  // A mező kinézete SZÁNDÉKOSAN egyezik a TextInput-okéval
  field: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 12,
    backgroundColor: "#f9f9f9",
    paddingHorizontal: 12,
    height: 50,
  },
  fieldDisabled: { opacity: 0.5 },
  value: { flex: 1, fontSize: 15, color: "#333" },
  placeholder: { color: "#9ca3af" },

  scrim: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  sheet: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: "#fff",
    borderRadius: 20,
    paddingVertical: 8,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  sheetTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 0.8,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 8,
  },
  list: { maxHeight: 320 },
  option: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingVertical: 15,
    paddingHorizontal: 18,
  },
  optionActive: { backgroundColor: "#f0f4f8" },
  optionText: { fontSize: 16, color: "#0f172a" },
  optionTextActive: { fontWeight: "700", color: "#0A2342" },
});
