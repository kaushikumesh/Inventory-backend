import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import { API_ENDPOINTS } from "../config/api";

export default function LoginScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");

  // Email validation
  const validateEmail = (email: string) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email) {
      setEmailError("Email is required");
      return false;
    }
    if (!emailRegex.test(email)) {
      setEmailError("Please enter a valid email address");
      return false;
    }
    setEmailError("");
    return true;
  };

  // Password validation
  const validatePassword = (password: string) => {
    if (!password) {
      setPasswordError("Password is required");
      return false;
    }
    if (password.length < 6) {
      setPasswordError("Password must be at least 6 characters");
      return false;
    }
    setPasswordError("");
    return true;
  };

  const handleLogin = async () => {
    // Clear previous errors
    setEmailError("");
    setPasswordError("");

    // Validate inputs
    const isEmailValid = validateEmail(email);
    const isPasswordValid = validatePassword(password);

    if (!isEmailValid || !isPasswordValid) {
      return;
    }

    try {
      const apiUrl = API_ENDPOINTS.LOGIN;
      console.log("=== LOGIN DEBUG ===");
      console.log("1. API URL:", apiUrl);
      console.log("2. Email:", email);
      console.log("3. Password length:", password.length);

      const res = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email, password }),
      });

      console.log("4. Response status:", res.status);
      console.log("5. Response ok:", res.ok);
      
      const data = await res.json();
      console.log("6. Response data:", JSON.stringify(data, null, 2));
      
      // Check if response is not ok (4xx, 5xx errors)
      if (!res.ok) {
        console.log("7. Response NOT OK - Status:", res.status);
        
        let errorTitle = "";
        let errorMessage = "";
        
        // Handle specific error codes
        if (res.status === 401) {
          console.log("8. Showing 401 error alert");
          errorTitle = "❌ Login Failed";
          errorMessage = "Invalid email or password.\n\nPlease check your credentials and try again.";
        } else if (res.status === 404) {
          console.log("8. Showing 404 error alert");
          errorTitle = "❌ User Not Found";
          errorMessage = "No account exists with this email.\n\nPlease check your email address.";
        } else if (res.status === 400) {
          console.log("8. Showing 400 error alert");
          errorTitle = "❌ Invalid Request";
          errorMessage = "Please enter valid email and password.";
        } else {
          console.log("8. Showing server error alert");
          errorTitle = "❌ Server Error";
          errorMessage = `Status: ${res.status}\n\nPlease try again later or contact support.`;
        }
        
        // Show alert based on platform
        if (Platform.OS === 'web') {
          window.alert(`${errorTitle}\n\n${errorMessage}`);
        } else {
          Alert.alert(errorTitle, errorMessage);
        }
        return;
      }

      // Check if backend returned success: false (even with 200 status)
      if (!data.success) {
        console.log("9. Backend returned success=false");
        console.log("10. Error message:", data.message);
        const errorMessage = data.message || "Invalid email or password";
        
        // Show alert based on platform
        if (Platform.OS === 'web') {
          window.alert(`❌ Login Failed\n\n${errorMessage}\n\nPlease check your credentials and try again.`);
        } else {
          Alert.alert(
            "❌ Login Failed", 
            `${errorMessage}\n\nPlease check your credentials and try again.`
          );
        }
        return;
      }

      // Success case
      console.log("11. Login successful");
      console.log("12. User role:", data.role);
      
      if (data.role === "ADMIN") {
        console.log("13. Navigating to Admin Dashboard");
        if (Platform.OS === 'web') {
          window.alert("✅ Success\n\nWelcome Admin!");
        } else {
          Alert.alert("✅ Success", "Welcome Admin!");
        }
        router.push("/admin-dashboard");
      } else {
        console.log("13. Navigating to Assign Page");
        if (Platform.OS === 'web') {
          window.alert(`✅ Success\n\nWelcome ${data.name}!`);
        } else {
          Alert.alert("✅ Success", `Welcome ${data.name}!`);
        }
        
        // Use the actual user ID from database
        const actualUserId = data.user_id || data.id || 1;
        
        // Direct to assign page (skip user-dashboard)
        router.push({
          pathname: "/assign",
          params: { 
            name: data.name, 
            user: data.name,
            user_id: actualUserId,
            location_id: data.location_id
          }
        });
      }
    } catch (err: any) {
      console.error("=== LOGIN ERROR (CATCH BLOCK) ===");
      console.error("Error:", err);
      console.error("Error message:", err.message);
      console.error("Error stack:", err.stack);
      
      const errorMsg = `Cannot connect to server!\n\n` +
        `Error: ${err.message}\n\n` +
        `Please check:\n` +
        `• Backend server is running\n` +
        `• Network connection is active\n` +
        `• API URL is correct: ${API_ENDPOINTS.LOGIN}`;
      
      if (Platform.OS === 'web') {
        window.alert(`❌ Connection Error\n\n${errorMsg}`);
      } else {
        Alert.alert("❌ Connection Error", errorMsg);
      }
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar style="light" />
      <LinearGradient
        colors={["#1a3a0f", "#2d5016", "#4a7c2c", "#6ba83d"]}
        style={styles.gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
      >
        {/* Decorative Background Elements */}
        <View style={styles.decorativeCircle1} />
        <View style={styles.decorativeCircle2} />
        <View style={styles.decorativeCircle3} />
        
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.keyboardView}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Floating Header */}
            <View style={styles.floatingHeader}>
              <View style={styles.logoCircle}>
                <Ionicons name="leaf" size={50} color="#6ba83d" />
              </View>
              <Text style={styles.brandName}>Herbal Fresh</Text>
              <Text style={styles.tagline}>🌿 Pure Natural Care 🌿</Text>
            </View>

            {/* Floating Login Card */}
            <View style={styles.floatingCard}>
              {/* Card Header */}
              <View style={styles.cardHeader}>
                <View style={styles.headerDecoration} />
                <Text style={styles.loginTitle}>Welcome Back</Text>
                <Text style={styles.loginSubtitle}>Sign in to continue</Text>
              </View>

              {/* Trust Badges */}
              <View style={styles.badgesRow}>
                <View style={styles.minibadge}>
                  <Ionicons name="checkmark-circle" size={14} color="#6ba83d" />
                  <Text style={styles.miniBadgeText}>Natural</Text>
                </View>
                <View style={styles.minibage}>
                  <Ionicons name="leaf-outline" size={14} color="#6ba83d" />
                  <Text style={styles.miniBadgeText}>Organic</Text>
                </View>
                <View style={styles.minibage}>
                  <Ionicons name="shield-checkmark" size={14} color="#6ba83d" />
                  <Text style={styles.miniBadgeText}>Safe</Text>
                </View>
              </View>

              {/* Input Fields */}
              <View style={styles.inputWrapper}>
                <Text style={styles.inputLabel}>Email Address</Text>
                <View style={[
                  styles.inputContainer,
                  emailError && styles.inputError
                ]}>
                  <Ionicons
                    name="mail-outline"
                    size={20}
                    color={emailError ? "#dc3545" : "#6ba83d"}
                    style={styles.inputIcon}
                  />
                  <TextInput
                    placeholder="Enter your email"
                    placeholderTextColor="#999"
                    style={styles.input}
                    value={email}
                    onChangeText={(text) => {
                      setEmail(text);
                      if (emailError) validateEmail(text);
                    }}
                    onBlur={() => validateEmail(email)}
                    keyboardType="email-address"
                    autoCapitalize="none"
                  />
                </View>
                {emailError ? (
                  <Text style={styles.errorText}>{emailError}</Text>
                ) : null}
              </View>

              <View style={styles.inputWrapper}>
                <Text style={styles.inputLabel}>Password</Text>
                <View style={[
                  styles.inputContainer,
                  passwordError && styles.inputError
                ]}>
                  <Ionicons
                    name="lock-closed-outline"
                    size={20}
                    color={passwordError ? "#dc3545" : "#6ba83d"}
                    style={styles.inputIcon}
                  />
                  <TextInput
                    placeholder="Enter your password"
                    placeholderTextColor="#999"
                    secureTextEntry={!showPassword}
                    style={styles.input}
                    value={password}
                    onChangeText={(text) => {
                      setPassword(text);
                      if (passwordError) validatePassword(text);
                    }}
                    onBlur={() => validatePassword(password)}
                  />
                  <TouchableOpacity
                    onPress={() => setShowPassword(!showPassword)}
                    style={styles.eyeIcon}
                  >
                    <Ionicons
                      name={showPassword ? "eye-outline" : "eye-off-outline"}
                      size={20}
                      color="#999"
                    />
                  </TouchableOpacity>
                </View>
                {passwordError ? (
                  <Text style={styles.errorText}>{passwordError}</Text>
                ) : null}
              </View>

              {/* Login Button */}
              <TouchableOpacity
                style={styles.primaryButton}
                onPress={handleLogin}
              >
                <LinearGradient
                  colors={["#4a7c2c", "#6ba83d", "#7ec850"]}
                  style={styles.buttonGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                >
                  <Ionicons name="log-in-outline" size={22} color="#fff" style={{ marginRight: 8 }} />
                  <Text style={styles.primaryButtonText}>Sign In</Text>
                </LinearGradient>
              </TouchableOpacity>

              {/* Features */}
              <View style={styles.featuresGrid}>
                <View style={styles.featureBox}>
                  <Ionicons name="leaf" size={24} color="#6ba83d" />
                  <Text style={styles.featureLabel}>100% Natural</Text>
                </View>
                <View style={styles.featureBox}>
                  <Ionicons name="water" size={24} color="#6ba83d" />
                  <Text style={styles.featureLabel}>Chemical Free</Text>
                </View>
                <View style={styles.featureBox}>
                  <Ionicons name="heart" size={24} color="#6ba83d" />
                  <Text style={styles.featureLabel}>Clinically Tested</Text>
                </View>
              </View>
            </View>

            {/* Bottom Text */}
            <Text style={styles.bottomText}>
              Trusted by thousands for natural oral care
            </Text>
          </ScrollView>
        </KeyboardAvoidingView>
      </LinearGradient>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  gradient: {
    flex: 1,
    position: "relative",
  },
  // Decorative Background Circles
  decorativeCircle1: {
    position: "absolute",
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: "rgba(107, 168, 61, 0.1)",
    top: -100,
    right: -100,
  },
  decorativeCircle2: {
    position: "absolute",
    width: 200,
    height: 200,
    borderRadius: 100,
    backgroundColor: "rgba(107, 168, 61, 0.08)",
    bottom: 100,
    left: -50,
  },
  decorativeCircle3: {
    position: "absolute",
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    top: "40%",
    right: 20,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 20,
    paddingVertical: 30,
  },
  // Floating Header
  floatingHeader: {
    alignItems: "center",
    marginBottom: 25,
  },
  logoCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: "#fff",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 10,
    borderWidth: 3,
    borderColor: "rgba(255, 255, 255, 0.3)",
  },
  brandName: {
    fontSize: 34,
    fontWeight: "bold",
    color: "#fff",
    marginBottom: 4,
    textShadowColor: "rgba(0, 0, 0, 0.4)",
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 6,
    letterSpacing: 1,
  },
  tagline: {
    fontSize: 14,
    color: "#fff",
    textAlign: "center",
    fontWeight: "500",
    opacity: 0.95,
  },
  // Floating Card
  floatingCard: {
    backgroundColor: "#fff",
    borderRadius: 28,
    padding: 28,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 15 },
    shadowOpacity: 0.35,
    shadowRadius: 25,
    elevation: 15,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.8)",
  },
  cardHeader: {
    alignItems: "center",
    marginBottom: 20,
  },
  headerDecoration: {
    width: 50,
    height: 4,
    backgroundColor: "#6ba83d",
    borderRadius: 2,
    marginBottom: 16,
  },
  loginTitle: {
    fontSize: 28,
    fontWeight: "bold",
    color: "#2d5016",
    marginBottom: 6,
  },
  loginSubtitle: {
    fontSize: 14,
    color: "#666",
    textAlign: "center",
  },
  // Mini Badges Row
  badgesRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 8,
    marginBottom: 24,
  },
  minibadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f1f8f4",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    gap: 4,
    borderWidth: 1,
    borderColor: "#e8f5e9",
  },
  minibage: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f1f8f4",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    gap: 4,
    borderWidth: 1,
    borderColor: "#e8f5e9",
  },
  miniBadgeText: {
    fontSize: 11,
    color: "#2d5016",
    fontWeight: "600",
  },
  // Input Fields
  inputWrapper: {
    marginBottom: 18,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: "#2d5016",
    marginBottom: 8,
    marginLeft: 4,
  },
  inputContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f8faf9",
    borderRadius: 14,
    paddingHorizontal: 16,
    borderWidth: 2,
    borderColor: "#e8f5e9",
  },
  inputError: {
    borderColor: "#dc3545",
    backgroundColor: "#fff5f5",
  },
  errorText: {
    color: "#dc3545",
    fontSize: 12,
    marginTop: 4,
    marginLeft: 4,
  },
  inputIcon: {
    marginRight: 12,
  },
  input: {
    flex: 1,
    paddingVertical: 15,
    fontSize: 15,
    color: "#333",
  },
  eyeIcon: {
    padding: 8,
  },
  // Button
  primaryButton: {
    borderRadius: 14,
    overflow: "hidden",
    marginTop: 8,
    marginBottom: 24,
    shadowColor: "#4a7c2c",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 8,
  },
  buttonGradient: {
    paddingVertical: 17,
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "center",
  },
  primaryButtonText: {
    color: "#fff",
    fontSize: 18,
    fontWeight: "bold",
    letterSpacing: 0.5,
  },
  // Features Grid
  featuresGrid: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 10,
    paddingTop: 20,
    borderTopWidth: 1,
    borderTopColor: "#e8f5e9",
  },
  featureBox: {
    flex: 1,
    alignItems: "center",
    backgroundColor: "#f8faf9",
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e8f5e9",
  },
  featureLabel: {
    fontSize: 10,
    color: "#2d5016",
    fontWeight: "600",
    marginTop: 6,
    textAlign: "center",
  },
  // Bottom Text
  bottomText: {
    textAlign: "center",
    color: "#fff",
    fontSize: 13,
    marginTop: 20,
    opacity: 0.9,
    fontWeight: "500",
  },
});