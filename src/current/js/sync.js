// === sync.js ===
const Sync = (() => {
  const SYNC_TIMEOUT_MS = 30000;
  let syncing = false;
  let rerunRequested = false;

  async function postToGas(settings, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS);
    try {
      const res = await fetch(settings.gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
        signal: controller.signal
      });
      const text = await res.text();
      let data;
      try { data = JSON.parse(text); } catch (err) {
        throw new Error(res.ok ? 'сервер вернул не JSON' : `ошибка сервера ${res.status}`);
      }
      if (!data || !data.ok) throw new Error((data && data.error) || 'ошибка синхронизации');
      return data;
    } catch (err) {
      if (err && err.name === 'AbortError') throw new Error('превышено время ожидания');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function runOnce(onStatusChange) {
    const settings = await Storage.getSettings();
    const queue = await Storage.getQueue();

    if (!settings.gasUrl) {
      if (onStatusChange) onStatusChange('local', queue.length);
      return { status: 'local', remaining: queue.length };
    }
    if (queue.length === 0) {
      if (onStatusChange) onStatusChange('online', 0);
      return { status: 'online', remaining: 0 };
    }
    if (!navigator.onLine) {
      if (onStatusChange) onStatusChange('offline', queue.length);
      return { status: 'offline', remaining: queue.length };
    }

    if (onStatusChange) onStatusChange('syncing', queue.length);
    let done = 0;

    for (const item of queue) {
      try {
        const action = item.action || 'syncReading';
        const data = await postToGas(settings, {
          action,
          token: settings.apiToken || '',
          payload: item.payload
        });

        if (action === 'syncReading') {
          const queuedReading = item.payload && item.payload.reading;
          if (queuedReading && queuedReading.id) {
            const fresh = await Storage.getReading(queuedReading.id);
            if (fresh && (fresh.createdAt || '') === (queuedReading.createdAt || '')) {
              fresh.syncStatus = 'Записано в Google Sheets';
              if (data.photoUrl) fresh.photoUrl = data.photoUrl;
              await Storage.saveReading(fresh);
            }
          }
        }
        await Storage.removeFromQueue(item.id);
        done += 1;
      } catch (err) {
        console.warn('Sync error:', err);
        const remaining = queue.length - done;
        if (onStatusChange) onStatusChange('error', remaining);
        return { status: 'error', remaining, error: (err && err.message) || String(err) };
      }
    }

    if (onStatusChange) onStatusChange('online', 0);
    return { status: 'online', remaining: 0, synced: done };
  }

  async function processQueue(onStatusChange) {
    if (syncing) {
      rerunRequested = true;
      return { status: 'busy', remaining: 0 };
    }
    syncing = true;
    let result = { status: 'online', remaining: 0 };
    try {
      do {
        rerunRequested = false;
        result = await runOnce(onStatusChange);
      } while (rerunRequested && result.status !== 'error');
    } catch (err) {
      console.warn('Sync error:', err);
      result = { status: 'error', remaining: 0, error: (err && err.message) || String(err) };
      if (onStatusChange) onStatusChange('error', 0);
    } finally {
      syncing = false;
    }
    return result;
  }

  return { processQueue };
})();
