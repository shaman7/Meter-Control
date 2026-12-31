// === app.js ===
const App = (() => {
  let state = {
    meters: {},
    tariffHistory: [],
    apartments: [],
    activeApartmentId: null,
    allReadings: [],
    settings: {},
    readings: [],
    pendingPhotos: [],
    pendingCaptureCount: 0,
    editingId: null,
    dirtyAdd: false,
    dirtySettings: false
  };

  let toastTimer = null;
  let saving = false;
  let modalPhotos = [];
  let modalIndex = 0;
  let modalIsPending = false;
  let modalZoom = 1;
  let modalPanX = 0;
  let modalPanY = 0;
  let modalRot = 0;
  let cropMode = false;
  let repaintModalCrop = null;
  let modalCropRect = null;
  let cropPointerStart = null;
  let wizardDraft = null;
  let smartCapturePending = false;
  let liveCameraStream = null;
  let selectedOcrPhotoId = null;
  let ocrBatchCompleted = false;

  const METER_ICONS = { gas: '🔥', electricity: '⚡', water: '💧' };

  function esc(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) { return String(n).padStart(2, '0'); }
  function localDateStr(d = new Date()) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
  function localMonthStr(d = new Date()) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; }
  function numOr0(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
  function formatReadingValue(v) { const n = Number(v); if (!Number.isFinite(n)) return '—'; return String(Math.round(n * 1000) / 1000); }
  function meterOf(type) { return state.meters[type] || Storage.DEFAULT_METERS[type]; }

  function updateDirtyBadges() {
    document.getElementById('dirtyAddBadge')?.classList.toggle('hidden', !state.dirtyAdd);
    document.getElementById('dirtySettingsBadge')?.classList.toggle('hidden', !state.dirtySettings);
  }

  function normalizeOcrValue(raw) {
    if (raw === undefined || raw === null) return null;
    const cleaned = String(raw).replace(/\s+/g, '').replace(',', '.');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : null;
  }

  function showToast(msg, type = 'success') {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.toggle('error', type === 'error');
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), type === 'error' ? 4200 : 2800);
  }

  function switchView(viewName, force = false) {
    const target = document.getElementById(`view-${viewName}`);
    if (!target) return;
    if (!force) {
      const curView = document.querySelector('.view.active')?.id?.replace('view-', '');
      if (curView === 'add' && viewName !== 'add' && state.dirtyAdd) {
        if (!confirm('На форме есть несохранённые данные. Уйти без сохранения?')) return;
        state.dirtyAdd = false;
      } else if (curView === 'settings' && viewName !== 'settings' && state.dirtySettings) {
        if (!confirm('В настройках есть несохранённые изменения. Уйти без сохранения?')) return;
        state.dirtySettings = false;
      }
      updateDirtyBadges();
    }
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    target.classList.add('active');
    document.querySelector(`.nav-btn[data-view="${viewName}"]`)?.classList.add('active');
    if (viewName === 'stats') renderStats();
    if (viewName === 'apartments') renderApartmentManager();
    if (viewName === 'history') renderHistory();
    if (viewName === 'add') updateVerifyCalc();
    const _m = document.querySelector('.app-main'); if (_m) _m.scrollTop = 0;
  }

  function updateSyncBadge(status, count = 0) {
    const dot = document.getElementById('syncDot');
    const text = document.getElementById('syncText');
    const dotClass = status === 'local' ? 'offline' : status;
    dot.className = `dot ${dotClass}`;
    const labels = {
      online: count > 0 ? `В очереди: ${count}` : 'Синхронизировано',
      syncing: `Загрузка (${count})...`,
      offline: count > 0 ? `Ожидает: ${count}` : 'Локально',
      local: count > 0 ? `Локально · очередь: ${count}` : 'Локально',
      error: 'Ошибка синхр.'
    };
    text.textContent = labels[status] || 'Локально';
    const qInfo = document.getElementById('queueStatusInfo');
    if (qInfo) {
      if (count > 0) {
        qInfo.classList.remove('hidden');
        qInfo.textContent = `В очереди синхронизации: ${count}`;
      } else {
        qInfo.classList.add('hidden');
      }
    }
  }

  async function loadAll() {
    await Storage.openDB();
    state.settings=await Storage.getSettings();state.allReadings=await Storage.getAllReadings();state.apartments=await Storage.getApartments();
    if(!state.apartments.length){const id="apt_default",meters=await Storage.getMeters(),tariffs=await Storage.getTariffHistory();state.apartments=[{id,number:"Основная",name:"Основная квартира",meterTypes:Storage.METER_TYPES.slice(),meters,tariffHistory:tariffs,createdAt:new Date().toISOString()}];await Storage.saveApartments(state.apartments);for(const r of state.allReadings){if(!r.apartmentId){r.apartmentId=id;r.apartmentNumber="Основная";await Storage.saveReading(r);}}}
    else{const a0=state.apartments[0];for(const r of state.allReadings){if(!r.apartmentId){r.apartmentId=a0.id;r.apartmentNumber=a0.number||"";await Storage.saveReading(r);}}}
    state.activeApartmentId=await Storage.getActiveApartmentId();if(!state.apartments.some(a=>a.id===state.activeApartmentId&&!a.archivedAt))state.activeApartmentId=(state.apartments.find(a=>!a.archivedAt)||state.apartments[0]).id;await Storage.setActiveApartmentId(state.activeApartmentId);const apt=activeApartment();state.meters=apt.meters||JSON.parse(JSON.stringify(Storage.DEFAULT_METERS));state.tariffHistory=apt.tariffHistory||[];await refreshActiveReadings();updateApartmentSelectors();renderApartmentManager();renderBackupFolderStatus();
    const monthStr = localMonthStr();
    const dateStr = localDateStr();
    document.getElementById('currentMonthLabel').textContent = `Период: ${monthStr} · ${activeApartment()?.name || ('Квартира ' + (activeApartment()?.number || ''))}`;
    const addDate = document.getElementById('addDate');
    const addMonth = document.getElementById('addMonth');
    if (!addDate.value) addDate.value = dateStr;
    if (!addMonth.value) addMonth.value = monthStr;

    const savedPendingPhotos = await Storage.getPendingPhotos();
    state.pendingPhotos = savedPendingPhotos.filter(p => p.apartmentId === state.activeApartmentId).map(p => ({ ...p, isPendingCapture: true, duplicate: Boolean(p.duplicate) }));
    state.pendingCaptureCount = savedPendingPhotos.filter(p => p.apartmentId === state.activeApartmentId).length;
    if (state.pendingPhotos.length) {
      const firstPending = state.pendingPhotos[0];
      if (firstPending.meterType) document.getElementById('addMeterType').value = firstPending.meterType;
      if (firstPending.date) document.getElementById('addDate').value = firstPending.date;
      if (firstPending.month) document.getElementById('addMonth').value = firstPending.month;
      renderPhotoPreviews();
    }
    updateApartmentSelectors();renderApartmentManager();renderDashboard();
    renderSettings();
    updateVerifyCalc();
    updateDirtyBadges();
    Sync.processQueue(updateSyncBadge);
    if (navigator.onLine) setTimeout(() => retryPendingOcrQueue(), 500);
  }


  function activeApartment(){return state.apartments.find(a=>a.id===state.activeApartmentId)||null;}
  function activeMeterTypes(){const a=activeApartment();return a&&Array.isArray(a.meterTypes)?a.meterTypes:Storage.METER_TYPES;}
  async function persistActiveApartment(){const a=activeApartment();if(!a)return;a.meters=JSON.parse(JSON.stringify(state.meters));a.tariffHistory=JSON.parse(JSON.stringify(state.tariffHistory));await Storage.saveApartments(state.apartments);}
  async function refreshActiveReadings(){state.allReadings=await Storage.getAllReadings();state.readings=state.allReadings.filter(r=>r.apartmentId===state.activeApartmentId);}
  function updateApartmentSelectors(){const s=document.getElementById("activeApartmentSelect");if(s){s.innerHTML=state.apartments.filter(a=>!a.archivedAt).map(a=>'<option value="'+esc(a.id)+'">'+esc(a.number||a.name)+'</option>').join("");s.value=state.activeApartmentId||"";}const allowed=new Set(activeMeterTypes());["addMeterType","thMeter","filterMeter","statsMeter"].forEach(id=>{const e=document.getElementById(id);if(!e)return;Array.from(e.options).forEach(o=>{if(o.value!=="all"&&o.value!=="cost")o.disabled=!allowed.has(o.value);});if(e.value&&!allowed.has(e.value)&&e.value!=="all"&&e.value!=="cost")e.value=allowed.values().next().value||"";});}function renderApartmentManager(){const w=document.getElementById("apartmentCards");if(!w)return;w.innerHTML="";state.apartments.forEach(a=>{const c=document.createElement("div");c.className="card";const active=a.id===state.activeApartmentId;const records=state.allReadings.filter(r=>r.apartmentId===a.id);const count=records.length;const types=a.meterTypes||[];const done=types.filter(t=>records.some(r=>r.meterType===t&&r.month===localMonthStr())).length;const last=records[0]?.date||"нет показаний";c.innerHTML='<strong>'+esc(a.name||("Квартира "+a.number))+'</strong><div class="hint">№ '+esc(a.number)+' · '+types.length+' счётчика · '+count+' записей</div><div class="hint">За месяц: '+done+'/'+types.length+' · последнее показание: '+esc(last)+'</div><button class="btn '+(active?"btn-success":"btn-secondary")+' btn-sm">'+(active?"Выбрана":"Открыть")+'</button>';c.querySelector("button").onclick=()=>{if(!active)switchApartment(a.id);};w.appendChild(c);});}
  function renderApartmentManager(){
    const w=document.getElementById("apartmentCards");if(!w)return;w.innerHTML="";
    const renderGroup=(title,items)=>{
      if(!items.length)return;
      const heading=document.createElement("h3");heading.className="section-title";heading.textContent=title;w.appendChild(heading);
      items.forEach(a=>{
        const c=document.createElement("div");c.className="card";
        const active=a.id===state.activeApartmentId,archived=Boolean(a.archivedAt);
        const records=state.allReadings.filter(r=>r.apartmentId===a.id),count=records.length,types=a.meterTypes||[];
        const done=types.filter(t=>records.some(r=>r.meterType===t&&r.month===localMonthStr())).length,last=records[0]?.date||"нет показаний";
        const profCount=types.filter(t=>a.meterProfiles&&a.meterProfiles[t]&&a.meterProfiles[t].photoId).length;
        c.innerHTML='<strong>'+esc(a.name||("Квартира "+a.number))+'</strong><div class="hint">№ '+esc(a.number)+' · '+types.length+' счётчика · '+count+' записей</div><div class="hint">За месяц: '+done+'/'+types.length+' · последнее показание: '+esc(last)+'</div><div class="hint">Эталонные фото: '+profCount+'/'+types.length+'</div><div class="apartment-card-actions" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"><button class="btn '+(active?'btn-success':'btn-secondary')+' btn-sm" data-apt-open '+(archived?'disabled':'')+'>'+(active?'Выбрана':'Открыть')+'</button><button class="btn btn-secondary btn-sm" data-apt-edit>Изменить</button><button class="btn btn-secondary btn-sm" data-apt-profiles '+(archived?'disabled':'')+'>Фото счётчиков</button>'+(archived?'<button class="btn btn-success btn-sm" data-apt-restore>Восстановить</button>':'<button class="btn btn-danger btn-sm" data-apt-archive '+(active?'disabled title="Сначала переключитесь на другую квартиру"':'')+'>В архив</button>')+'</div>';
        c.querySelector('[data-apt-open]').onclick=()=>{if(!active&&!archived)switchApartment(a.id);};
        c.querySelector('[data-apt-edit]').onclick=()=>editApartment(a.id);
        c.querySelector('[data-apt-profiles]').onclick=()=>openMeterProfileSetup(a.id);
        c.querySelector('[data-apt-archive]')?.addEventListener('click',()=>archiveApartment(a.id));
        c.querySelector('[data-apt-restore]')?.addEventListener('click',()=>restoreApartment(a.id));
        w.appendChild(c);
      });
    };
    renderGroup("Активные квартиры",state.apartments.filter(a=>!a.archivedAt));
    renderGroup("Архив",state.apartments.filter(a=>a.archivedAt));
    if(!state.apartments.length)w.textContent="Квартир пока нет.";
  }
  async function editApartment(id){
    const a=state.apartments.find(x=>x.id===id);if(!a)return;
    const number=prompt("Номер квартиры:",a.number||"");if(number===null)return;
    const cleanNumber=number.trim();if(!cleanNumber){showToast("Номер квартиры не может быть пустым","error");return;}
    if(state.apartments.some(x=>x.id!==id&&String(x.number).toLowerCase()===cleanNumber.toLowerCase())){showToast("Такой номер квартиры уже используется","error");return;}
    const name=prompt("Название квартиры:",a.name||("Квартира "+cleanNumber));if(name===null)return;
    a.number=cleanNumber;a.name=name.trim()||("Квартира "+cleanNumber);
    await Storage.saveApartments(state.apartments);
    for(const r of state.allReadings.filter(x=>x.apartmentId===id)){r.apartmentNumber=cleanNumber;await Storage.saveReading(r);}
    await refreshActiveReadings();updateApartmentSelectors();renderApartmentManager();renderDashboard();
    document.getElementById("currentMonthLabel").textContent="Период: "+localMonthStr()+" · "+(activeApartment()?.name||("Квартира "+(activeApartment()?.number||"")));
    showToast("Данные квартиры обновлены");
  }
  async function archiveApartment(id){
    const a=state.apartments.find(x=>x.id===id);if(!a||a.id===state.activeApartmentId)return;
    if(!confirm("Переместить квартиру «"+(a.name||a.number)+"» в архив? Показания и фотографии останутся в базе. Квартиру можно будет восстановить."))return;
    a.archivedAt=new Date().toISOString();await Storage.saveApartments(state.apartments);
    updateApartmentSelectors();renderApartmentManager();showToast("Квартира перемещена в архив");
  }
  async function restoreApartment(id){
    const a=state.apartments.find(x=>x.id===id);if(!a)return;
    if(state.apartments.some(x=>x.id!==id&&!x.archivedAt&&String(x.number).toLowerCase()===String(a.number).toLowerCase())){showToast("Номер уже используется активной квартирой. Сначала измените номер в архиве.","error");return;}
    delete a.archivedAt;await Storage.saveApartments(state.apartments);
    updateApartmentSelectors();renderApartmentManager();showToast("Квартира восстановлена");
  }
  function startApartmentWizard(){wizardDraft={step:1,number:"",name:"",meterTypes:["water","gas","electricity"],initial:{},tariffs:{}};document.getElementById("apartmentWizardCard").classList.remove("hidden");renderApartmentWizard();}
  function renderApartmentWizard(){
    const root=document.getElementById("apartmentWizard");if(!root||!wizardDraft)return;const d=wizardDraft,names=["Номер квартиры","Типы счётчиков","Начальные показания","Проверка"];let body="";
    if(d.step===1)body='<label>Номер квартиры</label><input id="wizNumber" class="input input-lg" maxlength="32" placeholder="Например, 12" value="'+esc(d.number)+'"/><label style="display:block;margin-top:8px;">Название (необязательно)</label><input id="wizName" class="input" maxlength="60" placeholder="Например, Дом родителей" value="'+esc(d.name)+'"/>';
    if(d.step===2)body='<p class="hint">Выбери установленные счётчики.</p>'+[{id:"water",n:"💧 Вода"},{id:"gas",n:"🔥 Газ"},{id:"electricity",n:"⚡ Электричество"}].map(m=>'<label style="display:flex;gap:8px;padding:10px;margin:6px 0;background:var(--bg);border:1px solid var(--border);border-radius:9px;"><input type="checkbox" data-wmeter="'+m.id+'" '+(d.meterTypes.includes(m.id)?"checked":"")+'/> '+m.n+'</label>').join("");
    if(d.step===3)body=d.meterTypes.map(t=>{const m=Storage.DEFAULT_METERS[t];return '<div class="card"><strong>'+m.name+' · '+m.unit+'</strong><div class="form-row"><div class="form-group"><label>Начальное показание</label><input class="input" type="number" min="0" step="0.001" data-winitial="'+t+'" value="'+(d.initial[t]??0)+'"/></div><div class="form-group"><label>Тариф (₴)</label><input class="input" type="number" min="0" step="0.01" data-wtariff="'+t+'" value="'+(d.tariffs[t]??m.tariff)+'"/></div></div></div>';}).join("")+'<p class="hint">Начальное показание станет точкой отсчёта расхода.</p>';
    if(d.step===4)body='<div class="info-box">Квартира: <strong>'+esc(d.name||("Квартира "+d.number))+'</strong><br>Номер: <strong>'+esc(d.number)+'</strong><br>Счётчики: <strong>'+d.meterTypes.map(t=>Storage.DEFAULT_METERS[t].name).join(", ")+'</strong><br>Начальные показания: '+d.meterTypes.map(t=>Storage.DEFAULT_METERS[t].name+": "+(d.initial[t]??0)).join(" · ")+'</div>';
    root.innerHTML='<div style="display:flex;justify-content:space-between;"><h2 class="section-title">Создание квартиры</h2><button id="wCancel" class="btn btn-secondary btn-sm">Отмена</button></div><div style="display:flex;gap:4px;margin:10px 0;">'+names.map((x,i)=>'<div style="height:5px;flex:1;background:'+(i<d.step?"var(--success)":"var(--surface-2)")+'"></div>').join("")+'</div><p class="hint">Шаг '+d.step+' из 4 · '+names[d.step-1]+'</p>'+body+'<div class="form-row" style="margin-top:12px;">'+(d.step>1?'<button id="wBack" class="btn btn-secondary">Назад</button>':'<span></span>')+'<button id="wNext" class="btn btn-primary">'+(d.step===4?"Создать квартиру":"Далее")+'</button></div>';
    root.querySelector("#wCancel").onclick=()=>{wizardDraft=null;document.getElementById("apartmentWizardCard").classList.add("hidden");};root.querySelector("#wBack")?.addEventListener("click",()=>{d.step--;renderApartmentWizard();});
    root.querySelectorAll("[data-wmeter]").forEach(e=>e.onchange=()=>{const t=e.dataset.wmeter;d.meterTypes=e.checked?[...new Set([...d.meterTypes,t])]:d.meterTypes.filter(x=>x!==t);});
    root.querySelector("#wNext").onclick=async()=>{if(d.step===1){d.number=root.querySelector("#wizNumber").value.trim();d.name=root.querySelector("#wizName").value.trim();if(!d.number){showToast("Укажи номер квартиры","error");return;}if(state.apartments.some(a=>String(a.number).toLowerCase()===d.number.toLowerCase())){showToast("Такой номер квартиры уже есть","error");return;}}if(d.step===2&&!d.meterTypes.length){showToast("Выбери хотя бы один счётчик","error");return;}if(d.step===3){for(const e of root.querySelectorAll("[data-winitial]")){const v=Number(e.value);if(e.value.trim()===""||!Number.isFinite(v)||v<0){showToast("Проверь начальные показания","error");return;}d.initial[e.dataset.winitial]=v;}for(const e of root.querySelectorAll("[data-wtariff]")){const v=Number(e.value);if(e.value.trim()===""||!Number.isFinite(v)||v<0){showToast("Проверь тарифы","error");return;}d.tariffs[e.dataset.wtariff]=v;}}if(d.step<4){d.step++;renderApartmentWizard();}else await finishApartmentWizard();};
  }

  async function openMeterProfileSetup(apartmentId){
    const a=state.apartments.find(x=>x.id===apartmentId);if(!a||a.archivedAt)return;
    const card=document.getElementById("meterProfileSetupCard"),root=document.getElementById("meterProfileSetup");if(!card||!root)return;
    card.classList.remove("hidden");
    const labels={gas:"Газ",water:"Вода",electricity:"Электричество"};
    root.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h2 class="section-title">Эталонные фото · '+esc(a.name||("Квартира "+a.number))+'</h2><button class="btn btn-secondary btn-sm" id="btnCloseMeterProfiles">Закрыть</button></div><p class="hint">Добавьте фото каждого счётчика. Фото хранится локально и включается в JSON-резервную копию. Заводской номер можно указать для дополнительной проверки.</p><div id="meterProfileRows"></div>';
    root.querySelector("#btnCloseMeterProfiles").onclick=()=>card.classList.add("hidden");
    const rows=root.querySelector("#meterProfileRows");
    for(const type of (a.meterTypes||[])){
      let profile=(a.meterProfiles||{})[type]||{};
      let photo=null;if(profile.photoId)photo=await Storage.getPhoto(profile.photoId).catch(()=>null);
      const row=document.createElement("div");row.className="card";
      row.innerHTML='<strong>'+labels[type]+'</strong>'+(photo&&photo.dataUrl?'<img src="'+photo.dataUrl+'" alt="Эталон '+labels[type]+'" style="display:block;width:100%;max-height:170px;object-fit:contain;border-radius:8px;margin:8px 0;background:var(--bg)"/>':'<div class="info-box">Эталонное фото ещё не добавлено</div>')+'<label class="hint" style="display:block;margin:8px 0 4px">Заводской номер (необязательно)</label><input class="input" data-profile-serial="'+type+'" maxlength="64" placeholder="Номер на корпусе" value="'+esc(profile.serial||'')+'"/><label class="btn btn-secondary btn-block" style="margin-top:8px">📷 '+(photo?'Заменить фото':'Сфотографировать счётчик')+'<input type="file" accept="image/*" capture="environment" data-profile-file="'+type+'" hidden/></label><button class="btn btn-primary btn-block" data-profile-save="'+type+'" style="margin-top:6px" '+(!photo?'disabled':'')+'>Сохранить профиль</button><p class="hint" data-profile-status="'+type+'">'+(photo?'Фото сохранено':'Сначала добавьте фото')+'</p>';
      rows.appendChild(row);
      const fileInput=row.querySelector('[data-profile-file="'+type+'"]'),saveBtn=row.querySelector('[data-profile-save="'+type+'"]'),status=row.querySelector('[data-profile-status="'+type+'"]');
      let prepared=null;
      fileInput.onchange=async()=>{const file=fileInput.files&&fileInput.files[0];fileInput.value='';if(!file)return;try{status.textContent='Обработка фото…';const dataUrl=await Camera.compressImage(file);prepared={id:'profile_'+Camera.uuid(),dataUrl,hash:await Camera.computeHash(dataUrl),fileName:'meter-profile-'+a.number+'-'+type+'.jpg',purpose:'meter-profile',meterType:type,apartmentId:a.id,apartmentNumber:a.number,createdAt:new Date().toISOString()};let img=row.querySelector('img');if(!img){img=document.createElement('img');img.style.cssText='display:block;width:100%;max-height:170px;object-fit:contain;border-radius:8px;margin:8px 0;background:var(--bg)';row.insertBefore(img,row.children[1]);}img.src=dataUrl;img.alt='Эталон '+labels[type];saveBtn.disabled=false;status.textContent='Фото готово. Нажмите «Сохранить профиль».';}catch(e){status.textContent='Не удалось обработать фото: '+e.message;showToast('Ошибка обработки фото','error');}};
      saveBtn.onclick=async()=>{try{saveBtn.disabled=true;const serial=row.querySelector('[data-profile-serial="'+type+'"]').value.trim();let photoId=profile.photoId||null;if(prepared){await Storage.savePhoto(prepared);photoId=prepared.id;if(profile.photoId&&profile.photoId!==photoId){const old=await Storage.getPhoto(profile.photoId).catch(()=>null);if(old&&old.purpose==='meter-profile')await Storage.deletePhoto(profile.photoId);}}a.meterProfiles=a.meterProfiles||{};a.meterProfiles[type]={photoId:photoId,serial:serial,hash:prepared?prepared.hash:(profile.hash||''),updatedAt:new Date().toISOString()};await Storage.saveApartments(state.apartments);profile=a.meterProfiles[type];prepared=null;status.textContent='Профиль сохранён';showToast(labels[type]+': профиль сохранён');renderApartmentManager();}catch(e){saveBtn.disabled=false;status.textContent='Ошибка сохранения: '+e.message;showToast('Не удалось сохранить профиль','error');}};
    }
  }

  async function runSmartOcr(){
    const btn=document.getElementById('btnSmartOcr'),box=document.getElementById('ocrStatusBox');
    if(!state.pendingPhotos.length){showToast('Сначала добавьте фото счётчика','error');return;}
    if(!state.settings.gasUrl||!state.settings.aiConsent){showToast('Для автоопределения настройте OCR и разрешите отправку фото в настройках','error');return;}
    const types=activeMeterTypes();if(!types.length){showToast('В квартире нет активных счётчиков','error');return;}
    btn.disabled=true;document.getElementById('btnRunOcr').disabled=true;box.classList.remove('hidden');box.textContent='Проверяем фото по '+types.length+' типам счётчиков…';
    const photo=state.pendingPhotos[0],dateStr=document.getElementById('addDate').value,results=[];
    try{
      for(const type of types){
        const prev=Calculations.getPreviousReading(type,dateStr,state.readings,meterOf(type));
        try{const r=await Recognition.recognize(photo.ocrDataUrl||photo.dataUrl,type,state.settings,prev);results.push({type:type,value:normalizeOcrValue(r&&r.value),confidence:Math.round(numOr0(r&&r.confidence)*100)});}
        catch(e){results.push({type:type,value:null,confidence:0,error:e.message});}
      }
      results.sort((a,b)=>b.confidence-a.confidence);
      const best=results[0],second=results[1],gap=best?best.confidence-(second?second.confidence:0):0;
      const apply=(c)=>{if(!c||c.value===null)return;document.getElementById('addMeterType').value=c.type;document.getElementById('verifyValue').value=c.value;state.dirtyAdd=true;updateDirtyBadges();refreshPendingPhotoNames();updateVerifyCalc();box.textContent='Предположение: '+meterOf(c.type).name+' · '+c.value+' · уверенность OCR '+c.confidence+'%. Проверьте результат перед сохранением.';};
      if(best&&best.value!==null&&best.confidence>=70&&(types.length===1||gap>=12)){apply(best);showToast('Предположительно определён: '+meterOf(best.type).name);}
      else{
        box.innerHTML='<strong>Тип не определён уверенно. Выберите подходящий результат:</strong><div id="smartOcrCandidates" style="display:grid;gap:6px;margin-top:8px"></div>';
        const list=box.querySelector('#smartOcrCandidates');
        results.forEach(c=>{const b=document.createElement('button');b.type='button';b.className='btn btn-secondary btn-block';b.textContent=meterOf(c.type).name+' — '+(c.value===null?'нет результата':c.value+' · '+c.confidence+'%');b.disabled=c.value===null;b.onclick=()=>apply(c);list.appendChild(b);});
        const manual=document.createElement('button');manual.type='button';manual.className='btn btn-secondary btn-block';manual.textContent='Выбрать тип вручную';manual.onclick=()=>{box.textContent='Выберите тип счётчика в поле выше и проверьте показание.';};list.appendChild(manual);
      }
    }finally{btn.disabled=state.pendingPhotos.length===0;document.getElementById('btnRunOcr').disabled=state.pendingPhotos.length===0;}
  }

  async function finishApartmentWizard(){const d=wizardDraft,id="apt_"+Date.now()+"_"+Math.random().toString(36).slice(2,8),meters=JSON.parse(JSON.stringify(Storage.DEFAULT_METERS));Storage.METER_TYPES.forEach(t=>{meters[t].active=d.meterTypes.includes(t);if(meters[t].active){meters[t].initialReading=Number(d.initial[t]||0);meters[t].tariff=Number(d.tariffs[t]??meters[t].tariff);}});const a={id,number:d.number,name:d.name||("Квартира "+d.number),meterTypes:d.meterTypes.slice(),meters,tariffHistory:[],meterProfiles:{},createdAt:new Date().toISOString()};state.apartments.push(a);await Storage.saveApartments(state.apartments);state.activeApartmentId=id;await Storage.setActiveApartmentId(id);wizardDraft=null;document.getElementById("apartmentWizardCard").classList.add("hidden");await loadApartmentData();showToast("Квартира создана. Добавьте эталонные фото счётчиков.");switchView("apartments",true);await openMeterProfileSetup(id);}
  async function loadApartmentData(){const a=activeApartment();if(!a)return;state.meters=a.meters||JSON.parse(JSON.stringify(Storage.DEFAULT_METERS));state.tariffHistory=a.tariffHistory||[];await Storage.setActiveApartmentId(a.id);await refreshActiveReadings();const pending=await Storage.getPendingPhotos();state.pendingPhotos=pending.filter(p=>p.apartmentId===a.id).map(p=>({...p,isPendingCapture:true,duplicate:Boolean(p.duplicate)}));state.pendingCaptureCount=state.pendingPhotos.length;renderPhotoPreviews();updateApartmentSelectors();renderApartmentManager();renderDashboard();renderSettings();updateVerifyCalc();document.getElementById("currentMonthLabel").textContent="Период: "+localMonthStr()+" · "+(a.name||("Квартира "+a.number));}
  async function switchApartment(id){if(id===state.activeApartmentId)return;if((state.dirtyAdd||state.dirtySettings)&&!confirm("Есть несохранённые изменения. Переключить квартиру без сохранения?")){updateApartmentSelectors();return;}state.dirtyAdd=false;state.dirtySettings=false;clearAddForm(true);state.activeApartmentId=id;await loadApartmentData();showToast("Квартира переключена");}
  async function renderBackupFolderStatus(){const e=document.getElementById("backupFolderStatus");if(!e)return;const h=await Storage.getBackupDirectoryHandle().catch(()=>null);e.textContent=h?"Папка резервных копий выбрана":"Папка не выбрана";}
  async function chooseBackupFolder(){if(!window.showDirectoryPicker){showToast("Выбор папки не поддерживается этим браузером. Используй экспорт JSON.","error");return;}try{const h=await window.showDirectoryPicker({mode:"readwrite"});await Storage.setBackupDirectoryHandle(h);renderBackupFolderStatus();showToast("Папка выбрана");}catch(e){if(e.name!=="AbortError")showToast("Не удалось выбрать папку: "+e.message,"error");}}
  async function saveBackupToFolder(){try{let h=await Storage.getBackupDirectoryHandle();if(!h){showToast('Сначала выбери папку для резервных копий');return;}let p=await h.queryPermission({mode:"readwrite"});if(p!=="granted")p=await h.requestPermission({mode:"readwrite"});if(p!=="granted"){showToast("Нет разрешения на запись","error");return;}const dump=await Storage.exportAll(),file=await h.getFileHandle("meter-control-backup-"+localDateStr()+".json",{create:true}),w=await file.createWritable();await w.write(JSON.stringify(dump,null,2));await w.close();showToast("Резервная копия сохранена");}catch(e){showToast("Не удалось сохранить: "+e.message,"error");}}

  function renderDashboard() {
    const container = document.getElementById('metersCardsContainer');
    container.innerHTML = '';
    const currentMonth = localMonthStr();
    const currency = esc(state.settings.currency || '₴');
    let totalCost = 0;
    let missingCount = 0;

    activeMeterTypes().forEach((type) => {
      const m = meterOf(type);
      const meterReadings = state.readings.filter((r) => r.meterType === type);
      const last = meterReadings[0];
      const monthRecs = meterReadings.filter((r) => r.month === currentMonth);
      const monthConsumption = monthRecs.reduce((sum, r) => sum + numOr0(r.consumption), 0);
      const cost = monthRecs.reduce((sum, r) => sum + numOr0(r.cost), 0);
      const hasCurrentMonth = monthRecs.length > 0;
      if (!hasCurrentMonth) missingCount += 1;
      totalCost += cost;

      const card = document.createElement('div');
      card.className = `meter-card ${type} ${hasCurrentMonth ? 'is-complete' : 'is-pending'}`;
      card.innerHTML = `
        <div class="meter-head">
          <span>${METER_ICONS[type]} ${esc(m.name)}</span>
          <small>${esc(m.unit)}</small>
        </div>
        <div class="meter-value">${esc(formatReadingValue(last ? last.currentValue : m.initialReading))}</div>
        <div class="meter-meta">
          Обновлено: ${last ? esc(last.date) : 'нет записей'}<br>
          Расход: ${monthRecs.length ? monthConsumption.toFixed(2) : '0'} ${esc(m.unit)}<br>
          Стоимость: ${cost.toFixed(2)} ${currency}<br>
          <span class="meter-month-status ${hasCurrentMonth ? 'complete' : 'pending'}">${hasCurrentMonth ? '✓ Показание за месяц внесено' : '• Ожидает показания за месяц'}</span>
        </div>
        <div class="meter-actions">
          <button class="btn btn-secondary btn-sm" data-hist="${type}">История</button>
          <button class="btn btn-primary btn-sm" data-add="${type}">+ Внести</button>
        </div>
      `;
      container.appendChild(card);
    });

    const dashboardStatus = document.getElementById('dashboardStatus');
    const pendingNotice = document.getElementById('pendingCaptureNotice');
    if (pendingNotice) {
      const pendingCount = Number(state.pendingCaptureCount || 0);
      pendingNotice.classList.toggle('hidden', pendingCount === 0);
      document.getElementById('pendingCaptureTitle').textContent = `Ожидают обработки: ${pendingCount}`;
      document.getElementById('pendingCaptureDescription').textContent = 'Фотографии уже сохранены на телефоне. Их можно обработать позже.';
    }
    if (dashboardStatus) dashboardStatus.innerHTML = missingCount
      ? `<strong>${missingCount} из ${activeMeterTypes().length} счётчиков</strong> ещё без показаний за ${esc(currentMonth)}. Добавьте показания, когда будут готовы.`
      : `<strong>Все показания внесены</strong> за ${esc(currentMonth)}. Данные сохранены локально.`;
    document.getElementById('totalMonthCost').textContent = `${totalCost.toFixed(2)} ${state.settings.currency || '₴'}`;
    const latestDate = state.readings[0]?.date || '—';
    document.getElementById('totalMonthMeta').textContent = `Последнее обновление: ${latestDate}`;

    container.querySelectorAll('[data-add]').forEach((btn) => {
      btn.onclick = () => {
        document.getElementById('addMeterType').value = btn.dataset.add;
        switchView('add');
      };
    });
    renderApartmentManager();
    renderHomeGuidance();
    container.querySelectorAll('[data-hist]').forEach((btn) => {
      btn.onclick = () => {
        document.getElementById('filterMeter').value = btn.dataset.hist;
        switchView('history');
      };
    });
  }

  function safeLocalGet(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
  function safeLocalSet(key, value) { try { localStorage.setItem(key, value); } catch (_) {} }
  function safeLocalRemove(key) { try { localStorage.removeItem(key); } catch (_) {} }

  function renderHomeGuidance() {
    const guide = document.getElementById('homeGuide');
    const reminder = document.getElementById('backupReminder');
    if (!guide || !reminder) return;
    const aptId = state.activeApartmentId || 'default';
    const dismissed = safeLocalGet('meterControlGuideDismissed:' + aptId) === '1';
    const hasReadings = state.readings.length > 0;
    if (!hasReadings && !dismissed) {
      guide.classList.remove('hidden');
      guide.innerHTML = '<h2 class="section-title">Начало работы</h2><p>Данные сохраняются на этом устройстве. Сервер и регистрация не нужны. Настройте счётчики и внесите первое показание — приложение рассчитает расход и стоимость.</p><div class="home-guide-actions"><button class="btn btn-primary" id="guideAddReading">＋ Первое показание</button><button class="btn btn-secondary" id="guideSettings">Настроить тарифы</button><button class="btn btn-secondary" id="guideApartments">Квартиры</button><button class="btn btn-secondary" id="guideDismiss">Скрыть подсказку</button></div>';
      document.getElementById('guideAddReading').onclick = () => switchView('add');
      document.getElementById('guideSettings').onclick = () => switchView('settings');
      document.getElementById('guideApartments').onclick = () => switchView('apartments');
      document.getElementById('guideDismiss').onclick = () => { safeLocalSet('meterControlGuideDismissed:' + aptId, '1'); renderHomeGuidance(); };
    } else { guide.classList.add('hidden'); guide.innerHTML = ''; }
    const lastBackup = Number(safeLocalGet('meterControlLastBackupAt') || 0);
    const snoozeUntil = Number(safeLocalGet('meterControlBackupSnoozeUntil') || 0);
    const due = hasReadings && Date.now() - lastBackup > 30 * 86400000 && Date.now() > snoozeUntil;
    if (due) {
      reminder.classList.remove('hidden');
      reminder.innerHTML = '<h2 class="section-title">Резервная копия</h2><p>В базе есть сохранённые показания. Создайте JSON-копию, чтобы перенести данные на другое устройство или восстановить их при необходимости.</p><div class="home-guide-actions"><button class="btn btn-primary" id="guideBackupNow">Сохранить копию</button><button class="btn btn-secondary" id="guideBackupLater">Напомнить через неделю</button></div>';
      document.getElementById('guideBackupNow').onclick = () => document.getElementById('btnExportJson').click();
      document.getElementById('guideBackupLater').onclick = () => { safeLocalSet('meterControlBackupSnoozeUntil', String(Date.now() + 7 * 86400000)); renderHomeGuidance(); };
    } else { reminder.classList.add('hidden'); reminder.innerHTML = ''; }
  }
  function renderPhotoPreviews() {
    const list = document.getElementById('photoPreviewList');
    list.innerHTML = '';
    state.pendingPhotos.forEach((p, idx) => {
      const div = document.createElement('div');
      div.className = 'photo-thumb';
      div.innerHTML = `
        <img src="${esc(p.dataUrl)}" alt="${esc(p.fileName)}" data-zoom-idx="${idx}" title="Нажмите, чтобы увеличить" />
        ${p.ocrDataUrl ? '<div class="ocr-crop-preview-wrap"><img class="ocr-crop-preview" src="' + esc(p.ocrDataUrl) + '" alt="Фрагмент, который будет отправлен на OCR" /><span>Фрагмент для OCR</span></div>' : ''}
        <button class="rotate-photo" data-idx="${idx}" title="Повернуть на 90°" aria-label="Повернуть фото">↻</button>
        <button class="remove-photo" data-idx="${idx}" aria-label="Убрать фото">×</button>
        <small>${esc(p.fileName)}</small>
        ${p.isPendingCapture ? `<select class="input pending-meter-type" data-idx="${idx}" aria-label="Тип счётчика для фото"><option value="electricity">Электричество</option><option value="water">Вода</option><option value="gas">Газ</option></select>` : ''}
        ${p.ocrResult && p.ocrResult.value !== null ? `<button class="btn btn-secondary btn-sm use-ocr-result" data-idx="${idx}">Использовать ${esc(p.ocrResult.value)}</button>` : `<small>${p.ocrStatus === 'failed' ? 'Не распознано — можно повторить позже' : p.ocrStatus === 'processing' ? 'Распознавание…' : 'Сохранено на устройстве'}</small>`}
      `;
      list.appendChild(div);
    });
    list.querySelectorAll('[data-zoom-idx]').forEach((img) => {
      img.onclick = () => {
        const idx = Number(img.dataset.zoomIdx);
        modalPhotos = state.pendingPhotos;
        modalIndex = idx;
        modalIsPending = true;
        resetModalZoom();
        renderPhotoModal();
        document.getElementById('photoModal').classList.remove('hidden');
      };
    });
    list.querySelectorAll('.rotate-photo').forEach((btn) => {
      btn.onclick = async () => {
        const idx = Number(btn.dataset.idx);
        const p = state.pendingPhotos[idx];
        if (!p) return;
        try {
          btn.disabled = true;
          const rotated = await Camera.rotateImage(p.dataUrl, 90);
          p.dataUrl = rotated;
          delete p.ocrDataUrl;
          selectedOcrPhotoId=null; ocrBatchCompleted=false;
          p.hash = await Camera.computeHash(rotated);
          if (p.isPendingCapture) await Storage.savePendingPhoto(p);
          state.dirtyAdd = true;
          updateDirtyBadges();
          renderPhotoPreviews();
        } catch (err) {
          showToast('Не удалось повернуть фото', 'error');
        }
      };
    });
    list.querySelectorAll('.pending-meter-type').forEach((select) => {
      const p = state.pendingPhotos[Number(select.dataset.idx)];
      if (p) select.value = p.meterType || 'electricity';
      select.onchange = async () => {
        if (!p || !p.isPendingCapture) return;
        p.meterType = select.value; p.ocrStatus = 'pending'; p.ocrResult = null; p.ocrError = ''; p.nextRetryAt = null;
        await Storage.savePendingPhoto(p); selectedOcrPhotoId = null; ocrBatchCompleted = false;
        showToast('Тип счётчика для фото изменён');
      };
    });
    list.querySelectorAll('.use-ocr-result').forEach((btn) => {
      btn.onclick = () => {
        const p = state.pendingPhotos[Number(btn.dataset.idx)];
        if (!p || !p.ocrResult || p.ocrResult.value === null) return;
        selectedOcrPhotoId = p.id; ocrBatchCompleted = true;
        if (p.meterType) document.getElementById('addMeterType').value = p.meterType;
        if (p.date) { document.getElementById('addDate').value = p.date; document.getElementById('addMonth').value = p.month || p.date.slice(0,7); }
        document.getElementById('verifyValue').value = p.ocrResult.value;
        state.dirtyAdd = true; updateDirtyBadges(); updateVerifyCalc();
        showToast('Распознанное значение подставлено. Проверьте его.');
      };
    });
    list.querySelectorAll('.remove-photo').forEach((btn) => {
      btn.onclick = async () => {
        const removed = state.pendingPhotos.splice(Number(btn.dataset.idx), 1)[0];
        if (removed && removed.isPendingCapture) {
          await Storage.deletePendingPhoto(removed.id);
          state.pendingCaptureCount = Math.max(0, state.pendingCaptureCount - 1);
        }
        renderPhotoPreviews(); updateVerifyCalc(); renderDashboard();
      };
    });
    document.getElementById('btnRunOcr').disabled = state.pendingPhotos.length === 0;
    const smartButton=document.getElementById('btnSmartOcr');if(smartButton)smartButton.disabled=state.pendingPhotos.length===0;
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    selectedOcrPhotoId = null; ocrBatchCompleted = false;
    const ocrBox = document.getElementById('ocrStatusBox'); if (ocrBox) { ocrBox.classList.add('hidden'); ocrBox.textContent = ''; }

    const meterType = document.getElementById('addMeterType').value;
    const month = document.getElementById('addMonth').value || localMonthStr();

    let existingHashes = new Set();
    try {
      const existingPhotos = await Storage.getAllPhotos();
      const editingReading = state.editingId ? state.readings.find((r) => r.id === state.editingId) : null;
      const excludePhotoIds = new Set();
      if (editingReading) {
        if (editingReading.photoId) excludePhotoIds.add(editingReading.photoId);
        if (Array.isArray(editingReading.photoIds)) editingReading.photoIds.forEach((id) => excludePhotoIds.add(id));
      }
      existingHashes = new Set(
        existingPhotos.filter((p) => !excludePhotoIds.has(p.id) && p.purpose !== 'meter-profile').map((p) => p.hash).filter(Boolean)
      );
    } catch (err) {}

    let failed = 0;
    for (const file of files) {
      try {
        const dataUrl = await Camera.compressImage(file);
        const hash = await Camera.computeHash(dataUrl);
        const duplicate = existingHashes.has(hash) || state.pendingPhotos.some((p) => p.hash === hash);
        existingHashes.add(hash);

        const used = new Set(state.pendingPhotos.map((p) => p.fileName));
        let index = state.pendingPhotos.length;
        const aptPrefix=String(activeApartment()?.number||'apartment').replace(/[^a-z0-9_-]/gi,'_');
        let fileName = aptPrefix+'-'+Camera.buildFileName(month, meterType, index);
        while (used.has(fileName)) {
          index += 1;
          fileName = aptPrefix+'-'+Camera.buildFileName(month, meterType, index);
        }

        const pendingPhoto = {
          id: Camera.uuid(), dataUrl, hash, fileName,
          apartmentId: state.activeApartmentId,
          apartmentNumber: activeApartment()?.number || '',
          meterType,
          date: document.getElementById('addDate').value || localDateStr(),
          month,
          capturedAt: new Date().toISOString(),
          ocrStatus: 'pending',
          syncStatus: 'local',
          isPendingCapture: true,
          duplicate
        };
        // Save locally before OCR or any network request.
        await Storage.savePendingPhoto(pendingPhoto);
        state.pendingPhotos.push(pendingPhoto);
        state.pendingCaptureCount += 1;
      } catch (err) {
        failed += 1;
      }
    }

    if (files.length > 0 && failed < files.length) {
      state.dirtyAdd = true;
      updateDirtyBadges();
    }
    renderPhotoPreviews();
    updateVerifyCalc();
    renderDashboard();
    if (failed > 0) showToast(`Не удалось обработать файлов: ${failed}`, 'error');
    if(smartCapturePending){smartCapturePending=false;if(state.pendingPhotos.length){if(state.settings.gasUrl&&state.settings.aiConsent)await runSmartOcr();else showToast('Фото добавлено. Для автоопределения настройте OCR или выберите тип вручную.');}else showToast('Не удалось обработать фото. Попробуйте ещё раз.','error');}
  }

  function updateVerifyCalc() {
    const meterType = document.getElementById('addMeterType').value;
    const dateStr = document.getElementById('addDate').value;
    const month = document.getElementById('addMonth').value;
    const rawVal = document.getElementById('verifyValue').value;
    const curVal = rawVal === '' ? NaN : Number(rawVal);
    const isReplaced = document.getElementById('isMeterReplaced').checked;
    const meterConfig = meterOf(meterType);
    const currency = state.settings.currency || '₴';

    document.getElementById('oldFinalValueWrap').classList.toggle('hidden', !isReplaced);

    const prev = Calculations.getPreviousReading(meterType, dateStr, state.readings, meterConfig, state.editingId);
    const tariff = Calculations.getTariffForDate(meterType, dateStr, state.meters, state.tariffHistory);
    const calc = Number.isNaN(curVal)
      ? { consumption: 0, cost: 0, costDisplay: '0.00' }
      : Calculations.calculate(curVal, prev, tariff, isReplaced);

    document.getElementById('calcPrev').textContent = `${formatReadingValue(prev)} ${meterConfig.unit}`;
    document.getElementById('verifyValue').placeholder = `Пред: ${formatReadingValue(prev)}`;
    document.getElementById('calcConsumption').textContent = `${calc.consumption.toFixed(3)} ${meterConfig.unit}`;
    document.getElementById('calcTariff').textContent = `${tariff} ${currency}`;
    document.getElementById('calcCost').textContent = `${calc.costDisplay} ${currency}`;

    const dupBox = document.getElementById('duplicateBox');
    const dup = !isReplaced ? Calculations.findDuplicateForMonth(meterType, month, state.readings, state.editingId) : null;
    if (dup) {
      dupBox.classList.remove('hidden');
      dupBox.innerHTML = `⛔ За месяц <strong>${esc(month)}</strong> уже есть запись (${esc(formatReadingValue(dup.currentValue))} ${esc(meterConfig.unit)}, дата ${esc(dup.date)}). <button type="button" class="btn btn-secondary btn-sm" id="btnEditDup" style="margin-top:6px;">Редактировать существующую</button>`;
      document.getElementById('btnEditDup').onclick = () => startEditReading(dup.id);
    } else {
      dupBox.classList.add('hidden');
      dupBox.innerHTML = '';
    }

    const warnBox = document.getElementById('warningsContainer');
    warnBox.innerHTML = '';
    if (!Number.isNaN(curVal)) {
      const { warnings, errors } = Calculations.runChecks({
        meterType,
        month,
        dateStr,
        currentValue: curVal,
        prevValue: prev,
        consumption: calc.consumption,
        isReplaced,
        readings: state.readings,
        meterConfig,
        duplicatePhoto: state.pendingPhotos.some((p) => p.duplicate),
        editingId: state.editingId
      });
      errors.forEach((msg) => {
        const div = document.createElement('div');
        div.className = 'danger-box';
        div.textContent = `⛔ ${msg}`;
        warnBox.appendChild(div);
      });
      warnings.forEach((msg) => {
        const div = document.createElement('div');
        div.className = 'warning-box';
        div.textContent = `⚠️ ${msg}`;
        warnBox.appendChild(div);
      });
    }
  }

  async function runOcr() {
    const btn = document.getElementById('btnRunOcr');
    const box = document.getElementById('ocrStatusBox');
    if (!state.pendingPhotos.length) { showToast('Сначала добавьте фото счётчика', 'error'); return; }
    if (!state.settings.gasUrl || !state.settings.aiConsent) { showToast('Для OCR откройте технические настройки подключения и разрешите отправку фото', 'error'); return; }
    const meterType = document.getElementById('addMeterType').value;
    const dateStr = document.getElementById('addDate').value;
    const photos = state.pendingPhotos.slice(), results = [];
    selectedOcrPhotoId = null; ocrBatchCompleted = false;
    btn.disabled = true; box.classList.remove('hidden');
    try {
      for (let i=0;i<photos.length;i++) {
        box.textContent = 'Распознавание фото ' + (i+1) + ' из ' + photos.length + '…';
        const p=photos[i];
        const photoMeterType=p.meterType||meterType;
        const photoDate=p.date||dateStr;
        const photoReadings=state.allReadings.filter(r=>r.apartmentId===p.apartmentId&&r.meterType===photoMeterType);
        const photoPrev=Calculations.getPreviousReading(photoMeterType,photoDate,photoReadings,meterOf(photoMeterType),state.editingId);
        try {
          const r=await Recognition.recognize(p.ocrDataUrl||p.dataUrl,photoMeterType,state.settings,photoPrev);
          const value=normalizeOcrValue(r&&r.value), confidence=Math.round(numOr0(r&&r.confidence)*100);
          results.push({photoId:p.id,fileName:p.fileName,meterType:photoMeterType,date:photoDate,month:p.month,value,confidence,error:null});
          if (p.isPendingCapture) { p.ocrStatus=value===null?'failed':'needs-review'; p.ocrResult={value,confidence}; p.ocrError=value===null?'Сервер не вернул числовое показание':''; p.nextRetryAt=value===null?Date.now()+60000:null; await Storage.savePendingPhoto(p); }
        } catch(e) {
          const error=(e&&e.message)||String(e);
          results.push({photoId:p.id,fileName:p.fileName,meterType:photoMeterType,date:photoDate,month:p.month,value:null,confidence:0,error});
          if (p.isPendingCapture) { p.ocrStatus='failed'; p.ocrError=error; p.retryCount=Number(p.retryCount||0)+1; p.nextRetryAt=Date.now()+Math.min(3600000,60000*Math.pow(2,Math.min(p.retryCount-1,6))); await Storage.savePendingPhoto(p); }
        }
      }
      const valid=results.filter(x=>x.value!==null);
      if(!valid.length){box.textContent='Не удалось распознать ни одно фото. Введите показание вручную или попробуйте кадрировать снимок.';return;}
      const best=valid.slice().sort((x,y)=>y.confidence-x.confidence)[0];
      selectedOcrPhotoId=best.photoId;ocrBatchCompleted=true;
      const renderResults=()=>{
        box.innerHTML='<strong>Результаты по каждому фото. Выберите снимок для этого показания:</strong><div class="ocr-photo-results" id="ocrPhotoResults"></div><p class="hint">К записи прикрепится только выбранное фото. Остальные останутся в ленте для следующих показаний.</p>';
        const list=box.querySelector('#ocrPhotoResults');
        results.forEach(x=>{
          const button=document.createElement('button');button.type='button';
          button.className='btn btn-secondary ocr-photo-result'+(x.photoId===selectedOcrPhotoId?' selected':'');
          button.disabled=x.value===null;
          button.innerHTML='<span>'+esc(x.fileName)+'<br><small>'+(x.value===null?'Нет результата':'Показание: '+esc(x.value)+' · '+x.confidence+'%')+(x.error?'<br>'+esc(x.error):'')+'</small></span><span>'+(x.photoId===selectedOcrPhotoId?'✓':'Выбрать')+'</span>';
          button.onclick=()=>{selectedOcrPhotoId=x.photoId;if(x.meterType)document.getElementById('addMeterType').value=x.meterType;if(x.date){document.getElementById('addDate').value=x.date;document.getElementById('addMonth').value=x.month||x.date.slice(0,7);}document.getElementById('verifyValue').value=x.value;state.dirtyAdd=true;updateDirtyBadges();updateVerifyCalc();renderResults();};
          list.appendChild(button);
        });
      };
      if(best.meterType)document.getElementById('addMeterType').value=best.meterType;
      if(best.date){document.getElementById('addDate').value=best.date;document.getElementById('addMonth').value=best.month||best.date.slice(0,7);}
      document.getElementById('verifyValue').value=best.value;state.dirtyAdd=true;updateDirtyBadges();updateVerifyCalc();renderResults();
      showToast('Обработано фото: '+results.length+'. Проверьте выбранное показание.');
    } finally { btn.disabled=state.pendingPhotos.length===0; }
  }
  let pendingOcrRunning = false;
  async function retryPendingOcrQueue() {
    if (pendingOcrRunning || !navigator.onLine || !state.settings.gasUrl || !state.settings.aiConsent) return;
    pendingOcrRunning = true;
    let processed = 0;
    try {
      const pending = await Storage.getPendingPhotos();
      for (const photo of pending) {
        if (!photo || !photo.dataUrl || photo.ocrStatus === 'needs-review') continue;
        if (photo.ocrStatus === 'processing') photo.ocrStatus = 'pending';
        if (photo.nextRetryAt && Number(photo.nextRetryAt) > Date.now()) continue;
        const apt = state.apartments.find(a => a.id === photo.apartmentId);
        const meterConfig = apt?.meters?.[photo.meterType] || Storage.DEFAULT_METERS[photo.meterType];
        if (!meterConfig || !photo.meterType) continue;
        const aptReadings = state.allReadings.filter(r => r.apartmentId === photo.apartmentId && r.meterType === photo.meterType);
        const prev = Calculations.getPreviousReading(photo.meterType, photo.date || localDateStr(), aptReadings, meterConfig, null);
        photo.ocrStatus = 'processing';
        photo.retryCount = Number(photo.retryCount || 0) + 1;
        photo.lastOcrAttemptAt = new Date().toISOString();
        await Storage.savePendingPhoto(photo);
        try {
          const result = await Recognition.recognize(photo.ocrDataUrl || photo.dataUrl, photo.meterType, state.settings, prev);
          const value = normalizeOcrValue(result && result.value);
          photo.ocrResult = { value, confidence: Math.round(numOr0(result && result.confidence) * 100) };
          photo.ocrStatus = value === null ? 'failed' : 'needs-review';
          photo.ocrError = value === null ? 'Сервер не вернул числовое показание' : '';
          photo.nextRetryAt = value === null ? Date.now() + Math.min(3600000, 60000 * Math.pow(2, Math.min(photo.retryCount - 1, 6))) : null;
        } catch (err) {
          photo.ocrStatus = 'failed';
          photo.ocrError = (err && err.message) || String(err);
          photo.nextRetryAt = Date.now() + Math.min(3600000, 60000 * Math.pow(2, Math.min(photo.retryCount - 1, 6)));
        }
        await Storage.savePendingPhoto(photo);
        processed += 1;
        if (!navigator.onLine) break;
      }
      const all = await Storage.getPendingPhotos();
      state.pendingCaptureCount = all.filter(p => p.apartmentId === state.activeApartmentId).length;
      state.pendingPhotos = all.filter(p => p.apartmentId === state.activeApartmentId).map(p => ({ ...p, isPendingCapture: true, duplicate: Boolean(p.duplicate) }));
      renderPhotoPreviews(); renderDashboard();
      if (processed && document.getElementById('view-dashboard')?.classList.contains('active')) {
        showToast('Фотографии обработаны. Проверьте распознанные показания.');
      }
    } finally { pendingOcrRunning = false; }
  }

  async function openLiveCamera() {
    const modal=document.getElementById('liveCameraModal'),video=document.getElementById('liveCameraVideo');
    if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){showToast('Встроенная камера недоступна. Открываем системную камеру.','error');document.getElementById('inputCamera').click();return;}
    try{liveCameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});video.srcObject=liveCameraStream;modal.classList.remove('hidden');await video.play().catch(()=>{});}
    catch(e){showToast('Не удалось открыть камеру. Проверьте разрешение браузера.','error');document.getElementById('inputCamera').click();}
  }
  function closeLiveCamera(){if(liveCameraStream)liveCameraStream.getTracks().forEach(t=>t.stop());liveCameraStream=null;const v=document.getElementById('liveCameraVideo');if(v)v.srcObject=null;document.getElementById('liveCameraModal').classList.add('hidden');}
  async function captureLivePhoto(){const v=document.getElementById('liveCameraVideo');if(!liveCameraStream||!v.videoWidth){showToast('Камера ещё не готова','error');return;}const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0,c.width,c.height);c.toBlob(async blob=>{if(!blob){showToast('Не удалось сделать снимок','error');return;}await handleFiles([new File([blob],'camera-'+Date.now()+'.jpg',{type:'image/jpeg'})]);showToast('Фото добавлено. Можно снять следующий счётчик.');},'image/jpeg',.92);}

  function refreshPendingPhotoNames() {
    const meterType = document.getElementById('addMeterType').value;
    const month = document.getElementById('addMonth').value || localMonthStr();
    const aptPrefix=String(activeApartment()?.number||'apartment').replace(/[^a-z0-9_-]/gi,'_');
    state.pendingPhotos.forEach((p, idx) => {
      p.apartmentId=state.activeApartmentId;
      p.apartmentNumber=activeApartment()?.number||'';
      p.fileName = aptPrefix+'-'+Camera.buildFileName(month, meterType, idx);
    });
    renderPhotoPreviews();
  }

  function clearAddForm(keepDate = true) {
    state.editingId = null;
    state.dirtyAdd = false;
    state.pendingPhotos = state.pendingPhotos.filter(p => p && p.isPendingCapture);
    selectedOcrPhotoId = null;
    ocrBatchCompleted = false;
    document.getElementById('verifyValue').value = '';
    document.getElementById('oldFinalValue').value = '';
    document.getElementById('isMeterReplaced').checked = false;
    if (!keepDate) {
      document.getElementById('addDate').value = localDateStr();
      document.getElementById('addMonth').value = localMonthStr();
    }
    const box = document.getElementById('ocrStatusBox');
    box.classList.add('hidden');
    box.textContent = '';
    document.getElementById('btnCancelEdit').classList.add('hidden');
    updateDirtyBadges();
    renderPhotoPreviews();
    updateVerifyCalc();
  }

  async function startEditReading(readingId) {
    const r = state.readings.find((x) => x.id === readingId);
    if (!r) return;
    state.editingId = r.id;
    document.getElementById('addMeterType').value = r.meterType;
    document.getElementById('addDate').value = r.date || localDateStr();
    document.getElementById('addMonth').value = r.month || (r.date || '').slice(0, 7) || localMonthStr();
    document.getElementById('verifyValue').value = r.currentValue;
    document.getElementById('isMeterReplaced').checked = Boolean(r.isMeterReplaced);
    document.getElementById('oldFinalValue').value = r.oldFinalValue !== undefined && r.oldFinalValue !== null ? r.oldFinalValue : '';

    const ids = Array.isArray(r.photoIds) && r.photoIds.length ? r.photoIds : (r.photoId ? [r.photoId] : []);
    const loadedPhotos = [];
    for (const pid of ids) {
      try {
        const p = await Storage.getPhoto(pid);
        if (p && p.dataUrl) loadedPhotos.push({ ...p, duplicate: false });
      } catch (err) {}
    }
    state.pendingPhotos = loadedPhotos;
    renderPhotoPreviews();
    document.getElementById('btnCancelEdit').classList.remove('hidden');
    switchView('add');
    updateVerifyCalc();
    showToast('Режим редактирования записи');
  }

  async function recalculateMeterChain(meterType) {
    const all = await Storage.getAllReadings();
    const chain = all
      .filter((r) => r.apartmentId === state.activeApartmentId && r.meterType === meterType)
      .sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        const ca = a.createdAt || '';
        const cb = b.createdAt || '';
        if (ca !== cb) return ca < cb ? -1 : 1;
        return 0;
      });
    const meterConfig = meterOf(meterType);
    let prev = Number(meterConfig?.initialReading || 0);
    for (const r of chain) {
      const tariff = Calculations.getTariffForDate(meterType, r.date, state.meters, state.tariffHistory);
      const calc = Calculations.calculate(r.currentValue, prev, tariff, Boolean(r.isMeterReplaced));
      const changed =
        Number(r.previousValue) !== prev ||
        Number(r.consumption) !== calc.consumption ||
        Number(r.tariff) !== tariff ||
        Number(r.cost) !== calc.cost;
      if (changed) {
        r.previousValue = prev;
        r.consumption = calc.consumption;
        r.tariff = tariff;
        r.cost = calc.cost;
        await Storage.saveReading(r);
      }
      prev = Number(r.currentValue);
    }
  }

  async function saveConfirmedReading() {
    if (saving) return;

    const meterType = document.getElementById('addMeterType').value;
    const dateStr = document.getElementById('addDate').value;
    const month = document.getElementById('addMonth').value;
    const rawVal = document.getElementById('verifyValue').value;
    const curVal = rawVal === '' ? NaN : Number(rawVal);
    const isReplaced = document.getElementById('isMeterReplaced').checked;
    const oldFinalRaw = document.getElementById('oldFinalValue').value;
    const oldFinalValue = oldFinalRaw === '' ? null : Number(oldFinalRaw);

    const meterConfig = meterOf(meterType);
    const prev = Calculations.getPreviousReading(meterType, dateStr, state.readings, meterConfig, state.editingId);
    const tariff = Calculations.getTariffForDate(meterType, dateStr, state.meters, state.tariffHistory);
    const calc = Number.isNaN(curVal) ? { consumption: 0, cost: 0 } : Calculations.calculate(curVal, prev, tariff, isReplaced);

    const { errors } = Calculations.runChecks({
      meterType, month, dateStr, currentValue: curVal, prevValue: prev,
      consumption: calc.consumption, isReplaced, readings: state.readings,
      meterConfig, duplicatePhoto: false, editingId: state.editingId
    });
    if (errors.length > 0) {
      showToast(errors[0], 'error');
      return;
    }

    if (!isReplaced) {
      const dup = Calculations.findDuplicateForMonth(meterType, month, state.readings, state.editingId);
      if (dup) {
        showToast(`За месяц ${month} уже есть запись. Отредактируйте её.`, 'error');
        return;
      }
    }

    saving = true;
    const btn = document.getElementById('btnConfirmSave');
    btn.disabled = true;

    try {
      const previousReading = state.editingId ? state.readings.find((r) => r.id === state.editingId) : null;
      const previousPhotoIds = new Set(previousReading
        ? (Array.isArray(previousReading.photoIds) && previousReading.photoIds.length ? previousReading.photoIds : (previousReading.photoId ? [previousReading.photoId] : []))
        : []);
      const photosForReading = ocrBatchCompleted && selectedOcrPhotoId ? state.pendingPhotos.filter(p=>p.id===selectedOcrPhotoId) : state.pendingPhotos;
      const photoIds = [];
      for (const p of photosForReading) {
        p.apartmentId=state.activeApartmentId;p.apartmentNumber=activeApartment()?.number||'';
        const photoToSave = { ...p }; delete photoToSave.isPendingCapture;
        await Storage.savePhoto(photoToSave);
        if (p.isPendingCapture) {
          await Storage.deletePendingPhoto(p.id);
          state.pendingCaptureCount = Math.max(0, state.pendingCaptureCount - 1);
        }
        photoIds.push(p.id);
      }

      const reading = {
        id: state.editingId || `rec_${Date.now()}_${Camera.uuid().slice(0, 8)}`,
        apartmentId: state.activeApartmentId,
        apartmentNumber: activeApartment()?.number || '',
        date: dateStr,
        month,
        meterType,
        currentValue: curVal,
        previousValue: prev,
        consumption: calc.consumption,
        tariff,
        cost: calc.cost,
        isMeterReplaced: isReplaced,
        oldFinalValue: isReplaced ? oldFinalValue : null,
        photoId: photoIds[0] || null,
        photoIds,
        photoUrl: '',
        status: isReplaced ? 'Замена счётчика' : 'Подтверждено',
        syncStatus: 'Ожидает загрузки',
        createdAt: new Date().toISOString()
      };

      await Storage.saveReading(reading);
      for (const oldPhotoId of previousPhotoIds) {
        if (!photoIds.includes(oldPhotoId)) await Storage.deletePhoto(oldPhotoId);
      }
      const remainingPendingPhotos = ocrBatchCompleted && selectedOcrPhotoId ? state.pendingPhotos.filter(p=>p.id!==selectedOcrPhotoId) : [];
      const photosToSend = state.settings.aiConsent ? photosForReading : [];
      await Storage.addToQueue({
        id: `q_${reading.id}`,
        action: 'syncReading',
        payload: { reading, photos: photosToSend }
      });

      await recalculateMeterChain(meterType);
      clearAddForm(true);
      if (remainingPendingPhotos.length) {
        state.pendingPhotos=remainingPendingPhotos;
        const nextPhoto=remainingPendingPhotos[0];
        if(nextPhoto.meterType)document.getElementById('addMeterType').value=nextPhoto.meterType;
        if(nextPhoto.date)document.getElementById('addDate').value=nextPhoto.date;
        if(nextPhoto.month)document.getElementById('addMonth').value=nextPhoto.month;
        renderPhotoPreviews();
      }
      state.allReadings=await Storage.getAllReadings();state.readings=state.allReadings.filter(r=>r.apartmentId===state.activeApartmentId);
      renderDashboard();
      updateVerifyCalc();
      if (remainingPendingPhotos.length) { showToast('Показание сохранено. Осталось фото: '+remainingPendingPhotos.length+'. Выберите следующий тип счётчика.'); switchView('add', true); }
      else { showToast('Показание сохранено!'); switchView('dashboard', true); }
      Sync.processQueue(updateSyncBadge);
    } catch (err) {
      showToast('Не удалось сохранить: ' + ((err && err.message) || err), 'error');
    } finally {
      saving = false;
      btn.disabled = false;
    }
  }

  async function renderHistory() {
    const fMeter = document.getElementById('filterMeter').value;
    const fMonth = document.getElementById('filterMonth').value;
    const yearSel = document.getElementById('filterYear');
    const prevYear = yearSel.value || 'all';

    const years = [
      ...new Set(state.readings.map((r) => String(r.month || '').slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))
    ].sort();
    yearSel.innerHTML = '<option value="all">Все годы</option>';
    years.forEach((y) => {
      const opt = document.createElement('option');
      opt.value = y; opt.textContent = y;
      yearSel.appendChild(opt);
    });
    yearSel.value = years.includes(prevYear) ? prevYear : 'all';
    const fYear = yearSel.value;

    const search = (document.getElementById('historySearch')?.value || '').trim().toLocaleLowerCase('ru');
    const list = state.readings.filter((r) => {
      if (fMeter !== 'all' && r.meterType !== fMeter) return false;
      if (fMonth && r.month !== fMonth) return false;
      if (fYear !== 'all' && !String(r.month || '').startsWith(fYear)) return false;
      if (search) {
        const m = meterOf(r.meterType);
        const haystack = [m.name, r.date, r.month, r.currentValue, r.previousValue, r.consumption, r.cost, r.tariff].join(' ').toLocaleLowerCase('ru');
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    const container = document.getElementById('historyList');
    container.innerHTML = '';

    if (list.length === 0) {
      container.innerHTML = `<div class="card history-empty">${search || fMeter !== 'all' || fMonth || fYear !== 'all' ? 'По заданным фильтрам ничего не найдено.' : 'Записей пока нет.'}</div>`;
      return;
    }

    const currency = esc(state.settings.currency || '₴');

    for (const r of list) {
      const m = meterOf(r.meterType);
      const photoIds = Array.isArray(r.photoIds) && r.photoIds.length ? r.photoIds : (r.photoId ? [r.photoId] : []);
      const div = document.createElement('div');
      div.className = `history-item${r.isMeterReplaced ? ' replacement' : ''}`;
      div.innerHTML = `
        <div class="history-top">
          <span>${METER_ICONS[r.meterType] || ''} ${esc(m.name)} — ${esc(r.month)}${r.isMeterReplaced ? ' 🔄' : ''}</span>
          <span class="status-pill${r.isMeterReplaced ? ' warn' : ''}">${r.isMeterReplaced ? 'Замена счётчика' : esc(r.syncStatus || 'Локально')}</span>
        </div>
        <div class="history-details">
          <div>Дата: ${esc(r.date)}</div>
          <div>Показание: <strong>${esc(formatReadingValue(r.currentValue))}</strong> (пред: ${esc(formatReadingValue(r.previousValue))})${r.isMeterReplaced && r.oldFinalValue !== null && r.oldFinalValue !== undefined ? ` · старый: ${esc(formatReadingValue(r.oldFinalValue))}` : ''}</div>
          <div>Расход: ${numOr0(r.consumption).toFixed(3)} ${esc(m.unit)} | Тариф: ${esc(r.tariff)}</div>
          <div>Стоимость: <strong>${numOr0(r.cost).toFixed(2)} ${currency}</strong></div>
        </div>
        <div class="history-actions">
          ${photoIds.length ? `<button class="btn btn-secondary btn-sm" data-photo="${esc(r.id)}">Фото${photoIds.length > 1 ? ` (${photoIds.length})` : ''}</button>` : ''}
          <button class="btn btn-secondary btn-sm" data-edit="${esc(r.id)}">Редактировать</button>
          <button class="btn btn-danger btn-sm" data-del="${esc(r.id)}">Удалить</button>
        </div>
      `;
      container.appendChild(div);
    }

    container.querySelectorAll('[data-photo]').forEach((btn) => {
      btn.onclick = async () => {
        const reading = state.readings.find((r) => r.id === btn.dataset.photo);
        if (!reading) return;
        const ids = Array.isArray(reading.photoIds) && reading.photoIds.length ? reading.photoIds : (reading.photoId ? [reading.photoId] : []);
        await openPhotoModal(ids);
      };
    });

    container.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.onclick = () => startEditReading(btn.dataset.edit);
    });

    container.querySelectorAll('[data-del]').forEach((btn) => {
      btn.onclick = async () => {
        if (!confirm('Удалить эту запись? Связанные фото также будут удалены, а задача удаления уйдёт в очередь Google Sheets.')) return;
        const reading = state.readings.find((r) => r.id === btn.dataset.del);
        if (!reading) return;
        try {
          await Storage.deleteReadingCascade(reading);
          await recalculateMeterChain(reading.meterType);
          state.allReadings=await Storage.getAllReadings();state.readings=state.allReadings.filter(r=>r.apartmentId===state.activeApartmentId);
          renderHistory();
          renderDashboard();
          Sync.processQueue(updateSyncBadge);
          showToast('Запись удалена');
        } catch (err) {
          showToast('Не удалось удалить запись', 'error');
        }
      };
    });
  }

  async function openPhotoModal(photoIds) {
    const photos = [];
    for (const pid of photoIds) {
      try {
        const p = await Storage.getPhoto(pid);
        if (p && p.dataUrl) photos.push(p);
      } catch (err) {}
    }
    if (photos.length === 0) {
      showToast('Фото не найдено', 'error');
      return;
    }
    modalPhotos = photos;
    modalIndex = 0;
    modalIsPending = false;
    resetModalZoom();
    renderPhotoModal();
    document.getElementById('photoModal').classList.remove('hidden');
  }

  function applyModalTransform() {
    const img = document.getElementById('modalImage');
    const level = document.getElementById('modalZoomLevel');
    if (img) img.style.transform = `translate(${modalPanX}px, ${modalPanY}px) scale(${modalZoom}) rotate(${modalRot}deg)`;
    if (level) level.textContent = `${Math.round(modalZoom * 100)}%`;
  }

  function resetModalZoom() { modalZoom = 1; modalPanX = 0; modalPanY = 0; modalRot = 0; applyModalTransform(); }
  function setModalZoom(nextZoom) { modalZoom = Math.min(5, Math.max(1, nextZoom)); if (modalZoom === 1) { modalPanX = 0; modalPanY = 0; } applyModalTransform(); }

  function renderPhotoModal() {
    const p = modalPhotos[modalIndex];
    if (!p) return;
    const modalImage = document.getElementById('modalImage');
    modalImage.onload = () => { if (repaintModalCrop) repaintModalCrop(); };
    modalImage.src = p.dataUrl;
    const cropPreview = document.getElementById('modalOcrPreview');
    const cropPreviewImage = document.getElementById('modalOcrPreviewImage');
    if (p.ocrDataUrl) {
      cropPreviewImage.src = p.ocrDataUrl;
      cropPreview.classList.remove('hidden');
    } else {
      cropPreviewImage.removeAttribute('src');
      cropPreview.classList.add('hidden');
    }
    cropMode = false; modalCropRect = null;
    document.getElementById('cropSelection').classList.add('hidden');
    document.getElementById('btnModalSelectCrop').classList.remove('btn-success');
    document.getElementById('btnModalSelectCrop').textContent = '▣ Цифры';
    document.getElementById('btnModalApplyCrop').disabled = true;
    const caption = document.getElementById('modalCaption');
    caption.textContent = modalPhotos.length > 1 ? `${modalIndex + 1} из ${modalPhotos.length} · ${p.fileName || ''}` : (p.fileName || '');
    const multi = modalPhotos.length > 1;
    document.getElementById('btnModalPrev').classList.toggle('hidden', !multi);
    document.getElementById('btnModalNext').classList.toggle('hidden', !multi);
    applyModalTransform();
  }

  function stepPhotoModal(delta) {
    if (modalPhotos.length <= 1) return;
    modalIndex = (modalIndex + delta + modalPhotos.length) % modalPhotos.length;
    resetModalZoom();
    renderPhotoModal();
  }

  function closePhotoModal() {
    document.getElementById('photoModal').classList.add('hidden');
    document.getElementById('modalImage').removeAttribute('src');
    modalPhotos = []; modalIndex = 0; modalIsPending = false;
    cropMode = false; modalCropRect = null; cropPointerStart = null; repaintModalCrop = null;
    resetModalZoom();
  }

  function bindModalZoomGestures() {
    const wrap = document.getElementById('modalImgWrap');
    if (!wrap) return;
    let pointers = new Map();
    let lastPan = null;
    let lastPinchDist = null;
    let lastTapTime = 0;
    const dist = (p1, p2) => Math.hypot(p1.clientX - p2.clientX, p1.clientY - p2.clientY);

    wrap.addEventListener('pointerdown', (e) => {
      if (cropMode) return;
      wrap.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, e);
      if (pointers.size === 1) {
        const now = Date.now();
        if (now - lastTapTime < 300) { setModalZoom(modalZoom > 1.2 ? 1 : 2.5); lastTapTime = 0; }
        else { lastTapTime = now; }
        lastPan = { x: e.clientX, y: e.clientY };
      } else if (pointers.size === 2) {
        const pts = Array.from(pointers.values());
        lastPinchDist = dist(pts[0], pts[1]);
        lastPan = null;
      }
    });

    wrap.addEventListener('pointermove', (e) => {
      if (cropMode) return;
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, e);
      if (pointers.size === 1 && lastPan && modalZoom > 1) {
        modalPanX += e.clientX - lastPan.x;
        modalPanY += e.clientY - lastPan.y;
        lastPan = { x: e.clientX, y: e.clientY };
        applyModalTransform();
      } else if (pointers.size === 2 && lastPinchDist) {
        const pts = Array.from(pointers.values());
        const d = dist(pts[0], pts[1]);
        if (lastPinchDist > 0) setModalZoom(modalZoom * (d / lastPinchDist));
        lastPinchDist = d;
      }
    });

    const endPtr = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) lastPinchDist = null;
      if (pointers.size === 1) {
        const rem = Array.from(pointers.values())[0];
        lastPan = { x: rem.clientX, y: rem.clientY };
      } else lastPan = null;
    };
    wrap.addEventListener('pointerup', endPtr);
    wrap.addEventListener('pointercancel', endPtr);
    wrap.addEventListener('wheel', (e) => { if (cropMode) return; e.preventDefault(); setModalZoom(modalZoom + (e.deltaY < 0 ? 0.25 : -0.25)); }, { passive: false });

    const img = document.getElementById('modalImage'), selection = document.getElementById('cropSelection');
    const cropHandles = ['nw','n','ne','e','se','s','sw','w'];
    selection.innerHTML = cropHandles.map((h) => `<span class="crop-handle ${h}" data-crop-handle="${h}" aria-hidden="true"></span>`).join('');
    const getPoint = (e) => { const r=img.getBoundingClientRect(); return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))}; };
    const paint = () => {
      if (!modalCropRect || !img.naturalWidth) { selection.classList.add('hidden'); return; }
      const r=img.getBoundingClientRect(), w=wrap.getBoundingClientRect();
      selection.style.left=`${r.left-w.left+modalCropRect.x*r.width}px`; selection.style.top=`${r.top-w.top+modalCropRect.y*r.height}px`;
      selection.style.width=`${modalCropRect.w*r.width}px`; selection.style.height=`${modalCropRect.h*r.height}px`;
      selection.classList.remove('hidden'); document.getElementById('btnModalApplyCrop').disabled=modalCropRect.w<.015||modalCropRect.h<.015;
    };
    repaintModalCrop = paint;
    let cropGesture = null;
    wrap.addEventListener('pointerdown', (e) => {
      if(!cropMode)return;
      const handle=e.target.closest ? e.target.closest('[data-crop-handle]') : null;
      const inside=e.target===selection || (e.target.closest && e.target.closest('#cropSelection'));
      if(e.target!==img && !handle && !inside)return;
      e.preventDefault(); wrap.setPointerCapture(e.pointerId);
      const p=getPoint(e);
      if(handle && modalCropRect) {
        cropGesture={kind:'resize',handle:handle.dataset.cropHandle,start:p,rect:{...modalCropRect}};
      } else if(inside && modalCropRect) {
        cropGesture={kind:'move',start:p,rect:{...modalCropRect}};
      } else {
        cropPointerStart=p; modalCropRect={x:p.x,y:p.y,w:0,h:0};
        cropGesture={kind:'draw',start:p,rect:{...modalCropRect}};
      }
      paint();
    });
    wrap.addEventListener('pointermove', (e) => {
      if(!cropMode||!cropGesture)return;
      const p=getPoint(e),g=cropGesture,dx=p.x-g.start.x,dy=p.y-g.start.y,r=g.rect;
      if(g.kind==='draw') {
        const x=Math.min(g.start.x,p.x),y=Math.min(g.start.y,p.y);
        modalCropRect={x,y,w:Math.abs(dx),h:Math.abs(dy)};
      } else if(g.kind==='move') {
        const x=Math.max(0,Math.min(1-r.w,r.x+dx)),y=Math.max(0,Math.min(1-r.h,r.y+dy));
        modalCropRect={...r,x,y};
      } else {
        let left=r.x,top=r.y,right=r.x+r.w,bottom=r.y+r.h;
        if(g.handle.includes('w'))left=Math.max(0,Math.min(right-.02,r.x+dx));
        if(g.handle.includes('e'))right=Math.min(1,Math.max(left+.02,r.x+r.w+dx));
        if(g.handle.includes('n'))top=Math.max(0,Math.min(bottom-.02,r.y+dy));
        if(g.handle.includes('s'))bottom=Math.min(1,Math.max(top+.02,r.y+r.h+dy));
        modalCropRect={x:left,y:top,w:right-left,h:bottom-top};
      }
      paint();
    });
    const endCrop=()=>{cropPointerStart=null;cropGesture=null;};
    wrap.addEventListener('pointerup',endCrop); wrap.addEventListener('pointercancel',endCrop); window.addEventListener('resize',paint);
  }

  function renderStats() {
    const key = document.getElementById('statsMeter').value;
    const months = Number(document.getElementById('statsPeriod').value) || 12;
    const series = Statistics.buildMonthlySeries(state.readings, key, months);
    const colors = { gas: '#f0883e', electricity: '#e3b341', water: '#58a6ff', cost: '#3fb950' };
    const currency = state.settings.currency || '₴';
    const unit = key === 'cost' ? currency : meterOf(key).unit;

    Statistics.drawBarChart(document.getElementById('statsChart'), series.labels, series.values, unit, colors[key] || '#58a6ff');

    const vals = series.values;
    const n = vals.length;
    const cur = n >= 1 ? numOr0(vals[n - 1]) : 0;
    const prev = n >= 2 ? numOr0(vals[n - 2]) : 0;
    const total = vals.reduce((a, b) => a + numOr0(b), 0);
    const lastLabel = series.labels[n - 1] || '—';
    const prevLabel = n >= 2 ? series.labels[n - 2] : '—';
    const pctText = (n >= 2 && prev > 0) ? ` (${cur - prev >= 0 ? '+' : ''}${(((cur - prev) / prev) * 100).toFixed(1)}%)` : '';

    document.getElementById('statsComparisonBody').innerHTML = n === 0
      ? '<div><span>Показаний за выбранный период пока нет.</span></div>'
      : `
      <div><span>Последний месяц (${esc(lastLabel)}):</span> <strong>${cur.toFixed(2)} ${esc(unit)}</strong></div>
      <div><span>Предыдущий месяц (${esc(prevLabel)}):</span> <strong>${prev.toFixed(2)} ${esc(unit)}</strong></div>
      <div><span>Разница:</span> <strong>${(cur - prev).toFixed(2)} ${esc(unit)}${pctText}</strong></div>
      <div><span>Сумма за период (${months} мес):</span> <strong>${total.toFixed(2)} ${esc(unit)}</strong></div>
      <div><span>Среднее в месяц (${n} заполн.):</span> <strong>${(total / n).toFixed(2)} ${esc(unit)}</strong></div>
    `;
  }

  function renderSettings() {
    const wrap = document.getElementById('meterSettingsContainer');
    wrap.innerHTML = '';
    const currency = esc(state.settings.currency || '₴');
    activeMeterTypes().forEach((type) => {
      const m = meterOf(type);
      const div = document.createElement('div');
      div.className = 'card';
      div.style.marginBottom = '10px';
      div.innerHTML = `
        <strong>${METER_ICONS[type]} ${esc(m.name)} (${esc(m.unit)})</strong>
        <div class="form-row" style="margin-top:8px;">
          <div class="form-group">
            <label>Тариф (${currency})</label>
            <input type="number" step="0.01" min="0" class="input" data-m="${type}" data-f="tariff" value="${esc(m.tariff)}" />
          </div>
          <div class="form-group">
            <label>Серийный номер</label>
            <input type="text" class="input" data-m="${type}" data-f="serial" value="${esc(m.serial || '')}" />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Нач. показание</label>
            <input type="number" step="0.001" min="0" class="input" data-m="${type}" data-f="initialReading" value="${esc(m.initialReading)}" />
          </div>
          <div class="form-group">
            <label>Порог расхода</label>
            <input type="number" step="0.001" min="0" class="input" data-m="${type}" data-f="avgMonthlyLimit" value="${esc(m.avgMonthlyLimit)}" />
          </div>
        </div>
      `;
      wrap.appendChild(div);
    });

    document.getElementById('gasUrl').value = state.settings.gasUrl || '';
    document.getElementById('apiToken').value = state.settings.apiToken || '';
    document.getElementById('aiConsent').checked = Boolean(state.settings.aiConsent);
    document.getElementById('currencyLabel').value = state.settings.currency || '₴';
    const thDate = document.getElementById('thStartDate');
    if (thDate && !thDate.value) thDate.value = localDateStr();
    renderTariffHistory();
    state.dirtySettings = false;
    updateDirtyBadges();
  }

  function renderTariffHistory() {
    const listEl = document.getElementById('tariffHistoryList');
    if (!listEl) return;
    const items = (state.tariffHistory || []).filter(x=>activeMeterTypes().includes(x.meterType)).slice().sort((a, b) => (a.startDate < b.startDate ? 1 : -1));
    if (!items.length) {
      listEl.innerHTML = '<div style="font-size:0.75rem;color:var(--muted);">История тарифов пока пуста.</div>';
      return;
    }
    const currency = esc(state.settings.currency || '₴');
    listEl.innerHTML = '';
    items.forEach((item, idx) => {
      const m = meterOf(item.meterType);
      const row = document.createElement('div');
      row.className = 'tariff-row';
      row.innerHTML = `
        <span>${METER_ICONS[item.meterType] || ''} <strong>${esc(m.name)}</strong> · с ${esc(item.startDate)} · ${esc(item.tariff)} ${currency}</span>
        <button class="btn btn-danger btn-sm" style="flex:0 0 auto;" data-th-del="${idx}">×</button>
      `;
      row.querySelector('[data-th-del]').onclick = async () => {
        if (!confirm(`Удалить исторический тариф (${m.name}, с ${item.startDate}: ${item.tariff}) и пересчитать связанные записи?`)) return;
        const realIdx = state.tariffHistory.indexOf(item);
        if (realIdx >= 0) {
          state.tariffHistory.splice(realIdx, 1);
          await persistActiveApartment();
          await recalculateMeterChain(item.meterType);
          state.allReadings=await Storage.getAllReadings();state.readings=state.allReadings.filter(r=>r.apartmentId===state.activeApartmentId);
          renderTariffHistory();
          renderDashboard();
          updateVerifyCalc();
          showToast('Тариф удалён, история пересчитана');
        }
      };
      listEl.appendChild(row);
    });
  }

  async function addTariffHistoryFromUI() {
    const meterType = document.getElementById('thMeter').value;
    const startDate = document.getElementById('thStartDate').value;
    const tariffVal = Number(document.getElementById('thTariff').value);
    if (!startDate) { showToast('Укажите дату начала действия тарифа', 'error'); return; }
    if (!Number.isFinite(tariffVal) || tariffVal < 0 || document.getElementById('thTariff').value.trim() === '') {
      showToast('Введите корректный тариф', 'error'); return;
    }
    if (!Array.isArray(state.tariffHistory)) state.tariffHistory = [];
    state.tariffHistory.push({ meterType, tariff: tariffVal, startDate, endDate: '' });
    await persistActiveApartment();
    await recalculateMeterChain(meterType);
    state.readings = (await Storage.getAllReadings()).filter(r=>r.apartmentId===state.activeApartmentId);
    document.getElementById('thTariff').value = '';
    renderTariffHistory();
    renderDashboard();
    updateVerifyCalc();
    showToast('Тариф добавлен, связанные записи пересчитаны');
  }

  async function copyReadingsSummary() {
    const currentMonth = localMonthStr();
    const lines = [];
    activeMeterTypes().forEach((type) => {
      const m = meterOf(type);
      const last = state.readings.filter((r) => r.meterType === type)[0];
      if (last) lines.push(`${m.name}: ${formatReadingValue(last.currentValue)} ${m.unit}`);
    });
    if (!lines.length) { showToast('Нет показаний для копирования', 'error'); return; }
    const text = `Показания (${currentMonth}):\n` + lines.join('\n');
    try { await navigator.clipboard.writeText(text); showToast('Показания скопированы в буфер обмена'); }
    catch (err) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      showToast('Показания скопированы');
    }
  }

  async function autosaveConnectionSettings() {
    const typedUrl = document.getElementById('gasUrl').value.trim();
    const urlOk = !typedUrl || (/^https:\/\//i.test(typedUrl) && !isDevUrl(typedUrl) && !isEchoUrl(typedUrl));
    const next = {
      ...state.settings,
      gasUrl: urlOk ? typedUrl : (state.settings.gasUrl || ''),
      apiToken: document.getElementById('apiToken').value.trim(),
      aiConsent: document.getElementById('aiConsent').checked,
      currency: document.getElementById('currencyLabel').value.trim() || '₴'
    };
    const changed = JSON.stringify(next) !== JSON.stringify(state.settings);
    state.settings = next;
    try {
      await Storage.saveSettings(next);
      if (changed && urlOk) showToast('Настройки сохранены');
      renderDashboard();
    } catch (err) {}
  }

  async function saveSettingsFromUI() {
    const fieldInputs = Array.from(document.querySelectorAll('[data-m][data-f]'));
    for (const input of fieldInputs.filter((i) => i.type === 'number')) {
      const val = Number(input.value);
      if (String(input.value).trim() === '' || !Number.isFinite(val) || val < 0) {
        showToast('Проверьте числовые поля: нужны неотрицательные значения', 'error');
        input.focus(); return;
      }
    }

    const newSettings = {
      gasUrl: document.getElementById('gasUrl').value.trim(),
      apiToken: document.getElementById('apiToken').value.trim(),
      aiConsent: document.getElementById('aiConsent').checked,
      currency: document.getElementById('currencyLabel').value.trim() || '₴'
    };
    if (newSettings.gasUrl && !/^https:\/\//i.test(newSettings.gasUrl)) { showToast('Web App URL должен начинаться с https://', 'error'); return; }
    if (newSettings.gasUrl && isDevUrl(newSettings.gasUrl)) { showToast('Нужен URL развёртывания /exec', 'error'); return; }
    if (newSettings.gasUrl && isEchoUrl(newSettings.gasUrl)) { showToast('Нужен URL веб-приложения из Apps Script', 'error'); return; }

    const todayStr = localDateStr();
    const updatedTariffHistory = Array.isArray(state.tariffHistory) ? [...state.tariffHistory] : [];
    const changedTypes = new Set();
    fieldInputs.forEach((input) => {
      const type = input.dataset.m;
      const field = input.dataset.f;
      if (!state.meters[type]) state.meters[type] = { ...Storage.DEFAULT_METERS[type] };
      const newVal = input.type === 'number' ? Number(input.value) : input.value.trim();
      if (field === 'tariff' && Number(state.meters[type].tariff) !== newVal) {
        updatedTariffHistory.push({ meterType: type, tariff: newVal, startDate: todayStr, endDate: '' });
        changedTypes.add(type);
      }
      state.meters[type][field] = newVal;
    });
    state.tariffHistory = updatedTariffHistory;
    state.settings = newSettings;

    await persistActiveApartment();
    await Storage.saveSettings(state.settings);
    for (const t of changedTypes) await recalculateMeterChain(t);
    state.allReadings=await Storage.getAllReadings();state.readings=state.allReadings.filter(r=>r.apartmentId===state.activeApartmentId);
    state.dirtySettings = false;
    renderSettings();
    renderDashboard();
    updateVerifyCalc();
    showToast('Настройки сохранены');
    Sync.processQueue(updateSyncBadge);
  }

  function downloadFile(content, fileName, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fileName; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
  }

  async function forceSync() {
    if (!state.settings.gasUrl) { showToast('Сначала укажите Web App URL и сохраните настройки', 'error'); return; }
    const res = await Sync.processQueue(updateSyncBadge);
    state.allReadings=await Storage.getAllReadings();state.readings=state.allReadings.filter(r=>r.apartmentId===state.activeApartmentId);
    if (document.getElementById('view-history').classList.contains('active')) renderHistory();
    if (res.status === 'online') showToast(res.synced ? `Синхронизировано записей: ${res.synced}` : 'Все данные уже синхронизированы');
    else if (res.status === 'offline') showToast('Нет подключения к интернету', 'error');
    else if (res.status === 'error') showToast('Ошибка синхронизации: ' + (res.error || 'неизвестная ошибка'), 'error');
  }

  async function resendAllReadings() {
    if (!state.settings.gasUrl || isEchoUrl(state.settings.gasUrl) || isDevUrl(state.settings.gasUrl)) {
      showToast('Сначала укажите рабочий Web App URL (/exec)', 'error'); return;
    }
    const readings = await Storage.getAllReadings();
    if (!readings.length) { showToast('Записей для отправки нет', 'error'); return; }
    if (!confirm(`Отправить в Google Таблицу все записи (${readings.length})? Дубли не создаются.`)) return;

    const photos = await Storage.getAllPhotos();
    const photoById = new Map(photos.map((p) => [p.id, p]));
    for (const r of readings) {
      const ids = Array.isArray(r.photoIds) && r.photoIds.length ? r.photoIds : (r.photoId ? [r.photoId] : []);
      const photosPayload = state.settings.aiConsent ? ids.map((id) => photoById.get(id)).filter(Boolean) : [];
      await Storage.addToQueue({ id: `q_${r.id}`, action: 'syncReading', payload: { reading: r, photos: photosPayload } });
    }
    const res = await Sync.processQueue(updateSyncBadge);
    state.allReadings=await Storage.getAllReadings();state.readings=state.allReadings.filter(r=>r.apartmentId===state.activeApartmentId);
    if (res.status === 'online') showToast(`Отправлено в таблицу: ${res.synced || 0}`);
    else showToast('Часть записей осталась в очереди', 'error');
  }

  function isDevUrl(url) { return /\/dev\/?$/i.test(String(url || '').split('?')[0].split('#')[0]); }
  function isEchoUrl(url) { return /^https:\/\/script\.googleusercontent\.com\//i.test(String(url || '').trim()); }

  async function testConnection() {
    const status = document.getElementById('connectionStatus');
    const url = document.getElementById('gasUrl').value.trim();
    const token = document.getElementById('apiToken').value.trim();
    status.classList.remove('hidden');
    status.textContent = 'Проверка подключения…';
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'ping', token })
      });
      const data = JSON.parse(await res.text());
      status.textContent = data.ok ? '✅ Подключение работает!' : '⚠️ Ошибка: ' + (data.error || 'неизвестная');
    } catch (err) {
      status.textContent = '❌ Не удалось связаться с сервером.';
    }
  }

  function bindEvents() {
    const fsBtn = document.getElementById('btnFullscreen');
    if (fsBtn) {
      const updateFsIcon = () => {
        const isFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
        fsBtn.textContent = isFs ? '🗗' : '⛶';
      };
      fsBtn.onclick = async () => {
        try {
          if (document.fullscreenElement || document.webkitFullscreenElement) {
            if (document.exitFullscreen) await document.exitFullscreen();
            else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
          } else {
            const el = document.documentElement;
            if (el.requestFullscreen) await el.requestFullscreen();
            else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
          }
        } catch (err) {}
      };
      document.addEventListener('fullscreenchange', updateFsIcon);
      document.addEventListener('webkitfullscreenchange', updateFsIcon);
      updateFsIcon();
    }

    document.querySelectorAll('.nav-btn').forEach((btn) => { btn.onclick = () => switchView(btn.dataset.view); });
    document.getElementById('activeApartmentSelect').onchange=(e)=>switchApartment(e.target.value);
    document.getElementById('btnStartApartmentWizard').onclick=startApartmentWizard;
    document.getElementById('btnChooseBackupFolder').onclick=chooseBackupFolder;
    document.getElementById('btnSaveBackupFolder').onclick=saveBackupToFolder;
    document.getElementById('btnQuickAdd').onclick = () => switchView('add');
    document.getElementById('btnOpenPendingCaptures').onclick = async () => {
      const allPending = await Storage.getPendingPhotos();
      state.pendingPhotos = allPending.filter(p => p.apartmentId === state.activeApartmentId).map(p => ({ ...p, isPendingCapture: true, duplicate: Boolean(p.duplicate) }));
      state.pendingCaptureCount = allPending.filter(p => p.apartmentId === state.activeApartmentId).length;
      if (state.pendingPhotos.length) {
        const first = state.pendingPhotos[0];
        document.getElementById('addMeterType').value = first.meterType || 'electricity';
        document.getElementById('addDate').value = first.date || localDateStr();
        document.getElementById('addMonth').value = first.month || (first.date || localDateStr()).slice(0,7);
      }
      renderPhotoPreviews(); switchView('add', true);
      showToast('Фотографии восстановлены из локальной очереди');
    };
    document.getElementById('btnSmartCapture').onclick = () => { smartCapturePending=false; clearAddForm(true); switchView('add'); openLiveCamera(); };
    document.getElementById('btnOpenLiveCamera').onclick = openLiveCamera;
    document.getElementById('btnCloseLiveCamera').onclick = closeLiveCamera;
    document.getElementById('btnFinishLiveCamera').onclick = closeLiveCamera;
    document.getElementById('btnCaptureLivePhoto').onclick = captureLivePhoto;
    document.getElementById('btnCopyReadings').onclick = copyReadingsSummary;

    document.getElementById('inputCamera').onchange = (e) => { if(e.target.files&&e.target.files.length)handleFiles(e.target.files);else smartCapturePending=false; e.target.value = ''; };
    document.getElementById('inputGallery').onchange = (e) => { handleFiles(e.target.files); e.target.value = ''; };

    document.getElementById('addMeterType').onchange = () => { selectedOcrPhotoId=null; ocrBatchCompleted=false; const box=document.getElementById('ocrStatusBox');box.classList.add('hidden');box.textContent='';refreshPendingPhotoNames();updateVerifyCalc(); };
    document.getElementById('addDate').onchange = () => {
      const d = document.getElementById('addDate').value;
      if (d) document.getElementById('addMonth').value = d.slice(0, 7);
      selectedOcrPhotoId=null; ocrBatchCompleted=false; const box=document.getElementById('ocrStatusBox');box.classList.add('hidden');box.textContent='';
      updateVerifyCalc();
    };
    document.getElementById('addMonth').onchange = () => {
      selectedOcrPhotoId=null; ocrBatchCompleted=false; const ocrBox=document.getElementById('ocrStatusBox');ocrBox.classList.add('hidden');ocrBox.textContent='';
      const month = document.getElementById('addMonth').value;
      const dateInput = document.getElementById('addDate');
      if (/^\d{4}-\d{2}$/.test(month) && (!dateInput.value || dateInput.value.slice(0, 7) !== month)) {
        const day = dateInput.value ? Number(dateInput.value.slice(8, 10)) : 1;
        const [year, mon] = month.split('-').map(Number);
        const lastDay = new Date(year, mon, 0).getDate();
        dateInput.value = `${month}-${String(Math.min(Math.max(day, 1), lastDay)).padStart(2, '0')}`;
      }
      refreshPendingPhotoNames(); updateVerifyCalc();
    };
    document.getElementById('verifyValue').oninput = () => { state.dirtyAdd = true; updateDirtyBadges(); updateVerifyCalc(); };
    document.getElementById('isMeterReplaced').onchange = updateVerifyCalc;
    document.getElementById('btnRunOcr').onclick = runOcr;
    document.getElementById('btnConfirmSave').onclick = saveConfirmedReading;
    document.getElementById('btnCancelEdit').onclick = () => { clearAddForm(true); switchView('history', true); };
    document.getElementById('btnClearForm').onclick = () => { clearAddForm(true); showToast('Форма очищена'); };

    document.getElementById('filterMeter').onchange = renderHistory;
    document.getElementById('filterMonth').onchange = renderHistory;
    document.getElementById('filterYear').onchange = renderHistory;
    document.getElementById('historySearch').oninput = renderHistory;
    document.getElementById('btnResetFilters').onclick = () => {
      document.getElementById('filterMeter').value = 'all';
      document.getElementById('filterMonth').value = '';
      document.getElementById('filterYear').value = 'all';
      document.getElementById('historySearch').value = '';
      renderHistory();
    };

    document.getElementById('statsMeter').onchange = renderStats;
    document.getElementById('statsPeriod').onchange = renderStats;

    document.getElementById('btnSaveSettings').onclick = saveSettingsFromUI;
    document.getElementById('btnAddTariffHistory').onclick = addTariffHistoryFromUI;
    document.getElementById('meterSettingsContainer').addEventListener('input', () => { state.dirtySettings = true; updateDirtyBadges(); });
    document.getElementById('btnForceSync').onclick = forceSync;
    document.getElementById('btnTestConnection').onclick = testConnection;
    document.getElementById('btnResendAll').onclick = resendAllReadings;

    ['gasUrl', 'apiToken', 'aiConsent', 'currencyLabel'].forEach((id) => {
      document.getElementById(id).onchange = autosaveConnectionSettings;
    });

    document.getElementById('btnCloseModal').onclick = closePhotoModal;
    document.getElementById('btnModalPrev').onclick = () => stepPhotoModal(-1);
    document.getElementById('btnModalNext').onclick = () => stepPhotoModal(1);
    document.getElementById('btnZoomIn').onclick = () => setModalZoom(modalZoom + 0.5);
    document.getElementById('btnZoomOut').onclick = () => setModalZoom(modalZoom - 0.5);
    document.getElementById('btnZoomReset').onclick = resetModalZoom;
    document.getElementById('btnModalSelectCrop').onclick = () => {
      cropMode=!cropMode; cropPointerStart=null; modalCropRect=null;
      const b=document.getElementById('btnModalSelectCrop'); b.classList.toggle('btn-success',cropMode); b.textContent=cropMode?'Выделите цифры':'▣ Цифры';
      document.getElementById('modalImgWrap').style.cursor=cropMode?'crosshair':'';
      document.getElementById('cropSelection').classList.add('hidden');
      document.getElementById('btnModalApplyCrop').disabled=true;
      // Keep the current zoom, pan and rotation: the user has already positioned the digits.
      if(repaintModalCrop) requestAnimationFrame(repaintModalCrop);
    };
    document.getElementById('btnModalResetCrop').onclick = async () => {
      const p=modalPhotos[modalIndex];
      if(p) {
        delete p.ocrDataUrl;
        if(!modalIsPending) {
          try { await Storage.savePhoto(p); }
          catch(err) { showToast('Не удалось сохранить сброс фрагмента','error'); return; }
        }
      }
      modalCropRect=null; cropMode=false;
      document.getElementById('cropSelection').classList.add('hidden');document.getElementById('btnModalApplyCrop').disabled=true;
      document.getElementById('btnModalSelectCrop').classList.remove('btn-success');document.getElementById('btnModalSelectCrop').textContent='▣ Цифры';document.getElementById('modalImgWrap').style.cursor='';
      if(modalIsPending){state.dirtyAdd=true;updateDirtyBadges();renderPhotoPreviews();}
      renderPhotoModal();
      showToast('Для OCR будет использовано всё фото');
    };
    document.getElementById('btnModalApplyCrop').onclick = async () => {
      const p=modalPhotos[modalIndex],img=document.getElementById('modalImage'); if(!p||!img.naturalWidth||!modalCropRect||modalCropRect.w<.015||modalCropRect.h<.015)return;
      try {
        const sx=Math.round(modalCropRect.x*img.naturalWidth),sy=Math.round(modalCropRect.y*img.naturalHeight),sw=Math.max(1,Math.round(modalCropRect.w*img.naturalWidth)),sh=Math.max(1,Math.round(modalCropRect.h*img.naturalHeight));
        const c=document.createElement('canvas');c.width=Math.min(sw,1600);c.height=Math.max(1,Math.round(sh*c.width/sw));
        c.getContext('2d').drawImage(img,sx,sy,Math.min(sw,img.naturalWidth-sx),Math.min(sh,img.naturalHeight-sy),0,0,c.width,c.height);
        p.ocrDataUrl=c.toDataURL('image/jpeg',.92);selectedOcrPhotoId=null;ocrBatchCompleted=false;
        cropMode=false;document.getElementById('cropSelection').classList.add('hidden');document.getElementById('btnModalSelectCrop').classList.remove('btn-success');document.getElementById('btnModalSelectCrop').textContent='▣ Цифры';document.getElementById('modalImgWrap').style.cursor='';
        if(modalIsPending){if(p.isPendingCapture)await Storage.savePendingPhoto(p);state.dirtyAdd=true;updateDirtyBadges();renderPhotoPreviews();}
        else { await Storage.savePhoto(p); }
        closePhotoModal();
        showToast('Фрагмент сохранён для OCR. Оригинал фото не изменён.');
      } catch(err) { showToast('Не удалось сохранить фрагмент для OCR','error'); }
    };
    document.getElementById('btnModalRotate').onclick = async () => {
      const p = modalPhotos[modalIndex];
      if (!p) return;
      try {
        const rotated = await Camera.rotateImage(p.dataUrl, 90);
        p.dataUrl = rotated;
        delete p.ocrDataUrl;
        p.hash = await Camera.computeHash(rotated);
        modalRot = 0;
        if (modalIsPending) { if (p.isPendingCapture) await Storage.savePendingPhoto(p); state.dirtyAdd = true; updateDirtyBadges(); renderPhotoPreviews(); }
        else { await Storage.savePhoto(p); showToast('Поворот фото сохранён'); }
        renderPhotoModal();
      } catch (err) { showToast('Не удалось повернуть фото', 'error'); }
    };
    document.getElementById('btnModalCropSave').onclick = async () => {
      const p = modalPhotos[modalIndex];
      const img = document.getElementById('modalImage');
      const wrap = document.getElementById('modalImgWrap');
      if (!p || !img || !wrap || !img.naturalWidth) return;
      try {
        const wrapRect = wrap.getBoundingClientRect();
        const imgRect = img.getBoundingClientRect();
        const visLeft = Math.max(wrapRect.left, imgRect.left);
        const visTop = Math.max(wrapRect.top, imgRect.top);
        const visRight = Math.min(wrapRect.right, imgRect.right);
        const visBottom = Math.min(wrapRect.bottom, imgRect.bottom);
        const visW = visRight - visLeft;
        const visH = visBottom - visTop;
        if (visW < 10 || visH < 10) { showToast('Фото вне области кадрирования', 'error'); return; }
        const scaleX = img.naturalWidth / imgRect.width;
        const scaleY = img.naturalHeight / imgRect.height;
        const sx = Math.max(0, (visLeft - imgRect.left) * scaleX);
        const sy = Math.max(0, (visTop - imgRect.top) * scaleY);
        const sw = Math.min(img.naturalWidth - sx, visW * scaleX);
        const sh = Math.min(img.naturalHeight - sy, visH * scaleY);
        const outScale = Math.min(1, 1600 / Math.max(sw, sh));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(sw * outScale));
        canvas.height = Math.max(1, Math.round(sh * outScale));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        const mime = p.dataUrl && p.dataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg';
        p.dataUrl = canvas.toDataURL(mime, 0.9);
        p.hash = await Camera.computeHash(p.dataUrl);
        p.duplicate = false;
        resetModalZoom();
        if (modalIsPending) { if (p.isPendingCapture) await Storage.savePendingPhoto(p); state.dirtyAdd = true; updateDirtyBadges(); renderPhotoPreviews(); showToast('Кадр сохранён'); }
        else { await Storage.savePhoto(p); showToast('Кадр сохранён в базе'); }
        renderPhotoModal();
      } catch (err) { showToast('Не удалось сохранить кадр', 'error'); }
    };
    bindModalZoomGestures();
    document.getElementById('photoModal').onclick = (e) => { if (e.target.id === 'photoModal') closePhotoModal(); };

    document.getElementById('btnExportCsv').onclick = () => {
      const csvCell = (v) => {
        const s = v === undefined || v === null ? '' : String(v);
        return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const header = ['Квартира', 'ID', 'Дата', 'Месяц', 'Счётчик', 'Текущее', 'Предыдущее', 'Расход', 'Тариф', 'Стоимость', 'Замена счётчика', 'Старый финальный'];
      const rows = state.readings.map((r) => [
        activeApartment()?.number || '', r.id, r.date, r.month, r.meterType, r.currentValue, r.previousValue,
        r.consumption, r.tariff, r.cost, r.isMeterReplaced ? 'да' : 'нет', r.oldFinalValue ?? ''
      ].map(csvCell).join(','));
      downloadFile('\uFEFF' + [header.join(','), ...rows].join('\n'), `meter-control-${String(activeApartment()?.number||'apartment').replace(/[^a-z0-9_-]/gi,'_')}-readings-${localDateStr()}.csv`, 'text/csv;charset=utf-8');
    };

    document.getElementById('btnExportJson').onclick = async () => {
      try {
        const dump = await Storage.exportAll();
        downloadFile(JSON.stringify(dump, null, 2), `meter-control-backup-${localDateStr()}.json`, 'application/json');
        safeLocalSet('meterControlLastBackupAt', String(Date.now()));
        safeLocalRemove('meterControlBackupSnoozeUntil');
        renderHomeGuidance();
      } catch (err) { showToast('Не удалось создать резервную копию', 'error'); }
    };

    document.getElementById('inputRestoreJson').onchange = async (e) => {
      const input = e.target;
      const file = input.files && input.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        const info = await Storage.inspectBackup(data);
        const makeBackupFirst = confirm('Рекомендуется сохранить текущую базу перед импортом.\n\nСохранить резервную копию сейчас?');
        if (makeBackupFirst) {
          const dump = await Storage.exportAll();
          downloadFile(JSON.stringify(dump, null, 2), `meter-control-pre-import-${localDateStr()}.json`, 'application/json');
        }
        const ok = confirm(
          `Предпросмотр резервной копии (v${info.version}):\n` +
          `• Новых записей: ${info.newCount}\n` +
          `• Обновляемых записей: ${info.updateCount}\n` +
          `• Тарифов: ${info.tariffsCount}\n` +
          `• Фотографий: ${info.photosCount}\n` +
          (info.duplicateFileIds ? `• Пропущено дублей ID в файле: ${info.duplicateFileIds}\n` : '') +
          `\nПродолжить восстановление?`
        );
        if (!ok) return;
        await Storage.importAll(data);
        await loadAll();
        showToast('Резервная копия восстановлена');
      } catch (err) {
        showToast('Ошибка восстановления: ' + ((err && err.message) || err), 'error');
      } finally { input.value = ''; }
    };

    window.addEventListener('online', () => { Sync.processQueue(updateSyncBadge); retryPendingOcrQueue(); });
    window.addEventListener('offline', () => Sync.processQueue(updateSyncBadge));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) retryPendingOcrQueue(); });
  }

  async function init() {
    bindEvents();
    try { await loadAll(); }
    catch (err) { showToast('Не удалось открыть локальную базу данных: ' + ((err && err.message) || err), 'error'); }
  }

  return { init };
})();

document.addEventListener('DOMContentLoaded', App.init);
