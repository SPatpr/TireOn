// Klasszikus (nem expo-router) belépési pont.
// A teljes app a kézi React Navigation-ös src/app/App.js-re épül.
import "react-native-gesture-handler";
import { registerRootComponent } from "expo";
import App from "./src/app/App";

registerRootComponent(App);
