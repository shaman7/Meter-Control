// PWA installation and service-worker bootstrap.
if (location.protocol === 'http:' || location.protocol === 'https:') {
      const pwaManifest = document.createElement('link');
      pwaManifest.rel = 'manifest';
      pwaManifest.href = '../../manifest.webmanifest';
      document.head.appendChild(pwaManifest);

      const appIcon = document.createElement('link');
      appIcon.rel = 'icon';
      appIcon.type = 'image/svg+xml';
      appIcon.href = '../../icons/meter-control.svg';
      document.head.appendChild(appIcon);

      const appleIcon = document.createElement('link');
      appleIcon.rel = 'apple-touch-icon';
      appleIcon.href = '../../icons/meter-control.svg';
      document.head.appendChild(appleIcon);
    }

// Install prompt and service-worker registration.
(() => {
  const installButton = document.getElementById('btnInstallApp');
  let installPrompt = null;

  if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) {
    installButton.hidden = true;
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    installButton.textContent = '＋ Установить';
    installButton.title = 'Установить Meter Control';
  });

  installButton.addEventListener('click', async () => {
    if (!installPrompt) {
      const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
      alert(isIOS
        ? 'Чтобы установить приложение на iPhone/iPad:\n1. Откройте страницу в Safari.\n2. Нажмите «Поделиться».\n3. Выберите «На экран Домой».'
        : 'Откройте меню браузера и выберите «Установить Meter Control» или «Установить приложение». После первой загрузки приложение сможет работать без интернета.');
      return;
    }
    installPrompt.prompt();
    try { await installPrompt.userChoice; } catch (_) {}
    installPrompt = null;
  });

  window.addEventListener('appinstalled', () => {
    installButton.textContent = '✓ Установлено';
    installButton.disabled = true;
    installButton.title = 'Meter Control установлено';
  });

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('../../sw.js', { scope: '../../' }).catch((error) => {
        console.warn('Meter Control: service worker не зарегистрирован', error);
      });
    });
  }
})();
