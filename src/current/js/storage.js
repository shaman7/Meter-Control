// === storage.js ===
const Storage = (() => {
  const DB_NAME = 'MeterControlDB';
  const DB_VERSION = 3;
  const APP_VERSION = '2.0.0';
  let db = null;

  const METER_TYPES = ['gas', 'electricity', 'water'];

  const DEFAULT_METERS = {
    gas: {
      type: 'gas',
      name: 'Газ',
      unit: 'м³',
      serial: '',
      digits: 5,
      decimals: 3,
      tariff: 7.96,
      installDate: '2024-01-01',
      initialReading: 0,
      avgMonthlyLimit: 350,
      active: true
    },
    electricity: {
      type: 'electricity',
      name: 'Электричество',
      unit: 'кВт·ч',
      serial: '',
      digits: 6,
      decimals: 1,
      tariff: 4.32,
      installDate: '2024-01-01',
      initialReading: 0,
      avgMonthlyLimit: 600,
      active: true
    },
    water: {
      type: 'water',
      name: 'Вода',
      unit: 'м³',
      serial: '',
      digits: 5,
      decimals: 3,
      tariff: 30.38,
      installDate: '2024-01-01',
      initialReading: 0,
      avgMonthlyLimit: 25,
      active: true
    }
  };

  const DEFAULT_SETTINGS = {
    gasUrl: '',
    apiToken: '',
    aiConsent: false,
    currency: '₴'
  };

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function mergeMeters(stored) {
    const result = clone(DEFAULT_METERS);
    if (stored && typeof stored === 'object') {
      METER_TYPES.forEach((type) => {
        const saved = stored[type];
        if (saved && typeof saved === 'object') {
          result[type] = { ...result[type], ...saved, type };
        }
      });
    }
    return result;
  }

  function openDB() {
    if (db) return Promise.resolve(db);
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('Браузер не поддерживает IndexedDB'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const database = e.target.result;
        if (!database.objectStoreNames.contains('readings')) {
          database.createObjectStore('readings', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('photos')) {
          database.createObjectStore('photos', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('queue')) {
          database.createObjectStore('queue', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('pendingPhotos')) {
          database.createObjectStore('pendingPhotos', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('snapshots')) {
          database.createObjectStore('snapshots', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('kv')) {
          database.createObjectStore('kv', { keyPath: 'key' });
        }
      };
      req.onsuccess = (e) => {
        db = e.target.result;
        db.onversionchange = () => {
          db.close();
          db = null;
        };
        resolve(db);
      };
      req.onerror = (e) => reject(e.target.error || new Error('Ошибка открытия базы данных'));
      req.onblocked = () => reject(new Error('База данных занята другой вкладкой'));
    });
  }

  async function tx(storeName, mode, operation) {
    const database = await openDB();
    return new Promise((resolve, reject) => {
      let transaction;
      try {
        transaction = database.transaction(storeName, mode);
      } catch (err) {
        reject(err);
        return;
      }
      const store = transaction.objectStore(storeName);
      let result;
      let req;
      try {
        req = operation(store);
      } catch (err) {
        reject(err);
        return;
      }
      req.onsuccess = () => {
        result = req.result;
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error || req.error);
      transaction.onabort = () => reject(transaction.error || new Error('Транзакция отменена'));
    });
  }

  async function getKV(key, fallback) {
    const res = await tx('kv', 'readonly', (s) => s.get(key));
    return res ? res.value : fallback;
  }

  async function setKV(key, value) {
    return tx('kv', 'readwrite', (s) => s.put({ key, value }));
  }

  async function getApartments(){const v=await getKV('apartments',[]);return Array.isArray(v)?v:[];}
  async function saveApartments(v){return setKV('apartments',Array.isArray(v)?v:[]);}
  async function getActiveApartmentId(){return getKV('activeApartmentId',null);}
  async function setActiveApartmentId(v){return setKV('activeApartmentId',v);}
  async function getBackupDirectoryHandle(){return getKV('backupDirectoryHandle',null);}
  async function setBackupDirectoryHandle(v){return setKV('backupDirectoryHandle',v);}
  async function getMeters() {
    return mergeMeters(await getKV('meters', null));
  }

  async function saveMeters(meters) {
    return setKV('meters', mergeMeters(meters));
  }

  async function getTariffHistory() {
    const list = await getKV('tariffHistory', []);
    return Array.isArray(list) ? list : [];
  }

  async function saveTariffHistory(list) {
    return setKV('tariffHistory', Array.isArray(list) ? list : []);
  }

  async function getSettings() {
    const stored = await getKV('settings', null);
    return { ...DEFAULT_SETTINGS, ...(stored && typeof stored === 'object' ? stored : {}) };
  }

  async function saveSettings(settings) {
    return setKV('settings', { ...DEFAULT_SETTINGS, ...(settings || {}) });
  }

  function compareReadingsDesc(a, b) {
    const da = String(a.date || '');
    const dbDate = String(b.date || '');
    if (da !== dbDate) return da < dbDate ? 1 : -1;
    const ca = String(a.createdAt || '');
    const cb = String(b.createdAt || '');
    if (ca !== cb) return ca < cb ? 1 : -1;
    return 0;
  }

  async function getAllReadings() {
    const list = await tx('readings', 'readonly', (s) => s.getAll());
    return (list || []).sort(compareReadingsDesc);
  }

  async function getReading(id) {
    return tx('readings', 'readonly', (s) => s.get(id));
  }

  async function saveReading(reading) {
    return tx('readings', 'readwrite', (s) => s.put(reading));
  }

  async function deleteReading(id) {
    return tx('readings', 'readwrite', (s) => s.delete(id));
  }

  async function savePhoto(photoObj) {
    return tx('photos', 'readwrite', (s) => s.put(photoObj));
  }

  async function getPhoto(id) {
    return tx('photos', 'readonly', (s) => s.get(id));
  }

  async function deletePhoto(id) {
    return tx('photos', 'readwrite', (s) => s.delete(id));
  }

  async function getAllPhotos() {
    return tx('photos', 'readonly', (s) => s.getAll());
  }

  async function addToQueue(item) {
    return tx('queue', 'readwrite', (s) => s.put(item));
  }

  async function getQueue() {
    return tx('queue', 'readonly', (s) => s.getAll());
  }

  async function removeFromQueue(id) {
    return tx('queue', 'readwrite', (s) => s.delete(id));
  }

  // Durable capture inbox: persist each original before OCR or network requests.
  async function savePendingPhoto(photo) {
    return tx('pendingPhotos', 'readwrite', (s) => s.put(photo));
  }

  async function getPendingPhotos() {
    const list = await tx('pendingPhotos', 'readonly', (s) => s.getAll());
    return (list || []).sort((a, b) => String(a.capturedAt || '').localeCompare(String(b.capturedAt || '')));
  }

  async function deletePendingPhoto(id) {
    return tx('pendingPhotos', 'readwrite', (s) => s.delete(id));
  }

  async function deleteReadingCascade(reading) {
    if (!reading || !reading.id) return;
    const photoIds = new Set();
    if (reading.photoId) photoIds.add(reading.photoId);
    if (Array.isArray(reading.photoIds)) reading.photoIds.forEach((id) => photoIds.add(id));
    for (const pid of photoIds) {
      try {
        await deletePhoto(pid);
      } catch (err) {
        console.warn('Не удалось удалить фото:', pid, err);
      }
    }
    await removeFromQueue(`q_${reading.id}`);
    await deleteReading(reading.id);
    // Добавляем задачу удаления в очередь синхронизации
    await addToQueue({
      id: `del_${reading.id}`,
      action: 'deleteReading',
      payload: { readingId: reading.id, meterType: reading.meterType }
    });
  }

  async function saveSnapshot(snapshot) {
    return tx('snapshots', 'readwrite', (s) => s.put(snapshot));
  }

  async function getSnapshot(id) {
    return tx('snapshots', 'readonly', (s) => s.get(id));
  }

  async function runV2Migration() {
    const existing = await getKV('migrationV2', null);
    if (existing && existing.completed) return existing;
    const backup = await exportAll();
    const apartmentIds = new Set();
    for (const a of backup.apartments || []) {
      if (!a || !a.id) throw new Error('Миграция остановлена: квартира без ID');
      if (apartmentIds.has(a.id)) throw new Error('Миграция остановлена: повторяется ID квартиры ' + a.id);
      apartmentIds.add(a.id);
    }
    const readingIds = new Set();
    const photoIds = new Set();
    for (const p of backup.photos || []) {
      if (!p || !p.id || typeof p.dataUrl !== 'string') throw new Error('Миграция остановлена: повреждена запись фотографии');
      if (photoIds.has(p.id)) throw new Error('Миграция остановлена: повторяется ID фото ' + p.id);
      photoIds.add(p.id);
    }
    const warnings = [];
    for (const r of backup.readings || []) {
      if (!r || !r.id) throw new Error('Миграция остановлена: найдено показание без ID');
      if (readingIds.has(r.id)) throw new Error('Миграция остановлена: повторяется ID показания ' + r.id);
      readingIds.add(r.id);
      if (!METER_TYPES.includes(r.meterType)) warnings.push('Неизвестный тип счётчика в записи ' + r.id);
      if (r.apartmentId && apartmentIds.size && !apartmentIds.has(r.apartmentId)) warnings.push('Не найдена квартира для записи ' + r.id);
      const linked = Array.isArray(r.photoIds) ? r.photoIds : (r.photoId ? [r.photoId] : []);
      for (const id of linked) if (!photoIds.has(id)) warnings.push('Не найдено фото ' + id + ' для записи ' + r.id);
    }
    const pendingIds = new Set();
    for (const p of backup.pendingPhotos || []) {
      if (!p || !p.id) throw new Error('Миграция остановлена: фото в очереди без ID');
      if (pendingIds.has(p.id)) throw new Error('Миграция остановлена: повторяется ID фото ' + p.id);
      pendingIds.add(p.id);
    }
    const snapshot = {
      id: 'meter-control-v2-migration',
      type: 'pre-v2-migration',
      createdAt: new Date().toISOString(),
      databaseVersion: DB_VERSION,
      backup
    };
    await saveSnapshot(snapshot);
    const report = {
      completed: true,
      completedAt: new Date().toISOString(),
      databaseVersion: DB_VERSION,
      apartments: (backup.apartments || []).length,
      readings: (backup.readings || []).length,
      photos: (backup.photos || []).length,
      pendingPhotos: (backup.pendingPhotos || []).length,
      warnings,
      snapshotId: snapshot.id
    };
    await setKV('migrationV2', report);
    return report;
  }

  async function exportAll() {
    const settings = await getSettings();
    const apartments = await getApartments();
    const activeApartmentId = await getActiveApartmentId();
    const activeApartment = apartments.find((a) => a.id === activeApartmentId) || apartments[0];
    return {
      version: APP_VERSION,
      format: 'meter-control-backup',
      apartments,
      activeApartmentId,
      exportedAt: new Date().toISOString(),
      meters: activeApartment?.meters || await getMeters(),
      tariffHistory: activeApartment?.tariffHistory || await getTariffHistory(),
      settings: { ...settings, apiToken: '' },
      readings: await getAllReadings(),
      photos: await getAllPhotos(),
      pendingPhotos: await getPendingPhotos(),
      queue: await getQueue()
    };
  }

  async function exportBasic() {
    const data = await exportAll();
    data.backupType = 'basic';
    data.photos = [];
    data.pendingPhotos = [];
    data.queue = [];
    return data;
  }

  async function inspectBackup(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('файл не содержит объект резервной копии');
    }
    const known = ['apartments', 'meters', 'tariffHistory', 'settings', 'readings', 'photos', 'pendingPhotos', 'queue'];
    if (!known.some((k) => k in data)) {
      throw new Error('в файле нет данных Meter Control');
    }
    const existing = await getAllReadings();
    const existingIds = new Set(existing.map((r) => r.id));
    const seenIds = new Set();
    let newCount = 0;
    let updateCount = 0;
    let duplicateFileIds = 0;

    if (Array.isArray(data.readings)) {
      for (const r of data.readings) {
        if (!r || typeof r !== 'object' || !r.id || !METER_TYPES.includes(r.meterType)) continue;
        if (seenIds.has(r.id)) {
          duplicateFileIds += 1;
          continue;
        }
        seenIds.add(r.id);
        if (existingIds.has(r.id)) updateCount += 1;
        else newCount += 1;
      }
    }

    return {
      version: data.version || 'не указана',
      exportedAt: data.exportedAt || '',
      newCount,
      updateCount,
      duplicateFileIds,
      tariffsCount: Array.isArray(data.tariffHistory) ? data.tariffHistory.length : 0,
      photosCount: Array.isArray(data.photos) ? data.photos.length : 0,
      pendingPhotosCount: Array.isArray(data.pendingPhotos) ? data.pendingPhotos.length : 0
    };
  }

  async function replaceAll(data) {
    await inspectBackup(data);
    const current = await exportAll();
    const currentSettings = await getSettings();
    const backupHandle = await getBackupDirectoryHandle();
    const snapshot = {
      id: 'meter-control-pre-restore-latest',
      type: 'pre-restore',
      createdAt: new Date().toISOString(),
      databaseVersion: DB_VERSION,
      backup: current
    };
    await saveSnapshot(snapshot);
    const clearData = async () => {
      await tx('readings', 'readwrite', s => s.clear());
      await tx('photos', 'readwrite', s => s.clear());
      await tx('pendingPhotos', 'readwrite', s => s.clear());
      await tx('queue', 'readwrite', s => s.clear());
      await tx('kv', 'readwrite', s => s.clear());
    };
    const restore = async source => {
      await clearData();
      await importAll(source);
      const settings = await getSettings();
      await saveSettings({ ...settings, apiToken: currentSettings.apiToken || '' });
      if (backupHandle) await setBackupDirectoryHandle(backupHandle);
    };
    try {
      await restore(data);
      return { snapshotId: snapshot.id, restored: true };
    } catch (error) {
      try {
        await restore(current);
      } catch (rollbackError) {
        throw new Error('Восстановление и автоматический откат не завершились. Контрольная копия сохранена: ' + snapshot.id + '. Ошибка: ' + (rollbackError.message || rollbackError));
      }
      throw new Error('Импорт не выполнен. Предыдущие данные восстановлены из контрольной копии: ' + (error.message || error));
    }
  }

  async function importAll(data) {
    await inspectBackup(data);
    if (Array.isArray(data.apartments) && data.apartments.length) {
      const current=await getApartments();const merged=new Map(current.map(a=>[a.id,a]));
      data.apartments.forEach(a=>{if(a&&a.id)merged.set(a.id,a);});
      await saveApartments(Array.from(merged.values()));
    }
    if (data.activeApartmentId) await setActiveApartmentId(data.activeApartmentId);
    if (!Array.isArray(data.apartments) && (data.meters || Array.isArray(data.tariffHistory))) {
      const list=await getApartments();const active=await getActiveApartmentId();const apt=list.find(a=>a.id===active)||list[0];
      if(apt){if(data.meters)apt.meters=data.meters;if(Array.isArray(data.tariffHistory))apt.tariffHistory=data.tariffHistory;await saveApartments(list);}
      else {if(data.meters)await saveMeters(data.meters);if(Array.isArray(data.tariffHistory))await saveTariffHistory(data.tariffHistory);}
    }

    if (data.settings && typeof data.settings === 'object') {
      const current = await getSettings();
      const next = { ...current, ...data.settings };
      if (!data.settings.apiToken) next.apiToken = current.apiToken;
      await saveSettings(next);
    }

    const seen = new Set();
    if (Array.isArray(data.readings)) {
      for (const r of data.readings) {
        if (!r || typeof r !== 'object' || !r.id) continue;
        if (!METER_TYPES.includes(r.meterType)) continue;
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        const date = typeof r.date === 'string' ? r.date : '';
        if (!date) continue;
        const fallbackId=r.apartmentId||data.activeApartmentId||(await getActiveApartmentId());
        await saveReading({ ...r, apartmentId:fallbackId, month:r.month||date.slice(0,7) });
      }
    }

    if (Array.isArray(data.photos)) {
      for (const p of data.photos) {
        if (!p || typeof p !== 'object' || !p.id || typeof p.dataUrl !== 'string') continue;
        await savePhoto(p);
      }
    }
    if (Array.isArray(data.pendingPhotos)) {
      for (const p of data.pendingPhotos) {
        if (!p || typeof p !== 'object' || !p.id || typeof p.dataUrl !== 'string') continue;
        await savePendingPhoto(p);
      }
    }
    if (Array.isArray(data.queue)) {
      for (const item of data.queue) {
        if (item && item.id) await addToQueue(item);
      }
    }
  }

  return {
    APP_VERSION,
    METER_TYPES,
    DEFAULT_METERS,
    openDB,
    getMeters,
    saveMeters,
    getTariffHistory,
    saveTariffHistory,
    getSettings,
    saveSettings,
    getApartments,
    saveApartments,
    getActiveApartmentId,
    setActiveApartmentId,
    getBackupDirectoryHandle,
    setBackupDirectoryHandle,
    getAllReadings,
    getReading,
    saveReading,
    deleteReading,
    deleteReadingCascade,
    savePhoto,
    getPhoto,
    deletePhoto,
    getAllPhotos,
    addToQueue,
    getQueue,
    removeFromQueue,
    savePendingPhoto,
    getPendingPhotos,
    deletePendingPhoto,
    saveSnapshot,
    getSnapshot,
    runV2Migration,
    exportAll,
    exportBasic,
    inspectBackup,
    importAll,
    replaceAll
  };
})();

// Keep the visible header version tied to the application version constant.
document.getElementById('app-version').textContent = Storage.APP_VERSION;
