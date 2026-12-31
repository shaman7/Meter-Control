// === recognition.js ===
const Recognition = (() => {
  const OCR_TIMEOUT_MS = 90000;

  async function recognize(photoDataUrl, meterType, settings, prevValue) {
    if (!settings.gasUrl) {
      throw new Error('Не указан Web App URL (Google Apps Script) в настройках');
    }
    if (!settings.aiConsent) {
      throw new Error('в разделе «Настройки» поставьте галочку «Разрешить отправку фото в настроенный AI/OCR API»');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), OCR_TIMEOUT_MS);
    let res;
    try {
      res = await fetch(settings.gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'ocr',
          token: settings.apiToken || '',
          meterType,
          prevValue,
          imageBase64: photoDataUrl
        }),
        signal: controller.signal
      });
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('превышено время ожидания ответа сервера');
      }
      throw new Error('не удалось связаться с сервером — проверьте Web App URL в «Настройках»');
    } finally {
      clearTimeout(timer);
    }

    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch (err) { data = null; }
    if (!data || typeof data !== 'object') {
      throw new Error(res.ok ? 'сервер вернул не JSON' : `сервер вернул ошибку ${res.status}`);
    }
    if (!data.ok) throw new Error(data.error || 'ошибка AI/OCR');
    if (data.result === undefined || data.result === null) throw new Error('пустой ответ распознавания');
    return data.result;
  }

  return { recognize };
})();
