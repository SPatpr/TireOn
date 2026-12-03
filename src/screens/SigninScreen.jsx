import { Feather } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import React, { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
    Keyboard,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    TouchableWithoutFeedback,
    View,
} from "react-native";
import { useAndroidKeyboardPadding } from "../lib/useKeyboardHeight";
import * as Animatable from "react-native-animatable";
import { resetPassword, SignIn } from "../api/authAPI";
import { useToast } from "../components/ToastProvider";
import { isValidEmail, normalizeEmail } from "../lib/email";
import { friendlyMessage } from "../lib/errorMessages";

const SignInScreen = ({ navigation }) => {
  const { t } = useTranslation();
  // Androidon (edge-to-edge) a rendszer nem méretezi át az ablakot → saját emelés (FIX-69)
  const androidKeyboard = useAndroidKeyboardPadding();
  const toast = useToast();
  const viewRef = useRef(null);
  const passwordRef = useRef(null);
  // Billentyűzet megjelenésekor az űrlap aljára görgetünk, hogy a
  // Bejelentkezés gomb a billentyűzet fölött látsszon (FIX-69)
  const formScrollRef = useRef(null);
  useEffect(() => {
    const sub = Keyboard.addListener("keyboardDidShow", () =>
      formScrollRef.current?.scrollToEnd?.({ animated: true }),
    );
    return () => sub.remove();
  }, []);
  const [loading, setLoading] = React.useState(false);

  const [data, setData] = React.useState({
    email: "",
    password: "",
    secureTextEntry: true,
  });

  const textInputChange = (val, field) => {
    setData({ ...data, [field]: val });
  };

  const handleRegister = async () => {
    if (!data.email || !data.password) {
      toast.error(t("auth.fillAll"));
      return;
    }
    if (!isValidEmail(data.email)) {
      toast.error(t("auth.invalidEmail"));
      return;
    }

    setLoading(true);
    try {
      await SignIn({ email: normalizeEmail(data.email), password: data.password });
    } catch (err) {
      toast.error(friendlyMessage(err, "auth.signIn"));
    } finally {
      setLoading(false);
    }
  };

  // A korábban "halott" Elfelejtett jelszó link bekötése
  const handleForgotPassword = async () => {
    if (!data.email || !isValidEmail(data.email)) {
      toast.error(t("auth.resetNeedEmail"));
      return;
    }
    try {
      await resetPassword(normalizeEmail(data.email));
      toast.success(t("auth.resetSent"));
    } catch (err) {
      toast.error(friendlyMessage(err, "auth.resetPassword"));
    }
  };

  useFocusEffect(
    useCallback(() => {
      if (viewRef.current) {
        viewRef.current.fadeInUpBig();
      }
    }, []),
  );

  const handleSignUpPress = () => {
    navigation.replace("SignUp");
  };

  const updateSecureTextEntry = () => {
    setData({
      ...data,
      secureTextEntry: !data.secureTextEntry,
    });
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { paddingBottom: androidKeyboard }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <StatusBar backgroundColor="#0A2342" barStyle="light-content" />
      {/* Bárhová bökve becsukódik a billentyűzet (accessible=false: nem SR-fókusz) */}
      <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
        <View style={styles.flexFill}>
      <View style={styles.header}>
        <Animatable.Text
          animation="fadeInLeft"
          duration={1000}
          style={styles.text_header}
        >
          {t("auth.welcome")}
        </Animatable.Text>
      </View>

      <Animatable.View
        ref={viewRef}
        animation="fadeInUpBig"
        style={[
          styles.footer,
          {
            backgroundColor: "#fff",
          },
        ]}
      >
        {/* FIX-69: kis kijelzőn (iPhone SE) a billentyűzet mellett is elérhető
            maradjon a Bejelentkezés gomb – az űrlap görgethető */}
        <ScrollView
          ref={formScrollRef}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 24 }}
        >
        <Text
          style={[
            styles.text_footer,
            {
              color: "#0A2342",
            },
          ]}
        >
          {t("auth.emailLabel")}
        </Text>
        <View style={styles.action}>
          <Feather name="mail" color="#0A2342" size={20} />
          <TextInput
            placeholder={t("auth.emailPlaceholder")}
            placeholderTextColor="#666666"
            style={styles.textInput}
            autoCapitalize="none"
            keyboardType="email-address"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            blurOnSubmit={false}
            onChangeText={(val) => textInputChange(val, "email")}
          />
        </View>

        <Text
          style={[
            styles.text_footer,
            {
              color: "#0A2342",
              marginTop: 35,
            },
          ]}
        >
          {t("auth.passwordLabel")}
        </Text>
        <View style={styles.action}>
          <Feather name="lock" color="#0A2342" size={20} />
          <TextInput
            placeholder={t("auth.passwordPlaceholder")}
            placeholderTextColor="#666666"
            ref={passwordRef}
            secureTextEntry={data.secureTextEntry}
            style={styles.textInput}
            autoCapitalize="none"
            returnKeyType="go"
            onSubmitEditing={handleRegister}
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

        <TouchableOpacity onPress={handleForgotPassword} hitSlop={8}>
          <Text style={{ color: "#0A2342", marginTop: 15, fontWeight: "600" }}>
            {t("auth.forgotPassword")}
          </Text>
        </TouchableOpacity>

        <View style={styles.button}>
          <TouchableOpacity
            onPress={handleRegister}
            style={[styles.signIn, loading && { opacity: 0.7 }]}
            disabled={loading}
          >
            <LinearGradient colors={["#0A2342", "#0A2342"]} style={styles.signIn}>
              <Text style={[styles.textSign, { color: "#fff" }]}>
                {loading ? t("auth.signingIn") : t("auth.signIn")}
              </Text>
            </LinearGradient>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleSignUpPress}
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
              {t("auth.signUp")}
            </Text>
          </TouchableOpacity>
        </View>
        </ScrollView>
      </Animatable.View>
        </View>
      </TouchableWithoutFeedback>
    </KeyboardAvoidingView>
  );
};

export default SignInScreen;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0A2342",
  },
  flexFill: { flex: 1 },
  header: {
    flex: 1,
    justifyContent: "flex-end",
    paddingHorizontal: 20,
    paddingBottom: 50,
  },
  footer: {
    flex: 3,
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
  actionError: {
    flexDirection: "row",
    marginTop: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#FF0000",
    paddingBottom: 5,
  },
  textInput: {
    flex: 1,
    marginTop: Platform.OS === "ios" ? 0 : -12,
    paddingLeft: 10,
    color: "#0A2342",
  },
  errorMsg: {
    color: "#FF0000",
    fontSize: 14,
  },
  button: {
    alignItems: "center",
    marginTop: 50,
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
});
