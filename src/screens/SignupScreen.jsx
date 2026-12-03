import { Feather, FontAwesome } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { useAndroidKeyboardPadding } from "../lib/useKeyboardHeight";
import * as Animatable from "react-native-animatable";
import { signUpNewCompany } from "../api/authAPI";
import { isValidEmail, normalizeEmail } from "../lib/email";
import { friendlyMessage } from "../lib/errorMessages";
import { useToast } from "../components/ToastProvider";
import { useTranslation } from "react-i18next";

const SignUpScreen = ({ navigation }) => {
  const viewRef = React.useRef(null);
  const [loading, setLoading] = React.useState(false);
  const toast = useToast();
  const { t } = useTranslation();
  // Androidon (edge-to-edge) a rendszer nem méretezi át az ablakot → saját emelés (FIX-69)
  const androidKeyboard = useAndroidKeyboardPadding();

  const [data, setData] = React.useState({
    fullName: "",
    companyName: "",
    taxId: "",
    email: "",
    password: "",
    secureTextEntry: true,
  });

  const textInputChange = (val, field) => {
    setData({ ...data, [field]: val });
  };

  const handleRegister = async () => {
    if (!data.fullName || !data.companyName || !data.taxId || !data.email || !data.password) {
      toast.error(t("auth.fillAll"));
      return;
    }
    if (!isValidEmail(data.email)) {
      toast.error(t("auth.invalidEmail"));
      return;
    }
    if (data.password.length < 6) {
      toast.error(t("signup.pwShort"));
      return;
    }

    setLoading(true);
    try {
      await signUpNewCompany({
        email: normalizeEmail(data.email),
        password: data.password,
        fullName: data.fullName,
        companyName: data.companyName,
        taxId: data.taxId,
      });
      // A sikeres regisztráció be is léptet – az App magától a főoldalra visz
      toast.success(t("signup.created"));
    } catch (error) {
      // FIX-17: egységesen alsó értesítő sáv, mint a bejelentkezésnél
      toast.error(friendlyMessage(error, "auth.signUp"));
    } finally {
      setLoading(false);
    }
  };

  const updateSecureTextEntry = () => {
    setData({
      ...data,
      secureTextEntry: !data.secureTextEntry,
    });
  };

  const handleSignInPress = () => {
    if (viewRef.current) {
      viewRef.current.fadeOutDownBig(500).then(() => {
        // FIX-18: ha nincs hova visszalépni (első képernyő), a bejelentkezésre visz
        if (navigation.canGoBack?.()) navigation.goBack();
        else navigation.navigate("SignIn");
      });
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { paddingBottom: androidKeyboard }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <StatusBar backgroundColor="#0A2342" barStyle="light-content" />
      <View style={styles.header}>
        <Text style={styles.text_header}>{t("signup.title")}</Text>
      </View>
      <Animatable.View
        ref={viewRef}
        animation="fadeInUpBig"
        style={styles.footer}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <Text style={styles.text_footer}>{t("signup.fullName")}</Text>
          <View style={styles.action}>
            <FontAwesome name="user-o" color="#0A2342" size={20} />
            <TextInput
              placeholder={t("signup.fullNamePh")}
              placeholderTextColor="#666666"
              style={styles.textInput}
              autoCapitalize="words"
              onChangeText={(val) => textInputChange(val, "fullName")}
            />
          </View>

          <Text style={[styles.text_footer, { marginTop: 20 }]}>
            {t("signup.company")}
          </Text>
          <View style={styles.action}>
            <FontAwesome name="building-o" color="#0A2342" size={20} />
            <TextInput
              placeholder={t("signup.companyPh")}
              placeholderTextColor="#666666"
              style={styles.textInput}
              autoCapitalize="words"
              onChangeText={(val) => textInputChange(val, "companyName")}
            />
          </View>

          <Text style={[styles.text_footer, { marginTop: 20 }]}>{t("signup.taxId")}</Text>
          <View style={styles.action}>
            <FontAwesome name="id-card-o" color="#0A2342" size={20} />
            <TextInput
              placeholder={t("signup.taxIdPh")}
              placeholderTextColor="#666666"
              style={styles.textInput}
              autoCapitalize="none"
              keyboardType="numeric"
              onChangeText={(val) => textInputChange(val, "taxId")}
            />
          </View>

          <Text style={[styles.text_footer, { marginTop: 20 }]}>{t("auth.emailLabel")}</Text>
          <View style={styles.action}>
            <Feather name="mail" color="#0A2342" size={20} />
            <TextInput
              placeholder={t("auth.emailPlaceholder")}
              placeholderTextColor="#666666"
              style={styles.textInput}
              autoCapitalize="none"
              keyboardType="email-address"
              onChangeText={(val) => textInputChange(val, "email")}
            />
          </View>

          <Text style={[styles.text_footer, { marginTop: 20 }]}>{t("auth.passwordLabel")}</Text>
          <View style={styles.action}>
            <Feather name="lock" color="#0A2342" size={20} />
            <TextInput
              placeholder={t("auth.passwordPlaceholder")}
              placeholderTextColor="#666666"
              secureTextEntry={data.secureTextEntry}
              style={styles.textInput}
              autoCapitalize="none"
              onChangeText={(val) => textInputChange(val, "password")}
            />
            <TouchableOpacity onPress={updateSecureTextEntry}>
              {data.secureTextEntry ? (
                <Feather name="eye-off" color="grey" size={20} />
              ) : (
                <Feather name="eye" color="grey" size={20} />
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.textPrivate}>
            <Text style={styles.color_textPrivate}>
              {t("signup.termsPre")}
            </Text>
            <Text
              style={[
                styles.color_textPrivate,
                { fontWeight: "bold", color: "#0A2342" },
              ]}
            >
              {" "}
              {t("signup.terms")}
            </Text>
            <Text style={styles.color_textPrivate}> {t("signup.and")}</Text>
            <Text
              style={[
                styles.color_textPrivate,
                { fontWeight: "bold", color: "#0A2342" },
              ]}
            >
              {" "}
              {t("signup.privacy")}
            </Text>
          </View>

          <View style={styles.button}>
            <TouchableOpacity
              style={[styles.signIn, loading && { opacity: 0.7 }]}
              onPress={handleRegister}
              disabled={loading}
            >
              <LinearGradient colors={["#0A2342", "#0A2342"]} style={styles.signIn}>
                {loading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={[styles.textSign, { color: "#fff" }]}>
                    {t("signup.create")}
                  </Text>
                )}
              </LinearGradient>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleSignInPress}
              style={[
                styles.signIn,
                {
                  borderColor: "#0A2342",
                  borderWidth: 1,
                  marginTop: 15,
                },
              ]}
            >
              <Text
                style={[
                  styles.textSign,
                  {
                    color: "#0A2342",
                  },
                ]}
              >
                {t("signup.toSignIn")}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </Animatable.View>
    </KeyboardAvoidingView>
  );
};

export default SignUpScreen;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0A2342",
  },
  header: {
    flex: 1,
    justifyContent: "flex-end",
    paddingHorizontal: 20,
    paddingBottom: 50,
  },
  footer: {
    flex: Platform.OS === "ios" ? 3 : 5,
    backgroundColor: "#fff",
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 20,
    paddingVertical: 30,
  },
  text_header: {
    color: "#fff",
    fontWeight: "bold",
    fontSize: 30,
  },
  text_footer: {
    color: "#0A2342",
    fontSize: 18,
  },
  action: {
    flexDirection: "row",
    marginTop: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#f2f2f2",
    paddingBottom: 5,
  },
  textInput: {
    flex: 1,
    marginTop: Platform.OS === "ios" ? 0 : -12,
    paddingLeft: 10,
    color: "#0A2342",
  },
  button: {
    alignItems: "center",
    marginTop: 50,
    marginBottom: 20,
  },
  signIn: {
    width: "100%",
    height: 50,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 10,
  },
  textSign: {
    fontSize: 18,
    fontWeight: "bold",
  },
  textPrivate: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: 20,
  },
  color_textPrivate: {
    color: "grey",
  },
});
