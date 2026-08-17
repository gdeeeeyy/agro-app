import React, { useEffect, useState, useContext } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, FlatList, Alert, ScrollView, Image, Modal, Platform, ActivityIndicator, KeyboardAvoidingView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { getAllCrops, addCrop, upsertCropGuide, listCropPests, addCropPestBoth, addCropPestImage, listCropDiseases, addCropDiseaseBoth, addCropDiseaseImage, getCropGuide, updateCropPest, updateCropDisease, deleteCropPestImage, deleteCropDiseaseImage, deleteCropPest, deleteCropDisease, deleteCrop, deleteCropGuide, listCropPestImages, listCropDiseaseImages, listAdmins, setAdminRole, deleteAdmin, listLogistics, addLogistic, deleteLogistic, listUsersBasic, exportDetailedOrders, publishSystemNotification, clearAllNotifications, listImprovedCategories, listImprovedArticles, getImprovedArticle, createImprovedArticle, updateImprovedArticle, deleteImprovedArticle, addImprovedArticleImage, deleteImprovedArticleImage } from '../lib/database';
import { uploadImprovedArticleDoc } from '../lib/supabase';
import { uploadImage } from '../lib/upload';
import QuillEditor from '../components/QuillEditor';
import { emitNotificationsChanged } from '../lib/notifBus';
import { UserContext } from '../context/UserContext';
import { useLanguage } from '../context/LanguageContext';

import * as ImagePicker from 'expo-image-picker';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import * as XLSX from 'xlsx';

