import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useState } from "react";
import { Alert, Animated, Platform, SafeAreaView, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { API_ENDPOINTS } from "../config/api";

export default function AdminDashboard() {
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarAnim] = useState(new Animated.Value(0));
  const [totalItems, setTotalItems] = useState(0);
  const [totalLocations, setTotalLocations] = useState(0);
  const [totalStock, setTotalStock] = useState(0);
  const [lowStockCount, setLowStockCount] = useState(0);

  useEffect(() => {
    fetchStats();
  }, []);

  const fetchStats = async () => {
    try {
      // Fetch total items
      const itemsResponse = await fetch(API_ENDPOINTS.GET_ITEMS);
      const itemsData = await itemsResponse.json();
      if (itemsData.success && itemsData.items) {
        setTotalItems(itemsData.items.length);
      }

      // Fetch total locations
      const locationsResponse = await fetch(API_ENDPOINTS.GET_LOCATIONS);
      const locationsData = await locationsResponse.json();
      if (locationsData.success && locationsData.items) {
        setTotalLocations(locationsData.items.length);
      }

      // Fetch total stock
      const stockResponse = await fetch(API_ENDPOINTS.GET_STOCK);
      const stockData = await stockResponse.json();
      if (stockData.success && stockData.stock) {
        const totalStockQty = stockData.stock.reduce((sum: number, item: any) => sum + (item.quantity || 0), 0);
        setTotalStock(totalStockQty);
        
        // Count low stock items (quantity < 10)
        const lowStockItems = stockData.stock.filter((item: any) => item.quantity < 10).length;
        setLowStockCount(lowStockItems);
      }
    } catch (error) {
      console.log("Could not fetch stats:", error);
    }
  };

  const toggleSidebar = () => {
    const toValue = sidebarOpen ? 0 : 1;
    Animated.spring(sidebarAnim, {
      toValue,
      useNativeDriver: true,
      friction: 8,
      tension: 40,
    }).start();
    setSidebarOpen(!sidebarOpen);
  };

  const handleLogout = () => {
    router.replace("/");
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      
      {/* Sidebar */}
      <Animated.View 
        style={[
          styles.sidebar, 
          { 
            transform: [{ 
              translateX: sidebarAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [-250, 0],
              })
            }] 
          }
        ]}
      >
        <View style={styles.sidebarHeader}>
          <Text style={styles.sidebarTitle}>Menu</Text>
          <TouchableOpacity onPress={toggleSidebar}>
            <Ionicons name="close" size={28} color="#fff" />
          </TouchableOpacity>
        </View>
        
        <TouchableOpacity 
          style={styles.sidebarItem}
          onPress={() => {
            toggleSidebar();
            router.push("/admin-dashboard");
          }}
        >
          <Ionicons name="grid-outline" size={24} color="#fff" />
          <Text style={styles.sidebarItemText}>Dashboard</Text>
        </TouchableOpacity>
        
        <TouchableOpacity 
          style={styles.sidebarItem}
          onPress={() => {
            toggleSidebar();
            router.push("/category-master");
          }}
        >
          <Ionicons name="list-outline" size={24} color="#fff" />
          <Text style={styles.sidebarItemText}>Master</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.sidebarItem}
          onPress={() => {
            toggleSidebar();
            router.push("/user-management");
          }}
        >
          <Ionicons name="people-outline" size={24} color="#fff" />
          <Text style={styles.sidebarItemText}>User Management</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.sidebarItem}
          onPress={() => {
            toggleSidebar();
            router.push("/stock-management");
          }}
        >
          <Ionicons name="cube-outline" size={24} color="#fff" />
          <Text style={styles.sidebarItemText}>Stock Management</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.sidebarItem}
          onPress={() => {
            toggleSidebar();
            router.push("/all-history");
          }}
        >
          <Ionicons name="time-outline" size={24} color="#fff" />
          <Text style={styles.sidebarItemText}>All History</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.sidebarItem}
          onPress={() => {
            toggleSidebar();
            router.push("/production-report");
          }}
        >
          <Ionicons name="bar-chart-outline" size={24} color="#fff" />
          <Text style={styles.sidebarItemText}>Production Report</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.sidebarItem}
          onPress={() => {
            toggleSidebar();
            router.push("/ledger-master");
          }}
        >
          <Ionicons name="book-outline" size={24} color="#fff" />
          <Text style={styles.sidebarItemText}>Item Ledger</Text>
        </TouchableOpacity>

        {/* Logout Button */}
        <TouchableOpacity 
          style={[styles.sidebarItem, styles.logoutItem]}
          onPress={() => {
            toggleSidebar();
            if (Platform.OS === 'web') {
              if (window.confirm("Are you sure you want to logout?")) {
                router.replace("/");
              }
            } else {
              Alert.alert(
                "Logout",
                "Are you sure you want to logout?",
                [
                  { text: "Cancel", style: "cancel" },
                  { text: "Logout", style: "destructive", onPress: () => router.replace("/") }
                ]
              );
            }
          }}
        >
          <Ionicons name="log-out-outline" size={24} color="#fff" />
          <Text style={styles.sidebarItemText}>Logout</Text>
        </TouchableOpacity>
      </Animated.View>

      {/* Overlay */}
      {sidebarOpen && (
        <TouchableOpacity 
          style={styles.overlay} 
          activeOpacity={1} 
          onPress={toggleSidebar}
        />
      )}

      <LinearGradient
        colors={["#667eea", "#764ba2"]}
        style={styles.header}
      >
        <View style={styles.headerContent}>
          <TouchableOpacity onPress={toggleSidebar} style={styles.menuBtn}>
            <Ionicons name="menu" size={28} color="#fff" />
          </TouchableOpacity>
          <View style={styles.headerTextContainer}>
            <Text style={styles.welcomeText}>Welcome Admin</Text>
            <Text style={styles.emailText}>incitegravity@gmail.com</Text>
          </View>
          <TouchableOpacity onPress={handleLogout} style={styles.logoutBtn}>
            <Ionicons name="log-out-outline" size={24} color="#fff" />
          </TouchableOpacity>
        </View>
      </LinearGradient>

      <ScrollView style={styles.content}>
        <Text style={styles.sectionTitle}>Overview</Text>

        <View style={styles.statsContainer}>
          <View style={styles.statCard}>
            <View style={[styles.iconCircle, { backgroundColor: "#667eea" }]}>
              <Ionicons name="pricetags" size={32} color="#fff" />
            </View>
            <Text style={styles.statNumber}>{totalItems}</Text>
            <Text style={styles.statLabel}>Total Items</Text>
          </View>

          <View style={styles.statCard}>
            <View style={[styles.iconCircle, { backgroundColor: "#f093fb" }]}>
              <Ionicons name="cube" size={32} color="#fff" />
            </View>
            <Text style={styles.statNumber}>{totalStock}</Text>
            <Text style={styles.statLabel}>Total Stock</Text>
          </View>
        </View>

        <View style={styles.statsContainer}>
          <View style={styles.statCard}>
            <View style={[styles.iconCircle, { backgroundColor: "#dc3545" }]}>
              <Ionicons name="warning" size={32} color="#fff" />
            </View>
            <Text style={styles.statNumber}>{lowStockCount}</Text>
            <Text style={styles.statLabel}>Low Stock</Text>
          </View>

          <View style={styles.statCard}>
            <View style={[styles.iconCircle, { backgroundColor: "#ffc107" }]}>
              <Ionicons name="location" size={32} color="#fff" />
            </View>
            <Text style={styles.statNumber}>{totalLocations}</Text>
            <Text style={styles.statLabel}>Locations</Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Quick Actions</Text>

        <TouchableOpacity 
          style={styles.actionCard}
          onPress={() => router.push("/item-master")}
        >
          <View style={[styles.actionIcon, { backgroundColor: "#667eea" }]}>
            <Ionicons name="pricetags" size={24} color="#fff" />
          </View>
          <View style={styles.actionInfo}>
            <Text style={styles.actionTitle}>Item Master</Text>
            <Text style={styles.actionSubtitle}>Manage items and inventory</Text>
          </View>
          <Ionicons name="chevron-forward" size={24} color="#ccc" />
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.actionCard}
          onPress={() => router.push("/location-master")}
        >
          <View style={[styles.actionIcon, { backgroundColor: "#f093fb" }]}>
            <Ionicons name="location" size={24} color="#fff" />
          </View>
          <View style={styles.actionInfo}>
            <Text style={styles.actionTitle}>Location Master</Text>
            <Text style={styles.actionSubtitle}>Manage warehouse locations</Text>
          </View>
          <Ionicons name="chevron-forward" size={24} color="#ccc" />
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.actionCard}
          onPress={() => router.push("/category-master")}
        >
          <View style={[styles.actionIcon, { backgroundColor: "#764ba2" }]}>
            <Ionicons name="list" size={24} color="#fff" />
          </View>
          <View style={styles.actionInfo}>
            <Text style={styles.actionTitle}>Category Master</Text>
            <Text style={styles.actionSubtitle}>View all master data</Text>
          </View>
          <Ionicons name="chevron-forward" size={24} color="#ccc" />
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.actionCard}
          onPress={() => router.push("/user-management")}
        >
          <View style={[styles.actionIcon, { backgroundColor: "#28a745" }]}>
            <Ionicons name="people" size={24} color="#fff" />
          </View>
          <View style={styles.actionInfo}>
            <Text style={styles.actionTitle}>User Management</Text>
            <Text style={styles.actionSubtitle}>Manage users and permissions</Text>
          </View>
          <Ionicons name="chevron-forward" size={24} color="#ccc" />
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.actionCard}
          onPress={() => router.push("/stock-management")}
        >
          <View style={[styles.actionIcon, { backgroundColor: "#17a2b8" }]}>
            <Ionicons name="cube" size={24} color="#fff" />
          </View>
          <View style={styles.actionInfo}>
            <Text style={styles.actionTitle}>Stock Management</Text>
            <Text style={styles.actionSubtitle}>Manage inventory and stock levels</Text>
          </View>
          <Ionicons name="chevron-forward" size={24} color="#ccc" />
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.actionCard}
          onPress={() => router.push("/production-report")}
        >
          <View style={[styles.actionIcon, { backgroundColor: "#6f42c1" }]}>
            <Ionicons name="bar-chart" size={24} color="#fff" />
          </View>
          <View style={styles.actionInfo}>
            <Text style={styles.actionTitle}>Production Report</Text>
            <Text style={styles.actionSubtitle}>View production and issue history</Text>
          </View>
          <Ionicons name="chevron-forward" size={24} color="#ccc" />
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.actionCard}
          onPress={() => router.push("/ledger-master")}
        >
          <View style={[styles.actionIcon, { backgroundColor: "#fd7e14" }]}>
            <Ionicons name="book" size={24} color="#fff" />
          </View>
          <View style={styles.actionInfo}>
            <Text style={styles.actionTitle}>Item Ledger</Text>
            <Text style={styles.actionSubtitle}>View item-wise transaction ledger</Text>
          </View>
          <Ionicons name="chevron-forward" size={24} color="#ccc" />
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f5f5f5",
  },
  sidebar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 250,
    backgroundColor: "#667eea",
    zIndex: 1000,
    paddingTop: 50,
    shadowColor: "#000",
    shadowOffset: { width: 2, height: 0 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 10,
  },
  sidebarHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255, 255, 255, 0.2)",
    marginBottom: 10,
  },
  sidebarTitle: {
    fontSize: 24,
    fontWeight: "bold",
    color: "#fff",
  },
  sidebarItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255, 255, 255, 0.1)",
  },
  sidebarItemText: {
    fontSize: 16,
    color: "#fff",
    marginLeft: 16,
    fontWeight: "500",
  },
  logoutItem: {
    marginTop: 20,
    borderTopWidth: 2,
    borderTopColor: "rgba(255, 255, 255, 0.3)",
    backgroundColor: "rgba(220, 53, 69, 0.2)",
  },
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    zIndex: 999,
  },
  header: {
    paddingTop: 20,
    paddingBottom: 30,
    paddingHorizontal: 20,
  },
  headerContent: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  menuBtn: {
    padding: 8,
    marginRight: 12,
  },
  headerTextContainer: {
    flex: 1,
  },
  welcomeText: {
    fontSize: 24,
    fontWeight: "bold",
    color: "#fff",
  },
  emailText: {
    fontSize: 14,
    color: "rgba(255, 255, 255, 0.8)",
    marginTop: 4,
  },
  logoutBtn: {
    padding: 8,
  },
  content: {
    flex: 1,
    padding: 20,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#333",
    marginBottom: 16,
    marginTop: 8,
  },
  statsContainer: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 24,
    gap: 16,
  },
  statCard: {
    flex: 1,
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 24,
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
  },
  statNumber: {
    fontSize: 28,
    fontWeight: "bold",
    color: "#333",
    marginTop: 8,
  },
  statLabel: {
    fontSize: 14,
    color: "#666",
    marginTop: 6,
    textAlign: "center",
  },
  actionCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  actionIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  actionInfo: {
    flex: 1,
    marginLeft: 16,
  },
  actionTitle: {
    fontSize: 16,
    color: "#333",
    fontWeight: "600",
    marginBottom: 4,
  },
  actionSubtitle: {
    fontSize: 13,
    color: "#666",
  },
});
