// =============================================================
// ErrorFallback – amit a felhasználó lát, ha egy képernyő renderelése
// közben váratlan hiba történik (a fehér/piros képernyő helyett).
//
// Az ErrorBoundary (lent) jeleníti meg, App.js-ben az egész navigációt
// körbeveszi. Az ErrorFallback „buta” komponens: az újrapróbálást a
// szülő adja át (onRetry).
// =============================================================

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Component } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { log } from "../lib/logger";

// Renderelési hibát elkapó határ – hiba esetén az ErrorFallback-et mutatja,
// az „Újrapróbálás” visszaállítja az állapotot és újrarendereli a gyerekeket.
export class ErrorBoundary extends Component {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    log.error("Renderelési hiba", error);
  }

  render() {
    if (this.state.hasError) {
      return <ErrorFallback onRetry={() => this.setState({ hasError: false })} />;
    }
    return this.props.children;
  }
}

export default function ErrorFallback({ onRetry }) {
  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <MaterialCommunityIcons name="alert-circle-outline" size={48} color="#b91c1c" />
        <Text style={styles.title}>Váratlan hiba történt</Text>
        <Text style={styles.text}>
          Próbáld újra; ha a hiba ismétlődik, indítsd újra az alkalmazást.
        </Text>
        <TouchableOpacity style={styles.button} onPress={onRetry} accessibilityRole="button">
          <Text style={styles.buttonText}>Újrapróbálás</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0A2342",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 24,
    alignItems: "center",
  },
  title: {
    fontSize: 20,
    fontWeight: "700",
    color: "#0A2342",
    marginTop: 12,
    marginBottom: 8,
  },
  text: {
    fontSize: 15,
    color: "#475569",
    textAlign: "center",
    lineHeight: 21,
    marginBottom: 20,
  },
  button: {
    backgroundColor: "#1e3a5f",
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 28,
  },
  buttonText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "600",
  },
});