export default function Masters() {
  const { user } = useContext(UserContext);
  const { t, currentLanguage } = useLanguage();
  const isAdmin = (user?.is_admin ?? 0) === 1;
  const isMaster = (user?.is_admin ?? 0) === 2;


  // Crop Doctor Manager state
  const [guideModalVisible, setGuideModalVisible] = useState(false);
  const [crops, setCrops] = useState<any[]>([]);
  const [selectedCropId, setSelectedCropId] = useState<number | null>(null);
  const [newCropNameEn, setNewCropNameEn] = useState('');
  const [newCropNameTa, setNewCropNameTa] = useState('');
  const [newCropImage, setNewCropImage] = useState<string | null>(null);

  const [guideTextEn, setGuideTextEn] = useState('');
  const [guideTextTa, setGuideTextTa] = useState('');
  const [guideLang, setGuideLang] = useState<'en'|'ta'>('en');
  const [pestLang, setPestLang] = useState<'en'|'ta'>('en');
  const [diseaseLang, setDiseaseLang] = useState<'en'|'ta'>('en');
  const [guideEditableEn, setGuideEditableEn] = useState(true);
  const [guideEditableTa, setGuideEditableTa] = useState(true);

  const [pestsEn, setPestsEn] = useState<any[]>([]);
  const [diseasesEn, setDiseasesEn] = useState<any[]>([]);
  const [editingPestId, setEditingPestId] = useState<number | null>(null);
  const [editingDiseaseId, setEditingDiseaseId] = useState<number | null>(null);
  const [pestImages, setPestImages] = useState<Record<number, any[]>>({});
  const [diseaseImages, setDiseaseImages] = useState<Record<number, any[]>>({});

  const [pestNameEn, setPestNameEn] = useState('');
  const [pestNameTa, setPestNameTa] = useState('');
  const [pestDescEn, setPestDescEn] = useState('');
  const [pestDescTa, setPestDescTa] = useState('');
  const [pestMgmtEn, setPestMgmtEn] = useState('');
  const [pestMgmtTa, setPestMgmtTa] = useState('');
  const [pestImgCaption, setPestImgCaption] = useState('');
  const [pestImgCaptionTa, setPestImgCaptionTa] = useState('');
  const [pestPendingImageUri, setPestPendingImageUri] = useState<string | null>(null);

  const [diseaseNameEn, setDiseaseNameEn] = useState('');
  const [diseaseNameTa, setDiseaseNameTa] = useState('');
  const [diseaseDescEn, setDiseaseDescEn] = useState('');
  const [diseaseDescTa, setDiseaseDescTa] = useState('');
  const [diseaseMgmtEn, setDiseaseMgmtEn] = useState('');
  const [diseaseMgmtTa, setDiseaseMgmtTa] = useState('');
  const [diseaseImgCaption, setDiseaseImgCaption] = useState('');
  const [diseaseImgCaptionTa, setDiseaseImgCaptionTa] = useState('');
  const [diseasePendingImageUri, setDiseasePendingImageUri] = useState<string | null>(null);

  // Pest image modal state
  const [imgModalVisible, setImgModalVisible] = useState(false);
  const [imgModalPestId, setImgModalPestId] = useState<number | null>(null);
  const [imgModalImage, setImgModalImage] = useState<any | null>(null);

  // Disease image modal state
  const [disImgModalVisible, setDisImgModalVisible] = useState(false);
  const [disImgModalDiseaseId, setDisImgModalDiseaseId] = useState<number | null>(null);
  const [disImgModalImage, setDisImgModalImage] = useState<any | null>(null);

  // Saved dashboards visibility
  const [savedPestsVisible, setSavedPestsVisible] = useState(false);
  const [savedDiseasesVisible, setSavedDiseasesVisible] = useState(false);
  const [savedPestsLang, setSavedPestsLang] = useState<'en'|'ta'>('en');
  const [savedDiseasesLang, setSavedDiseasesLang] = useState<'en'|'ta'>('en');
  // Per-item language toggles for saved dashboards
  const [savedPestItemLang, setSavedPestItemLang] = useState<Record<number, 'en'|'ta'>>({});
  const [savedDiseaseItemLang, setSavedDiseaseItemLang] = useState<Record<number, 'en'|'ta'>>({});

  // Admin manage state (master only)
  const [adminManageVisible, setAdminManageVisible] = useState(false);
  const [admins, setAdmins] = useState<any[]>([]);
  const [editUserModal, setEditUserModal] = useState<{ visible: boolean; user: any | null }>({ visible: false, user: null });
  const openEditUser = openEditUserFactory(setEditUserModal);
  // Logistics manage state
  const [logisticsVisible, setLogisticsVisible] = useState(false);
  const [logistics, setLogistics] = useState<any[]>([]);
  const [newLogisticsName, setNewLogisticsName] = useState('');
  const [newLogisticsUrl, setNewLogisticsUrl] = useState('');
  const [newAdminNumber, setNewAdminNumber] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [newAdminFullName, setNewAdminFullName] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<1|2|3>(1);
  const [adminsLoading, setAdminsLoading] = useState(false);
  const [adminsFilter, setAdminsFilter] = useState('');
  const [adminCount, setAdminCount] = useState<number | null>(null);
  // Notifications compose
  const [notifTitle, setNotifTitle] = useState('');
  const [notifMessage, setNotifMessage] = useState('');
  const [notifTitleTa, setNotifTitleTa] = useState('');
  const [notifMessageTa, setNotifMessageTa] = useState('');
  const [notifTimeout, setNotifTimeout] = useState('');
  const [notifModalVisible, setNotifModalVisible] = useState(false);

  // Improved Technologies admin state
  const [improvedModalVisible, setImprovedModalVisible] = useState(false);
  const [improvedCategories, setImprovedCategories] = useState<any[]>([]);
  const [improvedCategorySlug, setImprovedCategorySlug] = useState<string>('agronomy');
  const [improvedArticles, setImprovedArticles] = useState<any[]>([]);
  const [improvedLoading, setImprovedLoading] = useState(false);
  const [editingArticleId, setEditingArticleId] = useState<number | null>(null);
  const [articleHeadingEn, setArticleHeadingEn] = useState('');
  const [articleHeadingTa, setArticleHeadingTa] = useState('');
  const [articleBodyEn, setArticleBodyEn] = useState('');
  const [articleBodyTa, setArticleBodyTa] = useState('');
  const [articleImages, setArticleImages] = useState<any[]>([]);
  const [articleImgCaptionEn, setArticleImgCaptionEn] = useState('');
  const [articleImgCaptionTa, setArticleImgCaptionTa] = useState('');

  const [editCatModal, setEditCatModal] = useState<{visible: boolean; cat: any}>({visible: false, cat: null});
  const [editCatNameEn, setEditCatNameEn] = useState('');
  const [editCatNameTa, setEditCatNameTa] = useState('');


  // Detailed export state
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [startDate, setStartDate] = useState(new Date(Date.now() - 30*24*60*60*1000).toISOString().split('T')[0]); // Default 30 days ago
  const [endDate, setEndDate] = useState(new Date().toISOString().split('T')[0]);
  const [exportLoading, setExportLoading] = useState(false);

  useEffect(() => { (async ()=>{ const all = await getAllCrops() as any[]; setCrops(all); if (all[0]) setSelectedCropId(Number(all[0].id)); })(); }, []);
  const [cropPickerOpen, setCropPickerOpen] = useState(false);

  useEffect(() => {
    (async () => {
      if (!selectedCropId) return;
      // load existing guides
      const en = await getCropGuide(selectedCropId, 'en');
      const ta = await getCropGuide(selectedCropId, 'ta');
      const enText = (en as any)?.cultivation_guide || '';
      const taText = (ta as any)?.cultivation_guide || '';
      setGuideTextEn(enText);
      setGuideTextTa(taText);
      setGuideEditableEn(enText ? false : true);
      setGuideEditableTa(taText ? false : true);
      // load pests/diseases
      const ps = await listCropPests(selectedCropId, 'en') as any[];
      const ds = await listCropDiseases(selectedCropId, 'en') as any[];
      setPestsEn(ps);
      setDiseasesEn(ds);
      // fetch images for each
      const pimEntries = await Promise.all(ps.map(async p => [p.id, await listCropPestImages(Number(p.id))] as const));
      const dimEntries = await Promise.all(ds.map(async d => [d.id, await listCropDiseaseImages(Number(d.id))] as const));
      const pim: Record<number, any[]> = {}; pimEntries.forEach(([id, imgs]) => { pim[id] = imgs as any[]; });
      const dim: Record<number, any[]> = {}; dimEntries.forEach(([id, imgs]) => { dim[id] = imgs as any[]; });
      setPestImages(pim); setDiseaseImages(dim);
    })();
  }, [selectedCropId]);

  const loadImprovedCategoriesAndArticles = async (slug?: string) => {
    try {
      setImprovedLoading(true);
      const cats = await listImprovedCategories();
      const arr = Array.isArray(cats) ? cats : [];
      setImprovedCategories(arr);
      const firstSlug = slug || improvedCategorySlug || (arr[0]?.slug || 'agronomy');
      setImprovedCategorySlug(firstSlug);
      const arts = await listImprovedArticles(firstSlug, currentLanguage === 'ta' ? 'ta' : 'en');
      setImprovedArticles(Array.isArray(arts) ? arts : []);
    } catch (e) {
      setImprovedArticles([]);
    } finally {
      setImprovedLoading(false);
    }
  };

  const extractHeadingFromHtml = (html: string, fallback?: string): string => {
    if (!html) return fallback || '';
    const source = String(html);
    const hMatch = source.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i);
    const raw = hMatch ? hMatch[1] : source.replace(/<[^>]+>/g, ' ');
    const text = raw.replace(/\s+/g, ' ').trim();
    return text || (fallback || '');
  };

  const resetArticleForm = () => {
    setEditingArticleId(null);
    setArticleHeadingEn('');
    setArticleHeadingTa('');
    setArticleBodyEn('');
    setArticleBodyTa('');
    setArticleImages([]);
    setArticleImgCaptionEn('');
    setArticleImgCaptionTa('');
  };

  const openArticleForEdit = async (article: any) => {
    try {
      setEditingArticleId(Number(article.id));
      setArticleHeadingEn(article.heading_en || '');
      setArticleHeadingTa(article.heading_ta || '');
      setArticleBodyEn(article.body_en || '');
      setArticleBodyTa(article.body_ta || '');
      const full = await getImprovedArticle(Number(article.id));
      setArticleImages(Array.isArray((full as any)?.images) ? (full as any).images : []);
    } catch {
      // ignore
    }
  };

  const saveArticle = async () => {
    const plainEn = (articleBodyEn || '').replace(/<[^>]+>/g, ' ').trim();
    const plainTa = (articleBodyTa || '').replace(/<[^>]+>/g, ' ').trim();
    if (!plainEn && !plainTa) {
      Alert.alert('Error', 'Enter some article content');
      return;
    }

    const headingAutoEn =
      extractHeadingFromHtml(articleBodyEn, articleHeadingEn).trim() ||
      'Untitled article';
    const headingAutoTa =
      extractHeadingFromHtml(articleBodyTa, articleHeadingTa).trim() ||
      undefined;

    try {
      if (editingArticleId == null) {
        const id = await createImprovedArticle({
          categorySlug: improvedCategorySlug,
          heading_en: headingAutoEn,
          heading_ta: headingAutoTa,
          body_en: articleBodyEn.trim() || undefined,
          body_ta: articleBodyTa.trim() || undefined,
        });
        if (id) {
          const articleId = Number(id);

          // Also upload the English / Tamil bodies as text docs to Supabase Storage.
          try {
            if (articleBodyEn.trim()) {
              await uploadImprovedArticleDoc(articleId, 'en', articleBodyEn);
            }
            if (articleBodyTa.trim()) {
              await uploadImprovedArticleDoc(articleId, 'ta', articleBodyTa);
            }
          } catch {
            // Ignore Supabase errors so normal DB save still succeeds
          }

          await loadImprovedCategoriesAndArticles(improvedCategorySlug);
          const created = (await getImprovedArticle(articleId)) as any;
          if (created) await openArticleForEdit(created);
          Alert.alert('Saved', 'Article created');
        }
      } else {
        const ok = await updateImprovedArticle(editingArticleId, {
          heading_en: headingAutoEn,
          heading_ta: headingAutoTa,
          body_en: articleBodyEn.trim() || undefined,
          body_ta: articleBodyTa.trim() || undefined,
        });
        if (ok && editingArticleId != null) {
          // Re‑upload docs for this article ID so Supabase stays in sync
          try {
            if (articleBodyEn.trim()) {
              await uploadImprovedArticleDoc(editingArticleId, 'en', articleBodyEn);
            }
            if (articleBodyTa.trim()) {
              await uploadImprovedArticleDoc(editingArticleId, 'ta', articleBodyTa);
            }
          } catch {
            // Ignore Supabase errors
          }

          await loadImprovedCategoriesAndArticles(improvedCategorySlug);
          const full = await getImprovedArticle(editingArticleId);
          if (full) setArticleImages(Array.isArray((full as any).images) ? (full as any).images : []);
          Alert.alert('Saved', 'Article updated');
        }
      }
    } catch (e) {
      Alert.alert('Error', 'Failed to save article');
    }
  };

  const addArticleImage = async () => {
    if (!editingArticleId) {
      Alert.alert('Save article first', 'Create the article before adding images.');
      return;
    }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== 'granted') {
      Alert.alert('Permission required', 'Allow photo library access');
      return;
    }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images });
    if (r.canceled) return;
    try {
      const up = await uploadImage(r.assets[0].uri);
      const pos = (articleImages?.length || 0) + 1;
      await addImprovedArticleImage(
        editingArticleId,
        up.url,
        up.publicId,
        articleImgCaptionEn.trim() || undefined,
        articleImgCaptionTa.trim() || undefined,
        pos,
      );
      const full = await getImprovedArticle(editingArticleId);
      if (full) setArticleImages(Array.isArray((full as any).images) ? (full as any).images : []);
      setArticleImgCaptionEn('');
      setArticleImgCaptionTa('');
      Alert.alert('Saved', 'Image added');
    } catch (e) {
      Alert.alert('Error', 'Failed to add image');
    }
  };

  const removeArticleImage = async (imgId: number) => {
    Alert.alert('Delete Image', 'Delete this image?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteImprovedArticleImage(imgId);
          if (editingArticleId) {
            const full = await getImprovedArticle(editingArticleId);
            if (full) setArticleImages(Array.isArray((full as any).images) ? (full as any).images : []);
          }
        },
      },
    ]);
  };

  const handleDetailedExport = async () => {
    try {
      setExportLoading(true);
      const data = await exportDetailedOrders(startDate + ' 00:00:00', endDate + ' 23:59:59') as any[];
      if (!data || !Array.isArray(data) || data.length === 0) {
        Alert.alert('No data', 'No orders found for the selected period.');
        setExportLoading(false);
        return;
      }

      // Format data for Excel
      const formattedData = data.map(item => ({
        'Date': new Date(item.date).toLocaleDateString(),
        'Bill No': item.bill_no || '',
        'Seller': item.seller_name || '',
        'Category': item.category || '',
        'Product': item.product_name || '',
        'Buyer': item.buyer_name || '',
        'Quantity': item.quantity || 0,
        'Price': item.price || 0,
        'Total': (item.quantity || 0) * (item.price || 0)
      }));

      const ws = XLSX.utils.json_to_sheet(formattedData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Orders");
      const wbout = XLSX.write(wb, { type: 'base64', bookType: "xlsx" });
      const uri = FileSystem.cacheDirectory + `OrderExport_${startDate}_to_${endDate}.xlsx`;
      
      await FileSystem.writeAsStringAsync(uri, wbout, {
        encoding: 'base64'
      });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { 
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 
          dialogTitle: 'Detailed Order Export',
          UTI: 'com.microsoft.excel.xlsx'
        });
      } else {
        Alert.alert('Exported', uri);
      }
    } catch (e) {
      console.error('Export error:', e);
      Alert.alert('Error', 'Failed to generate Excel report.');
    } finally {
      setExportLoading(false);
      setExportModalVisible(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      {/* Green header area covering safe zone above Masters */}
      <View style={{ backgroundColor: '#4caf50' }}>
        {Platform.OS === 'android' ? (
          <View style={{ height: 20, backgroundColor: '#4caf50' }} />
        ) : null}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()}>
            <Ionicons name="chevron-back" size={24} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t('profile.masterControls')}</Text>
          <View style={{ width: 24 }} />
        </View>
      </View>

      {/* Main content area with light background */}
      <View style={{ flex: 1, backgroundColor: '#f5f5f5', paddingHorizontal: 12, paddingTop: 12 }}>
        <Text style={[styles.sectionTitle, { marginBottom: 8 }]}>{t('profile.masterControls')}</Text>
        <View style={{ gap: 10 }}>
          {/* Vendors: show only Products */}
          {isAdmin && !isMaster ? (
            <TouchableOpacity style={styles.masterBtn} onPress={() => router.push('/(tabs)/admin')}>
              <Ionicons name="pricetags" size={18} color="#4caf50" />
              <Text style={styles.masterBtnText}>Manage Products</Text>
            </TouchableOpacity>
          ) : (
            <>
              {/* Masters only in required order */}
              {/* 1. Improved Technologies - go to dedicated admin flow */}
              <TouchableOpacity
                style={styles.masterBtn}
                onPress={() => {
                  router.push('/improved-technologies/admin');
                }}
              >
                <Ionicons name="book" size={18} color="#4caf50" />
                <Text style={styles.masterBtnText}>Improved Technologies</Text>
              </TouchableOpacity>

              {/* 2. User Manager */}
              <TouchableOpacity style={styles.masterBtn} onPress={async ()=> { router.push('/user-manager'); }}>
                <Ionicons name="people" size={20} color="#4caf50" />
                <Text style={styles.masterBtnText}>{t('nav.manageUsers')}</Text>
              </TouchableOpacity>

              {/* 3. Manage Products */}
              <TouchableOpacity style={styles.masterBtn} onPress={() => router.push('/(tabs)/admin')}>
                <Ionicons name="pricetags" size={18} color="#4caf50" />
                <Text style={styles.masterBtnText}>Manage Products</Text>
              </TouchableOpacity>

              {/* 4. Export data */}
              <TouchableOpacity style={styles.masterBtn} onPress={async ()=>{
                try {
                  const users = await listUsersBasic() as any[];
                  const rows = Array.isArray(users) ? users : [];
                  if (rows.length === 0) {
                    Alert.alert('No data', 'No users found.');
                    return;
                  }

                  const formattedData = rows.map(u => ({
                    'ID': u.id,
                    'Name': u.full_name || '',
                    'Phone': u.number || '',
                    'Role': u.is_admin === 2 ? 'Master' : (u.is_admin === 1 ? 'Vendor' : 'User')
                  }));

                  const ws = XLSX.utils.json_to_sheet(formattedData);
                  const wb = XLSX.utils.book_new();
                  XLSX.utils.book_append_sheet(wb, ws, "Users");
                  const wbout = XLSX.write(wb, { type: 'base64', bookType: "xlsx" });
                  const uri = FileSystem.cacheDirectory + "UserExport.xlsx";
                  
                  await FileSystem.writeAsStringAsync(uri, wbout, {
                    encoding: 'base64'
                  });

                  if (await Sharing.isAvailableAsync()) {
                    await Sharing.shareAsync(uri, { 
                      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 
                      dialogTitle: 'User Export',
                      UTI: 'com.microsoft.excel.xlsx'
                    });
                  } else {
                    Alert.alert('Exported', uri);
                  }
                } catch (e) {
                  console.error('User export error:', e);
                  Alert.alert('Error', 'Failed to export users.');
                }
              }}>
                <Ionicons name="download" size={18} color="#4caf50" />
                <Text style={styles.masterBtnText}>Export User Data</Text>
              </TouchableOpacity>

              {/* 4b. Detailed Export with Custom Period */}
              <TouchableOpacity style={styles.masterBtn} onPress={() => setExportModalVisible(true)}>
                <Ionicons name="document-text" size={18} color="#4caf50" />
                <Text style={styles.masterBtnText}>Detailed Order Export</Text>
              </TouchableOpacity>

              {/* 5. Send Notifications */}
              <TouchableOpacity style={styles.masterBtn} onPress={()=> setNotifModalVisible(true)}>
                <Ionicons name="notifications" size={18} color="#4caf50" />
                <Text style={styles.masterBtnText}>Send Notifications</Text>
              </TouchableOpacity>

              {/* Manage Logistics */}
              <TouchableOpacity style={styles.masterBtn} onPress={async ()=> { setLogisticsVisible(true); try { const rows = await listLogistics(); setLogistics(rows as any[]); } catch {} }}>
                <Ionicons name="cube" size={20} color="#4caf50" />
                <Text style={styles.masterBtnText}>Manage Logistics</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>

      {/* Crop Doctor Manager (legacy, kept for now) */}
      <Modal visible={guideModalVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setGuideModalVisible(false)}>
        <SafeAreaView edges={['top']} style={{ backgroundColor: '#fff' }} />
        {Platform.OS === 'android' ? <View style={{ height: 20, backgroundColor: '#4caf50' }} /> : null}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => setGuideModalVisible(false)}>
            <Ionicons name="chevron-back" size={24} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Improved Technologies</Text>
          <View style={{ width: 24 }} />
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 16 }}>

          {/* Create Crop */}
          <View style={{ gap: 12 }}>
            <Text style={{ color: '#2d5016', fontWeight: '700' }}>Create Crop</Text>
            <TextInput style={[styles.input, { marginBottom: 8 }]} placeholder="Crop name (English)" placeholderTextColor="#999" value={newCropNameEn} onChangeText={setNewCropNameEn} />
            <TextInput style={[styles.input, { marginBottom: 8 }]} placeholder="பயிர் பெயர் (Tamil)" placeholderTextColor="#999" value={newCropNameTa} onChangeText={setNewCropNameTa} />
            <TouchableOpacity style={styles.imagePicker} onPress={async ()=>{ 
              const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
              if (perm.status !== 'granted') { Alert.alert('Permission required', 'Allow photo library access'); return; }
              const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images }); 
              if (!res.canceled) setNewCropImage(res.assets[0].uri); }}>
              <Ionicons name="camera" size={22} color="#4caf50" />
              <Text style={{ color: '#4caf50', fontWeight: '600' }}>{newCropImage ? 'Change Image' : 'Add Image (optional)'}</Text>
            </TouchableOpacity>
            {newCropImage && <Image source={{ uri: newCropImage }} style={{ width: '100%', height: 160, borderRadius: 8 }} />}
            <TouchableOpacity style={styles.savePrimaryBtn} onPress={async ()=>{
              if (!newCropNameEn.trim()) { Alert.alert('Error','Enter crop name'); return; }
              let imageUrl: string | undefined = undefined;
              try { if (newCropImage) { const up = await uploadImage(newCropImage); imageUrl = up.url; } } catch (e:any) { console.warn('Crop image upload failed:', e?.message||e); }
              const id = await addCrop({ name: newCropNameEn.trim(), name_ta: newCropNameTa.trim() || undefined, image: imageUrl });
              if (id) {
                const all = await getAllCrops() as any[]; setCrops(all);
                setSelectedCropId(Number(id));
                setNewCropNameEn(''); setNewCropNameTa(''); setNewCropImage(null);
                Alert.alert('Saved','Crop added');
              } else { Alert.alert('Error','Failed to add crop'); }
            }}>
              <Ionicons name="save" size={18} color="#fff" />
              <Text style={{ color:'#fff', fontWeight:'700' }}>Save Crop</Text>
            </TouchableOpacity>
          </View>

          {/* Crop Details */}
          <View style={{ marginTop: 16 }}>
            <Text style={{ color:'#2d5016', fontWeight:'700', fontSize: 16 }}>Crop Details</Text>
          </View>

          {/* Working crop selector */}
          {crops.length === 0 ? (
            <Text style={{ color: '#666' }}>Add crops first.</Text>
          ) : (
            <>
              <View style={[styles.row, { marginBottom: 8, alignItems:'center' }]}>
                <TouchableOpacity
                  style={[styles.input, { flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}
                  onPress={() => setCropPickerOpen(true)}
                >
                  <Text>{(crops.find(c=>Number(c.id)===selectedCropId)||{}).name || 'Select Crop'}</Text>
                  <Ionicons name="chevron-down" size={18} color="#666" />
                </TouchableOpacity>
                <TouchableOpacity style={[styles.masterBtn, { marginLeft: 8, borderColor:'#f8d7da', backgroundColor:'#fdecea' }]} onPress={async ()=>{ if (!selectedCropId) return; await deleteCrop(Number(selectedCropId)); const all = await getAllCrops() as any[]; setCrops(all); setSelectedCropId(all[0]? Number(all[0].id) : null); Alert.alert('Deleted','Crop removed'); }}>
                  <Ionicons name="trash" size={18} color="#d32f2f" />
                  <Text style={[styles.masterBtnText, { color:'#d32f2f' }]}>Delete Crop</Text>
                </TouchableOpacity>
              </View>

              {/* Crop picker modal */}
              <Modal visible={cropPickerOpen} transparent animationType="fade" onRequestClose={()=> setCropPickerOpen(false)}>
                <View style={{ flex:1, backgroundColor:'rgba(0,0,0,0.3)', justifyContent:'center', alignItems:'center' }}>
                  <View style={{ width:'92%', maxHeight:'70%', backgroundColor:'#fff', borderRadius:16, overflow:'hidden' }}>
                    <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between', padding:16, borderBottomWidth:1, borderBottomColor:'#e0e0e0' }}>
                      <Text style={{ fontSize:18, fontWeight:'700' }}>Select Crop</Text>
                      <TouchableOpacity onPress={()=> setCropPickerOpen(false)}>
                        <Ionicons name="close" size={24} color="#333" />
                      </TouchableOpacity>
                    </View>
                    <ScrollView contentContainerStyle={{ padding:16 }}>
                      {crops.map((c:any)=> (
                        <TouchableOpacity key={c.id} style={{ paddingVertical:12, borderBottomWidth:1, borderBottomColor:'#f0f0f0' }} onPress={()=> { setSelectedCropId(Number(c.id)); setCropPickerOpen(false); }}>
                          <Text style={{ color:'#333' }}>{c.name}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                </View>
              </Modal>

              {/* Improved Technologies text body (still using cultivation_guide storage) */}
              <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between', marginTop: 8 }}>
                <View style={{ flexDirection:'row', alignItems:'center', gap:8 }}>
                  <Text style={{ color: '#2d5016', fontWeight: '700' }}>Improved Technologies</Text>
                  {!(guideLang==='en'?guideEditableEn:guideEditableTa) && (
                    <TouchableOpacity onPress={()=> guideLang==='en'? setGuideEditableEn(true) : setGuideEditableTa(true)} accessibilityLabel="Edit Guide">
                      <Ionicons name="create" size={16} color="#4caf50" />
                    </TouchableOpacity>
                  )}
                </View>
                <View style={styles.segmented}>
                  <TouchableOpacity onPress={()=> setGuideLang('en')} style={[styles.segment, guideLang==='en' && styles.segmentActive]}>
                    <Text style={[styles.segmentText, guideLang==='en' && styles.segmentTextActive]}>EN</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={()=> setGuideLang('ta')} style={[styles.segment, guideLang==='ta' && styles.segmentActive]}>
                    <Text style={[styles.segmentText, guideLang==='ta' && styles.segmentTextActive]}>TA</Text>
                  </TouchableOpacity>
                </View>
              </View>
              {guideLang==='en' ? (
                <TextInput style={[styles.input, { minHeight: 80, opacity: (guideEditableEn?1:0.7) }]} multiline editable={guideEditableEn} placeholder="Guide text (EN)" placeholderTextColor="#999" value={guideTextEn} onChangeText={setGuideTextEn} />
              ) : (
                <TextInput style={[styles.input, { minHeight: 80, opacity: (guideEditableTa?1:0.7) }]} multiline editable={guideEditableTa} placeholder="வழிகாட்டி (TA)" placeholderTextColor="#999" value={guideTextTa} onChangeText={setGuideTextTa} />
              )}
              {(guideLang==='en'?guideEditableEn:guideEditableTa) && (
                <View style={{ flexDirection:'row', gap: 8 }}>
                  <TouchableOpacity style={styles.masterBtn} onPress={async ()=>{ if(!selectedCropId) return; if (guideLang==='en') { await upsertCropGuide(selectedCropId, 'en', { cultivation_guide: guideTextEn.trim()||'' }); setGuideEditableEn(false); } else { await upsertCropGuide(selectedCropId, 'ta', { cultivation_guide: guideTextTa.trim()||'' }); setGuideEditableTa(false); } const en = await getCropGuide(selectedCropId,'en'); const ta = await getCropGuide(selectedCropId,'ta'); setGuideTextEn((en as any)?.cultivation_guide||''); setGuideTextTa((ta as any)?.cultivation_guide||''); Alert.alert('Saved'); }}>
                    <Ionicons name="save" size={18} color="#4caf50" /><Text style={styles.masterBtnText}>Save {guideLang.toUpperCase()}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.masterBtn, { borderColor:'#f8d7da', backgroundColor:'#fdecea' }]} onPress={async ()=>{ if(!selectedCropId) return; await deleteCropGuide(selectedCropId, guideLang); if (guideLang==='en') setGuideTextEn(''); else setGuideTextTa(''); Alert.alert('Deleted', `${guideLang.toUpperCase()} guide cleared`); }}>
                    <Ionicons name="trash" size={18} color="#d32f2f" /><Text style={[styles.masterBtnText,{ color:'#d32f2f' }]}>Clear {guideLang.toUpperCase()}</Text>
                  </TouchableOpacity>
                </View>
              )}
              {/* Pests (inline hidden; manage via Saved Pests) */}
              <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between', marginTop: 12 }}>
                <Text style={{ color: '#2d5016', fontWeight: '700' }}>Pests</Text>
                <View style={{ flexDirection:'row', alignItems:'center', gap: 8 }}>
                  <TouchableOpacity onPress={()=> setSavedPestsVisible(true)} style={[styles.masterBtn, { paddingVertical: 6, paddingHorizontal: 10 }]}>
                    <Ionicons name="albums" size={16} color="#4caf50" />
                    <Text style={styles.masterBtnText}>Saved Pests</Text>
                  </TouchableOpacity>
                  <View style={styles.segmented}>
                    <TouchableOpacity onPress={()=> setPestLang('en')} style={[styles.segment, pestLang==='en' && styles.segmentActive]}>
                      <Text style={[styles.segmentText, pestLang==='en' && styles.segmentTextActive]}>EN</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={()=> setPestLang('ta')} style={[styles.segment, pestLang==='ta' && styles.segmentActive]}>
                      <Text style={[styles.segmentText, pestLang==='ta' && styles.segmentTextActive]}>TA</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
              {pestLang==='en' ? (
                <>
                  <TextInput style={styles.input} placeholder="Pest name (EN)" placeholderTextColor="#999" value={pestNameEn} onChangeText={setPestNameEn} />
                  <TextInput style={styles.input} placeholder="Description (EN)" placeholderTextColor="#999" value={pestDescEn} onChangeText={setPestDescEn} />
                  <TextInput style={styles.input} placeholder="Management (EN)" placeholderTextColor="#999" value={pestMgmtEn} onChangeText={setPestMgmtEn} />
                </>
              ) : (
                <>
                  <TextInput style={styles.input} placeholder="பூச்சி பெயர் (TA)" placeholderTextColor="#999" value={pestNameTa} onChangeText={setPestNameTa} />
                  <TextInput style={styles.input} placeholder="விளக்கம் (TA)" placeholderTextColor="#999" value={pestDescTa} onChangeText={setPestDescTa} />
                  <TextInput style={styles.input} placeholder="மேலாண்மை (TA)" placeholderTextColor="#999" value={pestMgmtTa} onChangeText={setPestMgmtTa} />
                </>
              )}
              <View style={styles.row}>
                <TextInput style={[styles.input, { flex: 1 }]} placeholder="Image caption (EN)" placeholderTextColor="#999" value={pestImgCaption} onChangeText={setPestImgCaption} />
                <TextInput style={[styles.input, { flex: 1 }]} placeholder="பட விளக்கம் (TA)" placeholderTextColor="#999" value={pestImgCaptionTa} onChangeText={setPestImgCaptionTa} />
              </View>
              <View style={styles.row}>
                <TouchableOpacity style={[styles.masterBtn, { flex:1, justifyContent:'center' }]} onPress={async ()=>{ if (!pestNameTa.trim()) { Alert.alert('Add Tamil details first', 'Please enter the Tamil name before attaching an image.'); return; } const perm = await ImagePicker.requestMediaLibraryPermissionsAsync(); if (perm.status !== 'granted') { Alert.alert('Permission required', 'Allow photo library access'); return; } const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images }); if (!r.canceled) setPestPendingImageUri(r.assets[0].uri); }}>
                  <Ionicons name="image" size={18} color="#4caf50" />
                  <Text style={styles.masterBtnText}>{pestPendingImageUri ? 'Change Image' : 'Attach Image (optional)'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.addBtn} onPress={async ()=>{
                  if (!selectedCropId) { Alert.alert('Error','Select a crop'); return; }
                  if (!pestNameTa.trim()) { Alert.alert('Error','Enter the Tamil name (TA) for the pest before saving'); return; }
                  const pestId = await addCropPestBoth(selectedCropId, { name_en: pestNameEn.trim()||undefined, name_ta: pestNameTa.trim()||undefined, description_en: pestDescEn.trim()||undefined, description_ta: pestDescTa.trim()||undefined, management_en: pestMgmtEn.trim()||undefined, management_ta: pestMgmtTa.trim()||undefined });
                  if (pestId) {
                    if (pestPendingImageUri) { const up = await uploadImage(pestPendingImageUri); await addCropPestImage(Number(pestId), up.url, pestImgCaption.trim()||undefined, pestImgCaptionTa.trim()||undefined, up.publicId); }
                    const ps = await listCropPests(selectedCropId, 'en') as any[]; setPestsEn(ps);
                    setPestNameEn(''); setPestNameTa(''); setPestDescEn(''); setPestDescTa(''); setPestMgmtEn(''); setPestMgmtTa(''); setPestImgCaption(''); setPestImgCaptionTa(''); setPestPendingImageUri(null);
                    Alert.alert('Saved','Pest added');
                  }
                }}>
                  <Ionicons name="add" size={22} color="#fff" />
                </TouchableOpacity>
              </View>
              {pestPendingImageUri ? (
                <View style={{ marginTop: 8 }}>
                  <Text style={{ color:'#666', marginBottom: 6 }}>Preview</Text>
                  <Image source={{ uri: pestPendingImageUri }} style={{ width: 120, height: 120, borderRadius: 8 }} />
                </View>
              ) : null}

              {/* Inline saved pests list removed by request — manage via Saved Pests */}

              {/* Diseases list + add */}
              <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between', marginTop: 12 }}>
                <Text style={{ color: '#2d5016', fontWeight: '700' }}>Diseases</Text>
                <View style={{ flexDirection:'row', alignItems:'center', gap: 8 }}>
                  <TouchableOpacity onPress={()=> setSavedDiseasesVisible(true)} style={[styles.masterBtn, { paddingVertical: 6, paddingHorizontal: 10 }]}>
                    <Ionicons name="albums" size={16} color="#4caf50" />
                    <Text style={styles.masterBtnText}>Saved Diseases</Text>
                  </TouchableOpacity>
                  <View style={styles.segmented}>
                    <TouchableOpacity onPress={()=> setDiseaseLang('en')} style={[styles.segment, diseaseLang==='en' && styles.segmentActive]}>
                      <Text style={[styles.segmentText, diseaseLang==='en' && styles.segmentTextActive]}>EN</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={()=> setDiseaseLang('ta')} style={[styles.segment, diseaseLang==='ta' && styles.segmentActive]}>
                      <Text style={[styles.segmentText, diseaseLang==='ta' && styles.segmentTextActive]}>TA</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
              {diseaseLang==='en' ? (
                <>
                  <TextInput style={styles.input} placeholder="Disease name (EN)" placeholderTextColor="#999" value={diseaseNameEn} onChangeText={setDiseaseNameEn} />
                  <TextInput style={styles.input} placeholder="Description (EN)" placeholderTextColor="#999" value={diseaseDescEn} onChangeText={setDiseaseDescEn} />
                  <TextInput style={styles.input} placeholder="Management (EN)" placeholderTextColor="#999" value={diseaseMgmtEn} onChangeText={setDiseaseMgmtEn} />
                </>
              ) : (
                <>
                  <TextInput style={styles.input} placeholder="நோய் பெயர் (TA)" placeholderTextColor="#999" value={diseaseNameTa} onChangeText={setDiseaseNameTa} />
                  <TextInput style={styles.input} placeholder="விளக்கம் (TA)" placeholderTextColor="#999" value={diseaseDescTa} onChangeText={setDiseaseDescTa} />
                  <TextInput style={styles.input} placeholder="மேலாண்மை (TA)" placeholderTextColor="#999" value={diseaseMgmtTa} onChangeText={setDiseaseMgmtTa} />
                </>
              )}
              <View style={styles.row}>
                <TextInput style={[styles.input, { flex: 1 }]} placeholder="Image caption (EN)" placeholderTextColor="#999" value={diseaseImgCaption} onChangeText={setDiseaseImgCaption} />
                <TextInput style={[styles.input, { flex: 1 }]} placeholder="பட விளக்கம் (TA)" placeholderTextColor="#999" value={diseaseImgCaptionTa} onChangeText={setDiseaseImgCaptionTa} />
              </View>
              <View style={styles.row}>
                <TouchableOpacity style={[styles.masterBtn, { flex:1, justifyContent:'center' }]} onPress={async ()=>{ const perm = await ImagePicker.requestMediaLibraryPermissionsAsync(); if (perm.status !== 'granted') { Alert.alert('Permission required', 'Allow photo library access'); return; } const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images }); if (!r.canceled) setDiseasePendingImageUri(r.assets[0].uri); }}>
                  <Ionicons name="image" size={18} color="#4caf50" />
                  <Text style={styles.masterBtnText}>{diseasePendingImageUri ? 'Change Image' : 'Attach Image (optional)'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.addBtn} onPress={async ()=>{
                  if (!selectedCropId) { Alert.alert('Error','Select a crop'); return; }
                  if (!diseaseNameEn.trim() && !diseaseNameTa.trim()) { Alert.alert('Error','Enter disease name in EN or TA'); return; }
                  const diseaseId = await addCropDiseaseBoth(selectedCropId, { name_en: diseaseNameEn.trim()||undefined, name_ta: diseaseNameTa.trim()||undefined, description_en: diseaseDescEn.trim()||undefined, description_ta: diseaseDescTa.trim()||undefined, management_en: diseaseMgmtEn.trim()||undefined, management_ta: diseaseMgmtTa.trim()||undefined });
                  if (diseaseId) {
if (diseasePendingImageUri) { const up = await uploadImage(diseasePendingImageUri); await addCropDiseaseImage(Number(diseaseId), up.url, diseaseImgCaption.trim()||undefined, diseaseImgCaptionTa.trim()||undefined, up.publicId); }
                    const ds = await listCropDiseases(selectedCropId, 'en') as any[]; setDiseasesEn(ds);
                    setDiseaseNameEn(''); setDiseaseNameTa(''); setDiseaseDescEn(''); setDiseaseDescTa(''); setDiseaseMgmtEn(''); setDiseaseMgmtTa(''); setDiseaseImgCaption(''); setDiseaseImgCaptionTa(''); setDiseasePendingImageUri(null);
                    Alert.alert('Saved','Disease added');
                  }
                }}>
                  <Ionicons name="add" size={22} color="#fff" />
                </TouchableOpacity>
              </View>
              {diseasePendingImageUri ? (
                <View style={{ marginTop: 8 }}>
                  <Text style={{ color:'#666', marginBottom: 6 }}>Preview</Text>
                  <Image source={{ uri: diseasePendingImageUri }} style={{ width: 120, height: 120, borderRadius: 8 }} />
                </View>
              ) : null}

              {/* Inline saved diseases list removed by request — manage via Saved Diseases */}

            </>
          )}

        </ScrollView>


        {/* Saved Pests Dashboard */}
        <Modal visible={savedPestsVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={()=> setSavedPestsVisible(false)}>
          <SafeAreaView edges={['top']} style={{ backgroundColor: '#fff' }} />
          {Platform.OS === 'android' ? <View style={{ height: 20, backgroundColor: '#4caf50' }} /> : null}
          <View style={styles.header}>
                      <TouchableOpacity onPress={()=> setSavedPestsVisible(false)}>
                        <Ionicons name="chevron-back" size={24} color="#fff" />
                      </TouchableOpacity>
            <Text style={styles.headerTitle}>Saved Pests</Text>
            <View style={{ width: 24 }} />
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 12 }}>
            {pestsEn.length === 0 ? (
              <Text style={{ color:'#666' }}>No pests saved for this crop.</Text>
            ) : (
              <>
                {pestsEn.map(p => {
                  const thumb = (pestImages[p.id] && pestImages[p.id][0]?.image) || null;
                  const itemLang = savedPestItemLang[p.id] || savedPestsLang;
                  return (
                    <View key={p.id} style={styles.savedCard}>
                      <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between' }}>
                        <View style={{ flexDirection:'row', alignItems:'center', gap: 10, flex: 1, paddingRight: 8 }}>
                          <Image source={thumb ? { uri: thumb } : require('../assets/images/icon.png')} style={{ width: 48, height: 48, borderRadius: 8 }} />
                          <Text style={{ fontWeight: '700', flex:1, color:'#2d5016' }} numberOfLines={2}>{itemLang==='ta' ? (p.name_ta || p.name) : p.name}</Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems:'center', gap: 8 }}>
                          <TouchableOpacity accessibilityLabel="Add Image" onPress={async ()=>{ const perm = await ImagePicker.requestMediaLibraryPermissionsAsync(); if (perm.status !== 'granted') { Alert.alert('Permission required', 'Allow photo library access'); return; } const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images }); if (!r.canceled) { const up = await uploadImage(r.assets[0].uri); await addCropPestImage(Number(p.id), up.url, undefined, undefined, up.publicId); const imgs = await listCropPestImages(Number(p.id)); setPestImages(prev=> ({...prev, [p.id]: imgs as any[]})); } }} style={styles.actionChip}>
                            <Ionicons name="image" size={16} color="#4caf50" />
                          </TouchableOpacity>
                          <TouchableOpacity accessibilityLabel="Edit Pest" onPress={()=> setEditingPestId(p.id)} style={styles.actionChip}>
                            <Ionicons name="create" size={16} color="#4caf50" />
                          </TouchableOpacity>
                          <TouchableOpacity accessibilityLabel="Delete Pest" onPress={async ()=>{ Alert.alert('Delete Pest', 'Are you sure you want to delete this pest entirely?', [ { text:'Cancel', style:'cancel' }, { text:'Delete', style:'destructive', onPress: async ()=> { await deleteCropPest(Number(p.id)); const ps = await listCropPests(Number(selectedCropId), 'en') as any[]; setPestsEn(ps); setPestImages(prev=> { const n = {...prev}; delete n[p.id]; return n; }); Alert.alert('Deleted','Pest removed'); } } ]); }} style={[styles.actionChip, styles.actionChipDanger]}>
                            <Ionicons name="trash" size={16} color="#d32f2f" />
                          </TouchableOpacity>
                        </View>
                      </View>

                      <View style={[styles.segmentedLarge, { marginTop:10, alignSelf:'flex-start' }]}>
                        <TouchableOpacity onPress={()=> setSavedPestItemLang(prev=> ({...prev, [p.id]:'en'}))} style={[styles.segmentLarge, itemLang==='en' && styles.segmentLargeActive]}>
                          <Text style={[styles.segmentLargeText, itemLang==='en' && styles.segmentLargeTextActive]}>EN</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={()=> setSavedPestItemLang(prev=> ({...prev, [p.id]:'ta'}))} style={[styles.segmentLarge, itemLang==='ta' && styles.segmentLargeActive]}>
                          <Text style={[styles.segmentLargeText, itemLang==='ta' && styles.segmentLargeTextActive]}>TA</Text>
                        </TouchableOpacity>
                      </View>

                      {editingPestId === p.id && (
                        <View style={{ marginTop: 8, gap: 8 }}>
                          {itemLang==='en' ? (
                            <>
                              <TextInput style={styles.input} placeholder="Name (EN)" value={p.name || ''} onChangeText={(v)=> setPestsEn(prev=> prev.map(x=> x.id===p.id?{...x,name:v}:x))} />
                              <TextInput style={styles.textArea} multiline textAlignVertical="top" placeholder="Description (EN)" value={p.description || ''} onChangeText={(v)=> setPestsEn(prev=> prev.map(x=> x.id===p.id?{...x,description:v}:x))} />
                              <TextInput style={styles.textArea} multiline textAlignVertical="top" placeholder="Management (EN)" value={p.management || ''} onChangeText={(v)=> setPestsEn(prev=> prev.map(x=> x.id===p.id?{...x,management:v}:x))} />
                            </>
                          ) : (
                            <>
                              <TextInput style={styles.input} placeholder="Name (TA)" value={p.name_ta || ''} onChangeText={(v)=> setPestsEn(prev=> prev.map(x=> x.id===p.id?{...x,name_ta:v}:x))} />
                              <TextInput style={styles.textArea} multiline textAlignVertical="top" placeholder="Description (TA)" value={p.description_ta || ''} onChangeText={(v)=> setPestsEn(prev=> prev.map(x=> x.id===p.id?{...x,description_ta:v}:x))} />
                              <TextInput style={styles.textArea} multiline textAlignVertical="top" placeholder="Management (TA)" value={p.management_ta || ''} onChangeText={(v)=> setPestsEn(prev=> prev.map(x=> x.id===p.id?{...x,management_ta:v}:x))} />
                            </>
                          )}
                          <View style={{ flexDirection:'row', gap:8 }}>
                            <TouchableOpacity style={styles.savePrimaryBtn} onPress={async ()=>{ const curr = pestsEn.find(x=> x.id===p.id); if (!curr) return; const ok = await updateCropPest(p.id, itemLang==='en' ? { name: curr.name, description: curr.description, management: curr.management } : { name_ta: curr.name_ta, description_ta: curr.description_ta, management_ta: curr.management_ta }); if (ok) { setEditingPestId(null); Alert.alert('Saved','Pest updated'); } else { Alert.alert('Error','Failed to update'); } }}>
                              <Ionicons name="save" size={18} color="#fff" /><Text style={{ color:'#fff', fontWeight:'700' }}>Save {itemLang.toUpperCase()}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={styles.masterBtn} onPress={()=> setEditingPestId(null)}>
                              <Ionicons name="close" size={18} color="#4caf50" /><Text style={styles.masterBtnText}>Done</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      )}

                      {Array.isArray(pestImages[p.id]) && pestImages[p.id].length ? (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }} contentContainerStyle={{ gap: 10 }}>
                          {pestImages[p.id].map((img: any) => (
                            <View key={img.id} style={{ width: 92 }}>
                              <TouchableOpacity onPress={()=> { setImgModalPestId(Number(p.id)); setImgModalImage(img); setImgModalVisible(true); }}>
                                <Image source={{ uri: img.image }} style={{ width: 92, height: 92, borderRadius: 8 }} />
                              </TouchableOpacity>
                              {(itemLang==='ta' ? img.caption_ta : img.caption) ? (
                                <Text style={{ fontSize:11, color:'#4e7c35', marginTop: 4 }} numberOfLines={2}>{itemLang==='ta' ? img.caption_ta : img.caption}</Text>
                              ) : null}
                            </View>
                          ))}
                        </ScrollView>
                      ) : null}
                    </View>
                  );
                })}
              </>
            )}
          </ScrollView>
          <SafeAreaView edges={['bottom']} style={{ backgroundColor: '#fff' }} />
        </Modal>

        {/* Saved Diseases Dashboard */}
        <Modal visible={savedDiseasesVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={()=> setSavedDiseasesVisible(false)}>
          <SafeAreaView edges={['top']} style={{ backgroundColor: '#fff' }} />
          {Platform.OS === 'android' ? <View style={{ height: 20, backgroundColor: '#4caf50' }} /> : null}
          <View style={styles.header}>
            <TouchableOpacity onPress={() => setSavedDiseasesVisible(false)}>
              <Ionicons name="chevron-back" size={24} color="#fff" />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Saved Diseases</Text>
            <View style={{ width: 24 }} />
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 12 }}>
            {diseasesEn.length === 0 ? (
              <Text style={{ color:'#666' }}>No diseases saved for this crop.</Text>
            ) : (
              <>
                {diseasesEn.map(d => {
                  const thumb = (diseaseImages[d.id] && diseaseImages[d.id][0]?.image) || null;
                  const itemLang = savedDiseaseItemLang[d.id] || savedDiseasesLang;
                  return (
                    <View key={d.id} style={styles.savedCard}>
                      <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between' }}>
                        <View style={{ flexDirection:'row', alignItems:'center', gap: 10, flex: 1, paddingRight: 8 }}>
                          <Image source={thumb ? { uri: thumb } : require('../assets/images/icon.png')} style={{ width: 48, height: 48, borderRadius: 8 }} />
                          <Text style={{ fontWeight: '700', flex:1, color:'#2d5016' }} numberOfLines={2}>{itemLang==='ta' ? (d.name_ta || d.name) : d.name}</Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems:'center', gap: 8 }}>
                          <TouchableOpacity accessibilityLabel="Add Image" onPress={async ()=>{ const perm = await ImagePicker.requestMediaLibraryPermissionsAsync(); if (perm.status !== 'granted') { Alert.alert('Permission required', 'Allow photo library access'); return; } const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images }); if (!r.canceled) { const up = await uploadImage(r.assets[0].uri); await addCropDiseaseImage(Number(d.id), up.url, undefined, undefined, up.publicId); const imgs = await listCropDiseaseImages(Number(d.id)); setDiseaseImages(prev=> ({...prev, [d.id]: imgs as any[]})); } }} style={styles.actionChip}>
                            <Ionicons name="image" size={16} color="#4caf50" />
                          </TouchableOpacity>
                          <TouchableOpacity accessibilityLabel="Edit Disease" onPress={()=> setEditingDiseaseId(d.id)} style={styles.actionChip}>
                            <Ionicons name="create" size={16} color="#4caf50" />
                          </TouchableOpacity>
                          <TouchableOpacity accessibilityLabel="Delete Disease" onPress={async ()=>{ Alert.alert('Delete Disease', 'Are you sure you want to delete this disease entirely?', [ { text:'Cancel', style:'cancel' }, { text:'Delete', style:'destructive', onPress: async ()=> { await deleteCropDisease(Number(d.id)); const ds = await listCropDiseases(Number(selectedCropId), 'en') as any[]; setDiseasesEn(ds); setDiseaseImages(prev=> { const n = {...prev}; delete n[d.id]; return n; }); Alert.alert('Deleted','Disease removed'); } } ]); }} style={[styles.actionChip, styles.actionChipDanger]}>
                            <Ionicons name="trash" size={16} color="#d32f2f" />
                          </TouchableOpacity>
                        </View>
                      </View>

                      <View style={[styles.segmentedLarge, { marginTop:10, alignSelf:'flex-start' }]}>
                        <TouchableOpacity onPress={()=> setSavedDiseaseItemLang(prev=> ({...prev, [d.id]:'en'}))} style={[styles.segmentLarge, itemLang==='en' && styles.segmentLargeActive]}>
                          <Text style={[styles.segmentLargeText, itemLang==='en' && styles.segmentLargeTextActive]}>EN</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={()=> setSavedDiseaseItemLang(prev=> ({...prev, [d.id]:'ta'}))} style={[styles.segmentLarge, itemLang==='ta' && styles.segmentLargeActive]}>
                          <Text style={[styles.segmentLargeText, itemLang==='ta' && styles.segmentLargeTextActive]}>TA</Text>
                        </TouchableOpacity>
                      </View>

                      {editingDiseaseId === d.id && (
                        <View style={{ marginTop: 8, gap: 8 }}>
                          {itemLang==='en' ? (
                            <>
                              <TextInput style={styles.input} placeholder="Name (EN)" value={d.name || ''} onChangeText={(v)=> setDiseasesEn(prev=> prev.map(x=> x.id===d.id?{...x,name:v}:x))} />
                              <TextInput style={styles.textArea} multiline textAlignVertical="top" placeholder="Description (EN)" value={d.description || ''} onChangeText={(v)=> setDiseasesEn(prev=> prev.map(x=> x.id===d.id?{...x,description:v}:x))} />
                              <TextInput style={styles.textArea} multiline textAlignVertical="top" placeholder="Management (EN)" value={d.management || ''} onChangeText={(v)=> setDiseasesEn(prev=> prev.map(x=> x.id===d.id?{...x,management:v}:x))} />
                            </>
                          ) : (
                            <>
                              <TextInput style={styles.input} placeholder="Name (TA)" value={d.name_ta || ''} onChangeText={(v)=> setDiseasesEn(prev=> prev.map(x=> x.id===d.id?{...x,name_ta:v}:x))} />
                              <TextInput style={styles.textArea} multiline textAlignVertical="top" placeholder="Description (TA)" value={d.description_ta || ''} onChangeText={(v)=> setDiseasesEn(prev=> prev.map(x=> x.id===d.id?{...x,description_ta:v}:x))} />
                              <TextInput style={styles.textArea} multiline textAlignVertical="top" placeholder="Management (TA)" value={d.management_ta || ''} onChangeText={(v)=> setDiseasesEn(prev=> prev.map(x=> x.id===d.id?{...x,management_ta:v}:x))} />
                            </>
                          )}
                          <View style={{ flexDirection:'row', gap:8 }}>
                            <TouchableOpacity style={styles.savePrimaryBtn} onPress={async ()=>{ const curr = diseasesEn.find(x=> x.id===d.id); if (!curr) return; const ok = await updateCropDisease(d.id, itemLang==='en' ? { name: curr.name, description: curr.description, management: curr.management } : { name_ta: curr.name_ta, description_ta: curr.description_ta, management_ta: curr.management_ta }); if (ok) { setEditingDiseaseId(null); Alert.alert('Saved','Disease updated'); } else { Alert.alert('Error','Failed to update'); } }}>
                              <Ionicons name="save" size={18} color="#fff" /><Text style={{ color:'#fff', fontWeight:'700' }}>Save {itemLang.toUpperCase()}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={styles.masterBtn} onPress={()=> setEditingDiseaseId(null)}>
                              <Ionicons name="close" size={18} color="#4caf50" /><Text style={styles.masterBtnText}>Done</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      )}

                      {Array.isArray(diseaseImages[d.id]) && diseaseImages[d.id].length ? (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }} contentContainerStyle={{ gap: 10 }}>
                          {diseaseImages[d.id].map((img: any) => (
                            <View key={img.id} style={{ width: 92 }}>
                              <TouchableOpacity onPress={()=> { setDisImgModalDiseaseId(Number(d.id)); setDisImgModalImage(img); setDisImgModalVisible(true); }}>
                                <Image source={{ uri: img.image }} style={{ width: 92, height: 92, borderRadius: 8 }} />
                              </TouchableOpacity>
                              {(itemLang==='ta' ? img.caption_ta : img.caption) ? (
                                <Text style={{ fontSize:11, color:'#4e7c35', marginTop: 4 }} numberOfLines={2}>{itemLang==='ta' ? img.caption_ta : img.caption}</Text>
                              ) : null}
                            </View>
                          ))}
                        </ScrollView>
                      ) : null}
                    </View>
                  );
                })}
              </>
            )}
          </ScrollView>
          <SafeAreaView edges={['bottom']} style={{ backgroundColor: '#fff' }} />
        </Modal>


        <View style={{ height: 10 }} />
        <SafeAreaView edges={['bottom']} style={{ backgroundColor: '#fff' }} />
      </Modal>

      {/* Improved Technologies Admin */}
      <Modal visible={improvedModalVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => { setImprovedModalVisible(false); }}>
        <SafeAreaView edges={['top']} style={{ backgroundColor: '#fff' }} />
        {Platform.OS === 'android' ? <View style={{ height: 20, backgroundColor: '#4caf50' }} /> : null}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => setImprovedModalVisible(false)}>
            <Ionicons name="chevron-back" size={24} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Improved Technologies</Text>
          <View style={{ width: 24 }} />
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 24 }}>
          {/* Category selector */}
          <Text style={{ color:'#2d5016', fontWeight:'700' }}>Categories</Text>
          <View style={{ flexDirection:'row', flexWrap:'wrap', gap:8, marginTop:8 }}>
            {improvedCategories.map((c:any) => {
              const active = c.slug === improvedCategorySlug;
              const label = currentLanguage === 'ta' && c.name_ta ? c.name_ta : (c.name_en || c.slug);
              return (
                <View key={c.id} style={{ flexDirection:'row', alignItems:'center', paddingVertical:8, paddingHorizontal:14, borderRadius:20, borderWidth:2, borderColor: active ? '#4caf50' : '#e0e0e0', backgroundColor: active ? '#f1f8f4' : '#f9f9f9' }}>
                  <TouchableOpacity onPress={async () => { setImprovedCategorySlug(c.slug); resetArticleForm(); await loadImprovedCategoriesAndArticles(c.slug); }}>
                    <Text style={{ color: active ? '#4caf50' : '#333', fontWeight:'600' }}>{label}</Text>
                  </TouchableOpacity>
                  {active && (
                    <TouchableOpacity onPress={() => { setEditCatNameEn(c.name_en || c.slug); setEditCatNameTa(c.name_ta || ''); setEditCatModal({ visible: true, cat: c }); }} style={{ marginLeft: 8 }}>
                      <Ionicons name="create" size={16} color="#4caf50" />
                    </TouchableOpacity>
                  )}
                </View>
              );
            })}
          </View>

          {/* Articles list */}
          <View style={{ marginTop:16 }}>
            <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between' }}>
              <Text style={{ color:'#2d5016', fontWeight:'700', fontSize:16 }}>Articles</Text>
              <TouchableOpacity style={[styles.masterBtn, { paddingVertical:8, paddingHorizontal:12 }]} onPress={resetArticleForm}>
                <Ionicons name="add" size={18} color="#4caf50" />
                <Text style={styles.masterBtnText}>New Article</Text>
              </TouchableOpacity>
            </View>
            {improvedLoading ? (
              <Text style={{ color:'#666', marginTop:8 }}>Loading...</Text>
            ) : (
              improvedArticles.length === 0 ? (
                <Text style={{ color:'#666', marginTop:8 }}>No articles yet.</Text>
              ) : (
                improvedArticles.map((a:any) => {
                  const title = currentLanguage === 'ta' && a.heading_ta ? a.heading_ta : a.heading_en;
                  return (
                    <View key={a.id} style={{ marginTop:10, padding:12, borderRadius:10, borderWidth:1, borderColor:'#e0e0e0', backgroundColor:'#fff' }}>
                      <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between' }}>
                        <Text style={{ flex:1, color:'#2d5016', fontWeight:'700' }} numberOfLines={2}>{title}</Text>
                        <View style={{ flexDirection:'row', alignItems:'center', gap:8 }}>
                          <TouchableOpacity onPress={async () => { await openArticleForEdit(a); }} style={{ padding:6, backgroundColor:'#eaf6ec', borderRadius:8 }}>
                            <Ionicons name="create" size={18} color="#2d5016" />
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => {
                            Alert.alert('Delete Article', 'Delete this article?', [
                              { text:'Cancel', style:'cancel' },
                              { text:'Delete', style:'destructive', onPress: async () => { await deleteImprovedArticle(Number(a.id)); await loadImprovedCategoriesAndArticles(improvedCategorySlug); if (editingArticleId === Number(a.id)) resetArticleForm(); } },
                            ]);
                          }} style={{ padding:6, backgroundColor:'#fdecea', borderRadius:8 }}>
                            <Ionicons name="trash" size={18} color="#d32f2f" />
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  );
                })
              )
            )}
          </View>

          {/* Article editor */}
          <View style={{ marginTop:20 }}>
            <Text style={{ color:'#2d5016', fontWeight:'700', fontSize:16 }}>
              {editingArticleId ? 'Edit Article' : 'New Article'}
            </Text>
            <Text style={{ color:'#666', fontSize:12, marginTop:4 }}>
              Use the rich text editor to add headings, sub-headings, lists and
              images. The first heading will be used as the article title in
              lists.
            </Text>

            <Text style={{ marginTop:10, color:'#2d5016', fontWeight:'700' }}>Content (EN)</Text>
            <QuillEditor value={articleBodyEn} onChange={setArticleBodyEn} />

            <Text style={{ marginTop:16, color:'#2d5016', fontWeight:'700' }}>Content (TA)</Text>
            <QuillEditor value={articleBodyTa} onChange={setArticleBodyTa} />

            <TouchableOpacity style={[styles.savePrimaryBtn, { marginTop: 14 }]} onPress={saveArticle}>
              <Ionicons name="save" size={18} color="#fff" />
              <Text style={{ color:'#fff', fontWeight:'700' }}>
                {editingArticleId ? 'Update Article' : 'Save Article'}
              </Text>
            </TouchableOpacity>
          </View>
          </ScrollView>
        <SafeAreaView edges={['bottom']} style={{ backgroundColor:'#fff' }} />
      </Modal>

      {/* Edit Category Modal */}
      <Modal visible={editCatModal.visible} transparent animationType="fade" onRequestClose={()=> setEditCatModal({ visible:false, cat:null })}>
        <View style={{ flex:1, backgroundColor:'rgba(0,0,0,0.3)', justifyContent:'center', alignItems:'center' }}>
          <View style={{ width:'92%', backgroundColor:'#fff', borderRadius:16, overflow:'hidden', padding: 16 }}>
            <Text style={{ fontSize: 18, fontWeight: '700', marginBottom: 12 }}>Rename Category</Text>
            <TextInput style={styles.input} placeholder="Name (EN)" value={editCatNameEn} onChangeText={setEditCatNameEn} />
            <TextInput style={[styles.input, { marginTop: 8 }]} placeholder="Name (TA)" value={editCatNameTa} onChangeText={setEditCatNameTa} />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 16, gap: 10 }}>
              <TouchableOpacity style={[styles.masterBtn, { paddingHorizontal: 16, paddingVertical: 10 }]} onPress={()=> setEditCatModal({ visible:false, cat:null })}>
                <Text style={styles.masterBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.savePrimaryBtn, { paddingHorizontal: 16, paddingVertical: 10, marginTop: 0 }]} onPress={async ()=> {
                if(editCatModal.cat) {
                  const { updateImprovedCategory } = await import('../lib/database');
                  await updateImprovedCategory(editCatModal.cat.id, { name_en: editCatNameEn, name_ta: editCatNameTa });
                  setEditCatModal({ visible:false, cat:null });
                  await loadImprovedCategoriesAndArticles(improvedCategorySlug);
                }
              }}>
                <Text style={{ color:'#fff', fontWeight:'700' }}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Top-level image modals to stack above Saved sheets */}
      <Modal visible={imgModalVisible} animationType="fade" transparent presentationStyle="overFullScreen" onRequestClose={()=> setImgModalVisible(false)}>
        <View style={{ flex:1, backgroundColor:'rgba(0,0,0,0.5)', justifyContent:'center', alignItems:'center', padding:16 }}>
          <View style={{ width:'92%', borderRadius:16, backgroundColor:'#fff', padding:16 }}>
            <View style={{ flexDirection:'row', justifyContent:'space-between', alignItems:'center' }}>
              <Text style={{ fontSize:16, fontWeight:'700', color:'#2d5016' }}>Pest Image</Text>
              <TouchableOpacity onPress={()=> setImgModalVisible(false)}>
                <Ionicons name="close" size={24} color="#333" />
              </TouchableOpacity>
            </View>
            {imgModalImage ? (
              <View style={{ alignItems:'center', marginTop:12 }}>
                <Image source={{ uri: imgModalImage.image }} style={{ width:'100%', height:220, borderRadius:12 }} resizeMode="cover" />
                {(pestLang==='ta' ? imgModalImage.caption_ta : imgModalImage.caption) ? (
                  <Text style={{ color:'#555', marginTop:8 }}>{pestLang==='ta' ? imgModalImage.caption_ta : imgModalImage.caption}</Text>
                ) : null}
              </View>
            ) : null}
            <View style={{ flexDirection:'row', gap:10, marginTop:16 }}>
              <TouchableOpacity style={[styles.masterBtn, { flex:1, justifyContent:'center' }]} onPress={async ()=>{
                if (!imgModalPestId) return;
                const perm = await ImagePicker.requestMediaLibraryPermissionsAsync(); if (perm.status !== 'granted') { Alert.alert('Permission required', 'Allow photo library access'); return; }
                const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images }); if (!r.canceled) { const up = await uploadImage(r.assets[0].uri); await addCropPestImage(Number(imgModalPestId), up.url, pestImgCaption.trim()||undefined, pestImgCaptionTa.trim()||undefined, up.publicId); const imgs = await listCropPestImages(Number(imgModalPestId)); setPestImages(prev=> ({...prev, [Number(imgModalPestId)]: imgs as any[]})); Alert.alert('Saved','Image added'); setImgModalVisible(false); }
              }}>
                <Ionicons name="add" size={18} color="#4caf50" />
                <Text style={styles.masterBtnText}>Add Image</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.masterBtn, { flex:1, justifyContent:'center', borderColor:'#f8d7da', backgroundColor:'#fdecea' }]} onPress={async ()=>{
                if (!imgModalImage) return;
                Alert.alert('Delete Image', 'Delete this image?', [ { text:'Cancel', style:'cancel' }, { text:'Delete', style:'destructive', onPress: async ()=> { await deleteCropPestImage(Number(imgModalImage.id)); if (imgModalPestId) { const imgs = await listCropPestImages(Number(imgModalPestId)); setPestImages(prev=> ({...prev, [Number(imgModalPestId)]: imgs as any[]})); } setImgModalVisible(false); Alert.alert('Deleted','Image removed'); } } ]);
              }}>
                <Ionicons name="trash" size={18} color="#d32f2f" />
                <Text style={[styles.masterBtnText, { color:'#d32f2f' }]}>Delete Image</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={disImgModalVisible} animationType="fade" transparent presentationStyle="overFullScreen" onRequestClose={()=> setDisImgModalVisible(false)}>
        <View style={{ flex:1, backgroundColor:'rgba(0,0,0,0.5)', justifyContent:'center', alignItems:'center', padding:16 }}>
          <View style={{ width:'92%', borderRadius:16, backgroundColor:'#fff', padding:16 }}>
            <View style={{ flexDirection:'row', justifyContent:'space-between', alignItems:'center' }}>
              <Text style={{ fontSize:16, fontWeight:'700', color:'#2d5016' }}>Disease Image</Text>
              <TouchableOpacity onPress={()=> setDisImgModalVisible(false)}>
                <Ionicons name="close" size={24} color="#333" />
              </TouchableOpacity>
            </View>
            {disImgModalImage ? (
              <View style={{ alignItems:'center', marginTop:12 }}>
                <Image source={{ uri: disImgModalImage.image }} style={{ width:'100%', height:220, borderRadius:12 }} resizeMode="cover" />
                {(diseaseLang==='ta' ? disImgModalImage.caption_ta : disImgModalImage.caption) ? (
                  <Text style={{ color:'#555', marginTop:8 }}>{diseaseLang==='ta' ? disImgModalImage.caption_ta : disImgModalImage.caption}</Text>
                ) : null}
              </View>
            ) : null}
            <View style={{ flexDirection:'row', gap:10, marginTop:16 }}>
              <TouchableOpacity style={[styles.masterBtn, { flex:1, justifyContent:'center' }]} onPress={async ()=>{
                if (!disImgModalDiseaseId) return;
                const perm = await ImagePicker.requestMediaLibraryPermissionsAsync(); if (perm.status !== 'granted') { Alert.alert('Permission required', 'Allow photo library access'); return; }
                const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images }); if (!r.canceled) { const up = await uploadImage(r.assets[0].uri); await addCropDiseaseImage(Number(disImgModalDiseaseId), up.url, diseaseImgCaption.trim()||undefined, diseaseImgCaptionTa.trim()||undefined, up.publicId); const imgs = await listCropDiseaseImages(Number(disImgModalDiseaseId)); setDiseaseImages(prev=> ({...prev, [Number(disImgModalDiseaseId)]: imgs as any[]})); Alert.alert('Saved','Image added'); setDisImgModalVisible(false); }
              }}>
                <Ionicons name="add" size={18} color="#4caf50" />
                <Text style={styles.masterBtnText}>Add Image</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.masterBtn, { flex:1, justifyContent:'center', borderColor:'#f8d7da', backgroundColor:'#fdecea' }]} onPress={async ()=>{
                if (!disImgModalImage) return;
                Alert.alert('Delete Image', 'Delete this image?', [ { text:'Cancel', style:'cancel' }, { text:'Delete', style:'destructive', onPress: async ()=> { await deleteCropDiseaseImage(Number(disImgModalImage.id)); if (disImgModalDiseaseId) { const imgs = await listCropDiseaseImages(Number(disImgModalDiseaseId)); setDiseaseImages(prev=> ({...prev, [Number(disImgModalDiseaseId)]: imgs as any[]})); } setDisImgModalVisible(false); Alert.alert('Deleted','Image removed'); } } ]);
              }}>
                <Ionicons name="trash" size={18} color="#d32f2f" />
                <Text style={[styles.masterBtnText, { color:'#d32f2f' }]}>Delete Image</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Manage Logistics (Master only) */}
      <Modal visible={logisticsVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={()=> setLogisticsVisible(false)}>
        <SafeAreaView edges={['top']} style={{ backgroundColor: '#fff' }} />
        {Platform.OS === 'android' ? <View style={{ height: 20, backgroundColor: '#4caf50' }} /> : null}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => setLogisticsVisible(false)}>
            <Ionicons name="chevron-back" size={24} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Logistics</Text>
          <View style={{ width: 24 }} />
        </View>
        <ScrollView contentContainerStyle={{ padding:16, paddingBottom:28 }}>
          <Text style={{ color:'#2d5016', fontWeight:'700', marginBottom:8 }}>Add Carrier</Text>
          <TextInput style={styles.input} placeholder="Carrier name" placeholderTextColor="#999" value={newLogisticsName} onChangeText={setNewLogisticsName} />
          <TextInput style={[styles.input, { marginTop:8 }]} placeholder="Tracking URL template (use {tracking})" placeholderTextColor="#999" value={newLogisticsUrl} onChangeText={setNewLogisticsUrl} autoCapitalize="none" />
          <TouchableOpacity style={styles.savePrimaryBtn} onPress={async ()=>{ if(!newLogisticsName.trim()) { Alert.alert('Enter name'); return; } const id = await addLogistic(newLogisticsName.trim(), newLogisticsUrl.trim()||undefined); if (id) { const rows = await listLogistics(); setLogistics(rows as any[]); setNewLogisticsName(''); setNewLogisticsUrl(''); Alert.alert('Saved','Carrier added'); } }}>
            <Ionicons name="save" size={18} color="#fff" />
            <Text style={{ color:'#fff', fontWeight:'700' }}>Save</Text>
          </TouchableOpacity>

          <View style={{ height:16 }} />
          <Text style={{ color:'#2d5016', fontWeight:'700', marginBottom:8 }}>Carriers</Text>
          <View style={{ gap:12 }}>
            {logistics.map((l:any)=> (
              <View key={l.id} style={{ padding:12, borderWidth:1, borderColor:'#e0e0e0', borderRadius:10, backgroundColor:'#fff' }}>
                <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between' }}>
                  <View style={{ flex:1 }}>
                    <Text style={{ fontWeight:'700', color:'#2d5016' }}>{l.name}</Text>
                    {!!l.tracking_url && <Text style={{ color:'#666' }} numberOfLines={1}>{l.tracking_url}</Text>}
                  </View>
                  <TouchableOpacity onPress={async ()=>{ await deleteLogistic(Number(l.id)); const rows = await listLogistics(); setLogistics(rows as any[]); }} style={{ padding:8, backgroundColor:'#fdecea', borderRadius:8 }}>
                    <Ionicons name="trash" size={18} color="#d32f2f" />
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
        <SafeAreaView edges={['bottom']} style={{ backgroundColor:'#fff' }} />
      </Modal>

      {/* User Manager (Master only) */}
      <Modal visible={adminManageVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={()=> setAdminManageVisible(false)}>
        <SafeAreaView edges={['top']} style={{ backgroundColor: '#fff' }} />
        {Platform.OS === 'android' ? <View style={{ height: 20, backgroundColor: '#4caf50' }} /> : null}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => setAdminManageVisible(false)}>
            <Ionicons name="chevron-back" size={24} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>User Manager</Text>
          <View style={{ width: 24 }} />
        </View>
        <ScrollView contentContainerStyle={{ padding:16, paddingBottom: 28 }}>
          <TextInput style={[styles.input, { marginBottom: 14 }]} placeholder="Search by name or number" placeholderTextColor="#999" value={adminsFilter} onChangeText={setAdminsFilter} />
          {adminsLoading ? (
            <View style={{ alignItems:'center', padding: 20 }}>
              <ActivityIndicator color="#4caf50" />
            </View>
          ) : (
          <>
            <View style={{ gap: 12 }}>
            {admins.filter((a:any)=> {
              const q = adminsFilter.toLowerCase();
              if (!q) return true;
              return String(a.full_name||'').toLowerCase().includes(q) || String(a.number||'').toLowerCase().includes(q);
            }).map((a)=> (
              <View key={a.id} style={{ padding:12, borderWidth:1, borderColor:'#e0e0e0', borderRadius:10, backgroundColor:'#fff', marginBottom:12 }}>
                  <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between' }}>
                    <View style={{ flex:1 }}>
                      <Text style={{ fontWeight:'700', color:'#2d5016' }}>{a.full_name || 'User'}</Text>
                      <Text style={{ color:'#666' }}>{a.number}</Text>
                    </View>
                    <View style={{ flexDirection:'row', alignItems:'center', gap:8 }}>
                      <Text style={[styles.rolePill, a.is_admin===2 ? styles.rolePillMaster : (a.is_admin===3 ? styles.rolePillSupport : styles.rolePillVendor)]}>{a.is_admin===2 ? 'MASTER' : (a.is_admin===3 ? 'SUPPORT' : (a.is_admin===1 ? 'VENDOR' : 'USER'))}</Text>
                      <TouchableOpacity onPress={()=> openEditUser(a)} style={{ padding:8, backgroundColor:'#eaf6ec', borderRadius:8 }}>
                        <Ionicons name="create" size={18} color="#2d5016" />
                      </TouchableOpacity>
                    </View>
                  </View>
                <View style={[styles.segmented, { marginTop:10, alignSelf:'flex-start' }]}>
                    <TouchableOpacity onPress={async ()=>{ await setAdminRole(Number(a.id), 2); setAdmins(prev=> prev.map(x=> x.id===a.id?{...x,is_admin:2}:x)); }} style={[styles.segment, a.is_admin===2 && styles.segmentActive]}>
                    <Text style={[styles.segmentText, a.is_admin===2 && styles.segmentTextActive]}>Master</Text>
                  </TouchableOpacity>
                    <TouchableOpacity onPress={async ()=>{ await setAdminRole(Number(a.id), 1); setAdmins(prev=> prev.map(x=> x.id===a.id?{...x,is_admin:1}:x)); }} style={[styles.segment, a.is_admin===1 && styles.segmentActive]}>
                    <Text style={[styles.segmentText, a.is_admin===1 && styles.segmentTextActive]}>Vendor</Text>
                  </TouchableOpacity>
                    <TouchableOpacity onPress={async ()=>{ await setAdminRole(Number(a.id), 0); setAdmins(prev=> prev.map(x=> x.id===a.id?{...x,is_admin:0}:x)); }} style={[styles.segment, a.is_admin===0 && styles.segmentActive]}>
                    <Text style={[styles.segmentText, a.is_admin===0 && styles.segmentTextActive]}>User</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
            </View>
          </>
          )}

          <View style={{ height: 16 }} />

          {/* Edit User Modal */}
          <Modal visible={editUserModal.visible} transparent animationType="fade" onRequestClose={()=> setEditUserModal({ visible:false, user:null })}>
            <View style={{ flex:1, backgroundColor:'rgba(0,0,0,0.3)', justifyContent:'center', alignItems:'center' }}>
              <View style={{ width:'92%', backgroundColor:'#fff', borderRadius:16, overflow:'hidden' }}>
                <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between', padding:16, borderBottomWidth:1, borderBottomColor:'#e0e0e0' }}>
                  <TouchableOpacity onPress={()=> setEditUserModal({ visible:false, user:null })}>
                    <Ionicons name="chevron-back" size={22} color="#333" />
                  </TouchableOpacity>
                  <Text style={{ fontSize:18, fontWeight:'700' }}>Edit User</Text>
                  <View style={{ width: 22 }} />
                </View>
                {editUserModal.user && (
                  <EditUserForm user={editUserModal.user} onClose={async ()=> { setEditUserModal({ visible:false, user:null }); const rows = await listUsersBasic() as any[]; setAdmins(rows as any[]); }} />
                )}
              </View>
            </View>
          </Modal>

          <Text style={{ color:'#2d5016', fontWeight:'700', marginBottom: 8 }}>Create User (admin/vendor/support)</Text>
          <View style={{ gap: 10 }}>
            <TextInput style={styles.input} placeholder="Full Name" placeholderTextColor="#999" value={newAdminFullName} onChangeText={setNewAdminFullName} />
            <TextInput style={styles.input} placeholder="Phone Number" placeholderTextColor="#999" value={newAdminNumber} onChangeText={setNewAdminNumber} keyboardType="number-pad" />
            <TextInput style={styles.input} placeholder="Password" placeholderTextColor="#999" value={newAdminPassword} onChangeText={setNewAdminPassword} secureTextEntry />
          </View>
          <View style={[styles.segmented, { alignSelf:'flex-start', marginTop: 10, marginBottom: 12 }]}>
            <TouchableOpacity onPress={()=> setNewAdminRole(2)} style={[styles.segment, newAdminRole===2 && styles.segmentActive]}>
              <Text style={[styles.segmentText, newAdminRole===2 && styles.segmentTextActive]}>Master</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={()=> setNewAdminRole(1)} style={[styles.segment, newAdminRole===1 && styles.segmentActive]}>
              <Text style={[styles.segmentText, newAdminRole===1 && styles.segmentTextActive]}>Vendor</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={()=> setNewAdminRole(3)} style={[styles.segment, newAdminRole===3 && styles.segmentActive]}>
              <Text style={[styles.segmentText, newAdminRole===3 && styles.segmentTextActive]}>Support</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity style={styles.savePrimaryBtn} onPress={async ()=> {
            if (!newAdminNumber || !newAdminPassword || !newAdminFullName) { Alert.alert('Error','Fill all fields'); return; }
            const ok = await (await import('../lib/createAdmin')).createAdminCustom(newAdminNumber, newAdminPassword, newAdminFullName, newAdminRole);
            if (ok) { Alert.alert('Saved','User created'); const rows = await listUsersBasic(); setAdmins(rows as any[]); setAdminCount(Array.isArray(rows)? rows.length : 0); setNewAdminNumber(''); setNewAdminPassword(''); setNewAdminFullName(''); }
            else { Alert.alert('Error','Failed to create user'); }
          }}>
            <Ionicons name="save" size={18} color="#fff" />
            <Text style={{ color:'#fff', fontWeight:'700' }}>Create</Text>
          </TouchableOpacity>
        </ScrollView>
        <SafeAreaView edges={['bottom']} style={{ backgroundColor: '#fff' }} />
      </Modal>

      {/* Notification compose modal */}
      <Modal visible={notifModalVisible} transparent animationType="fade" onRequestClose={()=> setNotifModalVisible(false)}>
        <View style={{ flex:1, backgroundColor:'rgba(0,0,0,0.3)', justifyContent:'center', alignItems:'center' }}>
          <View style={{ width:'92%', backgroundColor:'#fff', borderRadius:16, overflow:'hidden' }}>
            <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between', padding:16, borderBottomWidth:1, borderBottomColor:'#e0e0e0' }}>
              <Text style={{ fontSize:18, fontWeight:'700' }}>Publish Notification</Text>
              <TouchableOpacity onPress={()=> setNotifModalVisible(false)}>
                <Ionicons name="chevron-back" size={22} color="#333" />
              </TouchableOpacity>
            </View>
            <View style={{ padding:16 }}>
              <TextInput style={[styles.input,{ marginBottom:8 }]} placeholder="Title (English)" placeholderTextColor="#999" value={notifTitle} onChangeText={setNotifTitle} />
              <TextInput style={[styles.input,{ minHeight:100, textAlignVertical:'top' }]} placeholder="Message (English)" placeholderTextColor="#999" value={notifMessage} onChangeText={setNotifMessage} multiline />
              <View style={{ height:10 }} />
              <TextInput style={[styles.input,{ marginBottom:8 }]} placeholder="தலைப்பு (Tamil)" placeholderTextColor="#999" value={notifTitleTa} onChangeText={setNotifTitleTa} />
              <TextInput style={[styles.input,{ minHeight:100, textAlignVertical:'top' }]} placeholder="செய்தி (Tamil)" placeholderTextColor="#999" value={notifMessageTa} onChangeText={setNotifMessageTa} multiline />
              <View style={{ height:10 }} />
              <TextInput style={[styles.input,{ marginBottom:8 }]} placeholder="timeout time (in days)" placeholderTextColor="#999" value={notifTimeout} onChangeText={setNotifTimeout} keyboardType="numeric" />
              <TouchableOpacity style={[styles.masterBtn, { marginTop: 12 }]} onPress={async ()=>{
                if (!notifTitle.trim() || !notifMessage.trim()) { Alert.alert('Error','Enter English title and message'); return; }
                const id = await publishSystemNotification(
                  notifTitle.trim(), 
                  notifMessage.trim(), 
                  notifTitleTa.trim()||undefined, 
                  notifMessageTa.trim()||undefined,
                  notifTimeout ? Number(notifTimeout) : undefined
                );
                if (id) { 
                  Alert.alert('Sent','Notification published'); 
                  emitNotificationsChanged(); 
                  setNotifTitle(''); setNotifMessage(''); setNotifTitleTa(''); setNotifMessageTa(''); setNotifTimeout(''); setNotifModalVisible(false); 
                } else { 
                  Alert.alert('Error','Failed to publish'); 
                }
              }}>
                <Ionicons name="send" size={18} color="#4caf50" />
                <Text style={styles.masterBtnText}>Publish</Text>
              </TouchableOpacity>

              <TouchableOpacity 
                style={[styles.masterBtn, { marginTop: 12, borderColor: '#f8d7da', backgroundColor: '#fdecea' }]} 
                onPress={async ()=>{
                  Alert.alert(
                    'Clear All',
                    'Are you sure you want to clear all sent notifications for everyone?',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      { 
                        text: 'Clear All', 
                        style: 'destructive', 
                        onPress: async () => {
                          const ok = await clearAllNotifications();
                          if (ok) {
                            Alert.alert('Cleared', 'All notifications have been removed');
                            emitNotificationsChanged();
                          } else {
                            Alert.alert('Error', 'Failed to clear notifications');
                          }
                        }
                      }
                    ]
                  );
                }}
              >
                <Ionicons name="trash" size={18} color="#d32f2f" />
                <Text style={[styles.masterBtnText, { color: '#d32f2f' }]}>Clear All Sent Notifications</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Detailed Export Modal */}
      <Modal visible={exportModalVisible} transparent animationType="fade" onRequestClose={() => setExportModalVisible(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 16, width: '100%', padding: 20, gap: 16 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 18, fontWeight: '700', color: '#2d5016' }}>Detailed Export</Text>
              <TouchableOpacity onPress={() => setExportModalVisible(false)}>
                <Ionicons name="close" size={24} color="#333" />
              </TouchableOpacity>
            </View>
            
            <Text style={{ fontSize: 14, color: '#666' }}>Enter period (YYYY-MM-DD):</Text>
            
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: '#4caf50' }}>Start Date</Text>
              <TextInput 
                style={styles.input} 
                value={startDate} 
                onChangeText={setStartDate} 
                placeholder="YYYY-MM-DD" 
              />
            </View>

            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: '#4caf50' }}>End Date</Text>
              <TextInput 
                style={styles.input} 
                value={endDate} 
                onChangeText={setEndDate} 
                placeholder="YYYY-MM-DD" 
              />
            </View>

            <TouchableOpacity 
              style={[styles.savePrimaryBtn, { marginTop: 10 }]} 
              onPress={handleDetailedExport}
              disabled={exportLoading}
            >
              {exportLoading ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <>
                  <Ionicons name="download" size={18} color="#fff" />
                  <Text style={{ color: '#fff', fontWeight: '700' }}>Confirm Export</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function openEditUserFactory(setEditUserModal: any) {
  return async function openEditUser(user: any) {
    try {
      const details = await (await import('../lib/database')).getUserById(Number(user.id));
      const u = { ...user, address: (details as any)?.address || '' };
      setEditUserModal({ visible: true, user: u });
    } catch {
      setEditUserModal({ visible: true, user });
    }
  };
}

function EditUserForm({ user, onClose }: { user: any; onClose: () => void }) {
  const [name, setName] = React.useState<string>(user.full_name || '');
  const [address, setAddress] = React.useState<string>(user.address || '');
  const [saving, setSaving] = React.useState(false);
  return (
    <View style={{ padding:16 }}>
      <Text style={{ color:'#2d5016', fontWeight:'700' }}>Name</Text>
      <TextInput style={[styles.input, { marginTop:6 }]} value={name} onChangeText={setName} placeholder="Full name" placeholderTextColor="#999" />
      <Text style={{ color:'#2d5016', fontWeight:'700', marginTop:10 }}>Address</Text>
      <TextInput style={[styles.input, { marginTop:6, minHeight: 90, textAlignVertical:'top' }]} value={address} onChangeText={setAddress} placeholder="Address" placeholderTextColor="#999" multiline />
      <TouchableOpacity disabled={saving} onPress={async ()=>{ setSaving(true); try { const ok = await (await import('../lib/database')).updateUser(Number(user.id), { full_name: name.trim() || undefined, address: address.trim() || undefined }); if (ok) { Alert.alert('Saved','User updated'); onClose(); } else { Alert.alert('Error','Failed to update user'); } } finally { setSaving(false); } }} style={[styles.savePrimaryBtn, { marginTop: 12, opacity: saving? 0.7 : 1 }]}>
        <Ionicons name="save" size={18} color="#fff" />
        <Text style={{ color:'#fff', fontWeight:'700' }}>{saving? 'Saving...' : 'Save'}</Text>
      </TouchableOpacity>
      <SafeAreaView edges={['bottom']} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f5' },
  header: { backgroundColor: '#4caf50', paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerTitle: { color: '#fff', fontSize: 18, fontWeight: '700' },
  section: { backgroundColor: '#fff', margin: 12, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#e0e0e0' },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#2d5016', marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  input: { backgroundColor: '#f9f9f9', borderWidth: 1, borderColor: '#e0e0e0', borderRadius: 8, padding: 12 },
  addBtn: { backgroundColor: '#4caf50', padding: 14, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  plantRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f0f0f0' },
  masterBtn: { backgroundColor: '#f1f8f4', borderWidth: 1, borderColor: '#c8e6c9', padding: 14, borderRadius: 12, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent:'flex-start', minHeight: 72 },
  masterBtnText: { color: '#2d5016', fontWeight: '700' },
  imagePicker: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 2, borderStyle: 'dashed', borderColor: '#4caf50', padding: 14, borderRadius: 10, justifyContent: 'center' },
  savePrimaryBtn: { backgroundColor: '#4caf50', paddingVertical: 16, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  chip: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 16, borderWidth: 1, borderColor: '#e0e0e0', backgroundColor: '#f9f9f9' },
  chipActive: { backgroundColor: '#eaf6ec', borderColor: '#4caf50' },
  chipText: { color: '#666', fontWeight: '600' },
  chipTextActive: { color: '#2d5016' },
  segmented: { flexDirection:'row', borderWidth:1, borderColor:'#c8e6c9', borderRadius:12, overflow:'hidden' },
  segment: { paddingVertical:4, paddingHorizontal:12, backgroundColor:'#f1f8f4' },
  segmentActive: { backgroundColor:'#4caf50' },
  segmentText: { color:'#4caf50', fontWeight:'700' },
  segmentTextActive: { color:'#fff', fontWeight:'800' },
  actionChip: { flexDirection:'row', alignItems:'center', gap:8, paddingVertical:10, paddingHorizontal:14, borderRadius:14, backgroundColor:'#f1f8f4', borderWidth:1, borderColor:'#c8e6c9' },
  actionChipDanger: { backgroundColor:'#fdecea', borderColor:'#f8d7da' },
  actionChipText: { color:'#2d5016', fontWeight:'700' },
  // Larger segmented control for visibility in saved dashboards
  segmentedLarge: { flexDirection:'row', borderWidth:1, borderColor:'#c8e6c9', borderRadius:14, overflow:'hidden' },
  segmentLarge: { paddingVertical:8, paddingHorizontal:18, backgroundColor:'#f1f8f4' },
  segmentLargeActive: { backgroundColor:'#4caf50' },
  segmentLargeText: { color:'#4caf50', fontWeight:'800' },
  segmentLargeTextActive: { color:'#fff', fontWeight:'900' },
  // Saved card box style to match guide boxes
  savedCard: { padding:12, borderWidth:1, borderColor:'#c8e6c9', borderRadius:12, backgroundColor:'#fff', marginBottom:12 },
  textArea: { backgroundColor: '#f9f9f9', borderWidth: 1, borderColor: '#e0e0e0', borderRadius: 8, padding: 12, minHeight: 120 },
  adminTile: { backgroundColor:'#f1f8f4', borderWidth:1, borderColor:'#c8e6c9', padding:14, borderRadius:12, flexDirection:'row', alignItems:'center', justifyContent:'space-between', minHeight: 84 },
  adminTileTitle: { color:'#2d5016', fontWeight:'800' },
  adminTileSub: { color:'#4e7c35', fontWeight:'600', fontSize:12 },
  rolePill: { paddingVertical:4, paddingHorizontal:8, borderRadius:10, fontSize:10, fontWeight:'800' },
  rolePillMaster: { backgroundColor:'#eaf6ec', color:'#2d5016' },
  rolePillVendor: { backgroundColor:'#fff3cd', color:'#7a5c00' },
  rolePillSupport: { backgroundColor:'#e3f2fd', color:'#1565c0' },
  // Image overlay styles
  overlayBackdrop: { position:'absolute', top:0, left:0, right:0, bottom:0, backgroundColor:'rgba(0,0,0,0.5)', justifyContent:'center', alignItems:'center', padding:16, zIndex: 9999 },
  overlayCard: { width:'92%', borderRadius:16, backgroundColor:'#fff', padding:16 },
});
