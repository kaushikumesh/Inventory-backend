import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import { API_ENDPOINTS } from "../config/api";

interface User {
  id: number;
  name: string;
  email: string;
  role: string;
  status: string;
  created_at: string;
  location_id?: number;
}

interface Location {
  id: number;
  location_name: string;
}

export default function UserManagement() {
  const router = useRouter();
  const [users, setUsers] = useState<User[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [loading, setLoading] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [selectedLocationForUser, setSelectedLocationForUser] = useState<number | null>(null);
  const [assigningLocation, setAssigningLocation] = useState(false);
  
  // Form states
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    role: "USER"
  });

  useEffect(() => {
    // Fetch locations first, then users
    const initializeData = async () => {
      await fetchLocations();
      await fetchUsers();
    };
    initializeData();
  }, []);

  // Re-render users when locations change to ensure location names display
  useEffect(() => {
    if (locations.length > 0 && users.length > 0) {
      console.log("Locations updated, re-rendering users with location names");
      setUsers([...users]); // Trigger re-render
    }
  }, [locations]);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      console.log("=== FETCH USERS DEBUG ===");
      console.log("API URL:", API_ENDPOINTS.GET_USERS);
      
      const response = await fetch(API_ENDPOINTS.GET_USERS);
      const data = await response.json();
      
      console.log("Fetch users response:", data);
      
      if (data.success) {
        console.log("Users received:", data.users);
        console.log("First user:", data.users[0]);
        console.log("User IDs:", data.users.map((u: User) => u.id));
        
        // Ensure location_id is included
        const usersWithLocation = data.users.map((user: any) => ({
          ...user,
          location_id: user.location_id || null
        }));
        
        setUsers(usersWithLocation || []);
      } else {
        Alert.alert("Error", "Could not load users");
      }
    } catch (error) {
      console.error("Fetch users error:", error);
      Alert.alert("Error", "Network error while loading users");
    } finally {
      setLoading(false);
    }
  };

  const fetchLocations = async () => {
    try {
      console.log("=== FETCH LOCATIONS ===");
      const response = await fetch(API_ENDPOINTS.GET_LOCATIONS);
      const data = await response.json();
      
      console.log("Locations response:", data);
      
      if (data.success) {
        const locationsList = data.items || data.locations || [];
        console.log("Locations loaded:", locationsList);
        console.log("Location count:", locationsList.length);
        locationsList.forEach((loc: Location) => {
          console.log(`  - ID: ${loc.id}, Name: ${loc.location_name}`);
        });
        setLocations(locationsList);
      } else {
        console.error("Failed to load locations:", data.message);
      }
    } catch (error) {
      console.error("Fetch locations error:", error);
    }
  };

  const handleAssignLocation = async () => {
    if (!selectedUser || !selectedLocationForUser) {
      const errorMsg = "Please select both user and location";
      if (Platform.OS === 'web') {
        window.alert(`❌ Error\n\n${errorMsg}`);
      } else {
        Alert.alert("❌ Error", errorMsg);
      }
      return;
    }

    setAssigningLocation(true);
    try {
      console.log("=== ASSIGN LOCATION DEBUG ===");
      console.log("User ID:", selectedUser.id);
      console.log("User Name:", selectedUser.name);
      console.log("Location ID:", selectedLocationForUser);
      console.log("API URL:", `${API_ENDPOINTS.GET_USERS}/${selectedUser.id}/location`);
      
      const requestBody = {
        location_id: selectedLocationForUser,
        admin_id: 1,
      };
      console.log("Request body:", JSON.stringify(requestBody, null, 2));

      const response = await fetch(
        `${API_ENDPOINTS.GET_USERS}/${selectedUser.id}/location`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestBody),
        }
      );

      console.log("Response status:", response.status);
      console.log("Response ok:", response.ok);

      if (!response.ok) {
        const errorText = await response.text();
        console.log("Response error:", errorText);
        
        const errorMsg = `Failed to assign location: ${errorText}`;
        if (Platform.OS === 'web') {
          window.alert(`❌ Error\n\n${errorMsg}`);
        } else {
          Alert.alert("❌ Error", errorMsg);
        }
        return;
      }

      const data = await response.json();
      console.log("Response data:", JSON.stringify(data, null, 2));
      
      if (data.success) {
        const locationName = data.location?.location_name || "Location";
        const successMsg = `Location "${locationName}" assigned to ${data.user.name}`;
        console.log("✅ Success:", successMsg);
        
        if (Platform.OS === 'web') {
          window.alert(`✅ Done\n\n${successMsg}`);
          setShowLocationModal(false);
          setSelectedUser(null);
          setSelectedLocationForUser(null);
          // Refresh locations first, then users to ensure location names display
          await fetchLocations();
          await fetchUsers();
        } else {
          Alert.alert(
            "✅ Done",
            successMsg,
            [
              {
                text: "OK",
                onPress: async () => {
                  setShowLocationModal(false);
                  setSelectedUser(null);
                  setSelectedLocationForUser(null);
                  // Refresh locations first, then users to ensure location names display
                  await fetchLocations();
                  await fetchUsers();
                },
              },
            ]
          );
        }
      } else {
        console.log("❌ Backend returned success=false");
        const errorMsg = data.message || "Failed to assign location";
        if (Platform.OS === 'web') {
          window.alert(`❌ Error\n\n${errorMsg}`);
        } else {
          Alert.alert("❌ Error", errorMsg);
        }
      }
    } catch (error: any) {
      console.error("=== ASSIGN LOCATION ERROR ===");
      console.error("Error:", error);
      console.error("Error message:", error.message);
      
      const errorMsg = `Network error: ${error.message}`;
      if (Platform.OS === 'web') {
        window.alert(`❌ Network Error\n\n${errorMsg}`);
      } else {
        Alert.alert("❌ Network Error", errorMsg);
      }
    } finally {
      setAssigningLocation(false);
    }
  };

  const handleAddUser = async () => {
    if (!formData.name || !formData.email || !formData.password) {
      Alert.alert("Error", "Please fill all fields");
      return;
    }

    try {
      const response = await fetch(API_ENDPOINTS.ADD_USER, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });

      const data = await response.json();
      
      if (data.success) {
        Alert.alert("Success", "User added successfully");
        setShowAddModal(false);
        setFormData({ name: "", email: "", password: "", role: "USER" });
        fetchUsers();
      } else {
        Alert.alert("Error", data.message || "Failed to add user");
      }
    } catch (error) {
      Alert.alert("Error", "Network error");
    }
  };

  const handleEditUser = async () => {
    if (!selectedUser || !formData.name || !formData.email) {
      Alert.alert("Error", "Please fill required fields");
      return;
    }

    try {
      const response = await fetch(`${API_ENDPOINTS.UPDATE_USER}/${selectedUser.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.name,
          email: formData.email,
          role: formData.role
        }),
      });

      const data = await response.json();
      
      if (data.success) {
        Alert.alert("Success", "User updated successfully");
        setShowEditModal(false);
        setSelectedUser(null);
        setFormData({ name: "", email: "", password: "", role: "USER" });
        fetchUsers();
      } else {
        Alert.alert("Error", data.message || "Failed to update user");
      }
    } catch (error) {
      Alert.alert("Error", "Network error");
    }
  };

  const handleDeleteUser = (user: User) => {
    const confirmMessage = `Are you sure you want to delete ${user.name}?`;
    
    if (Platform.OS === 'web') {
      if (window.confirm(confirmMessage)) {
        confirmDeleteUser(user.id);
      }
    } else {
      Alert.alert(
        "Delete User",
        confirmMessage,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Delete", style: "destructive", onPress: () => confirmDeleteUser(user.id) }
        ]
      );
    }
  };

  const confirmDeleteUser = async (userId: number) => {
    try {
      console.log("=== DELETE USER DEBUG ===");
      console.log("User ID:", userId);
      console.log("Platform:", Platform.OS);
      console.log("DELETE URL:", `${API_ENDPOINTS.DELETE_USER}/${userId}`);
      console.log("POST URL:", `${API_ENDPOINTS.DELETE_USER_POST}/${userId}`);
      
      let response;
      
      // Always use POST method for both web and mobile
      console.log("Using POST method for delete");
      response = await fetch(`${API_ENDPOINTS.DELETE_USER_POST}/${userId}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        }
      });
      
      console.log("Response status:", response.status);
      console.log("Response ok:", response.ok);

      if (!response.ok) {
        const errorText = await response.text();
        console.log("Request failed. Error:", errorText);
        
        const errorMsg = `Delete failed: ${errorText || 'Unknown error'}`;
        if (Platform.OS === 'web') {
          window.alert(`❌ Error\n\n${errorMsg}`);
        } else {
          Alert.alert("❌ Error", errorMsg);
        }
        return;
      }

      const data = await response.json();
      console.log("Success response:", data);

      if (data.success) {
        const successMsg = "User deleted successfully!";
        if (Platform.OS === 'web') {
          window.alert(`✅ Success\n\n${successMsg}`);
        } else {
          Alert.alert("✅ Success", successMsg);
        }
        fetchUsers(); // Refresh list
      } else {
        const errorMsg = data.message || "Failed to delete user";
        if (Platform.OS === 'web') {
          window.alert(`❌ Error\n\n${errorMsg}`);
        } else {
          Alert.alert("❌ Error", errorMsg);
        }
      }
    } catch (error: any) {
      console.error("=== DELETE ERROR ===");
      console.error("Error:", error);
      console.error("Error message:", error.message);
      
      const errorMsg = `Could not connect: ${error.message}`;
      if (Platform.OS === 'web') {
        window.alert(`❌ Network Error\n\n${errorMsg}`);
      } else {
        Alert.alert("❌ Network Error", errorMsg);
      }
    }
  };









  const openEditModal = (user: User) => {
    setSelectedUser(user);
    setFormData({
      name: user.name,
      email: user.email,
      password: "",
      role: user.role
    });
    setShowEditModal(true);
  };

  const formatDate = (dateString: string) => {
    try {
      return new Date(dateString).toLocaleDateString();
    } catch {
      return "N/A";
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar style="dark" />
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color="#333" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>User Management</Text>
          <View style={{ width: 24 }} />
        </View>
        
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#007AFF" />
          <Text style={styles.loadingText}>Loading users...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="dark" />
      
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color="#333" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>User Management</Text>
        <TouchableOpacity onPress={() => setShowAddModal(true)} style={styles.addBtn}>
          <Ionicons name="add" size={24} color="#007AFF" />
        </TouchableOpacity>
      </View>

      {/* Users List */}
      <ScrollView style={styles.content}>
        <Text style={styles.sectionTitle}>All Users ({users.length})</Text>
        
        {users.map((user) => (
          <View key={user.id} style={styles.userCard}>
            <View style={styles.userInfo}>
              <View style={styles.userAvatar}>
                <Ionicons name="person" size={24} color="#007AFF" />
              </View>
              <View style={styles.userDetails}>
                <Text style={styles.userName}>{user.name}</Text>
                <Text style={styles.userEmail}>{user.email}</Text>
                <View style={styles.userMeta}>
                  <View style={[styles.roleBadge, user.role === 'ADMIN' ? styles.adminBadge : styles.userBadge]}>
                    <Text style={styles.roleText}>{user.role}</Text>
                  </View>
                  <Text style={styles.userDate}>Created: {formatDate(user.created_at)}</Text>
                </View>
                
                {/* Location Badge - Only for non-admin users */}
                {user.role !== 'ADMIN' && (
                  <View style={styles.locationBadge}>
                    <Ionicons name="location" size={12} color="#007AFF" />
                    <Text style={styles.locationText}>
                      {user.location_id && user.location_id > 0
                        ? (() => {
                            const location = locations.find(l => l.id === user.location_id);
                            return location?.location_name || `Location ${user.location_id}`;
                          })()
                        : "No location assigned"}
                    </Text>
                  </View>
                )}
              </View>
            </View>
            
            <View style={styles.userActions}>
              {user.role !== 'ADMIN' && (
                <TouchableOpacity 
                  style={styles.locationBtn}
                  onPress={() => {
                    setSelectedUser(user);
                    setSelectedLocationForUser(user.location_id || null);
                    setShowLocationModal(true);
                  }}
                >
                  <Ionicons name="location-outline" size={18} color="#fff" />
                </TouchableOpacity>
              )}
              <TouchableOpacity 
                style={styles.editBtn}
                onPress={() => openEditModal(user)}
              >
                <Ionicons name="pencil" size={18} color="#007AFF" />
              </TouchableOpacity>
              <TouchableOpacity 
                style={styles.deleteBtn}
                onPress={() => handleDeleteUser(user)}
              >
                <Ionicons name="trash" size={18} color="#dc3545" />
              </TouchableOpacity>
            </View>
          </View>
        ))}

        {users.length === 0 && (
          <View style={styles.emptyContainer}>
            <Ionicons name="people-outline" size={80} color="#ccc" />
            <Text style={styles.emptyText}>No users found</Text>
            <Text style={styles.emptySubtext}>Add your first user to get started</Text>
          </View>
        )}
      </ScrollView>

      {/* Add User Modal */}
      <Modal visible={showAddModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add New User</Text>
              <TouchableOpacity onPress={() => setShowAddModal(false)}>
                <Ionicons name="close" size={24} color="#333" />
              </TouchableOpacity>
            </View>
            
            <ScrollView style={styles.modalBody}>
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Name</Text>
                <TextInput
                  style={styles.input}
                  value={formData.name}
                  onChangeText={(text) => setFormData({...formData, name: text})}
                  placeholder="Enter full name"
                />
              </View>
              
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Email</Text>
                <TextInput
                  style={styles.input}
                  value={formData.email}
                  onChangeText={(text) => setFormData({...formData, email: text})}
                  placeholder="Enter email address"
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
              </View>
              
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Password</Text>
                <TextInput
                  style={styles.input}
                  value={formData.password}
                  onChangeText={(text) => setFormData({...formData, password: text})}
                  placeholder="Enter password"
                  secureTextEntry
                />
              </View>
              
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Role</Text>
                <View style={styles.roleSelector}>
                  <TouchableOpacity 
                    style={[styles.roleOption, formData.role === 'USER' && styles.selectedRole]}
                    onPress={() => setFormData({...formData, role: 'USER'})}
                  >
                    <Text style={[styles.roleOptionText, formData.role === 'USER' && styles.selectedRoleText]}>USER</Text>
                  </TouchableOpacity>
                  <TouchableOpacity 
                    style={[styles.roleOption, formData.role === 'ADMIN' && styles.selectedRole]}
                    onPress={() => setFormData({...formData, role: 'ADMIN'})}
                  >
                    <Text style={[styles.roleOptionText, formData.role === 'ADMIN' && styles.selectedRoleText]}>ADMIN</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </ScrollView>
            
            <View style={styles.modalFooter}>
              <TouchableOpacity 
                style={styles.cancelBtn}
                onPress={() => setShowAddModal(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={styles.saveBtn}
                onPress={handleAddUser}
              >
                <Text style={styles.saveBtnText}>Add User</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Edit User Modal */}
      <Modal visible={showEditModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Edit User</Text>
              <TouchableOpacity onPress={() => setShowEditModal(false)}>
                <Ionicons name="close" size={24} color="#333" />
              </TouchableOpacity>
            </View>
            
            <ScrollView style={styles.modalBody}>
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Name</Text>
                <TextInput
                  style={styles.input}
                  value={formData.name}
                  onChangeText={(text) => setFormData({...formData, name: text})}
                  placeholder="Enter full name"
                />
              </View>
              
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Email</Text>
                <TextInput
                  style={styles.input}
                  value={formData.email}
                  onChangeText={(text) => setFormData({...formData, email: text})}
                  placeholder="Enter email address"
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
              </View>
              
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Role</Text>
                <View style={styles.roleSelector}>
                  <TouchableOpacity 
                    style={[styles.roleOption, formData.role === 'USER' && styles.selectedRole]}
                    onPress={() => setFormData({...formData, role: 'USER'})}
                  >
                    <Text style={[styles.roleOptionText, formData.role === 'USER' && styles.selectedRoleText]}>USER</Text>
                  </TouchableOpacity>
                  <TouchableOpacity 
                    style={[styles.roleOption, formData.role === 'ADMIN' && styles.selectedRole]}
                    onPress={() => setFormData({...formData, role: 'ADMIN'})}
                  >
                    <Text style={[styles.roleOptionText, formData.role === 'ADMIN' && styles.selectedRoleText]}>ADMIN</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </ScrollView>
            
            <View style={styles.modalFooter}>
              <TouchableOpacity 
                style={styles.cancelBtn}
                onPress={() => setShowEditModal(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={styles.saveBtn}
                onPress={handleEditUser}
              >
                <Text style={styles.saveBtnText}>Update User</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Assign Location Modal */}
      <Modal visible={showLocationModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Assign Location</Text>
              <TouchableOpacity onPress={() => setShowLocationModal(false)}>
                <Ionicons name="close" size={24} color="#333" />
              </TouchableOpacity>
            </View>
            
            <ScrollView style={styles.modalBody}>
              {selectedUser && (
                <>
                  <View style={styles.userInfoBox}>
                    <Text style={styles.userInfoLabel}>User:</Text>
                    <Text style={styles.userInfoValue}>{selectedUser.name}</Text>
                    <Text style={styles.userInfoSubtext}>{selectedUser.email}</Text>
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>Select Location</Text>
                    <View style={styles.locationList}>
                      {locations.map((location) => (
                        <TouchableOpacity
                          key={location.id}
                          style={[
                            styles.locationOption,
                            selectedLocationForUser === location.id && styles.selectedLocationOption,
                          ]}
                          onPress={() => setSelectedLocationForUser(location.id)}
                        >
                          <View style={styles.locationOptionContent}>
                            <Ionicons 
                              name="location" 
                              size={18} 
                              color={selectedLocationForUser === location.id ? "#fff" : "#007AFF"}
                            />
                            <Text style={[
                              styles.locationOptionText,
                              selectedLocationForUser === location.id && styles.selectedLocationOptionText,
                            ]}>
                              {location.location_name}
                            </Text>
                          </View>
                          {selectedLocationForUser === location.id && (
                            <Ionicons name="checkmark" size={20} color="#fff" />
                          )}
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                </>
              )}
            </ScrollView>
            
            <View style={styles.modalFooter}>
              <TouchableOpacity 
                style={styles.cancelBtn}
                onPress={() => setShowLocationModal(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={[
                  styles.saveBtn,
                  (!selectedLocationForUser || assigningLocation) && styles.saveBtnDisabled,
                ]}
                onPress={handleAssignLocation}
                disabled={!selectedLocationForUser || assigningLocation}
              >
                <Text style={styles.saveBtnText}>
                  {assigningLocation ? "Assigning..." : "Assign Location"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f5f5f5",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 15,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#e0e0e0",
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#333",
  },
  addBtn: {
    padding: 4,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  loadingText: {
    marginTop: 10,
    fontSize: 16,
    color: "#666",
  },
  content: {
    flex: 1,
    padding: 16,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#333",
    marginBottom: 16,
  },
  userCard: {
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  userInfo: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  userAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#f0f8ff",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  userDetails: {
    flex: 1,
  },
  userName: {
    fontSize: 16,
    fontWeight: "600",
    color: "#333",
    marginBottom: 4,
  },
  userEmail: {
    fontSize: 14,
    color: "#666",
    marginBottom: 6,
  },
  userMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  roleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
  },
  adminBadge: {
    backgroundColor: "#dc3545",
  },
  userBadge: {
    backgroundColor: "#28a745",
  },
  roleText: {
    fontSize: 10,
    fontWeight: "600",
    color: "#fff",
  },
  userDate: {
    fontSize: 10,
    color: "#999",
  },
  userActions: {
    flexDirection: "row",
    gap: 8,
  },
  editBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: "#f0f8ff",
  },
  deleteBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: "#fff5f5",
  },
  emptyContainer: {
    alignItems: "center",
    paddingVertical: 60,
    margin: 16,
    backgroundColor: "#fff",
    borderRadius: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: "600",
    color: "#666",
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 14,
    color: "#999",
    marginTop: 8,
    textAlign: "center",
  },
  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    justifyContent: "center",
    alignItems: "center",
  },
  modalContent: {
    backgroundColor: "#fff",
    borderRadius: 16,
    width: "90%",
    maxHeight: "80%",
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: "#e0e0e0",
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#333",
  },
  modalBody: {
    padding: 20,
  },
  inputGroup: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: "#333",
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    backgroundColor: "#fff",
  },
  roleSelector: {
    flexDirection: "row",
    gap: 8,
  },
  roleOption: {
    flex: 1,
    padding: 12,
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    alignItems: "center",
  },
  selectedRole: {
    backgroundColor: "#007AFF",
    borderColor: "#007AFF",
  },
  roleOptionText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#666",
  },
  selectedRoleText: {
    color: "#fff",
  },
  modalFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 20,
    borderTopWidth: 1,
    borderTopColor: "#e0e0e0",
    gap: 12,
  },
  cancelBtn: {
    flex: 1,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#ddd",
    alignItems: "center",
  },
  cancelBtnText: {
    fontSize: 16,
    color: "#666",
    fontWeight: "600",
  },
  saveBtn: {
    flex: 1,
    padding: 12,
    borderRadius: 8,
    backgroundColor: "#007AFF",
    alignItems: "center",
  },
  saveBtnText: {
    fontSize: 16,
    color: "#fff",
    fontWeight: "600",
  },
  locationBadge: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
    paddingVertical: 4,
    paddingHorizontal: 8,
    backgroundColor: "#e3f2fd",
    borderRadius: 6,
    gap: 4,
  },
  locationText: {
    fontSize: 12,
    color: "#007AFF",
    fontWeight: "500",
  },
  locationBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: "#007AFF",
    marginRight: 4,
  },
  userInfoBox: {
    backgroundColor: "#f9f9f9",
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: "#007AFF",
  },
  userInfoLabel: {
    fontSize: 12,
    color: "#999",
    fontWeight: "600",
    marginBottom: 4,
  },
  userInfoValue: {
    fontSize: 16,
    color: "#333",
    fontWeight: "600",
    marginBottom: 2,
  },
  userInfoSubtext: {
    fontSize: 12,
    color: "#666",
  },
  locationList: {
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    overflow: "hidden",
  },
  locationOption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
  },
  selectedLocationOption: {
    backgroundColor: "#007AFF",
  },
  locationOptionContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  locationOptionText: {
    fontSize: 14,
    color: "#333",
    fontWeight: "500",
  },
  selectedLocationOptionText: {
    color: "#fff",
  },
  saveBtnDisabled: {
    backgroundColor: "#ccc",
  },
});