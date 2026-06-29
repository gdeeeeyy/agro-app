import React, { useEffect, useState, useContext } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Modal,
  StyleSheet,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { UserContext } from '../context/UserContext';

interface AddressModalProps {
  visible: boolean;
  onClose: () => void;
  onAddressConfirmed: (address: string) => void;
  title?: string;
  addressType?: 'booking' | 'delivery';
}

export default function AddressModal({
  visible,
  onClose,
  onAddressConfirmed,
  title = 'Delivery Address',
  addressType = 'delivery',
}: AddressModalProps) {
  const { user, setUser } = useContext(UserContext);

  const getInitial = () => {
    const u: any = user;
    if (addressType === 'booking') return String(u?.booking_address || u?.address || '');
    return String(u?.delivery_address || u?.address || '');
  };

  const [address, setAddress] = useState(getInitial());
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setAddress(getInitial());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, addressType, user?.id]);

  const handleConfirm = async () => {
    if (!address.trim()) {
      Alert.alert('Address Required', `Please enter your ${addressType} address`);
      return;
    }

    setLoading(true);
    try {
      // Persist into user record so next checkout can prefill
      if (user) {
        const { updateUser } = await import('../lib/database');
        const patch: any =
          addressType === 'booking'
            ? { booking_address: address.trim() }
            : { delivery_address: address.trim() };
        const ok = await updateUser(user.id, patch);
        if (ok) {
          await setUser({ ...(user as any), ...patch }, { persist: true });
        }
      }

      // Parent decides whether to close (needed for booking -> delivery flow)
      onAddressConfirmed(address.trim());
    } catch (error) {
      console.error('Error updating address:', error);
      Alert.alert('Error', 'Failed to update address. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setAddress(getInitial());
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={handleClose}
    >
      <View style={styles.modalOverlay}>
        <KeyboardAvoidingView behavior="padding" style={{ width: '100%', alignItems: 'center', justifyContent: 'center' }}>
          <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{title}</Text>
          </View>

          <ScrollView style={styles.modalContent}>
            <View style={styles.infoSection}>
              <Ionicons name="location" size={24} color="#4caf50" />
              <Text style={styles.infoText}>
                Please provide your complete address for accurate order processing
              </Text>
            </View>

            <TextInput
              style={styles.addressInput}
              placeholder="Enter your complete address..."
              placeholderTextColor="#999"
              value={address}
              onChangeText={setAddress}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              autoCapitalize="words"
            />

            <Text style={styles.helperText}>
              Include house number, street name, area, landmark, city, and PIN code
            </Text>
          </ScrollView>

          <View style={styles.modalFooter}>
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={handleClose}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            
            <TouchableOpacity
              style={[
                styles.confirmButton,
                loading && styles.confirmButtonDisabled
              ]}
              onPress={handleConfirm}
              disabled={loading}
            >
              <Text style={styles.confirmButtonText}>
                {loading ? 'Saving...' : 'Confirm Address'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContainer: {
    backgroundColor: '#fff',
    borderRadius: 16,
    width: '100%',
    maxHeight: '80%',
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: '#333',
  },
  closeButton: {
    padding: 4,
  },
  modalContent: {
    padding: 20,
    maxHeight: 300,
  },
  infoSection: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 20,
    padding: 16,
    backgroundColor: '#f1f8f4',
    borderRadius: 12,
  },
  infoText: {
    flex: 1,
    marginLeft: 12,
    fontSize: 14,
    color: '#2d5016',
    lineHeight: 20,
  },
  addressInput: {
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 12,
    padding: 16,
    fontSize: 16,
    color: '#333',
    backgroundColor: '#f9f9f9',
    minHeight: 120,
    marginBottom: 12,
  },
  helperText: {
    fontSize: 12,
    color: '#666',
    textAlign: 'center',
    lineHeight: 18,
  },
  modalFooter: {
    flexDirection: 'row',
    padding: 20,
    paddingBottom: 36,
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
    gap: 12,
  },
  cancelButton: {
    flex: 1,
    backgroundColor: '#f5f5f5',
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  cancelButtonText: {
    color: '#666',
    fontSize: 16,
    fontWeight: '600',
  },
  confirmButton: {
    flex: 2,
    backgroundColor: '#4caf50',
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  confirmButtonDisabled: {
    backgroundColor: '#a5d6a7',
  },
  confirmButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});