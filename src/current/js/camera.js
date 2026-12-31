// === camera.js ===
const Camera = (() => {
  function hasSubtle() {
    return !!(window.crypto && crypto.subtle && typeof crypto.subtle.digest === 'function');
  }

  async function computeHash(dataUrl) {
    const buf = await fetch(dataUrl).then((r) => r.arrayBuffer());
    if (hasSubtle()) {
      try {
        const hashBuf = await crypto.subtle.digest('SHA-256', buf);
        return Array.from(new Uint8Array(hashBuf))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
      } catch (err) {}
    }
    const bytes = new Uint8Array(buf);
    let h1 = 0x811c9dc5;
    let h2 = (0x9e3779b9 ^ bytes.length) >>> 0;
    for (let i = 0; i < bytes.length; i++) {
      h1 = Math.imul(h1 ^ bytes[i], 0x01000193) >>> 0;
      h2 = (Math.imul(h2 ^ bytes[i], 0x85ebca6b) + i) >>> 0;
    }
    return 'fnv:' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0') + '-' + bytes.length.toString(16);
  }

  function uuid() {
    if (window.crypto && typeof crypto.randomUUID === 'function') {
      try { return crypto.randomUUID(); } catch (err) {}
    }
    if (window.crypto && typeof crypto.getRandomValues === 'function') {
      const b = crypto.getRandomValues(new Uint8Array(16));
      b[6] = (b[6] & 0x0f) | 0x40;
      b[8] = (b[8] & 0x3f) | 0x80;
      const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
    return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function compressImage(file, maxSize = 1600, quality = 0.85) {
    return new Promise((resolve, reject) => {
      const fail = () => reject(new Error('не удалось прочитать изображение'));
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          try {
            if (!img.width || !img.height) { fail(); return; }
            const scale = Math.min(1, maxSize / img.width, maxSize / img.height);
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
            resolve(canvas.toDataURL(mime, quality));
          } catch (err) { fail(); }
        };
        img.onerror = fail;
        img.src = e.target.result;
      };
      reader.onerror = fail;
      reader.readAsDataURL(file);
    });
  }

  function buildFileName(month, meterType, index = 0) {
    const map = { gas: 'Gas', electricity: 'Electricity', water: 'Water' };
    const suffix = index > 0 ? `-${index + 1}` : '';
    return `${month || 'misc'}-${map[meterType] || 'Meter'}${suffix}.jpg`;
  }

  function rotateImage(dataUrl, degrees = 90) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const rad = (degrees * Math.PI) / 180;
          const swap = Math.abs(degrees) % 180 === 90;
          const canvas = document.createElement('canvas');
          canvas.width = swap ? img.height : img.width;
          canvas.height = swap ? img.width : img.height;
          const ctx = canvas.getContext('2d');
          ctx.translate(canvas.width / 2, canvas.height / 2);
          ctx.rotate(rad);
          ctx.drawImage(img, -img.width / 2, -img.height / 2);
          const mime = dataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg';
          resolve(canvas.toDataURL(mime, 0.85));
        } catch (err) { reject(err); }
      };
      img.onerror = () => reject(new Error('не удалось повернуть изображение'));
      img.src = dataUrl;
    });
  }

  return { computeHash, compressImage, rotateImage, buildFileName, uuid };
})();
